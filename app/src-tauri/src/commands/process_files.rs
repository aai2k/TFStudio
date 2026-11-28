//! The Process Exporter's two host commands: asking for the folder the files go to, and writing
//! them there. The files arrive built, as `{ filename, content, subdir? }`; a chip's files go in a
//! folder of its own inside the chosen one. Content is written as UTF-8, byte for byte.

use serde_json::{Value, json};
use std::path::Path;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Asks for the folder the files are written to: `{ canceled: false, dir }`, or
/// `{ canceled: true }` when none is chosen.
#[tauri::command]
pub async fn host_pick_process_dir(app: AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Select folder for process files")
        .blocking_pick_folder();
    let Some(folder) = picked else {
        return Ok(json!({ "canceled": true }));
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    Ok(json!({ "canceled": false, "dir": path.to_string_lossy() }))
}

/// Writes `files` into `dir`, which has to exist: `{ success: true, dir, count }`, or
/// `{ success: false, error }`.
#[tauri::command]
pub fn host_save_process_files(files: Value, dir: String) -> Value {
    write_files(&files, &dir)
}

// One component of a path from a name: the characters a Windows file name cannot hold become `_`,
// and a name of dots alone, which would leave the folder, is replaced whole.
fn safe_name(name: &str) -> String {
    if name.chars().all(|c| c == '.') {
        return "_".repeat(name.len().max(1));
    }
    name.chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect()
}

fn write_files(files: &Value, dir: &str) -> Value {
    let failure = |error: String| json!({ "success": false, "error": error });
    let Some(list) = files.as_array().filter(|list| !list.is_empty()) else {
        return failure("No files to write".to_string());
    };
    if dir.is_empty() {
        return failure("No output folder".to_string());
    }
    let root = Path::new(dir);
    if !root.exists() {
        return failure(format!("Folder does not exist: {dir}"));
    }
    for file in list {
        let name = file
            .get("filename")
            .and_then(Value::as_str)
            .filter(|name| !name.is_empty());
        let (Some(name), Some(content)) = (name, file.get("content").and_then(Value::as_str))
        else {
            continue;
        };
        let mut target = root.to_path_buf();
        if let Some(subdir) = file
            .get("subdir")
            .and_then(Value::as_str)
            .filter(|name| !name.is_empty())
        {
            target.push(safe_name(subdir));
        }
        let written = std::fs::create_dir_all(&target)
            .and_then(|()| std::fs::write(target.join(safe_name(name)), content));
        if let Err(error) = written {
            return failure(error.to_string());
        }
    }
    json!({ "success": true, "dir": dir, "count": list.len() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("tf-process-files-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn files_are_written_and_a_chip_gets_its_own_folder() {
        let dir = scratch("write");
        let files = json!([
            { "filename": "a.res", "content": "one\r\ntwo\r\n" },
            { "filename": "b.res", "content": "three", "subdir": "Chip 1" },
        ]);
        let answer = write_files(&files, dir.to_str().unwrap());
        assert_eq!(answer["success"], true);
        assert_eq!(answer["count"], 2);
        assert_eq!(std::fs::read(dir.join("a.res")).unwrap(), b"one\r\ntwo\r\n");
        assert_eq!(
            std::fs::read_to_string(dir.join("Chip 1").join("b.res")).unwrap(),
            "three"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_name_cannot_leave_the_folder_or_hold_a_path_separator() {
        let dir = scratch("names");
        let files = json!([
            { "filename": "a/b:c.res", "content": "x", "subdir": ".." },
            { "filename": ".", "content": "y" },
        ]);
        let answer = write_files(&files, dir.to_str().unwrap());
        assert_eq!(answer["success"], true);
        assert!(dir.join("__").join("a_b_c.res").is_file());
        assert_eq!(std::fs::read_to_string(dir.join("_")).unwrap(), "y");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nothing_to_write_and_a_missing_folder_are_answers() {
        let dir = scratch("refuse");
        assert_eq!(
            write_files(&json!([]), dir.to_str().unwrap())["error"],
            "No files to write"
        );
        let one = json!([{ "filename": "a.res", "content": "x" }]);
        assert_eq!(write_files(&one, "")["error"], "No output folder");
        let missing = dir.join("absent");
        let answer = write_files(&one, missing.to_str().unwrap());
        assert_eq!(answer["success"], false);
        assert!(
            answer["error"]
                .as_str()
                .unwrap()
                .starts_with("Folder does not exist")
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
