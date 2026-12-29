//! The preview that follows the cursor while a docked tool is being dragged.
//!
//! It has to be a window of its own. Drawn as an element in the main window, the preview is
//! confined to that window's viewport and is cut off at the frame edge, which is exactly where it
//! matters: the user is aiming at the desktop or at a second monitor, and the thing they are
//! aiming with disappears at the border they are trying to cross.
//!
//! One window serves every drag. It is built when the app starts ([`prepare`]) and hidden between
//! drags, because building a window takes long enough to be seen at the start of a gesture, and
//! because a web view made while a tool is being torn off stops the app (see [`prepare`]). It
//! never takes focus and never takes the mouse, so the drag stays with the window that started it.

use crate::host::window_style::parse_hex_color;
use serde_json::Value;
use std::sync::Mutex;
use tauri::window::Color;
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::SET_WINDOW_POS_FLAGS;

/// The label of the preview window.
pub const GHOST_LABEL: &str = "ghost";
/// Where the cursor holds the preview, from its top-left corner: the offset a torn-off window
/// opens at, so the window lands where the preview was and does not jump on drop.
const HELD_X: f64 = 38.0;
const HELD_Y: f64 = 12.0;
/// The preview's size limits, in logical pixels: those of the drag preview in the page.
const MIN_W: f64 = 200.0;
const MAX_W: f64 = 340.0;
const MIN_H: f64 = 130.0;
const MAX_H: f64 = 250.0;
/// The height of the strip with the tool's name, border included, in CSS pixels.
const STRIP_HEIGHT: f64 = 25.0;
/// The preview's bounds in logical desktop pixels and whether it covers docking controls.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Placement {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    over_pane: bool,
}

/// The current drag and the position the cursor last reached while its picture was loading.
#[derive(Default)]
pub struct DragGhost(Mutex<DragState>);

#[derive(Default)]
struct DragState {
    placement: Option<Placement>,
    generation: u64,
}

/// A colour from the renderer's theme, which is written into a stylesheet: anything that is not
/// a plain hex colour is dropped for `fallback` and never written into the document.
fn safe_color<'a>(value: Option<&'a str>, fallback: &'a str) -> &'a str {
    let Some(text) = value.map(str::trim) else {
        return fallback;
    };
    let digits = text.strip_prefix('#').unwrap_or("");
    let hex = digits.chars().all(|c| c.is_ascii_hexdigit());
    if hex && matches!(digits.len(), 3 | 6 | 8) {
        text
    } else {
        fallback
    }
}

fn escape_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            other => out.push(other),
        }
    }
    out
}

/// `Math.round(Number(value))` clamped to `min..=max`, or `fallback` where the value is no number.
fn clamp_size(value: Option<&Value>, min: f64, max: f64, fallback: f64) -> f64 {
    let number = match value {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    };
    match number.filter(|n| n.is_finite()) {
        Some(n) => (n + 0.5).floor().clamp(min, max),
        None => fallback,
    }
}

fn text<'a>(opts: &'a Value, name: &str) -> Option<&'a str> {
    opts.get(name).and_then(Value::as_str)
}

