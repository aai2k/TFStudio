//! The project tree on disk: project folders with `.tfs` designs in them, under
//! `Documents\TFStudio\Projects`, and everything the Project Explorer does to them
//! (`main/ipc/projects.js` and `main/copiedDesignIds.js` of the JavaScript app).
//!
//! A project folder is named by its path under Projects ('Archive/2026/Q3'), and every call
//! that takes one sanitizes it a segment at a time. A design is addressed by its folder and
//! its name, the file being `<safe name>.tfs`. The answers are the `{ success, ... }` objects
//! the UI reads.

mod identity;

pub use identity::ProjectAliases;
use identity::same_file;

use super::design_file::{apply_load_fixups, parse_design_bytes, read_design_file, serialize_design, validate_design};
use super::paths::{
    is_windows_device_name, mtime_ms, safe_file_path, safe_name, safe_segments, windows_refuses_folder_name,
    write_file_atomic,
};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

const DESIGN_EXT: &str = ".tfs";

/// The answer when the file a row addresses by name now holds another design. A code rather
/// than a sentence: the UI words it.
const NOT_THIS_DESIGN: &str = "not-this-design";

/// The answer when the Recycle Bin refuses a file or folder, which is then left where it is.
const NO_BIN: &str = "no-bin";

/// One project tree.
pub struct Projects {
    pub dir: PathBuf,
    pub aliases: ProjectAliases,
    /// Set while the chosen data folder cannot be used and the tree comes from the default
    /// one: a design missing here may well be on the drive that is not attached.
    pub fallback: bool,
}

/// One design file read for the tree.
struct Record {
    file: PathBuf,
    /// Its place under Projects ('Archive/AR.tfs').
    location: String,
    /// Whether the file is named after the design.
    named: bool,
    mtime: f64,
    design: Value,
}

fn failure(error: impl Into<String>) -> Value {
    json!({ "success": false, "error": error.into() })
}

fn success() -> Value {
    json!({ "success": true })
}

fn design_id(design: &Value) -> Option<&str> {
    design.get("id").and_then(Value::as_str).filter(|id| !id.is_empty())
}

/// Whether a design's own name leads to the file it was read from. The app writes every design
/// to `safe name.tfs`, so a design it saved always matches.
fn named_after_file(name: Option<&str>, base_name: &str) -> bool {
    name.is_some_and(|n| !n.is_empty() && safe_name(n) == base_name)
}

fn same_location(a: &str, b: &str) -> bool {
    if cfg!(windows) { a.eq_ignore_ascii_case(b) } else { a == b }
}

/// Folder names sort as a person expects: without regard to case first.
fn by_name(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_lowercase().cmp(&b.to_lowercase()).then_with(|| a.cmp(b))
}

impl Projects {
    fn file_design_id(&self, path: &Path) -> Option<String> {
        let design = read_design_file(path).ok()?;
        let disk_id = design_id(&design);
        self.aliases.previous(path, disk_id).or_else(|| disk_id.map(str::to_owned))
    }

    /// A row addressed by name may now be occupied by another design.
    fn holds_other_design(&self, path: &Path, expected: Option<&str>) -> bool {
        expected.is_some_and(|id| self.file_design_id(path).as_deref() != Some(id))
    }

    fn folder_path(&self, folder_id: &str) -> Result<PathBuf, String> {
        safe_file_path(&self.dir, &safe_segments(folder_id)?)
    }

    fn design_path(&self, folder_id: &str, name: &str) -> Result<PathBuf, String> {
        let mut parts = safe_segments(folder_id)?;
        parts.push(format!("{}{DESIGN_EXT}", safe_name(name)));
        safe_file_path(&self.dir, &parts)
    }

    fn load_design_file(&self, folder_id: &str, folder: &Path, file_name: &str, unread: &mut Vec<String>) -> Option<Record> {
        let location = format!("{folder_id}/{file_name}");
        let file = folder.join(file_name);
        let loaded = (|| {
            let mtime = mtime_ms(&file).ok_or_else(|| "no modification time".to_owned())?;
            let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
            let mut design = parse_design_bytes(&bytes)?;
            if let Some(invalid) = validate_design(&mut design) {
                return Err(invalid);
            }
            apply_load_fixups(&mut design);
            Ok((mtime, design))
        })();
        match loaded {
            Ok((mtime, mut design)) => {
                // Rows are addressed on disk by name, so a design whose own name would lead to
                // another file is named after its file instead. The file is not rewritten
                // here; its next save writes the name.
                let base_name = file_name.trim_end_matches(DESIGN_EXT).to_owned();
                let named = named_after_file(design.get("name").and_then(Value::as_str), &base_name);
                if !named {
                    design["name"] = Value::String(base_name);
                }
                Some(Record { file, location, named, mtime, design })
            }
            Err(_) => {
                unread.push(location);
                None
            }
        }
    }

