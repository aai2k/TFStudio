//! WebKitGTK supplies the same pane image to the X11 window and the Wayland page.
use super::{DragGhost, STRIP_HEIGHT, preview_size};
use crate::float_windows::MAIN_LABEL;
use base64::prelude::*;
use gtk::cairo::{Context, Extend, Format, ImageSurface, Rectangle, Surface};
use gtk::prelude::WidgetExt;
use serde::Deserialize;
use serde_json::Value;
use tauri::{Manager, WebviewWindow};
use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};

#[derive(Deserialize)]
struct Pane {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

// WebKit snapshots the visible web view. Crop and shrink it before any pixels
// leave GTK. Cairo accounts for the surface's device scale when painting.
fn crop(
    source: &Surface,
    viewport: (f64, f64),
    pane: Pane,
    size: (i32, i32),
) -> Option<ImageSurface> {
    if viewport.0 <= 0.0 || viewport.1 <= 0.0 {
        return None;
    }
    let (_, _, w, h) = Context::new(source).ok()?.clip_extents().ok()?;
    let sx = w / viewport.0;
    let sy = h / viewport.1;
    let left = (pane.x * sx).max(0.0);
    let top = (pane.y * sy).max(0.0);
    let width = ((pane.x + pane.width) * sx).min(w) - left;
    let height = ((pane.y + pane.height) * sy).min(h) - top;
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    let (tw, th) = size;
    let target = ImageSurface::create(Format::ARgb32, tw, th).ok()?;
    let ctx = Context::new(&target).ok()?;
    ctx.scale(f64::from(tw) / width, f64::from(th) / height);
    // Restrict the downsampling filter to the pane, including at the edges.
    let region = source
        .create_for_rectangle(Rectangle::new(left, top, width, height))
        .ok()?;
    ctx.set_source_surface(&region, 0.0, 0.0).ok()?;
    ctx.source().set_extend(Extend::Pad);
    ctx.paint().ok()?;
    Some(target)
}

fn image_url(target: ImageSurface) -> Option<String> {
    let pixels = gtk::gdk::pixbuf_get_from_surface(&target, 0, 0, target.width(), target.height())?;
    let png = pixels
        .save_to_bufferv("png", &[("compression", "1")])
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(png)
    ))
}

fn capture(main: &WebviewWindow, opts: &Value, done: impl FnOnce(Option<String>) + Send + 'static) {
    let Ok(pane) = Pane::deserialize(&opts["pane"]) else {
        return;
    };
    let (width, height) = preview_size(opts);
    let size = (width as i32 - 2, (height - STRIP_HEIGHT) as i32 - 2);
    let _ = main.with_webview(move |webview| {
        let view = webview.inner();
        let zoom = view.zoom_level();
        let viewport = (
            f64::from(view.allocated_width()) / zoom,
            f64::from(view.allocated_height()) / zoom,
        );
        view.snapshot(
            SnapshotRegion::Visible,
            SnapshotOptions::NONE,
            None::<&gtk::gio::Cancellable>,
            move |result| {
                done(
                    result
                        .ok()
                        .and_then(|surface| crop(&surface, viewport, pane, size))
                        .and_then(image_url),
                )
            },
        );
    });
}

// X11 reuses one window across drags. A late picture must never replace a newer one.
pub(super) fn start(window: &WebviewWindow, drag: u64, opts: &Value) {
    let Some(main) = window.get_webview_window(MAIN_LABEL) else {
        return;
    };
    let window = window.clone();
    capture(&main, opts, move |image| {
        let Some(image) = image else { return };
        let ghost = window.state::<DragGhost>();
        let current = ghost.0.lock().expect("preview place").current(drag);
        if current.is_some() {
            let _ = window.eval(format!(
                "(() => {{const img = new Image(); img.src = '{image}'; \
                 img.style.cssText = 'width:100%;flex:1;min-height:0'; document.body.append(img)}})()"
            ));
        }
    });
}

// Wayland places the image inside the document that requested it.
#[tauri::command]
pub async fn host_drag_pane_image(window: WebviewWindow, opts: Value) -> Option<String> {
    if window.label() != MAIN_LABEL {
        return None;
    }
    let (done, image) = tokio::sync::oneshot::channel();
    capture(&window, &opts, move |result| {
        let _ = done.send(result);
    });
    image.await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_dragged_pane_reaches_the_thumbnail_at_either_scale() {
        let surface = ImageSurface::create(Format::ARgb32, 120, 80).unwrap();
        let ctx = Context::new(&surface).unwrap();
        ctx.set_source_rgb(1.0, 0.0, 0.0);
        ctx.paint().unwrap();
        ctx.rectangle(60.0, 20.0, 60.0, 60.0);
        ctx.set_source_rgb(0.0, 1.0, 0.0);
        ctx.fill().unwrap();
        for scale in [1.0, 2.0] {
            surface.set_device_scale(scale, scale);
            let pane = Pane {
                x: 30.0,
                y: 10.0,
                width: 31.0,
                height: 32.0,
            };
            let mut image = crop(&surface, (60.0, 40.0), pane, (12, 12)).unwrap();
            let green = 0xff00ff00_u32.to_ne_bytes();
            let data = image.data().unwrap();
            let (pixels, _) = data.as_chunks::<4>();
            assert!(pixels.iter().all(|p| *p == green), "scale={scale}");
        }
    }
}
