use std::io::{Cursor, Read};
use zip::ZipArchive;

fn distribution_root(archive: &ZipArchive<Cursor<&[u8]>>) -> String {
    let mut root = None;
    for name in archive.file_names() {
        let name = name.expect("decode a Windows Node ZIP entry name");
        let (dir, _) = name
            .split_once('/')
            .expect("expected a Windows Node ZIP folder");
        assert!(
            !dir.is_empty()
                && !name.contains(['\\', ':', '\0'])
                && !name.split('/').any(|part| matches!(part, "." | "..")),
            "unsafe Windows Node ZIP entry {name:?}"
        );
        let expected = root.get_or_insert_with(|| dir.to_owned());
        assert_eq!(expected.as_str(), dir, "multiple Windows Node ZIP roots");
    }
    root.expect("empty Windows Node ZIP")
}

/// The staging hook verifies the distribution's SHA-256. Windows stages the
/// original ZIP, while Unix stages these same two files separately.
pub fn windows_files(bytes: &[u8]) -> Vec<(String, Vec<u8>)> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("read the Windows Node ZIP");
    let root = distribution_root(&archive);
    let mut files = Vec::new();
    for (name, entry) in [("node.exe", "node"), ("LICENSE", "LICENSE")] {
        let path = format!("{root}/{name}");
        let mut file = archive
            .by_name(&path)
            .unwrap_or_else(|error| panic!("cannot read {path} in the Windows Node ZIP: {error}"));
        assert!(
            file.is_file() && file.size() > 0,
            "invalid Windows Node file {path}"
        );
        let mut contents = Vec::with_capacity(file.size() as usize);
        file.read_to_end(&mut contents).expect("extract Node entry");
        files.push((entry.to_owned(), contents));
    }
    files
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    #[test]
    fn keeps_only_the_runtime_and_its_own_license() {
        let mut input = ZipWriter::new(Cursor::new(Vec::new()));
        for name in ["node_modules/npm/LICENSE", "LICENSE", "node.exe", "npm.cmd"] {
            input
                .start_file(
                    format!("node-v1-win-x64/{name}"),
                    SimpleFileOptions::default(),
                )
                .unwrap();
            input.write_all(name.as_bytes()).unwrap();
        }
        let files = windows_files(&input.finish().unwrap().into_inner());
        assert_eq!(files.len(), 2);
        for ((key, bytes), (expected, original)) in files
            .iter()
            .zip([("node", "node.exe"), ("LICENSE", "LICENSE")])
        {
            assert_eq!(key, expected);
            assert_eq!(bytes, original.as_bytes());
        }
    }
}
