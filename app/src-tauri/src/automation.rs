//! The headless automation server. One UTF-8 JSON message travels per line.

mod analysis_reports;
mod batch_measurements;
mod coating_files;
mod design;
mod design_edit;
pub(crate) mod edge_filter;
mod environments;
mod live;
mod measured;
mod measured_difference;
mod measurement_readers;
mod optical_reports;
mod optics;
mod production;
mod refine;
mod routes;
mod scoring;
mod synthesis;
mod tolerancing;
mod wire;

use crate::host::{paths::UserPaths, portable::Places, settings};
use crate::live_link::Client;
pub(crate) use live::live_options;
pub(crate) use refine::run_recipe_refinement;
pub(crate) use scoring::{evaluate_groups, grouped_merits};
pub(crate) use synthesis::candidate_environment::{
    candidate_environments, synthesis_environments, synthesis_rows,
};
use routes::{CALLS, Route};
use serde_json::{Value, json};
use std::ffi::OsString;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;
use tf_design::{Design, load_catalogs};
use tf_materials::Catalogs;
pub(crate) use wire::json_compatible;
use wire::{Call, Request, answer, parse_request, send};

type CallResult = Result<Value, Value>;

fn error(message: impl Into<String>) -> Value {
    json!({ "message": message.into() })
}

fn parse_design(raw: &Value, catalogs: &Arc<Catalogs>) -> Result<Design, Value> {
    let mut design = Design::from_json(&raw.to_string()).map_err(|err| error(err.to_string()))?;
    design.catalogs = Some(Arc::clone(catalogs));
    Ok(design)
}

pub fn start_if_requested() -> bool {
    let mut args: Vec<_> = std::env::args_os().skip(1).collect();
    if !args.iter().any(|arg| arg == "--api") {
        return false;
    }

    let mut output = io::BufWriter::new(io::stdout());
    let start = live_options(&mut args).and_then(|live| Ok((live, data_folder(args)?)));
    let (live, data_dir) = match start {
        Ok(start) => start,
        Err(message) => {
            let _ = send(
                &mut output,
                json!({ "hello": "tfstudio-api", "protocol": 1, "error": error(message) }),
            );
            std::process::exit(1);
        }
    };
    let loaded = data_dir
        .as_ref()
        .map(|path| load_catalogs(&path.join("Materials")))
        .unwrap_or_default();
    let hello = json!({
        "hello": "tfstudio-api", "protocol": 1, "version": env!("CARGO_PKG_VERSION"),
        "wasm": false, "dataDir": data_dir, "unreadable": loaded.unreadable,
        "live": live.is_some(), "calls": CALLS.iter().map(|&(name, _)| name).collect::<Vec<_>>(),
    });
    let result = send(&mut output, hello)
        .and_then(|()| serve(io::stdin().lock(), output, Arc::new(loaded.catalogs), live));
    if let Err(err) = result {
        eprintln!("tfstudio-api: {err}");
        std::process::exit(1);
    }
    true
}

pub(crate) fn data_folder(args: Vec<OsString>) -> Result<Option<PathBuf>, String> {
    let mut args = args.into_iter();
    let mut explicit = None;
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--api") => {}
            Some("--data") if explicit.is_none() => {
                let path = args
                    .next()
                    .filter(|path| !path.is_empty() && !path.to_string_lossy().starts_with("--"))
                    .ok_or("--data requires a path to the TFStudio data folder")?;
                explicit = Some(std::path::absolute(path).map_err(|err| err.to_string())?);
            }
            _ => return Err(format!("Unknown API option '{}'", arg.to_string_lossy())),
        }
    }
    if let Some(path) = explicit {
        return if path.join("Materials").is_dir() {
            Ok(Some(path))
        } else {
            Err(format!("{} holds no Materials folder", path.display()))
        };
    }
    let places = Places::detect().map_err(|error| error.to_string())?;
    let settings_path = places.settings_path();
    let read = settings::load_settings(&settings_path);
    let documents = crate::host::paths::documents_dir().map_err(|error| error.to_string())?;
    let paths = UserPaths::resolve(
        settings_path,
        &documents,
        &places.exe_dir,
        read.get("settings"),
        places.installed,
    );
    Ok(paths.root.join("Materials").is_dir().then_some(paths.root))
}

