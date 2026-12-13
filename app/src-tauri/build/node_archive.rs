use std::io::Cursor;
use zip::{ZipArchive, ZipWriter};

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

/// The staging hook verifies the original distribution's SHA-256. Embed only
/// the two entries the script host extracts, preserving their compressed data.
pub fn trim(bytes: &[u8]) -> Vec<u8> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).expect("read the Windows Node ZIP");
    let root = distribution_root(&archive);
    let mut output = ZipWriter::new(Cursor::new(Vec::new()));
    for name in ["node.exe", "LICENSE"] {
        let path = format!("{root}/{name}");
        let file = archive
            .by_name(&path)
            .unwrap_or_else(|error| panic!("cannot read {path} in the Windows Node ZIP: {error}"));
        assert!(
            file.is_file() && file.size() > 0,
            "invalid Windows Node file {path}"
        );
        output
            .raw_copy_file(file)
            .expect("copy the Windows Node ZIP entry");
    }
    output
        .finish()
        .expect("finish the Windows Node ZIP")
        .into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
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
        let bytes = trim(&input.finish().unwrap().into_inner());
        let mut output = ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert_eq!(output.len(), 2);
        for name in ["node.exe", "LICENSE"] {
            let mut file = output.by_name(&format!("node-v1-win-x64/{name}")).unwrap();
            let mut text = String::new();
            file.read_to_string(&mut text).unwrap();
            assert_eq!(text, name);
        }
    }
}
