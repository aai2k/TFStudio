use std::io::{self, Cursor};

/// Keep development builds quick. Cargo runs the build script on the host,
/// so use the target profile to choose the compression level.
pub fn compress(bytes: &[u8]) -> Vec<u8> {
    let level = if std::env::var("PROFILE").as_deref() == Ok("release") {
        19
    } else {
        3
    };
    let mut encoder = zstd::bulk::Compressor::new(level).expect("create Zstd encoder");
    encoder
        .include_checksum(true)
        .expect("enable Zstd checksum");
    encoder.compress(bytes).expect("compress embedded file")
}

/// Store uncompressed ZIP entries so one Zstd frame can reuse repeated text
/// across pages. Keep the ZIP paths, lengths and CRCs for streaming extraction.
fn stored_mirror(bytes: &[u8]) -> io::Result<Vec<u8>> {
    let mut source = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut output = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for index in 0..source.len() {
        let mut entry = source.by_index(index)?;
        if !entry.is_dir() {
            output.start_file(entry.name()?, options)?;
            io::copy(&mut entry, &mut output)?;
        }
    }
    Ok(output.finish()?.into_inner())
}

/// Each missing catalog can be restored without inflating the entire seed.
pub fn compress_materials(files: &mut [(String, Vec<u8>)]) {
    for (name, bytes) in files {
        if name == "rii-db.zip" {
            *bytes = stored_mirror(bytes).expect("read the RefractiveIndex.info mirror");
        }
        *bytes = compress(bytes);
    }
}
