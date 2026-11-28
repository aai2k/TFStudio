//! Project rows can identify an old or copied design without editing the file on discovery.

use super::{Record, design_id, same_location};
use ring::digest::{Context, SHA256};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

/// Copies assigned an independent row during this session. The explorer also remembers row
/// locations across restarts, including when the original file has since been removed.
#[derive(Default, Clone)]
pub struct ProjectAliases(Arc<Mutex<HashMap<String, String>>>);

type Rows<'a> = Option<&'a Map<String, Value>>;

/// The renderer remembers row IDs and relative paths. The two fields in an alias identify
/// its original file and its exact bytes when assigned. A restored backup can keep the
/// row, while a different design occupying the same path receives a fresh one.
#[derive(Default)]
struct SeenAliases<'a> {
    by_slot: HashMap<&'a str, &'a str>,
    by_location: HashMap<String, &'a str>,
    current_owners: HashMap<String, String>,
}

impl<'a> SeenAliases<'a> {
    fn new(rows: Rows<'a>) -> Self {
        let mut seen = Self::default();
        for (id, location) in rows.into_iter().flatten() {
            if let (Some((slot, _)), Some(at)) = (alias_parts(id), location.as_str()) {
                seen.by_slot.insert(slot, id);
                seen.by_location.insert(location_key(at), id);
            }
        }
        seen
    }

    fn find_current_owners(&mut self, records: &[Record], known: &HashMap<String, String>) {
        if self.by_slot.is_empty() {
            return;
        }
        for record in records {
            let slot = file_slot(&record.file, design_id(&record.design));
            if let Some(&id) = self.by_slot.get(slot.as_str()) {
                self.current_owners.insert(id.to_owned(), slot);
            } else if let Some(id) = known.get(&slot) {
                self.current_owners.entry(id.clone()).or_insert(slot);
            }
        }
    }

    fn available_for(&self, id: &str, slot: &str) -> bool {
        self.current_owners
            .get(id)
            .is_none_or(|owner| owner == slot)
    }

    fn restored(&self, location: Option<&str>, path: &Path, slot: &str) -> Option<&str> {
        let id = *self.by_location.get(&location_key(location?))?;
        if !self.available_for(id, slot) {
            return None;
        }
        let (_, fingerprint) = alias_parts(id)?;
        (file_fingerprint(path).as_deref() == Some(fingerprint)).then_some(id)
    }
}

fn location_key(location: &str) -> String {
    if cfg!(windows) {
        location.to_ascii_lowercase()
    } else {
        location.to_owned()
    }
}

fn alias_parts(id: &str) -> Option<(&str, &str)> {
    let (slot, fingerprint) = id.strip_prefix("design-file-")?.split_once('-')?;
    [slot, fingerprint]
        .into_iter()
        .all(|s| s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .then_some((slot, fingerprint))
}

impl ProjectAliases {
    /// Independent copies get separate row IDs in memory. Only saving writes a row ID to disk.
    pub(super) fn settle_rows(
        &self,
        records: &mut [Record],
        last_seen: Option<&Map<String, Value>>,
    ) {
        let mut groups: HashMap<String, Vec<usize>> = HashMap::new();
        let mut assigned = Vec::new();
        let mut history = SeenAliases::new(last_seen);
        history.find_current_owners(
            records,
            &self
                .0
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner),
        );
        for (i, record) in records.iter_mut().enumerate() {
            let disk_id = design_id(&record.design);
            if let Some(id) = self.resolve(&record.file, disk_id, Some(&record.location), &history)
            {
                assigned.push(id.clone());
                record.design["id"] = id.into();
            } else if let Some(id) = disk_id {
                groups.entry(id.to_owned()).or_default().push(i);
            }
        }
        for (id, holders) in groups.iter().filter(|(_, holders)| holders.len() > 1) {
            let seen_at = last_seen.and_then(|m| m.get(id)).and_then(Value::as_str);
            let original = original_of(holders, records, seen_at);
            let original_file = records[original].file.clone();
            for &i in holders {
                if i != original && !same_file(&records[i].file, &original_file) {
                    assigned.push(self.assign_row(&mut records[i], id));
                }
            }
        }
        self.settle_exported_ids(records, groups, assigned);
    }

    /// An exported working copy can contain a row ID while the original file still has none.
    /// Keep the ID on its original row and give the exported copy an independent one.
    fn settle_exported_ids(
        &self,
        records: &mut [Record],
        mut groups: HashMap<String, Vec<usize>>,
        mut assigned: Vec<String>,
    ) {
        while let Some(id) = assigned.pop() {
            for i in groups.remove(&id).unwrap_or_default() {
                if design_id(&records[i].design) == Some(&id) {
                    assigned.push(self.assign_row(&mut records[i], &id));
                }
            }
        }
    }

    fn assign_row(&self, record: &mut Record, disk_id: &str) -> String {
        let alias = self.assign_copy(&record.file, disk_id);
        record.design["id"] = alias.clone().into();
        alias
    }

    pub(super) fn previous(&self, path: &Path, disk_id: Option<&str>) -> Option<String> {
        self.resolve(path, disk_id, None, &SeenAliases::default())
    }

    pub(super) fn opened(
        &self,
        record: &Record,
        rows: Rows<'_>,
        check_tree: impl FnOnce(),
    ) -> Option<String> {
        let seen = SeenAliases::new(rows);
        let disk_id = design_id(&record.design);
        let at = Some(record.location.as_str());
        if seen
            .by_location
            .contains_key(&location_key(&record.location))
        {
            let slot = file_slot(&record.file, disk_id);
            let known = self
                .0
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .contains_key(&slot);
            if !known
                && !seen.by_slot.contains_key(slot.as_str())
                && seen.restored(at, &record.file, &slot).is_some()
            {
                // A matching backup and a copy at the old name look identical in isolation.
                // Discover the current owner before letting this file claim a remembered row.
                check_tree();
                return self.previous(&record.file, disk_id);
            }
        }
        self.resolve(&record.file, disk_id, at, &seen)
    }

    fn resolve(
        &self,
        path: &Path,
        disk_id: Option<&str>,
        location: Option<&str>,
        seen: &SeenAliases<'_>,
    ) -> Option<String> {
        let mut aliases = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if disk_id.is_some() && aliases.is_empty() && seen.by_slot.is_empty() {
            return None;
        }
        let slot = file_slot(path, disk_id);
        let cached = aliases
            .get(&slot)
            .filter(|id| seen.available_for(id, &slot));
        let previous = seen
            .by_slot
            .get(slot.as_str())
            .copied()
            .or_else(|| cached.map(String::as_str))
            .or_else(|| seen.restored(location, path, &slot));
        let id = previous
            .map(str::to_owned)
            .or_else(|| disk_id.is_none().then(|| file_alias(path, &slot)))?;
        if Some(id.as_str()) == disk_id {
            return None;
        }
        aliases.insert(slot, id.clone());
        Some(id)
    }

    pub(super) fn assign_copy(&self, path: &Path, disk_id: &str) -> String {
        let slot = file_slot(path, Some(disk_id));
        let id = file_alias(path, &slot);
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(slot, id.clone());
        id
    }
}

