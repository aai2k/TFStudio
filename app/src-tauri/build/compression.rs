use std::io::{self, Cursor};

/// Keep development builds quick. Cargo runs the build script on the host,
/// so use the target profile to choose the compression level.
fn encoder(dictionary: &[u8]) -> zstd::bulk::Compressor<'static> {
    let level = if std::env::var("PROFILE").as_deref() == Ok("release") {
        19
    } else {
        3
    };
    let mut encoder =
        zstd::bulk::Compressor::with_dictionary(level, dictionary).expect("create Zstd encoder");
    encoder
        .include_checksum(true)
        .expect("enable Zstd checksum");
    encoder
}

pub fn compress(bytes: &[u8]) -> Vec<u8> {
    encoder(&[])
        .compress(bytes)
        .expect("compress embedded file")
}

/// The home page already contains the navigation, styles and common markup.
/// Use it as a dictionary so each page still opens independently.
pub fn compress_manual(files: &mut [(String, Vec<u8>)]) {
    let (_, home) = files
        .iter()
        .find(|(name, _)| name == "index.html")
        .expect("manual home page");
    let mut pages = encoder(home);
    let mut assets = encoder(&[]);
    for (name, bytes) in files {
        let compressor = if name.ends_with(".html") && name != "index.html" {
            &mut pages
        } else {
            &mut assets
        };
        *bytes = compressor.compress(bytes).expect("compress manual file");
    }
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
