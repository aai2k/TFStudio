//! A private TFStudio process owns the platform event loop. The automation host keeps its
//! catalogs and stdin, and starts the renderer only on the first Appearance request.

use super::{CallResult, runner};
use crate::host::portable::{Places, WEBVIEW_VARIABLE};
use crate::script_console::{Run, Running, hidden};
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::PathBuf;
use std::process::{ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, Once};
use std::time::{Duration, Instant};
use tauri::{State, WebviewUrl, WebviewWindowBuilder, ipc::Response};
use tf_materials::Catalogs;
use tokio::sync::{Mutex as AsyncMutex, mpsc};

const FLAG: &str = "--appearance-webview";
const PAGE: &str = "scripts/webview-console/appearance.html";
const IDLE_LIMIT: Duration = Duration::from_secs(30);
static SESSION: Mutex<Option<Renderer>> = Mutex::new(None);
static AVAILABLE: Condvar = Condvar::new();

struct Renderer {
    child: Running,
    input: BufWriter<ChildStdin>,
    output: BufReader<ChildStdout>,
    idle_since: Instant,
}

impl Renderer {
    fn start() -> io::Result<Self> {
        #[cfg(target_os = "linux")]
        if !["DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET"]
            .iter()
            .any(|key| std::env::var_os(key).is_some_and(|value| !value.is_empty()))
        {
            return Err(io::Error::other(
                "Appearance needs a display. On headless Linux, start the client or TFStudio under xvfb-run -a.",
            ));
        }
        let profile = Places::detect()?.user_data_dir.join("Appearance");
        let exe = std::env::current_exe()?;
        let mut command = Command::new(&exe);
        // AppRun starts in <AppDir>/usr. The console API runs in the script
        // folder, but bundled WebKit looks for its helpers relative to usr.
        #[cfg(target_os = "linux")]
        if let Some(app_dir) = std::env::var_os("APPDIR").map(PathBuf::from)
            && exe.starts_with(app_dir.join("usr/bin"))
        {
            command.current_dir(app_dir.join("usr"));
        }
        let child = hidden(&mut command)
            .arg(FLAG)
            .env(WEBVIEW_VARIABLE, profile)
            .env_remove("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
            .env_remove("WEBKIT_INSPECTOR_HTTP_SERVER")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let (child, input, output, _) = Run::default().track(child);
        Ok(Self {
            child,
            input: BufWriter::new(input.unwrap()),
            output: BufReader::new(output.unwrap()),
            idle_since: Instant::now(),
        })
    }
}

// MCP clients can stay open for hours. Release the WebView between bursts of renders.
// The same lock covers a complete exchange, so this never interrupts a slow render.
fn release_idle_renderer() {
    let mut slot = SESSION.lock().unwrap();
    loop {
        let Some(renderer) = slot.as_ref() else {
            slot = AVAILABLE.wait(slot).unwrap();
            continue;
        };
        let remaining = IDLE_LIMIT.saturating_sub(renderer.idle_since.elapsed());
        if remaining.is_zero() {
            *slot = None;
        } else {
            slot = AVAILABLE.wait_timeout(slot, remaining).unwrap().0;
        }
    }
}

pub(super) fn invoke(request: &Value, catalogs: Option<&Arc<Catalogs>>) -> CallResult {
    static REAPER: Once = Once::new();
    let mut slot = SESSION.lock().unwrap();
    let mut renderer = match slot.take() {
        Some(existing) if existing.child.poll().is_ok_and(|status| status.is_none()) => existing,
        _ => Renderer::start().map_err(runner::failure)?,
    };
    // Discard the session on any error, including a failed spectrum evaluation. The next
    // request must never be mistaken for the missing second half of an earlier exchange.
    let result = runner::exchange(request, catalogs, &mut renderer.input, &mut renderer.output)?;
    renderer.idle_since = Instant::now();
    *slot = Some(renderer);
    REAPER.call_once(|| {
        std::thread::spawn(release_idle_renderer);
    });
    AVAILABLE.notify_one();
    Ok(result)
}

struct Bridge {
    input: AsyncMutex<mpsc::Receiver<String>>,
    step: Mutex<Option<PathBuf>>,
    ready: std::sync::mpsc::Sender<()>,
}

impl Bridge {
    async fn read(&self) -> Result<String, String> {
        self.input
            .lock()
            .await
            .recv()
            .await
            .ok_or_else(|| "Appearance session closed".into())
    }
}

fn send(value: &Value) -> Result<(), String> {
    let mut out = BufWriter::new(io::stdout().lock());
    serde_json::to_writer(&mut out, value).map_err(|e| e.to_string())?;
    out.write_all(b"\n")
        .and_then(|()| out.flush())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn appearance_request(bridge: State<'_, Bridge>) -> Result<Value, String> {
    let _ = bridge.ready.send(());
    let request: Value = serde_json::from_str(&bridge.read().await?).map_err(|e| e.to_string())?;
    *bridge.step.lock().unwrap() = request["options"]["stepPath"].as_str().map(PathBuf::from);
    Ok(request)
}

#[tauri::command]
fn appearance_step(bridge: State<'_, Bridge>) -> Result<Response, String> {
    // Only the path supplied by the API client for this request can be opened.
    let path = bridge
        .step
        .lock()
        .unwrap()
        .take()
        .ok_or("Missing stepPath")?;
    if !path.is_file() {
        return Err("stepPath must be a regular file.".into());
    }
    std::fs::read(path)
        .map(Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn appearance_spectra(bridge: State<'_, Bridge>, payload: Value) -> Result<Response, String> {
    send(&json!({ "payload": payload }))?;
    // The host has already serialized the spectra as JSON. Pass the original array through
    // without parsing every sample into a second Rust tree and serializing it again.
    bridge.read().await.map(Response::new)
}

#[tauri::command]
fn appearance_reply(reply: Value) -> Result<(), String> {
    send(&reply)
}

fn bridge() -> Bridge {
    let (sender, input) = mpsc::channel(1);
    let (ready, started) = std::sync::mpsc::channel();
    // EOF also covers Stop, a killed API client and a parent that exits mid-render.
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if sender.blocking_send(line).is_err() {
                break;
            }
        }
        std::process::exit(0);
    });
    std::thread::spawn(move || {
        if let Err(std::sync::mpsc::RecvTimeoutError::Timeout) =
            started.recv_timeout(Duration::from_secs(30))
        {
            let _ = send(&json!({"error":"The Appearance WebView failed to start."}));
            std::process::exit(1);
        }
    });
    Bridge {
        input: AsyncMutex::new(input),
        step: Mutex::default(),
        ready,
    }
}

// A crashed WebView2 renderer leaves the native window alive. Close its pipe so the API
// fails the pending call and can start a fresh renderer. A busy CPU render may legitimately
// trigger RENDER_PROCESS_UNRESPONSIVE, so only handle actual process exits.
#[cfg(windows)]
fn watch_renderer(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED as BROWSER_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED as RENDERER_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;

    window.with_webview(|webview| {
        let failed = ProcessFailedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut kind = Default::default();
                // SAFETY: WebView2 supplies live event arguments on its UI thread.
                unsafe { args.ProcessFailedKind(&mut kind)? };
                if matches!(kind, BROWSER_EXITED | RENDERER_EXITED) {
                    std::process::exit(1);
                }
            }
            Ok(())
        }));
        // SAFETY: the controller runs this closure on its UI thread and retains the handler.
        unsafe {
            if let Ok(core) = webview.controller().CoreWebView2() {
                let _ = core.add_ProcessFailed(&failed, &mut 0);
            }
        }
    })
}

fn serve() -> tauri::Result<()> {
    tauri::Builder::default()
        .manage(bridge())
        .invoke_handler(tauri::generate_handler![
            crate::commands::panorama::appearance_panorama,
            appearance_request,
            appearance_step,
            appearance_spectra,
            appearance_reply
        ])
        .setup(|app| {
            let dev = tauri::is_dev()
                .then(|| app.config().build.dev_url.clone())
                .flatten();
            let _window =
                WebviewWindowBuilder::new(app, "appearance", WebviewUrl::App(PAGE.into()))
                    .visible(false)
                    .focused(false)
                    .skip_taskbar(true)
                    .on_navigation(move |url| {
                        crate::main_window::is_app_origin(url, dev.as_ref())
                            && url.path().strip_prefix('/') == Some(PAGE)
                    })
                    .build()?;
            #[cfg(windows)]
            watch_renderer(&_window)?;
            Ok(())
        })
        .run(crate::desktop::context())
}

pub(crate) fn start_if_requested() -> bool {
    if !std::env::args_os().skip(1).eq([FLAG]) {
        return false;
    }
    if let Err(error) = serve() {
        let _ = send(&json!({"error": error.to_string()}));
    }
    true
}