    /// Reads one project directory and everything below it into `folders`, parent before child.
    fn collect_folders(
        &self,
        dir: &Path,
        folder_id: &str,
        folder_name: &str,
        folders: &mut Vec<(Value, Vec<Record>)>,
        unread: &mut Vec<String>,
    ) {
        let entries: Vec<std::fs::DirEntry> = match std::fs::read_dir(dir) {
            Ok(read) => read.filter_map(Result::ok).collect(),
            Err(_) => {
                unread.push(format!("{folder_id}/"));
                Vec::new()
            }
        };
        // A symlinked design counts: someone keeping a shared design under version control and
        // linking it into a project folder still sees it in the tree.
        let mut tfs_files: Vec<String> = entries
            .iter()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file() || t.is_symlink()))
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.ends_with(DESIGN_EXT))
            .collect();
        tfs_files.sort();
        let records: Vec<Record> = tfs_files
            .iter()
            .filter_map(|f| self.load_design_file(folder_id, dir, f, unread))
            .collect();
        // The top level opens, the levels below it start closed.
        let header = json!({
            "id": folder_id, "name": folder_name, "expanded": !folder_id.contains('/'), "mtime": mtime_ms(dir),
        });
        folders.push((header, records));

        let mut sub_dirs: Vec<String> = entries
            .iter()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        sub_dirs.sort_by(|a, b| by_name(a, b));
        for sub in sub_dirs {
            self.collect_folders(&dir.join(&sub), &format!("{folder_id}/{sub}"), &sub, folders, unread);
        }
    }

    /// The whole tree as a flat list of folders, each with the designs it holds directly; a
    /// folder's place in the tree is carried by its id. `last_seen` maps a design id to where
    /// the UI last saw it ('Archive/AR.tfs'); of two files holding one id, the one there keeps it.
    pub fn load_folders(&self, last_seen: Option<&Map<String, Value>>) -> Value {
        let entries = match std::fs::read_dir(&self.dir) {
            Ok(read) => read.filter_map(Result::ok).collect::<Vec<_>>(),
            Err(error) => return failure(error.to_string()),
        };
        let mut folder_dirs: Vec<String> = entries
            .iter()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        folder_dirs.sort_by(|a, b| by_name(a, b));
        if folder_dirs.is_empty() {
            if let Err(error) = std::fs::create_dir_all(self.dir.join("My Designs")) {
                return failure(error.to_string());
            }
            folder_dirs.push("My Designs".to_owned());
        }
        let mut collected: Vec<(Value, Vec<Record>)> = Vec::new();
        let mut unread: Vec<String> = Vec::new();
        for folder in &folder_dirs {
            self.collect_folders(&self.dir.join(folder), folder, folder, &mut collected, &mut unread);
        }
        // Settle ids across the whole tree, in tree order, then give the records back.
        let sizes: Vec<usize> = collected.iter().map(|(_, r)| r.len()).collect();
        let mut headers = Vec::new();
        let mut flat: Vec<Record> = Vec::new();
        for (header, records) in collected {
            headers.push(header);
            flat.extend(records);
        }
        self.aliases.settle_rows(&mut flat, last_seen);
        let mut flat = flat.into_iter();
        let folders: Vec<Value> = headers
            .into_iter()
            .zip(sizes)
            .map(|(mut header, size)| {
                let items: Vec<Value> = flat
                    .by_ref()
                    .take(size)
                    .map(|r| {
                        json!({ "id": r.design.get("id"), "name": r.design.get("name"), "design": r.design, "mtime": r.mtime })
                    })
                    .collect();
                header["items"] = Value::Array(items);
                header
            })
            .collect();
        json!({
            "success": true, "folders": folders,
            "unreadable": unread.len(), "unreadFiles": unread, "fallback": self.fallback,
        })
    }

    /// Why a save must not write `path`, as the answer to send, or `None` when it may. A file
    /// holding another design, or one that cannot be read, is never written over. A file
    /// another program wrote since `expected_mtime` is refused with 'changed-on-disk' and the
    /// time it has now, for the UI to ask whether to overwrite.
    fn save_refusal(&self, path: &Path, design: &Value, expected_mtime: Option<f64>) -> Option<Value> {
        let file_name = path.file_name()?.to_string_lossy().into_owned();
        if !path.exists() {
            return is_windows_device_name(&file_name).then(|| json!({ "error": "name-not-allowed" }));
        }
        let occupant = self.file_design_id(path);
        if occupant.is_none() || occupant.as_deref() != design_id(design) {
            let error = if occupant.is_none() {
                format!("\"{file_name}\" could not be read as a design, so it is not written over.")
            } else {
                format!("Another design is already saved as \"{file_name}\".")
            };
            return Some(json!({ "error": error }));
        }
        let expected = expected_mtime?;
        let mtime = mtime_ms(path)?;
        (mtime != expected).then(|| json!({ "error": "changed-on-disk", "mtime": mtime }))
    }

    /// Saves a design as `<name>.tfs` in `folder_id`, making the folder again when it was
    /// renamed or deleted outside the app. Answers with the file's new modification time.
    pub fn save_design(&self, folder_id: &str, design: &Value, expected_mtime: Option<f64>) -> Value {
        let name = design.get("name").and_then(Value::as_str).unwrap_or_default();
        let result = (|| {
            let path = self.design_path(folder_id, name)?;
            if let Some(mut refusal) = self.save_refusal(&path, design, expected_mtime) {
                refusal["success"] = Value::Bool(false);
                return Ok(refusal);
            }
            let folder = self.folder_path(folder_id)?;
            std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
            write_file_atomic(&path, serialize_design(design).as_bytes()).map_err(|e| e.to_string())?;
            Ok(json!({ "success": true, "mtime": mtime_ms(&path) }))
        })();
        result.unwrap_or_else(|e: String| failure(e))
    }

    /// The project folder a file sits directly in, named the way every folder-addressed call
    /// names it, or `None` when the file is outside the Projects tree or in its root.
    fn project_folder_id_for(&self, file: &Path) -> Option<String> {
        let root = std::fs::canonicalize(&self.dir).unwrap_or_else(|_| self.dir.clone());
        let relative = file.strip_prefix(&root).or_else(|_| file.strip_prefix(&self.dir)).ok()?;
        let mut segments: Vec<String> = relative.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        segments.pop();
        (!segments.is_empty()).then(|| segments.join("/"))
    }

    /// `path` with each segment below Projects spelled as its directory lists it: a path typed
    /// in another case reaches the same file on Windows, while the tree names folders and files
    /// by their spelling on disk.
    fn spelled_as_on_disk(&self, path: &Path) -> PathBuf {
        let Ok(relative) = path.strip_prefix(&self.dir) else { return path.to_path_buf() };
        let mut current = self.dir.clone();
        for segment in relative.components().map(|c| c.as_os_str().to_string_lossy().into_owned()) {
            let listed: Vec<String> = std::fs::read_dir(&current)
                .map(|r| r.filter_map(Result::ok).filter_map(|e| e.file_name().into_string().ok()).collect())
                .unwrap_or_default();
            let spelled = listed
                .iter()
                .find(|n| **n == segment)
                .or_else(|| listed.iter().find(|n| n.eq_ignore_ascii_case(&segment)))
                .cloned()
                .unwrap_or(segment);
            current = current.join(spelled);
        }
        current
    }

    /// A design opened by path from inside the tree, checked against the rows the UI shows:
    /// `rows` maps each design id to the place of its row's file. A file holding no id, or the
    /// id of a row whose file is another one, is a design of its own and gets an id.
    fn settle_opened_design(&self, record: &mut Record, rows: Option<&Map<String, Value>>) {
        let disk_id = design_id(&record.design);
        if let Some(id) = self.aliases.opened(record, rows, || { self.load_folders(rows); }) {
            record.design["id"] = id.into();
            return;
        }
        let Some(id) = disk_id else { return };
        let Some(row_at) = rows.and_then(|r| r.get(id)).and_then(Value::as_str) else { return };
        if same_location(row_at, &record.location) {
            return;
        }
        let row_file = row_at.split('/').fold(self.dir.clone(), |p, s| p.join(s));
        if !same_file(&row_file, &record.file) {
            record.design["id"] = self.aliases.assign_copy(&record.file, id).into();
        }
    }

    /// Reads a `.tfs` by path. A design already in the tree is shown rather than copied, and a
    /// design from anywhere else is imported by the UI under a fresh id.
    pub fn open_tfs_path(&self, file_path: &str, rows: Option<&Map<String, Value>>) -> Value {
        if file_path.is_empty() {
            return failure("No design file was named.");
        }
        let given = std::path::absolute(file_path).unwrap_or_else(|_| PathBuf::from(file_path));
        let full = self.spelled_as_on_disk(&given);
        let mut design = match read_design_file(&full) {
            Ok(design) => design,
            Err(error) => return failure(error),
        };
        let file_name = full.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let mut answer = json!({ "success": true, "fileName": file_name });
        let Some(folder_id) = self.project_folder_id_for(&full) else {
            answer["design"] = design;
            answer["folderId"] = Value::Null;
            return answer;
        };
        if !named_after_file(design.get("name").and_then(Value::as_str), &file_name) {
            design["name"] = Value::String(file_name);
        }
        let location = format!("{folder_id}/{}", full.file_name().unwrap_or_default().to_string_lossy());
        let mut record = Record { file: full.clone(), location, named: true, mtime: 0.0, design };
        self.settle_opened_design(&mut record, rows);
        answer["design"] = record.design;
        answer["folderId"] = Value::String(folder_id);
        answer["mtime"] = json!(mtime_ms(&full));
        answer
    }

    /// Deletes a design file: to the Recycle Bin, or for good where `permanent` says so. A file
    /// that now holds another design than `design_id` is left alone.
    pub fn delete_item(&self, folder_id: &str, item_name: &str, design_id: Option<&str>, permanent: bool) -> Value {
        let result = (|| {
            let path = self.design_path(folder_id, item_name)?;
            if !path.exists() {
                return Ok(success());
            }
            if self.holds_other_design(&path, design_id) {
                return Ok(failure(NOT_THIS_DESIGN));
            }
            Ok(match delete_file(&path, permanent) {
                Some(refusal) => failure(refusal),
                None => success(),
            })
        })();
        result.unwrap_or_else(|e: String| failure(e))
    }

    /// Renames a design file and writes the new name into it. Answers with the file's new
    /// modification time; a file changed on disk since `expected_mtime` is renamed all the
    /// same, but the answer keeps `expected_mtime`, so the next save still asks.
    pub fn rename_item(
        &self,
        folder_id: &str,
        old_name: &str,
        new_name: &str,
        expected_id: Option<&str>,
        expected_mtime: Option<f64>,
    ) -> Value {
        let result = (|| {
            let old_path = self.design_path(folder_id, old_name)?;
            let new_path = self.design_path(folder_id, new_name)?;
            if let Some(refusal) = self.rename_item_refusal(&old_path, &new_path, expected_id) {
                return Ok(failure(refusal));
            }
            let changed_on_disk = expected_mtime.is_some_and(|e| mtime_ms(&old_path) != Some(e));
            let contents = self.renamed_contents(&old_path, new_name)?;
            if old_path != new_path {
                std::fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
            }
            if let Some(contents) = contents && let Err(error) = write_file_atomic(&new_path, &contents) {
                if old_path != new_path {
                    let _ = std::fs::rename(&new_path, &old_path);
                }
                return Err(error.to_string());
            }
            let mtime = if changed_on_disk { expected_mtime } else { mtime_ms(&new_path) };
            Ok(json!({ "success": true, "mtime": mtime }))
        })();
        result.unwrap_or_else(|e: String| failure(e))
    }

    fn rename_item_refusal(&self, old_path: &Path, new_path: &Path, expected_id: Option<&str>) -> Option<String> {
        if !old_path.exists() {
            return Some("File not found".to_owned());
        }
        if self.holds_other_design(old_path, expected_id) {
            return Some(NOT_THIS_DESIGN.to_owned());
        }
        if old_path == new_path {
            return None;
        }
        if is_windows_device_name(&new_path.file_name()?.to_string_lossy()) {
            return Some("name-not-allowed".to_owned());
        }
        taken_by_another(old_path, new_path).then(|| "A file with that name already exists".to_owned())
    }

    fn renamed_contents(&self, path: &Path, new_name: &str) -> Result<Option<Vec<u8>>, String> {
        let mut design = parse_design_bytes(&std::fs::read(path).map_err(|e| e.to_string())?)?;
        // A row with an in-memory ID takes its name from the filename. Renaming it preserves
        // the original encoding and all of the bytes until the user saves.
        if self.aliases.previous(path, design_id(&design)).is_some() {
            return Ok(None);
        }
        design["name"] = Value::String(new_name.to_owned());
        // A rename does not re-embed materials, so keep the file's existing format version.
        let mut written = Map::new();
        written.insert("tfs_version".to_owned(), Value::String("1.0".to_owned()));
        if let Some(map) = design.as_object() {
            written.extend(map.clone());
        }
        serde_json::to_vec_pretty(&Value::Object(written)).map(Some).map_err(|e| e.to_string())
    }

    /// Moves a design file to another project folder. The design keeps its id and its name; a
    /// target that already holds that file name is refused rather than written over.
    pub fn move_item(&self, from_folder: &str, to_folder: &str, item_name: &str, design_id: Option<&str>) -> Value {
        let result = (|| {
            let file_name = format!("{}{DESIGN_EXT}", safe_name(item_name));
            let old_path = self.design_path(from_folder, item_name)?;
            let target_dir = self.folder_path(to_folder)?;
            let new_path = safe_file_path(&target_dir, std::slice::from_ref(&file_name))?;
            if old_path != new_path {
                if !old_path.exists() {
                    return Ok(failure("File not found"));
                }
                if self.holds_other_design(&old_path, design_id) {
                    return Ok(failure(NOT_THIS_DESIGN));
                }
                if new_path.exists() {
                    return Ok(failure("A design with that name already exists in the target folder"));
                }
                std::fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
                std::fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
            }
            Ok(success())
        })();
        result.unwrap_or_else(|e: String| failure(e))
    }

    /// Makes a project folder. A name Windows cannot open is refused with 'name-not-allowed'.
    pub fn create_folder(&self, folder_id: &str) -> Value {
        let path = match self.folder_path(folder_id) {
            Ok(path) => path,
            Err(error) => return failure(error),
        };
        let leaf = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if windows_refuses_folder_name(&leaf) {
            return failure("name-not-allowed");
        }
        if path.exists() {
            return failure("Folder already exists");
        }
        match std::fs::create_dir_all(&path) {
            Ok(()) => json!({ "success": true, "mtime": mtime_ms(&path) }),
            Err(error) => failure(folder_write_error(&error, &path)),
        }
    }

    /// Renames a project folder, and moves one: a move is a rename whose target sits under
    /// another parent, so the two share one set of guards.
    pub fn rename_folder(&self, old_id: &str, new_id: &str) -> Value {
        let (old_path, new_path) = match (self.folder_path(old_id), self.folder_path(new_id)) {
            (Ok(a), Ok(b)) => (a, b),
            (Err(e), _) | (_, Err(e)) => return failure(e),
        };
        if let Some(refusal) = rename_folder_refusal(&old_path, &new_path) {
            return failure(refusal);
        }
        match std::fs::rename(&old_path, &new_path) {
            Ok(()) => success(),
            Err(error) => {
                let failed = folder_write_error(&error, &new_path);
                if failed != "path-too-long" && error.kind() == std::io::ErrorKind::NotFound {
                    failure("Target folder does not exist")
                } else {
                    failure(failed)
                }
            }
        }
    }

    /// Deletes a folder and everything below it by moving it to the Recycle Bin. Where the bin
    /// refuses it nothing is deleted and the answer is the bin's code. Deleted for good, only
    /// the designs go and `filesLeft` counts the other files kept in place.
    pub fn delete_folder(&self, folder_id: &str, permanent: bool) -> Value {
        let result = (|| {
            let path = self.folder_path(folder_id)?;
            if !path.exists() {
                return Ok(failure("Folder does not exist"));
            }
            if permanent {
                let left = delete_designs_below(&path).map_err(|e| e.to_string())?;
                return Ok(json!({ "success": true, "filesLeft": left }));
            }
            Ok(match trash::delete(&path) {
                Ok(()) => success(),
                Err(_) => failure(NO_BIN),
            })
        })();
        result.unwrap_or_else(|e: String| failure(e))
    }

    /// The path of a design file or, with no name, of a project folder, for the file manager.
    pub fn path_to_show(&self, folder_id: &str, item_name: Option<&str>) -> Result<PathBuf, String> {
        match item_name {
            None => self.folder_path(folder_id),
            Some(name) => self.design_path(folder_id, name),
        }
    }
}