struct Active {
    id: Value,
    name: String,
    stop: Arc<AtomicBool>,
}

struct State<W> {
    output: W,
    active: Option<Active>,
}

impl<W: Write> State<W> {
    fn begin(&mut self, call: &Call) -> io::Result<Option<Arc<AtomicBool>>> {
        if let Some(active) = &self.active {
            let refusal = error(format!(
                "{}: {} is running on this server, which runs one at a time; open another TFStudio() for a run alongside it",
                call.name, active.name
            ));
            send(&mut self.output, answer(call.id.clone(), Err(refusal)))?;
            return Ok(None);
        }
        let stop = Arc::new(AtomicBool::new(call.stopped));
        self.active = Some(Active {
            id: call.id.clone(),
            name: call.name.clone(),
            stop: Arc::clone(&stop),
        });
        Ok(Some(stop))
    }

    fn stop(&self, id: Option<&Value>) {
        if let Some(active) = &self.active
            && id.is_none_or(|id| active.id == *id)
        {
            active.stop.store(true, Ordering::Relaxed);
        }
    }
}

fn lock<W>(state: &Mutex<State<W>>) -> MutexGuard<'_, State<W>> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

fn serve(
    input: impl BufRead,
    output: impl Write + Send + 'static,
    catalogs: Arc<Catalogs>,
    live: Option<Client>,
) -> io::Result<()> {
    let state = Arc::new(Mutex::new(State {
        output,
        active: None,
    }));
    let live = live
        .map(|connection| live::Requests::start(connection, Arc::clone(&state)))
        .transpose()?;
    let mut worker = None;
    let result = input.lines().try_for_each(|line| {
        let line = line?;
        let line = line.trim_start_matches('\u{feff}').trim();
        if line.is_empty() {
            return Ok(());
        }
        match parse_request(line) {
            Err(reply) => send(&mut lock(&state).output, reply),
            Ok(Request::Stop(id)) => {
                lock(&state).stop(Some(&id));
                Ok(())
            }
            Ok(Request::Call(call)) if matches!(call.route, Route::Live) => {
                if let Some(live) = &live {
                    live.submit(call)
                } else {
                    let reply = answer(call.id, live::disabled(&call.name));
                    send(&mut lock(&state).output, reply)
                }
            }
            Ok(Request::Call(call)) if call.route.is_job() => {
                if let Some(started) = start_refinement(&state, &catalogs, call)? {
                    worker = Some(started);
                }
                Ok(())
            }
            Ok(Request::Call(call)) => {
                let result = dispatch(&call, &catalogs);
                send(&mut lock(&state).output, answer(call.id, result))
            }
        }
    });
    lock(&state).stop(None);
    if let Some(worker) = worker {
        // Let the cancelled job send its answer. A slow calculation must not
        // keep the executable alive after the client closes the connection.
        let _ = worker.recv_timeout(Duration::from_secs(2));
    }
    if let Some(live) = live {
        live.finish();
    }
    result
}

fn start_refinement<W: Write + Send + 'static>(
    state: &Arc<Mutex<State<W>>>,
    catalogs: &Arc<Catalogs>,
    call: Call,
) -> io::Result<Option<Receiver<()>>> {
    let Some(stop) = lock(state).begin(&call)? else {
        return Ok(None);
    };
    let (finished, completion) = mpsc::channel();
    let (job_state, catalogs, id) = (Arc::clone(state), Arc::clone(catalogs), call.id.clone());
    let spawned = thread::Builder::new().spawn(move || {
        run(&job_state, &catalogs, call, &stop);
        let _ = finished.send(());
    });
    if let Err(err) = spawned {
        let mut state = lock(state);
        state.active = None;
        send(&mut state.output, answer(id, Err(error(err.to_string()))))?;
        return Ok(None);
    }
    Ok(Some(completion))
}

