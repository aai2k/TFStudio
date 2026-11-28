//! Serves the desktop manual in the default browser. Pagefind search needs an HTTP origin.

use http_body_util::Full;
use hyper::body::Bytes;
use hyper::header::{CONTENT_LENGTH, CONTENT_TYPE, HOST, LOCATION, X_CONTENT_TYPE_OPTIONS};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use std::convert::Infallible;
use std::io::{Cursor, Read};
use std::net::{Ipv4Addr, TcpListener};
use std::sync::Mutex;
use tokio::net::TcpListener as AsyncListener;
use zip::ZipArchive;

const BUNDLED_MANUAL: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/manual.zip"));
const ONLINE_MANUAL: &str = "https://docs.tfstudio.xyz";

type Archive = ZipArchive<Cursor<&'static [u8]>>;
type Reply = Response<Full<Bytes>>;

#[derive(Default)]
pub struct Manual(Mutex<Option<Server>>);

impl Manual {
    pub fn url(&self, anchor: &str, locale: &str) -> String {
        let route = help_route(anchor, locale);
        let mut server = self.0.lock().unwrap_or_else(|error| error.into_inner());
        if server.is_none() {
            *server = Server::start(BUNDLED_MANUAL);
        }
        match server.as_mut() {
            Some(server) => format!(
                "http://{}{}",
                server.authority,
                local_route(&mut server.archive, &route)
            ),
            None => format!("{ONLINE_MANUAL}{route}"),
        }
    }
}

fn help_route(anchor: &str, locale: &str) -> String {
    let prefix = if locale == "zh" { "/zh/" } else { "/" };
    let valid = anchor.split('/').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    });
    if anchor != "index" && valid {
        format!("{prefix}{anchor}/")
    } else {
        prefix.to_owned()
    }
}

fn local_route<'a>(archive: &mut Archive, route: &'a str) -> &'a str {
    let has_page = |archive: &mut Archive, route: &str| {
        archive
            .by_name(&format!("{}index.html", route.trim_start_matches('/')))
            .is_ok()
    };
    if has_page(archive, route) {
        return route;
    }
    if let Some(english) = route
        .strip_prefix("/zh")
        .filter(|english| has_page(archive, english))
    {
        return english;
    }
    if route.starts_with("/zh/") && has_page(archive, "/zh/") {
        "/zh/"
    } else {
        "/"
    }
}

struct Server {
    authority: String,
    archive: Archive,
    accept: tauri::async_runtime::JoinHandle<()>,
}

impl Server {
    fn start(bytes: &'static [u8]) -> Option<Self> {
        let archive = ZipArchive::new(Cursor::new(bytes)).ok()?;
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
        let authority = listener.local_addr().ok()?.to_string();
        listener.set_nonblocking(true).ok()?;
        let accept =
            tauri::async_runtime::spawn(serve(listener, archive.clone(), authority.clone()));
        Some(Self {
            authority,
            archive,
            accept,
        })
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.accept.abort();
    }
}

async fn serve(listener: TcpListener, archive: Archive, authority: String) {
    let Ok(listener) = AsyncListener::from_std(listener) else {
        return;
    };
    while let Ok((stream, _)) = listener.accept().await {
        let archive = archive.clone();
        let authority = authority.clone();
        tokio::spawn(async move {
            let service = service_fn(move |request| {
                let mut archive = archive.clone();
                std::future::ready(Ok::<_, Infallible>(respond(
                    &mut archive,
                    &authority,
                    request,
                )))
            });
            let _ = http1::Builder::new()
                .timer(TokioTimer::new())
                .serve_connection(TokioIo::new(stream), service)
                .await;
        });
    }
}

fn respond<B>(archive: &mut Archive, authority: &str, request: Request<B>) -> Reply {
    if request
        .headers()
        .get(HOST)
        .and_then(|host| host.to_str().ok())
        != Some(authority)
    {
        return status(StatusCode::BAD_REQUEST);
    }
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return status(StatusCode::METHOD_NOT_ALLOWED);
    }
    let path = request.uri().path();
    let name = path.trim_start_matches('/');
    if path.ends_with('/') {
        return asset(archive, &format!("{name}index.html"), request.method());
    }
    if archive.by_name(&format!("{name}/index.html")).is_ok() {
        return Response::builder()
            .status(StatusCode::PERMANENT_REDIRECT)
            .header(LOCATION, format!("/{name}/"))
            .body(Full::default())
            .expect("redirect to a manual page");
    }
    asset(archive, name, request.method())
}

fn asset(archive: &mut Archive, name: &str, method: &Method) -> Reply {
    let Ok(mut file) = archive.by_name(name) else {
        return status(StatusCode::NOT_FOUND);
    };
    let mut bytes = Vec::new();
    if method == Method::GET && file.read_to_end(&mut bytes).is_err() {
        return status(StatusCode::INTERNAL_SERVER_ERROR);
    }
    Response::builder()
        .header(CONTENT_TYPE, content_type(name))
        .header(CONTENT_LENGTH, file.size())
        .header(X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(Full::new(Bytes::from(bytes)))
        .expect("manual asset response")
}

fn status(code: StatusCode) -> Reply {
    let mut reply = Response::default();
    *reply.status_mut() = code;
    reply
}

fn content_type(name: &str) -> &'static str {
    match name.rsplit_once('.').map(|(_, extension)| extension) {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("json") => "application/json",
        Some("xml") => "application/xml",
        Some("txt") => "text/plain; charset=utf-8",
        Some("wasm") => "application/wasm",
        Some("ico") => "image/x-icon",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests;