/// Deletes one file: to the Recycle Bin, or for good. Answers the bin's code, the file left in
/// place, when the bin refuses it.
fn delete_file(path: &Path, permanent: bool) -> Option<String> {
    if permanent {
        return std::fs::remove_file(path).err().map(|e| e.to_string());
    }
    trash::delete(path).err().map(|_| NO_BIN.to_owned())
}

/// Whether `new_path` is a file or folder other than `old_path`. A spelling that differs only in
/// case reaches the same entry on a case-insensitive file system, whose directory then lists
/// only the old spelling.
fn taken_by_another(old_path: &Path, new_path: &Path) -> bool {
    if !new_path.exists() {
        return false;
    }
    if old_path.to_string_lossy().to_lowercase() != new_path.to_string_lossy().to_lowercase() {
        return true;
    }
    let new_name = new_path.file_name();
    new_path
        .parent()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .is_some_and(|read| read.filter_map(Result::ok).any(|e| Some(e.file_name().as_os_str()) == new_name))
}

/// Why a folder rename cannot go ahead, or `None` when it can. A folder cannot be moved into
/// itself or into anything below it.
fn rename_folder_refusal(old_path: &Path, new_path: &Path) -> Option<String> {
    if !old_path.exists() {
        return Some("Folder does not exist".to_owned());
    }
    if new_path != old_path && new_path.starts_with(old_path) {
        return Some("Target folder is inside the folder being moved".to_owned());
    }
    let leaf = new_path.file_name()?.to_string_lossy().into_owned();
    let old_leaf = old_path.file_name().map(|n| n.to_string_lossy().into_owned());
    if Some(&leaf) != old_leaf.as_ref() && windows_refuses_folder_name(&leaf) {
        return Some("name-not-allowed".to_owned());
    }
    taken_by_another(old_path, new_path).then(|| "Target folder name already exists".to_owned())
}

