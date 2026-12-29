//! Capture only the active WKWebView pane, in points. WebKit handles Retina scaling.

use super::{DragGhost, Placement, STRIP_HEIGHT};
use block2::RcBlock;
use objc2::{MainThreadMarker, rc::Retained};
use objc2_app_kit::{NSImage, NSImageScaling, NSImageView, NSView};
use objc2_foundation::{NSError, NSNumber, NSPoint, NSRect, NSSize, NSString};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use serde_json::Value;
use tauri::{Manager, WebviewWindow};

const PICTURE: isize = i32::from_be_bytes(*b"TFpv") as isize;

// Tauri skips navigation for about:blank. Wry holds eval scripts until WebKit
// loads its first page, so give the title strip a document once at startup.
pub(super) fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: Tauri lends the preview WKWebView on the AppKit thread.
        unsafe {
            let view = &*webview.inner().cast::<WKWebView>();
            let _ = view.loadHTMLString_baseURL(&NSString::from_str("<!doctype html>"), None);
        }
    })
}

fn crop(pane: &Value, size: NSSize) -> Option<NSRect> {
    let x = pane.get("x")?.as_f64()?;
    let y = pane.get("y")?.as_f64()?;
    let left = x.max(0.0);
    let top = y.max(0.0);
    let width = (x + pane.get("width")?.as_f64()?).min(size.width) - left;
    let height = (y + pane.get("height")?.as_f64()?).min(size.height) - top;
    (width > 0.0 && height > 0.0)
        .then(|| NSRect::new(NSPoint::new(left, top), NSSize::new(width, height)))
}

fn content(window: &WebviewWindow, _: MainThreadMarker) -> Option<Retained<NSView>> {
    let view = window.ns_view().ok()?;
    // SAFETY: this is the live ghost's content view, retained on the AppKit thread.
    unsafe { Retained::retain(view.cast::<NSView>()) }
}

pub(super) fn clear(window: &WebviewWindow) {
    if let Some(mtm) = MainThreadMarker::new()
        && let Some(view) = content(window, mtm).and_then(|v| v.viewWithTag(PICTURE))
    {
        view.removeFromSuperview();
    }
}

fn display(window: &WebviewWindow, drag: u64, image: &NSImage, mtm: MainThreadMarker) {
    let ghost = window.state::<DragGhost>();
    let current = ghost.0.lock().expect("preview place").current(drag);
    let Some(rect) = current else { return };
    let Some(parent) = content(window, mtm) else {
        return;
    };
    let top = if parent.isFlipped() {
        1.0 + STRIP_HEIGHT
    } else {
        1.0
    };
    let view = NSImageView::imageViewWithImage(image, mtm);
    view.setTag(PICTURE);
    view.setImageScaling(NSImageScaling::ScaleAxesIndependently);
    view.setFrame(NSRect::new(NSPoint::new(1.0, top), body(rect)));
    parent.addSubview(&view);
}

fn body(rect: Placement) -> NSSize {
    NSSize::new(rect.width - 2.0, rect.height - 2.0 - STRIP_HEIGHT)
}

pub(super) fn start(window: &WebviewWindow, drag: u64, pane: Option<&Value>, rect: Placement) {
    clear(window);
    let Some(pane) = pane.cloned() else { return };
    let Some(main) = window.get_webview_window(crate::float_windows::MAIN_LABEL) else {
        return;
    };
    let window = window.clone();
    let _ = main.with_webview(move |webview| {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        // SAFETY: Tauri lends the main WKWebView for this UI thread callback.
        let source = unsafe { &*webview.inner().cast::<WKWebView>() };
        let Some(area) = crop(&pane, source.bounds().size) else {
            return;
        };
        let target = body(rect);
        // WebKit preserves the aspect ratio. Bound the height as well for tall panes.
        let width = target
            .width
            .min(target.height * area.size.width / area.size.height);
        let done = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
            if error.is_null()
                && !image.is_null()
                && let Some(mtm) = MainThreadMarker::new()
            {
                // SAFETY: WebKit lends the image on the main thread until the block returns.
                display(&window, drag, unsafe { &*image }, mtm);
            }
        });
        // SAFETY: the crop lies inside the web view. WebKit copies the completion block.
        unsafe {
            let config = WKSnapshotConfiguration::new(mtm);
            config.setRect(area);
            config.setSnapshotWidth(Some(&NSNumber::new_f64(width)));
            source.takeSnapshotWithConfiguration_completionHandler(Some(&config), &done);
        }
    });
}
