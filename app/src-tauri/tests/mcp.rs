use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};

use serde_json::{Value, json};

struct Session {
    child: Child,
    output: BufReader<ChildStdout>,
    data: PathBuf,
    id: usize,
}

impl Session {
    fn new(name: &str) -> Self {
        let data = std::env::temp_dir().join(format!("tfstudio-mcp-{name}-{}", std::process::id()));
        fs::create_dir_all(data.join("Materials")).unwrap();
        let mut child = Command::new(env!("CARGO_BIN_EXE_tf-app"))
            .args(["--mcp", "--data"])
            .arg(&data)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let output = BufReader::new(child.stdout.take().unwrap());
        let mut session = Self {
            child,
            output,
            data,
            id: 0,
        };
        let hello = session.request(
            "initialize",
            json!({
                "protocolVersion": "2025-11-25", "capabilities": {},
                "clientInfo": {"name": "integration-test", "version": "1"}
            }),
        );
        assert_eq!(hello["serverInfo"]["name"], "tfstudio");
        writeln!(
            session.child.stdin.as_mut().unwrap(),
            "{}",
            json!({
                "jsonrpc": "2.0", "method": "notifications/initialized"
            })
        )
        .unwrap();
        session
    }

    fn request(&mut self, method: &str, params: Value) -> Value {
        self.id += 1;
        let message = json!({"jsonrpc": "2.0", "id": self.id, "method": method, "params": params});
        writeln!(self.child.stdin.as_mut().unwrap(), "{message}").unwrap();
        let mut line = String::new();
        self.output.read_line(&mut line).unwrap();
        let mut reply: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(reply["id"], self.id);
        assert!(reply.get("error").is_none(), "{reply}");
        reply["result"].take()
    }

    fn call(&mut self, name: &str, args: Value) -> Value {
        let mut reply = self.request("tools/call", json!({"name": name, "arguments": args}));
        assert_ne!(reply["isError"], true, "{reply}");
        reply["structuredContent"].take()
    }

    fn coated_design(&mut self) -> Value {
        let id = self.call("newDesign", json!({"name": "Sample"}))["designId"].take();
        self.call(
            "insertLayer",
            json!({"designId": id, "material": "SiO2", "thickness": 90}),
        );
        id
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.data);
    }
}

#[test]
fn standalone_optics_work_without_a_session_design() {
    let mut mcp = Session::new("standalone-optics");
    let ar = mcp.call("antireflectionLimit", json!({"from": 400, "to": 1200}));
    assert_eq!(ar["rowCount"], 10);
    assert!(ar.get("rows").is_none());
    assert!((ar["last"]["willeyPercent"].as_f64().unwrap() - 0.5761).abs() < 0.0001);
    let table = mcp.call(
        "antireflectionLimit",
        json!({"from": 400, "to": 1200, "values": true}),
    );
    assert_eq!(table["rows"][9], ar["last"]);

    let mut settings =
        json!({"materials": ["Air"], "angle": 60, "from": 500, "to": 510, "step": 5});
    let summary = mcp.call("tiltedAdmittances", settings.clone());
    assert_eq!(summary["pointCount"], 3);
    assert_eq!(summary["series"][0]["outsideCount"], 0);
    assert!((summary["series"][0]["p"]["re"]["min"].as_f64().unwrap() - 2.0).abs() < 1e-12);
    settings["values"] = json!(true);
    settings["normalization"] = json!("modified");
    let full = mcp.call("tiltedAdmittances", settings);
    assert_eq!(full["wavelength"], json!([500.0, 505.0, 510.0]));
    assert!((full["series"][0]["p"]["re"][0].as_f64().unwrap() - 1.0).abs() < 1e-12);
}

#[test]
fn standalone_optics_can_use_a_design_held_by_mcp() {
    let mut mcp = Session::new("optical-design");
    let constant = |index: f64| json!({"formulaNum":102, "coefficients":[index]});
    let design = json!({
        "tfs_version":"1.1", "name":"H and L", "surfaceMode":"front_only",
        "materials":{"glass":constant(1.52), "L":constant(1.45), "H":constant(2.35)},
        "incidentMedium":"Air", "substrate":{"material":"glass", "thickness":1}, "backLayers":[],
        "frontLayers":[{"material":"H","thickness":100},{"material":"L","thickness":100}]
    });
    let file = mcp.data.join("constant-indices.tfs");
    fs::write(&file, design.to_string()).unwrap();
    let id = mcp.call("openDesign", json!({"path":file}))["designId"].take();
    let ar = mcp.call("antireflectionLimit", json!({"designId":id}));
    assert_eq!(ar["currentDesign"]["opticalThicknessNm"], 380.0);
    let tilt = mcp.call(
        "tiltedAdmittances",
        json!({"designId":id, "materials":["H"], "angle":0, "values":true}),
    );
    assert_eq!(tilt["series"][0]["s"]["re"][0], 2.35);
}