fn dispatch(call: &Call, catalogs: &Arc<Catalogs>) -> CallResult {
    let handler = match call.route {
        Route::Design => design::call,
        Route::DesignEdit => design_edit::call,
        Route::Environments => environments::call,
        Route::Optics => optics::call,
        Route::OpticalReports => optical_reports::call,
        Route::AnalysisReports => analysis_reports::call,
        Route::Production => production::call,
        Route::Scoring => scoring::call,
        Route::SynthesisEdit => synthesis::call,
        Route::EdgeFilter => edge_filter::call,
        Route::Coatings => coating_files::call,
        Route::Measured => measured::call,
        Route::BatchMeasurements => batch_measurements::call,
        Route::MeasuredDifference => measured_difference::call,
        Route::MeasurementReaders => return measurement_readers::call(&call.name, &call.args),
        Route::Live => return live::disabled(&call.name),
        Route::RunHooks => {
            let method = call
                .args
                .first()
                .and_then(Value::as_str)
                .unwrap_or_default();
            return if method == "refine" {
                refine::hooks(&call.args)
            } else {
                Ok(json!(routes::hooks(method)))
            };
        }
        _ => return Err(error("Run calls must be started as jobs")),
    };
    let name = &call.name;
    if environment_call(name)
        && let [design, options, ..] = call.args.as_slice()
        && let Some(selector) = options.get("env")
    {
        let mut args = call.args.clone();
        if let Some(options) = args[1].as_object_mut() {
            options.remove("env");
        }
        return environments::evaluate(design, Some(selector), name, catalogs, |design| {
            args[0] = design.clone();
            handler(name, &args, catalogs)
        });
    }
    if name == "inhomogeneities"
        && let [original, options, ..] = call.args.as_slice()
        && let Some(selector) = options.get("env")
    {
        let mut args = call.args.clone();
        if let Some(options) = args[1].as_object_mut() {
            options.remove("env");
        }
        return environments::evaluate(original, Some(selector), name, catalogs, |design| {
            args[0] = design.clone();
            production::inhomogeneities(&args, original, catalogs)
        });
    }
    handler(name, &call.args, catalogs)
}

fn environment_call(name: &str) -> bool {
    matches!(
        name,
        "spectrum"
            | "admittance"
            | "electricField"
            | "color"
            | "integrals"
            | "ellipsometry"
            | "ellipsometryVsAngle"
            | "groupDelay"
            | "bandFeature"
            | "edgeShift"
            | "indexProfile"
            | "layerThicknesses"
            | "pulseAnalysis"
            | "roughness"
            | "stress"
    )
}

pub(crate) fn call(name: &str, args: Vec<Value>, catalogs: &Arc<Catalogs>) -> CallResult {
    let route = routes::lookup(name).ok_or_else(|| error(format!("Unknown call '{name}'")))?;
    dispatch(
        &Call {
            id: Value::Null,
            name: name.to_owned(),
            route,
            args,
            hooks: Vec::new(),
            stopped: false,
        },
        catalogs,
    )
}

pub(crate) fn run_job(
    name: &str,
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    emit: impl FnMut(&str, Value),
) -> CallResult {
    match routes::lookup(name) {
        Some(Route::Refine) => refine::run(args, catalogs, stop, emit),
        Some(Route::Synthesize) => synthesis::run(args, catalogs, stop, emit),
        Some(Route::Tolerancing) => tolerancing::run(name, args, catalogs, stop, emit),
        Some(Route::MeasurementFit) => batch_measurements::fit::run(name, args, catalogs, stop, emit),
        _ => Err(error("This call is not a job")),
    }
}

fn run<W: Write>(state: &Mutex<State<W>>, catalogs: &Arc<Catalogs>, call: Call, stop: &AtomicBool) {
    let emit = |hook: &str, args: Value| {
        if call.hooks.iter().any(|wanted| wanted == hook) {
            let message = json!({ "id": call.id, "progress": { "hook": hook, "args": args } });
            if send(&mut lock(state).output, message).is_err() {
                stop.store(true, Ordering::Relaxed);
            }
        }
    };
    let result = run_job(&call.name, &call.args, catalogs, stop, emit);
    let mut state = lock(state);
    state.active = None;
    let _ = send(&mut state.output, answer(call.id, result));
}