/// The original is the last known location of the saved ID, then the matching filename,
/// then the first file in project tree order.
fn original_of(holders: &[usize], records: &[Record], seen_at: Option<&str>) -> usize {
    seen_at
        .and_then(|at| {
            holders
                .iter()
                .copied()
                .find(|&i| same_location(&records[i].location, at))
        })
        .or_else(|| holders.iter().copied().find(|&i| records[i].named))
        .unwrap_or(holders[0])
}

/// A physical file keeps its identity when a project or design is renamed. The stored ID is
/// included so that a replacement design at the same path cannot inherit the previous row.
fn file_slot(path: &Path, disk_id: Option<&str>) -> String {
    let mut digest = Context::new(&SHA256);
    if let Some(key) = file_key(path) {
        digest.update(&key);
    } else {
        let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_owned());
        digest.update(canonical.as_os_str().as_encoded_bytes());
    }
    digest.update(&[0]);
    digest.update(disk_id.unwrap_or_default().as_bytes());
    hex::encode(&digest.finish().as_ref()[..16])
}

fn file_fingerprint(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    Some(hex::encode(
        &ring::digest::digest(&SHA256, &bytes).as_ref()[..16],
    ))
}

fn file_alias(path: &Path, slot: &str) -> String {
    format!(
        "design-file-{slot}-{}",
        file_fingerprint(path).unwrap_or_default()
    )
}

#[cfg(windows)]
fn file_key(path: &Path) -> Option<Vec<u8>> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        FILE_ID_INFO, FileIdInfo, GetFileInformationByHandleEx,
    };
    let file = std::fs::File::open(path).ok()?;
    let mut info = FILE_ID_INFO::default();
    // SAFETY: the handle stays open and the output points to the FILE_ID_INFO of the supplied size.
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(file.as_raw_handle()),
            FileIdInfo,
            (&raw mut info).cast(),
            size_of::<FILE_ID_INFO>() as u32,
        )
    }
    .ok()?;
    (info.FileId.Identifier != [0; 16]).then(|| {
        [
            info.VolumeSerialNumber.to_le_bytes().as_slice(),
            &info.FileId.Identifier,
        ]
        .concat()
    })
}

#[cfg(unix)]
fn file_key(path: &Path) -> Option<Vec<u8>> {
    use std::os::unix::fs::MetadataExt;
    let metadata = std::fs::metadata(path).ok()?;
    (metadata.ino() != 0)
        .then(|| [metadata.dev().to_le_bytes(), metadata.ino().to_le_bytes()].concat())
}

pub(super) fn same_file(a: &Path, b: &Path) -> bool {
    if let (Some(a), Some(b)) = (file_key(a), file_key(b)) {
        return a == b;
    }
    matches!((std::fs::canonicalize(a), std::fs::canonicalize(b)), (Ok(a), Ok(b)) if a == b)
}