#[test]
fn refine_accepts_null_or_omitted_automatic_settings_and_checks_limits() {
    let mut mcp = Session::new("refine");
    let tools = mcp.request("tools/list", json!({}));
    let refine = tools["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "refine")
        .unwrap();
    for key in ["maxIter", "threads"] {
        let setting = &refine["inputSchema"]["properties"][key];
        assert_eq!(setting["type"], json!(["integer", "null"]));
        assert_eq!(setting["minimum"], 1);
    }
    let id = mcp.coated_design();
    mcp.call(
        "setMerit",
        json!({"designId": id, "rows": [{
            "type": "R", "lambdaStart": 550, "target": 0, "weight": 1
        }]}),
    );
    let base = json!({"designId": id, "method": "dls"});
    let default = mcp.call("refine", base.clone());
    let auto = mcp.call(
        "refine",
        json!({"designId": id, "method": "dls", "maxIter": null, "threads": null}),
    );
    assert_eq!(default["state"], "done", "{default}");
    assert_eq!(auto["state"], "done", "{auto}");
    assert_eq!(auto["result"]["iter"], default["result"]["iter"]);
    assert_eq!(auto["result"]["mf"], default["result"]["mf"]);
    let limited = mcp.call(
        "refine",
        json!({"designId": id, "method": "dls", "maxIter": 1, "threads": 1}),
    );
    assert_eq!(limited["state"], "done", "{limited}");
    assert!(limited["result"]["iter"].as_u64().unwrap() <= 1);
    for key in ["maxIter", "threads"] {
        let mut invalid = base.clone();
        invalid[key] = json!(0);
        let refused = mcp.call("refine", invalid);
        assert_eq!(refused["state"], "failed", "{refused}");
        assert!(refused["error"].as_str().unwrap().contains(key));
    }
}

#[test]
fn replay_and_trial_design_use_the_sample_snapshot_after_the_source_changes() {
    let mut mcp = Session::new("recorded");
    let id = mcp.coated_design();
    let sample = mcp.call(
        "sampleMonteCarlo",
        json!({
            "designId": id, "runs": 3, "seed": 37, "thicknessRelPct": 2, "indexRe": 0.02,
            "threads": 1, "waitSeconds": 0
        }),
    );
    let job = &sample["jobId"];
    let sample = mcp.call("jobStatus", json!({"jobId": job, "waitSeconds": 30}));
    assert_eq!(sample["state"], "done", "{sample}");
    assert_eq!(sample["result"]["nTrials"], 3);
    assert_eq!(sample["result"]["seed"], 37);
    assert!(sample["result"].get("trials").is_none());
    let details = mcp.call("jobStatus", json!({"jobId": job, "values": true}));
    let records = details["result"]["trials"].as_array().unwrap();
    assert_eq!(records.len(), 3);
    let delta = records[1]["dThkF"][0].as_f64().unwrap();
    assert_ne!(delta, 0.0);
    assert!(details["result"].get("snapshot").is_none());
    mcp.call(
        "setLayer",
        json!({"designId": id, "index": 0, "thickness": 120}),
    );

    let view = json!({
        "kind": "spectrum", "side": "front", "theta": 0, "polarization": "avg", "char": "R",
        "lambdaStart": 550, "lambdaEnd": 552, "lambdaStep": 1, "yScale": "fraction"
    });
    let spread = mcp.call(
        "monteCarloView",
        json!({"jobId": job, "view": view, "trial": null, "threads": null}),
    );
    assert_eq!(spread["sourceDesignId"], id);
    assert_ne!(&spread["jobId"], job);
    assert_eq!(spread["result"]["validCounts"], json!([3, 3, 3]));
    let selected = mcp.call(
        "monteCarloView",
        json!({"jobId": job, "view": view, "trial": 2}),
    );
    assert_eq!(selected["result"]["theory"], spread["result"]["theory"]);
    assert_ne!(selected["result"]["values"], spread["result"]["theory"]);
    let delay_view = json!({
        "kind": "delay", "side": "front", "theta": 0, "polarization": "avg",
        "response": "T", "quantity": "gd", "lambdaStart": 550, "lambdaEnd": 552
    });
    let delay = mcp.call("monteCarloView", json!({"jobId": job, "view": delay_view}));
    assert_eq!(
        delay["progress"],
        json!({"stage": "delayTrials", "stageDone": 3, "trial": 3, "total": 3})
    );
    assert!(spread["progress"].get("stage").is_none());
    let copy = mcp.call(
        "monteCarloTrialDesign",
        json!({"jobId": job, "trial": 2, "name": "Trial copy"}),
    );
    assert_ne!(copy["designId"], id);
    assert_eq!(copy["name"], "Trial copy");
    assert!((copy["front"][0]["thickness"].as_f64().unwrap() - (90.0 + delta)).abs() < 1e-12);
    let unchanged = mcp.call("showDesign", json!({"designId": id}));
    assert_eq!(unchanged["front"][0]["thickness"].as_f64(), Some(120.0));

    let file = mcp.data.join("trial.tfs");
    mcp.call(
        "saveDesign",
        json!({"designId": copy["designId"], "path": file}),
    );
    let opened = mcp.call("openDesign", json!({"path": file}));
    let spectrum = mcp.call(
        "spectrum",
        json!({"designId": opened["designId"], "from": 550, "to": 552, "values": true}),
    );
    let reflected = spectrum["angles"]["0"]["R"].as_array().unwrap();
    assert_eq!(reflected.len(), 3);
    for (index, point) in reflected.iter().enumerate() {
        let expected = selected["result"]["values"][index].as_f64().unwrap();
        assert!((point.as_f64().unwrap() - expected).abs() < 1e-12);
    }

    let refused = mcp.request(
        "tools/call",
        json!({
            "name": "monteCarloTrialDesign", "arguments": {"jobId": selected["jobId"], "trial": 1}
        }),
    );
    assert_eq!(refused["isError"], true, "{refused}");
    assert!(
        refused["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("sampleMonteCarlo")
    );
    let invalid_trial = mcp.request(
        "tools/call",
        json!({
            "name": "monteCarloTrialDesign", "arguments": {"jobId": job, "trial": 4}
        }),
    );
    assert_eq!(invalid_trial["isError"], true);
    assert!(
        invalid_trial["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("1 to 3")
    );
}
