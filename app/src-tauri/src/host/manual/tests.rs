use super::*;
use std::io::Write;
use zip::write::SimpleFileOptions;

fn fixture() -> Archive {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, body) in [
        ("index.html", "home"),
        ("zh/index.html", "中文"),
        ("analysis/wavelength-angle-map/index.html", "map"),
        ("pagefind/pagefind.js", "export {}"),
    ] {
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(body.as_bytes()).unwrap();
    }
    ZipArchive::new(Cursor::new(
        zip.finish().unwrap().into_inner().leak() as &[u8]
    ))
    .unwrap()
}

#[test]
fn help_prefers_the_tool_page_then_a_localized_home() {
    let mut manual = fixture();
    assert_eq!(local_route(&mut manual, "/zh/"), "/zh/");
    let route = help_route("analysis/wavelength-angle-map", "zh");
    assert_eq!(route, "/zh/analysis/wavelength-angle-map/");
    assert_eq!(
        local_route(&mut manual, &route),
        "/analysis/wavelength-angle-map/"
    );
    assert_eq!(local_route(&mut manual, "/zh/missing/"), "/zh/");
    assert_eq!(help_route("../invalid", "it"), "/");
}

#[test]
fn static_pages_and_search_assets_use_the_loopback_origin() {
    let mut manual = fixture();
    let host = "127.0.0.1:4321";
    let request = |method, path, authority| {
        Request::builder()
            .method(method)
            .uri(path)
            .header(HOST, authority)
            .body(())
            .unwrap()
    };
    let head = respond(&mut manual, host, request(Method::HEAD, "/zh/", host));
    assert_eq!(head.status(), StatusCode::OK);
    assert_eq!(head.headers()[CONTENT_LENGTH], "6");
    let asset = respond(
        &mut manual,
        host,
        request(Method::GET, "/pagefind/pagefind.js", host),
    );
    assert_eq!(asset.status(), StatusCode::OK);
    assert_eq!(
        asset.headers()[CONTENT_TYPE],
        "text/javascript; charset=utf-8"
    );
    let redirect = respond(&mut manual, host, request(Method::GET, "/zh", host));
    assert_eq!(redirect.headers()[LOCATION], "/zh/");
    let missing = respond(&mut manual, host, request(Method::GET, "/missing/", host));
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let wrong_host = respond(
        &mut manual,
        host,
        request(Method::GET, "/", "example.org:4321"),
    );
    assert_eq!(wrong_host.status(), StatusCode::BAD_REQUEST);
}