/// `bytes` as base64.
fn base64(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, b)| n | (u32::from(*b) << (16 - 8 * i)));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(DIGITS[(n >> (18 - 6 * i) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// A picture of the main window shown through the body of the preview, so that what follows the
/// cursor is the tool's own contents and not an empty box with its name on it.
#[derive(Clone, Debug, PartialEq)]
struct Picture {
    /// The picture as a PNG data URL.
    data_url: String,
    /// Where the whole picture sits in the body, and how large it is drawn, in CSS pixels: the
    /// body shows the part of it the tool's pane covered.
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// The width and height in pixels of a PNG, read from its header.
fn png_size(png: &[u8]) -> Option<(f64, f64)> {
    if png.len() < 24 || &png[..8] != b"\x89PNG\r\n\x1a\n" || &png[12..16] != b"IHDR" {
        return None;
    }
    let read = |at: usize| {
        f64::from(u32::from_be_bytes([
            png[at],
            png[at + 1],
            png[at + 2],
            png[at + 3],
        ]))
    };
    Some((read(16), read(20)))
}

impl Picture {
    /// The picture of a window shown in a preview of `width` by `height` CSS pixels, of the part
    /// of it that the pane `pane` (`x`, `y`, `width`, `height`, in CSS pixels of the window) covered.
    /// `scale` is the window's device pixels per CSS pixel.
    fn of(png: &[u8], pane: &Value, scale: f64, width: f64, height: f64) -> Option<Picture> {
        let (picture_width, picture_height) = png_size(png)?;
        let field = |name: &str| {
            pane.get(name)
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite())
        };
        let (x, y, pane_width, pane_height) =
            (field("x")?, field("y")?, field("width")?, field("height")?);
        if pane_width <= 0.0 || pane_height <= 0.0 {
            return None;
        }
        // The body inside the preview's border and under its strip.
        let (body_width, body_height) = (width - 2.0, height - 2.0 - STRIP_HEIGHT);
        let (kx, ky) = (
            body_width / (pane_width * scale),
            body_height / (pane_height * scale),
        );
        Some(Picture {
            data_url: format!("data:image/png;base64,{}", base64(png)),
            left: -x * scale * kx,
            top: -y * scale * ky,
            width: picture_width * kx,
            height: picture_height * ky,
        })
    }
}

/// The preview's document: a strip with the tool's name and the window buttons over a body, in
/// the theme's colours and opaque. A translucent preview over the desktop reads as a glitch, and
/// over a bright background it looks cut off at the main window's edge, the thing this window
/// exists to stop.
fn document_for(opts: &Value, picture: Option<&Picture>) -> String {
    let panel = safe_color(text(opts, "panel"), "#252526");
    let bg = safe_color(text(opts, "bg"), "#1e1e1e");
    let border = safe_color(text(opts, "border"), "#3a3a3a");
    let accent = safe_color(text(opts, "accent"), "#0a84ff");
    let ink = safe_color(text(opts, "text"), "#cccccc");
    let dim = safe_color(text(opts, "textDim"), "#9a9a9a");
    let title = escape_html(text(opts, "title").unwrap_or(""));
    let image = picture.map_or(String::new(), |p| {
        format!(
            "<img src=\"{}\" style=\"position:absolute;left:{}px;top:{}px;width:{}px;height:{}px\">",
            p.data_url, p.left, p.top, p.width, p.height
        )
    });
    format!(
        "<!doctype html><meta charset=\"utf-8\"><style>\n\
html,body{{margin:0;height:100%;overflow:hidden;cursor:default;\n  \
font-family:system-ui,-apple-system,\"Segoe UI\",sans-serif;-webkit-user-select:none}}\n\
body{{box-sizing:border-box;background:{panel};border:1px solid {accent};\n  \
display:flex;flex-direction:column}}\n\
.strip{{display:flex;align-items:center;height:24px;padding:0 8px;background:{bg};\n  \
border-bottom:1px solid {border};color:{ink};font-size:11px}}\n\
.name{{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}\n\
.buttons{{color:{dim};font-size:10px;letter-spacing:2px}}\n\
.body{{flex:1;background:{panel};position:relative;overflow:hidden}}\n\
img{{display:block;max-width:none}}\n\
</style><div class=\"strip\"><span class=\"name\">{title}</span>\n\
<span class=\"buttons\">&#8211; &#9633; &#215;</span></div><div class=\"body\">{image}</div>"
    )
}

impl DragGhost {
    /// Where the preview goes for a cursor at (`x`, `y`) with a preview of `width` by `height`.
    fn placement(x: f64, y: f64, width: f64, height: f64, over_pane: bool) -> Placement {
        Placement {
            x: x - HELD_X,
            y: y - HELD_Y,
            width,
            height,
            over_pane,
        }
    }

    fn current(&self, generation: u64) -> Option<Placement> {
        let state = self.0.lock().expect("preview place");
        state.placement.filter(|_| state.generation == generation)
    }

    fn request(&self, placement: Option<Placement>) -> u64 {
        let mut state = self.0.lock().expect("preview place");
        state.placement = placement;
        state.generation += 1;
        state.generation
    }
}

fn place(window: &WebviewWindow, rect: Placement) {
    let _ = window.set_size(LogicalSize::new(rect.width, rect.height));
    let _ = window.set_position(LogicalPosition::new(rect.x, rect.y));
}

#[cfg(windows)]
fn visibility_flags(visible: bool) -> SET_WINDOW_POS_FLAGS {
    use windows::Win32::UI::WindowsAndMessaging::{
        SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
    };

    let action = if visible {
        SWP_SHOWWINDOW
    } else {
        SWP_HIDEWINDOW
    };
    action | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER
}

// Match the detached tool in styles.css and keep the preview opaque on the desktop.
fn preview_opacity(over_pane: bool) -> f64 {
    if over_pane { 0.4 } else { 1.0 }
}

#[cfg(windows)]
fn set_opacity(hwnd: windows::Win32::Foundation::HWND, over_pane: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{LWA_ALPHA, SetLayeredWindowAttributes};

    let alpha = (preview_opacity(over_pane) * 255.0) as u8;
    // SAFETY: the preview owns the handle for the duration of this UI-thread call.
    let _ = unsafe { SetLayeredWindowAttributes(hwnd, Default::default(), alpha, LWA_ALPHA) };
}

// Tao's focused(false) only applies at creation. Its later SW_SHOW activates the preview
// and the source cancels the drag on blur. Use the same native path to hide it again.
#[cfg(windows)]
fn set_visibility(window: &WebviewWindow, placement: Option<Placement>) {
    use windows::Win32::UI::WindowsAndMessaging::SetWindowPos;

    let Ok(hwnd) = window.hwnd() else { return };
    if let Some(rect) = placement {
        set_opacity(hwnd, rect.over_pane);
    }
    let flags = visibility_flags(placement.is_some());
    // SAFETY: the preview owns this handle on the current thread.
    let _ = unsafe { SetWindowPos(hwnd, None, 0, 0, 0, 0, flags) };
}

// Fading only the page leaves WKWebView's window background over the targets.
#[cfg(target_os = "macos")]
pub(crate) fn set_preview_opacity(window: &WebviewWindow, over_pane: bool) {
    let _ = window.with_webview(move |view| {
        // SAFETY: Tauri lends the NSWindow on the AppKit thread during this callback.
        if let Some(native) = unsafe { view.ns_window().cast::<objc2_app_kit::NSWindow>().as_ref() }
        {
            native.setAlphaValue(preview_opacity(over_pane));
        }
    });
}

// X11 uses a native preview only when dragging a tab. Wayland draws it in the page.
#[cfg(target_os = "linux")]
fn set_preview_opacity(window: &WebviewWindow, over_pane: bool) {
    use gtk::prelude::WidgetExt;

    let windows = window.state::<crate::float_windows::FloatWindows>();
    if !windows.transparent_tools {
        return;
    }
    let ghost = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(widget) = ghost.gtk_window() {
            widget.set_opacity(preview_opacity(over_pane));
        }
    });
}

#[cfg(not(windows))]
fn set_visibility(window: &WebviewWindow, placement: Option<Placement>) {
    if let Some(rect) = placement {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        set_preview_opacity(window, rect.over_pane);
        let _ = window.show();
    } else {
        let _ = window.hide();
    }
}

/// The hidden preview window.
fn build(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(
        app,
        GHOST_LABEL,
        WebviewUrl::External("about:blank".parse().expect("a url")),
    )
    .decorations(false)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .skip_taskbar(true)
    .shadow(false)
    // The drag belongs to the window it started in. A focusable preview would take the mouse
    // capture with it and end the gesture.
    .focusable(false)
    .focused(false)
    .always_on_top(true)
    .visible(false)
    .background_color(crate::main_window::background(app))
    .build()?;
    make_click_through(&window)?;
    Ok(window)
}

#[cfg(target_os = "linux")]
fn make_click_through(window: &WebviewWindow) -> tauri::Result<()> {
    use gtk::prelude::WidgetExt;

    // GTK keeps the input shape until it creates the native window. Tao's cursor-ignore
    // request assumes the native window already exists, which is not true while hidden.
    let ghost = window.clone();
    window.run_on_main_thread(move || {
        if let Ok(widget) = ghost.gtk_window() {
            widget.input_shape_combine_region(Some(&gtk::cairo::Region::create()));
        }
    })
}

#[cfg(not(target_os = "linux"))]
fn make_click_through(window: &WebviewWindow) -> tauri::Result<()> {
    window.set_ignore_cursor_events(true)
}

/// Makes the preview's window now, hidden, so that no drag has to.
///
/// The runtime makes a web view on the main thread with its table of web contexts locked, and the
/// thread pumps messages while the web view waits for its page. A `window.open` that arrives in
/// that time is answered on the same thread by making a second web view, which waits for the lock
/// the first one holds, and the app stops answering. The drop of the first tear-off of a session
/// did that when the first drag was still building its preview.
pub fn prepare(app: &AppHandle) {
    if app.get_webview_window(GHOST_LABEL).is_none() {
        let _ = build(app);
    }
}

/// A picture of the main window as it is, as a PNG, or none where it cannot be taken. Any
/// failure here costs the picture, not the drag.
#[cfg(windows)]
fn capture_main(app: &AppHandle) -> Option<Vec<u8>> {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::System::Com::{STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    let main = app.get_webview_window(crate::float_windows::MAIN_LABEL)?;
    let (sender, receiver) = std::sync::mpsc::channel();
    main.with_webview(move |webview| {
        let taken = (|| {
            // SAFETY: the calls are made on the thread that owns the webview, which is where
            // `with_webview` runs them, on a webview and a stream that outlive them.
            unsafe {
                let core = webview.controller().CoreWebView2().ok()?;
                let stream = SHCreateMemStream(None)?;
                let target = stream.clone();
                CapturePreviewCompletedHandler::wait_for_async_operation(
                    Box::new(move |handler| {
                        core.CapturePreview(
                            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                            &target,
                            &handler,
                        )
                        .map_err(webview2_com::Error::WindowsError)
                    }),
                    Box::new(|result| result),
                )
                .ok()?;
                stream.Seek(0, STREAM_SEEK_SET, None).ok()?;
                let mut stat = STATSTG::default();
                stream.Stat(&mut stat, STATFLAG_NONAME).ok()?;
                let mut bytes = vec![0u8; usize::try_from(stat.cbSize).ok()?];
                let mut read = 0u32;
                stream
                    .Read(
                        bytes.as_mut_ptr().cast(),
                        u32::try_from(bytes.len()).ok()?,
                        Some(&mut read),
                    )
                    .ok()
                    .ok()?;
                bytes.truncate(read as usize);
                Some(bytes)
            }
        })();
        let _ = sender.send(taken);
    })
    .ok()?;
    receiver
        .recv_timeout(std::time::Duration::from_secs(2))
        .ok()
        .flatten()
}

#[cfg(not(windows))]
fn capture_main(_app: &AppHandle) -> Option<Vec<u8>> {
    None
}

/// Shows the preview at the cursor: `opts` holds the cursor's place on the desktop (`x`, `y`), the
/// preview's size, the tool's `title`, where the tool's pane is in the main window (`pane`) and
/// the theme's colours.
#[tauri::command]
pub fn host_drag_ghost_show(app: AppHandle, opts: Value) {
    let ghost = app.state::<DragGhost>();
    let width = clamp_size(opts.get("width"), MIN_W, MAX_W, 240.0);
    let height = clamp_size(opts.get("height"), MIN_H, MAX_H, 170.0);
    let x = clamp_size(opts.get("x"), -1e6, 1e6, 0.0);
    let y = clamp_size(opts.get("y"), -1e6, 1e6, 0.0);
    let rect = DragGhost::placement(x, y, width, height, false);
    // Reserve the drag before queuing the capture. A quick release can predate the worker.
    let mine = ghost.request(Some(rect));
    tauri::async_runtime::spawn_blocking(move || prepare_preview(app, opts, mine));
}

fn prepare_preview(app: AppHandle, opts: Value, mine: u64) -> tauri::Result<()> {
    let ghost = app.state::<DragGhost>();
    let Some(rect) = ghost.current(mine) else {
        return Ok(());
    };
    // The picture is taken before the preview is shown, so the preview is never in its own shot.
    let picture = opts.get("pane").and_then(|pane| {
        let scale = app
            .get_webview_window(crate::float_windows::MAIN_LABEL)?
            .scale_factor()
            .ok()?;
        Picture::of(&capture_main(&app)?, pane, scale, rect.width, rect.height)
    });
    if ghost.current(mine).is_none() {
        return Ok(());
    }
    let window = match app.get_webview_window(GHOST_LABEL) {
        Some(window) => window,
        None => build(&app)?,
    };
    // The prebuilt about:blank document is ready for eval even when it sends no load event.
    let page = serde_json::to_string(&document_for(&opts, picture.as_ref()))?;
    let script = format!("document.open();document.write({page});document.close();");
    let [r, g, b] =
        parse_hex_color(safe_color(text(&opts, "panel"), "#252526")).unwrap_or([0x25, 0x25, 0x26]);
    app.run_on_main_thread(move || {
        // A release or a second drag can arrive while the UI thread is busy.
        let Some(rect) = window.state::<DragGhost>().current(mine) else {
            return;
        };
        if window.eval(script).is_ok() {
            place(&window, rect);
            let _ = window.set_background_color(Some(Color(r, g, b, 255)));
            set_visibility(&window, Some(rect));
        }
    })
}

/// Moves the preview with the cursor, now at (`x`, `y`) on the desktop. The whole rectangle is
/// stated each time: a window moved across displays of different scale is rescaled on each step,
/// and a preview positioned move by move would creep larger the further it is dragged.
#[tauri::command]
pub fn host_drag_ghost_move(app: AppHandle, x: f64, y: f64, over_pane: bool) {
    let ghost = app.state::<DragGhost>();
    let Some(window) = app.get_webview_window(GHOST_LABEL) else {
        return;
    };
    let mut held = ghost.0.lock().expect("preview place");
    let Some(rect) = held.placement else {
        return;
    };
    let x = clamp_size(Some(&Value::from(x)), -1e6, 1e6, rect.x + HELD_X);
    let y = clamp_size(Some(&Value::from(y)), -1e6, 1e6, rect.y + HELD_Y);
    let moved = DragGhost::placement(x, y, rect.width, rect.height, over_pane);
    held.placement = Some(moved);
    drop(held);
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    if rect.over_pane != over_pane {
        set_preview_opacity(&window, over_pane);
    }
    #[cfg(windows)]
    if rect.over_pane != over_pane
        && let Ok(hwnd) = window.hwnd()
    {
        set_opacity(hwnd, over_pane);
    }
    place(&window, moved);
}

/// Hides the preview: the drag is over.
#[tauri::command]
pub fn host_drag_ghost_hide(app: AppHandle) {
    let ghost = app.state::<DragGhost>();
    ghost.request(None);
    if let Some(window) = app.get_webview_window(GHOST_LABEL) {
        set_visibility(&window, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_late_picture_cannot_reopen_or_replace_a_preview() {
        let ghost = DragGhost::default();
        let rect = DragGhost::placement(100.0, 200.0, 240.0, 170.0, false);
        let first = ghost.request(Some(rect));
        ghost.request(None);
        assert_eq!(ghost.current(first), None);
        let next = ghost.request(Some(rect));
        assert_eq!(ghost.current(first), None);
        assert_eq!(ghost.current(next), Some(rect));
    }

    #[cfg(windows)]
    #[test]
    fn preview_visibility_keeps_the_drag_source_active() {
        use windows::Win32::UI::WindowsAndMessaging::{
            SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_SHOWWINDOW,
        };

        for visible in [true, false] {
            let flags = visibility_flags(visible);
            assert!(flags.contains(SWP_NOACTIVATE));
            assert_eq!(flags.contains(SWP_SHOWWINDOW), visible);
            assert_eq!(flags.contains(SWP_HIDEWINDOW), !visible);
        }
    }

    /// A PNG header of `width` by `height` and nothing after it.
    fn png_header(width: u32, height: u32) -> Vec<u8> {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend(width.to_be_bytes());
        png.extend(height.to_be_bytes());
        png
    }

    #[test]
    fn only_a_plain_hex_colour_reaches_the_stylesheet() {
        assert_eq!(safe_color(Some("#0a84ff"), "#000"), "#0a84ff");
        assert_eq!(safe_color(Some(" #fff "), "#000"), "#fff");
        assert_eq!(safe_color(Some("#11223344"), "#000"), "#11223344");
        assert_eq!(safe_color(Some("red"), "#000"), "#000");
        assert_eq!(safe_color(Some("#12345"), "#000"), "#000");
        assert_eq!(safe_color(Some("#fff;}body{display:none"), "#000"), "#000");
        assert_eq!(safe_color(None, "#000"), "#000");
    }

    #[test]
    fn a_name_cannot_write_markup() {
        let html = document_for(
            &json!({ "title": "<b>\"Optical\" & 'Evaluation'</b>" }),
            None,
        );
        assert!(html.contains("&lt;b&gt;&quot;Optical&quot; &amp; &#39;Evaluation&#39;&lt;/b&gt;"));
        assert!(!html.contains("<b>"));
        assert!(!html.contains("<img"));
    }

    #[test]
    fn bytes_are_written_in_base64() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xfb, 0xff, 0xfe]), "+//+");
    }

    #[test]
    fn a_png_gives_its_size_from_its_header_and_nothing_else_does() {
        assert_eq!(png_size(&png_header(1750, 1080)), Some((1750.0, 1080.0)));
        assert_eq!(png_size(b"not a picture at all, not at all"), None);
        assert_eq!(png_size(&png_header(1, 1)[..20]), None);
    }

    #[test]
    fn the_picture_shows_the_part_of_the_window_the_pane_covered() {
        // A window of 1400 by 860 CSS pixels at 125 %, a pane of 400 by 500 at (300, 100), a
        // preview of 200 by 227: its body is 198 by 200 inside the border and under the strip.
        let png = png_header(1750, 1075);
        let pane = json!({ "x": 300, "y": 100, "width": 400, "height": 500 });
        let picture = Picture::of(&png, &pane, 1.25, 200.0, 227.0).expect("a picture");
        let (kx, ky) = (198.0 / 500.0, 200.0 / 625.0);
        assert!(
            (picture.width - 1750.0 * kx).abs() < 1e-9
                && (picture.height - 1075.0 * ky).abs() < 1e-9
        );
        // The pane's corner, at (375, 125) picture pixels, lands on the body's corner.
        assert!(
            (picture.left + 375.0 * kx).abs() < 1e-9 && (picture.top + 125.0 * ky).abs() < 1e-9
        );
        assert!(
            picture
                .data_url
                .starts_with("data:image/png;base64,iVBORw0KGgo")
        );
        assert!(
            document_for(&json!({}), Some(&picture)).contains("<img src=\"data:image/png;base64,")
        );
    }

    #[test]
    fn no_pane_or_an_empty_one_gives_no_picture() {
        let png = png_header(100, 100);
        assert!(Picture::of(&png, &json!({}), 1.0, 200.0, 130.0).is_none());
        assert!(
            Picture::of(
                &png,
                &json!({ "x": 0, "y": 0, "width": 0, "height": 50 }),
                1.0,
                200.0,
                130.0
            )
            .is_none()
        );
        assert!(
            Picture::of(
                b"junk",
                &json!({ "x": 0, "y": 0, "width": 10, "height": 50 }),
                1.0,
                200.0,
                130.0
            )
            .is_none()
        );
    }

    #[test]
    fn sizes_are_rounded_and_held_inside_their_limits() {
        let size = |value: Value| clamp_size(Some(&value), MIN_W, MAX_W, 240.0);
        assert_eq!(size(json!(300.4)), 300.0);
        assert_eq!(size(json!(10)), MIN_W);
        assert_eq!(size(json!(9999)), MAX_W);
        assert_eq!(size(json!("260")), 260.0);
        assert_eq!(size(json!("wide")), 240.0);
        assert_eq!(clamp_size(None, MIN_W, MAX_W, 240.0), 240.0);
    }

    #[test]
    fn the_preview_is_held_where_a_torn_off_window_opens() {
        let rect = DragGhost::placement(500.0, 300.0, 240.0, 170.0, false);
        assert_eq!((rect.x, rect.y), (500.0 - HELD_X, 300.0 - HELD_Y));
    }
}
