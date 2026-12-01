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
