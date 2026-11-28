//! The bundled materials as one blob inside the exe: the files of the seed folder (`agf/`,
//! `library/`, `rii-db.zip` and its manifest) written one after another by the build script and
//! read back, without copying, when the app seeds the Materials folder.
//!
//! This file is also compiled into `build.rs`, which only packs, so it names nothing of the crate.
//!
//! A blob is `TFSEED1\n`, then for each file the length of its name (u32), the name with `/`
//! between folders, the length of its bytes (u64) and the bytes, all lengths little-endian.
#![allow(dead_code)]

const MAGIC: &[u8; 8] = b"TFSEED1\n";

/// The blob holding `files`, each a name and its bytes.
pub fn pack(files: &[(String, Vec<u8>)]) -> Vec<u8> {
    let size = files.iter().map(|(name, data)| 12 + name.len() + data.len()).sum::<usize>();
    let mut blob = Vec::with_capacity(MAGIC.len() + size);
    blob.extend_from_slice(MAGIC);
    for (name, data) in files {
        blob.extend_from_slice(&(name.len() as u32).to_le_bytes());
        blob.extend_from_slice(name.as_bytes());
        blob.extend_from_slice(&(data.len() as u64).to_le_bytes());
        blob.extend_from_slice(data);
    }
    blob
}

/// The files of a blob, read in place.
pub struct Archive<'a> {
    files: Vec<(&'a str, &'a [u8])>,
}

fn take<'a>(rest: &mut &'a [u8], count: usize) -> Option<&'a [u8]> {
    if rest.len() < count {
        return None;
    }
    let (head, tail) = rest.split_at(count);
    *rest = tail;
    Some(head)
}

impl<'a> Archive<'a> {
    /// The files in `blob`, or `None` when it is not a blob of this format or is cut short.
    pub fn parse(blob: &'a [u8]) -> Option<Self> {
        let mut rest = blob.strip_prefix(MAGIC.as_slice())?;
        let mut files = Vec::new();
        while !rest.is_empty() {
            let name_length = u32::from_le_bytes(take(&mut rest, 4)?.try_into().ok()?) as usize;
            let name = std::str::from_utf8(take(&mut rest, name_length)?).ok()?;
            let data_length = u64::from_le_bytes(take(&mut rest, 8)?.try_into().ok()?);
            let data = take(&mut rest, usize::try_from(data_length).ok()?)?;
            files.push((name, data));
        }
        Some(Self { files })
    }

    /// Whether the blob holds no file, which is the blob of a build that found no seed.
    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// The bytes of the file `name`.
    pub fn get(&self, name: &str) -> Option<&'a [u8]> {
        self.files.iter().find(|(n, _)| *n == name).map(|(_, data)| *data)
    }

    /// The names of the files directly in the folder `dir`, without the folder.
    pub fn names_in(&self, dir: &str) -> Vec<&'a str> {
        let prefix = format!("{dir}/");
        self.files
            .iter()
            .filter_map(|(name, _)| name.strip_prefix(prefix.as_str()))
            .filter(|rest| !rest.contains('/'))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files() -> Vec<(String, Vec<u8>)> {
        vec![
            ("agf/schott.AGF".to_owned(), b"CC Schott".to_vec()),
            ("library/coatings.catalog.json".to_owned(), b"{}".to_vec()),
            ("library/deep/x.json".to_owned(), vec![0, 255, 7]),
            ("rii-db.zip".to_owned(), vec![0; 1000]),
            ("empty.txt".to_owned(), Vec::new()),
        ]
    }

    #[test]
    fn what_is_packed_is_read_back_in_place() {
        let blob = pack(&files());
        let archive = Archive::parse(&blob).unwrap();
        assert!(!archive.is_empty());
        assert_eq!(archive.get("agf/schott.AGF"), Some(b"CC Schott".as_slice()));
        assert_eq!(archive.get("library/deep/x.json"), Some([0, 255, 7].as_slice()));
        assert_eq!(archive.get("rii-db.zip").map(<[u8]>::len), Some(1000));
        assert_eq!(archive.get("empty.txt"), Some([].as_slice()));
        assert_eq!(archive.get("missing"), None);
        assert_eq!(archive.names_in("agf"), ["schott.AGF"]);
        assert_eq!(archive.names_in("library"), ["coatings.catalog.json"], "a deeper file is not in the folder");
        assert!(archive.names_in("nothing").is_empty());
    }

    #[test]
    fn a_blob_without_files_is_empty_and_a_damaged_one_is_refused() {
        assert!(Archive::parse(&pack(&[])).unwrap().is_empty());
        assert!(Archive::parse(b"").is_none());
        assert!(Archive::parse(b"not an archive").is_none());
        let blob = pack(&files());
        for cut in [9, 12, 20, blob.len() - 1] {
            assert!(Archive::parse(&blob[..cut]).is_none(), "cut at {cut}");
        }
    }
}
