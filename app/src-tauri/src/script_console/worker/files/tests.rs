use super::*;

struct Sandbox(std::path::PathBuf);

impl Sandbox {
    fn new() -> Self {
        Self(mutations::temporary(&std::env::temp_dir().join("tf-worker-")).unwrap())
    }

    fn call(&self, args: Value) -> Reply {
        serde_json::from_value::<Request>(args)
            .unwrap()
            .execute(&self.0)
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn binary_round_trip_flags_and_errors() {
    let dir = Sandbox::new();
    let data = BASE64_STANDARD.encode(b"\x00\xff\xfe\n");
    let write = json!({"op":"write","path":"λ.bin","data":data,"flag":"wx","mode":384});
    assert!(matches!(dir.call(write.clone()), Reply::Result(_)));
    assert!(matches!(
        dir.call(write),
        Reply::Failure { code: "EEXIST", .. }
    ));
    assert_eq!(fs::read(dir.0.join("λ.bin")).unwrap(), b"\x00\xff\xfe\n");
    let reply = dir.call(json!({"op":"read","path":"λ.bin"}));
    assert_eq!(
        serde_json::to_value(reply).unwrap(),
        json!({"result": data})
    );
    let missing = dir.call(json!({"op":"read","path":"missing"}));
    assert!(matches!(missing, Reply::Failure { code: "ENOENT", .. }));
}

#[test]
fn copying_a_hard_link_never_truncates_the_source() {
    let dir = Sandbox::new();
    let source = dir.0.join("scan.csv");
    fs::write(&source, "λ,Ψ\n450,30").unwrap();
    let other = dir.0.join("same.csv");
    fs::hard_link(&source, &other).unwrap();
    mutations::copy(&source, &other, false).unwrap();
    assert_eq!(
        mutations::copy(&source, &other, true).unwrap_err().kind(),
        ErrorKind::AlreadyExists
    );
    assert_eq!(fs::read_to_string(other).unwrap(), "λ,Ψ\n450,30");
}

#[test]
fn recursive_removal_only_touches_the_requested_subdirectory() {
    let dir = Sandbox::new();
    let path = dir.0.join("runs/one");
    assert_eq!(
        mutations::mkdir(&path, true, 0o700).unwrap(),
        json!(dir.0.join("runs"))
    );
    fs::write(path.join("a"), "1").unwrap();
    let list = metadata::list(&path, true).unwrap();
    assert_eq!(list, json!([{"name":"a","kind":"file"}]));
    let remove = |path| dir.call(json!({"op":"remove","path":path,"recursive":true,"force":true}));
    assert!(matches!(remove("."), Reply::Failure { code: "EINVAL", .. }));
    assert!(matches!(remove("runs/one"), Reply::Result(_)));
    assert!(!path.exists());
    assert!(path.parent().unwrap().is_dir());
    assert!(matches!(remove("runs/one"), Reply::Result(_)));
}

#[cfg(unix)]
#[test]
fn removing_a_link_does_not_remove_its_target() {
    let dir = Sandbox::new();
    let target = dir.0.join("keep");
    let link = dir.0.join("link");
    fs::create_dir(&target).unwrap();
    std::os::unix::fs::symlink(&target, &link).unwrap();
    mutations::remove(&dir.0, &link, true, false).unwrap();
    assert!(target.is_dir());
    assert!(!link.exists());
}