/// Windows refuses to create a directory whose path reaches MAX_PATH - 12 characters unless
/// long paths are enabled, and the error it raises names neither the cap nor the nesting, so a
/// failure at that length is reported under its own code for the UI to word.
const WINDOWS_DIRECTORY_PATH_LIMIT: usize = 248;

fn folder_write_error(error: &std::io::Error, path: &Path) -> String {
    use std::io::ErrorKind::{InvalidInput, NotFound};
    let long = cfg!(windows)
        && path.to_string_lossy().chars().count() >= WINDOWS_DIRECTORY_PATH_LIMIT
        && (matches!(error.kind(), NotFound | InvalidInput) || error.raw_os_error() == Some(206));
    if long { "path-too-long".to_owned() } else { error.to_string() }
}

fn is_design_file(path: &Path) -> bool {
    path.to_string_lossy().ends_with(DESIGN_EXT)
        && std::fs::read(path)
            .ok()
            .and_then(|bytes| parse_design_bytes(&bytes).ok())
            .is_some_and(|mut design| validate_design(&mut design).is_none())
}

/// Deletes the designs below a folder and every folder left empty, and answers with the number
/// of other files kept: a measured spectrum, notes, or a `.tfs` the app could not read are not
/// the user's designs to lose.
fn delete_designs_below(dir: &Path) -> std::io::Result<usize> {
    let mut left = 0;
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            left += delete_designs_below(&path)?;
        } else if is_design_file(&path) {
            std::fs::remove_file(&path)?;
        } else {
            left += 1;
        }
    }
    if left == 0 {
        std::fs::remove_dir(dir)?;
    }
    Ok(left)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-projects-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn design(name: &str, id: &str) -> Value {
        json!({ "id": id, "name": name, "substrate": { "material": "builtin:BK7" }, "frontLayers": [], "backLayers": [] })
    }

    fn tree(name: &str) -> (Projects, PathBuf) {
        let root = scratch(name);
        (Projects { dir: root.join("Projects"), aliases: ProjectAliases::default(), fallback: false }, root)
    }

    #[test]
    fn an_empty_projects_folder_gets_my_designs() {
        let (projects, root) = tree("empty");
        std::fs::create_dir_all(&projects.dir).unwrap();
        let answer = projects.load_folders(None);
        assert_eq!(answer["folders"][0]["id"], "My Designs");
        assert!(answer["folders"][0]["mtime"].is_number());
        assert!(projects.dir.join("My Designs").is_dir());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn new_and_reloaded_folders_report_the_directory_time() {
        let (projects, root) = tree("folder-time");
        let created = projects.create_folder("Archive/test");
        let stamp = mtime_ms(&projects.dir.join("Archive/test")).unwrap();
        assert_eq!(created["mtime"], stamp);
        let tree = projects.load_folders(None);
        assert_eq!(tree["folders"][1]["id"], "Archive/test");
        assert_eq!(tree["folders"][1]["mtime"], stamp);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_saved_design_is_in_the_tree_and_a_refused_save_writes_nothing() {
        let (projects, root) = tree("save");
        std::fs::create_dir_all(&projects.dir).unwrap();
        let saved = projects.save_design("Archive/2026", &design("AR", "d1"), None);
        assert_eq!(saved["success"], true, "{saved}");
        let other = projects.save_design("Archive/2026", &design("AR", "d2"), None);
        assert_eq!(other["success"], false);
        assert!(other["error"].as_str().unwrap().contains("Another design"));
        let tree = projects.load_folders(None);
        let folders = tree["folders"].as_array().unwrap();
        assert_eq!(folders.iter().map(|f| f["id"].as_str().unwrap()).collect::<Vec<_>>(), ["Archive", "Archive/2026"]);
        assert_eq!(folders[1]["items"][0]["name"], "AR");
        assert_eq!(folders[0]["expanded"], true);
        assert_eq!(folders[1]["expanded"], false);
        let mtime = saved["mtime"].as_f64();
        let again = projects.save_design("Archive/2026", &design("AR", "d1"), mtime);
        assert_eq!(again["success"], true);
        let stale = projects.save_design("Archive/2026", &design("AR", "d1"), Some(1.0));
        assert_eq!(stale["error"], "changed-on-disk");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_copy_of_a_design_gets_an_id_of_its_own() {
        let (projects, root) = tree("copy");
        std::fs::create_dir_all(&projects.dir).unwrap();
        projects.save_design("A", &design("AR", "d1"), None);
        let copy = projects.dir.join("A/AR (2).tfs");
        std::fs::copy(projects.dir.join("A/AR.tfs"), &copy).unwrap();
        let before = std::fs::read(&copy).unwrap();
        let before_mtime = mtime_ms(&copy);
        let tree = projects.load_folders(None);
        let items = tree["folders"][0]["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        assert_ne!(items[0]["id"], items[1]["id"]);
        // The one named after its design keeps the id, and the copy is named after its file.
        let original = items.iter().find(|i| i["name"] == "AR").unwrap();
        assert_eq!(original["id"], "d1");
        let copy_row = items.iter().find(|i| i["name"] == "AR (2)").unwrap();
        assert_eq!(std::fs::read(&copy).unwrap(), before);
        assert_eq!(mtime_ms(&copy), before_mtime);
        let again = projects.load_folders(None);
        assert_eq!(again["folders"][0]["items"], tree["folders"][0]["items"]);
        assert_eq!(projects.delete_item("A", "AR (2)", Some("d1"), true)["error"], NOT_THIS_DESIGN);
        assert_eq!(projects.save_design("A", &design("AR (2)", "d1"), None)["success"], false);
        assert_eq!(projects.save_design("A", &copy_row["design"], Some(1.0))["error"], "changed-on-disk");
        assert_eq!(std::fs::read(&copy).unwrap(), before);
        let id = copy_row["id"].as_str().unwrap();
        let last_seen = json!({(id): "A/AR (2).tfs", "d1": "A/AR.tfs"});
        let fresh = Projects { aliases: ProjectAliases::default(), dir: projects.dir.clone(), fallback: false };
        std::fs::remove_file(projects.dir.join("A/AR.tfs")).unwrap();
        assert_eq!(fresh.load_folders(last_seen.as_object())["folders"][0]["items"][0]["id"], id);
        assert_eq!(fresh.open_tfs_path(copy.to_str().unwrap(), last_seen.as_object())["design"]["id"], id);
        assert_eq!(fresh.save_design("A", &copy_row["design"], before_mtime)["success"], true);
        assert_eq!(read_design_file(&copy).unwrap()["id"], id);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_legacy_utf16_design_only_gets_written_on_save() {
        let (projects, root) = tree("utf16");
        let source = include_bytes!("../../../../crates/tf-design/tests/data/designs/foreign-utf16-no-id.tfs");
        let file = projects.dir.join("Corpus/Two-layer V-coat.tfs");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, source).unwrap();
        let before = mtime_ms(&file);
        let row = &projects.load_folders(None)["folders"][0]["items"][0];
        let id = row["id"].as_str().unwrap();
        assert_eq!(projects.open_tfs_path(file.to_str().unwrap(), None)["design"]["id"], id);
        assert_eq!(std::fs::read(&file).unwrap(), source);
        assert_eq!(mtime_ms(&file), before);
        let fresh = Projects { aliases: ProjectAliases::default(), dir: projects.dir.clone(), fallback: false };
        assert_eq!(fresh.load_folders(None)["folders"][0]["items"][0]["id"], id);
        assert_eq!(fresh.rename_item("Corpus", "Two-layer V-coat", "Renamed", Some(id), before)["success"], true);
        assert_eq!(fresh.move_item("Corpus", "Subfolder", "Renamed", Some(id))["success"], true);
        let moved = fresh.dir.join("Subfolder/Renamed.tfs");
        let mut edited = fresh.open_tfs_path(moved.to_str().unwrap(), None)["design"].clone();
        assert_eq!(edited["name"], "Renamed");
        assert_eq!(edited["id"], id);
        assert_eq!(std::fs::read(&moved).unwrap(), source);
        edited["notes"] = json!("Edited");
        assert_eq!(fresh.save_design("Subfolder", &edited, Some(1.0))["error"], "changed-on-disk");
        assert_eq!(std::fs::read(&moved).unwrap(), source);
        assert_eq!(fresh.save_design("Subfolder", &edited, before)["success"], true);
        let saved = read_design_file(&moved).unwrap();
        assert_eq!(saved["id"], id);
        assert_eq!(saved["notes"], "Edited");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_export_of_a_design_without_a_stored_id_is_a_separate_row() {
        let (projects, root) = tree("export");
        let original = projects.dir.join("A/Legacy.tfs");
        std::fs::create_dir_all(original.parent().unwrap()).unwrap();
        let mut raw = design("Legacy", "");
        raw.as_object_mut().unwrap().shift_remove("id");
        let bytes = serde_json::to_vec(&raw).unwrap();
        std::fs::write(&original, &bytes).unwrap();
        let initial = projects.load_folders(None)["folders"][0]["items"][0]["design"].clone();
        let exported = projects.dir.join("A/Export.tfs");
        std::fs::write(&exported, serialize_design(&initial)).unwrap();

        let tree = projects.load_folders(None);
        let rows = tree["folders"][0]["items"].as_array().unwrap();
        let copy = rows.iter().find(|r| r["name"] == "Export").unwrap();
        assert_ne!(copy["id"], initial["id"]);
        assert_eq!(rows.iter().find(|r| r["name"] == "Legacy").unwrap()["id"], initial["id"]);
        assert_eq!(projects.delete_item("A", "Export", initial["id"].as_str(), true)["error"], NOT_THIS_DESIGN);
        assert_eq!(std::fs::read(&original).unwrap(), bytes);
        assert_eq!(read_design_file(&exported).unwrap()["id"], initial["id"]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn restoring_the_same_bytes_preserves_the_row_but_an_unrelated_replacement_does_not() {
        let (projects, root) = tree("restore-alias");
        let source = include_bytes!("../../../../crates/tf-design/tests/data/designs/foreign-utf16-no-id.tfs");
        let file = projects.dir.join("Archive/AR.tfs");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, source).unwrap();
        let before = projects.load_folders(None)["folders"][0]["items"][0]["id"].as_str().unwrap().to_owned();
        let rows = json!({(before.clone()): "Archive/AR.tfs"});

        let restored = Projects { aliases: ProjectAliases::default(), dir: root.join("restored"), fallback: false };
        let target = restored.dir.join("Archive/AR.tfs");
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(&file, &target).unwrap();
        assert_eq!(restored.open_tfs_path(target.to_str().unwrap(), rows.as_object())["design"]["id"], before);
        assert_eq!(restored.load_folders(rows.as_object())["folders"][0]["items"][0]["id"], before);
        let unchanged = restored.open_tfs_path(target.to_str().unwrap(), None)["design"].clone();
        assert_eq!(unchanged["id"], before);
        assert_eq!(std::fs::read(&target).unwrap(), source);
        let moved = restored.dir.join("Archive/Moved.tfs");
        std::fs::rename(&target, &moved).unwrap();
        std::fs::copy(&moved, &target).unwrap();
        let current = restored.load_folders(rows.as_object());
        let current_rows = current["folders"][0]["items"].as_array().unwrap();
        assert_eq!(current_rows.iter().find(|r| r["name"] == "Moved").unwrap()["id"], before);
        assert_ne!(current_rows.iter().find(|r| r["name"] == "AR").unwrap()["id"], before);
        std::fs::rename(&target, root.join("previous.tfs")).unwrap();
        let mut replacement = design("AR", "");
        replacement["notes"] = json!("another design");
        let bytes = serde_json::to_vec(&replacement).unwrap();
        std::fs::write(&target, &bytes).unwrap();
        let loaded = restored.load_folders(rows.as_object());
        assert_ne!(loaded["folders"][0]["items"][0]["id"], before);
        assert_eq!(restored.save_design("Archive", &unchanged, None)["success"], false);
        assert_eq!(std::fs::read(&target).unwrap(), bytes);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_copy_at_the_previous_location_cannot_take_a_moved_designs_row() {
        let (projects, root) = tree("move-and-copy");
        let file = projects.dir.join("Archive/AR.tfs");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let bytes = include_bytes!("../../../../crates/tf-design/tests/data/designs/foreign-utf16-no-id.tfs");
        std::fs::write(&file, bytes).unwrap();
        let id = projects.load_folders(None)["folders"][0]["items"][0]["id"].as_str().unwrap().to_owned();
        let seen = json!({(id.clone()): "Archive/AR.tfs"});
        let moved = projects.dir.join("Archive/Moved.tfs");
        std::fs::rename(&file, &moved).unwrap();
        std::fs::copy(&moved, &file).unwrap();
        let reopened = Projects { dir: projects.dir.clone(), aliases: ProjectAliases::default(), fallback: false };
        // Startup may open a path before the Explorer has finished loading its tree.
        assert_ne!(reopened.open_tfs_path(file.to_str().unwrap(), seen.as_object())["design"]["id"], id);
        let tree = reopened.load_folders(seen.as_object());
        let rows = tree["folders"][0]["items"].as_array().unwrap();
        let original = rows.iter().find(|row| row["name"] == "Moved").unwrap();
        let duplicate = rows.iter().find(|row| row["name"] == "AR").unwrap();
        assert_eq!(original["id"], id);
        assert_ne!(duplicate["id"], id);
        assert_eq!(reopened.save_design("Archive", &design("AR", &id), None)["success"], false);
        assert_eq!(std::fs::read(&file).unwrap(), bytes);
        assert_eq!(std::fs::read(&moved).unwrap(), bytes);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rename_move_and_delete_keep_to_the_design_they_were_asked_about() {
        let (projects, root) = tree("ops");
        std::fs::create_dir_all(&projects.dir).unwrap();
        projects.save_design("A", &design("AR", "d1"), None);
        assert_eq!(projects.create_folder("B")["success"], true);
        assert_eq!(projects.create_folder("B")["error"], "Folder already exists");
        assert_eq!(projects.create_folder("CON")["error"], "name-not-allowed");
        let renamed = projects.rename_item("A", "AR", "AR2", Some("d1"), None);
        assert_eq!(renamed["success"], true, "{renamed}");
        let text = std::fs::read_to_string(projects.dir.join("A/AR2.tfs")).unwrap();
        assert!(text.contains("\"name\": \"AR2\""));
        assert_eq!(projects.rename_item("A", "AR2", "AR2", Some("not-this"), None)["error"], NOT_THIS_DESIGN);
        let moved = projects.move_item("A", "B", "AR2", Some("d1"));
        assert_eq!(moved["success"], true, "{moved}");
        assert!(projects.dir.join("B/AR2.tfs").is_file());
        assert_eq!(projects.move_item("A", "B", "AR2", Some("d1"))["error"], "File not found");
        let gone = projects.delete_item("B", "AR2", Some("other"), true);
        assert_eq!(gone["error"], NOT_THIS_DESIGN);
        assert_eq!(projects.delete_item("B", "AR2", Some("d1"), true)["success"], true);
        assert!(!projects.dir.join("B/AR2.tfs").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn folders_rename_but_never_into_themselves() {
        let (projects, root) = tree("folders");
        std::fs::create_dir_all(projects.dir.join("A/B")).unwrap();
        assert_eq!(projects.rename_folder("A", "A/B/A")["error"], "Target folder is inside the folder being moved");
        assert_eq!(projects.rename_folder("A", "C")["success"], true);
        assert!(projects.dir.join("C/B").is_dir());
        assert_eq!(projects.rename_folder("Nope", "D")["error"], "Folder does not exist");
        assert!(projects.rename_folder("C", "../x")["error"].as_str().unwrap().contains("Invalid"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_permanent_folder_delete_keeps_files_that_are_not_designs() {
        let (projects, root) = tree("delete");
        std::fs::create_dir_all(&projects.dir).unwrap();
        projects.save_design("A", &design("AR", "d1"), None);
        std::fs::write(projects.dir.join("A/notes.txt"), "keep").unwrap();
        let answer = projects.delete_folder("A", true);
        assert_eq!(answer["filesLeft"], 1);
        assert!(projects.dir.join("A/notes.txt").is_file());
        assert!(!projects.dir.join("A/AR.tfs").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_design_opened_by_path_is_shown_where_it_is() {
        let (projects, root) = tree("open");
        std::fs::create_dir_all(&projects.dir).unwrap();
        projects.save_design("A", &design("AR", "d1"), None);
        let inside = projects.open_tfs_path(projects.dir.join("A/AR.tfs").to_str().unwrap(), None);
        assert_eq!(inside["folderId"], "A");
        assert_eq!(inside["design"]["id"], "d1");
        let outside_file = root.join("loose.tfs");
        std::fs::write(&outside_file, serialize_design(&design("Loose", "d9"))).unwrap();
        let outside = projects.open_tfs_path(outside_file.to_str().unwrap(), None);
        assert_eq!(outside["folderId"], Value::Null);
        assert_eq!(outside["fileName"], "loose");
        assert_eq!(projects.open_tfs_path("", None)["success"], false);
        std::fs::remove_dir_all(root).unwrap();
    }
}
