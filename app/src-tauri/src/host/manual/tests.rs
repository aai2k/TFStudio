use super::*;
use crate::host::{compression, seed_archive};

fn fixture() -> Archive {
    let mut files = [
        ("index.html", "home"),
        ("zh/index.html", "中文"),
        ("analysis/wavelength-angle-map/index.html", "map"),
        ("pagefind/pagefind.js", "export {}"),
    ]
    .map(|(name, body)| (name.to_owned(), body.as_bytes().to_vec()));
    compression::compress_manual(&mut files);
    Archive::open(seed_archive::pack(&files).leak()).unwrap()
}

#[test]
fn compressed_pages_reuse_the_home_page_and_leave_binary_assets_independent() {
    let home = "<nav>Wavelength, phase and dispersion</nav>"
        .repeat(100)
        .into_bytes();
    let mut files = vec![
        ("index.html".to_owned(), home.clone()),
        (
            "zh/index.html".to_owned(),
            [home.as_slice(), "说明".as_bytes()].concat(),
        ),
        ("diagrams/example.webp".to_owned(), vec![0, 255, 7, 0]),
    ];
    let original = files.clone();
    compression::compress_manual(&mut files);
    assert!(zstd::decode_all(files[1].1.as_slice()).is_err());
    let manual = Archive::open(seed_archive::pack(&files).leak()).unwrap();
    for (name, body) in original {
        let frame = manual.files.get(&name).unwrap();
        let size = zstd::zstd_safe::get_frame_content_size(frame)
            .unwrap()
            .unwrap();
        assert_eq!(size, body.len() as u64);
        assert_eq!(manual.decode(&name, frame, body.len()).unwrap(), body);
    }
    assert!(Archive::open(seed_archive::pack(&[]).leak()).is_none());
}

#[test]
fn help_prefers_the_tool_page_then_a_localized_home() {
    let manual = fixture();
    assert_eq!(local_route(&manual, "/zh/"), "/zh/");
    let route = help_route("analysis/wavelength-angle-map", "zh");
    assert_eq!(route, "/zh/analysis/wavelength-angle-map/");
    assert_eq!(
        local_route(&manual, &route),
        "/analysis/wavelength-angle-map/"
    );
    assert_eq!(local_route(&manual, "/zh/missing/"), "/zh/");
    assert_eq!(help_route("../invalid", "it"), "/");
}

#[test]
fn static_pages_and_search_assets_use_the_loopback_origin() {
    let manual = fixture();
    let host = "127.0.0.1:4321";
    let request = |method, path, authority| {
        Request::builder()
            .method(method)
            .uri(path)
            .header(HOST, authority)
            .body(())
            .unwrap()
    };
    let head = respond(&manual, host, request(Method::HEAD, "/zh/", host));
    assert_eq!(head.status(), StatusCode::OK);
    assert_eq!(head.headers()[CONTENT_LENGTH], "6");
    let asset = respond(
        &manual,
        host,
        request(Method::GET, "/pagefind/pagefind.js", host),
    );
    assert_eq!(asset.status(), StatusCode::OK);
    assert_eq!(
        asset.headers()[CONTENT_TYPE],
        "text/javascript; charset=utf-8"
    );
    let redirect = respond(&manual, host, request(Method::GET, "/zh", host));
    assert_eq!(redirect.headers()[LOCATION], "/zh/");
    let missing = respond(&manual, host, request(Method::GET, "/missing/", host));
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let wrong_host = respond(&manual, host, request(Method::GET, "/", "example.org:4321"));
    assert_eq!(wrong_host.status(), StatusCode::BAD_REQUEST);
}
