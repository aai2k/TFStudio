//! Mirror just the active pane. DWM composites it into the preview without a WebView2 screenshot.

use super::{Placement, STRIP_HEIGHT};
use serde_json::Value;
use tauri::{Manager, WebviewWindow};
use windows::Win32::Foundation::RECT;
use windows::Win32::Graphics::Dwm::{
    DWM_THUMBNAIL_PROPERTIES, DWM_TNP_RECTDESTINATION, DWM_TNP_RECTSOURCE,
    DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE, DwmRegisterThumbnail, DwmUnregisterThumbnail,
    DwmUpdateThumbnailProperties,
};

pub(super) struct Thumbnail {
    handle: isize,
}

impl Drop for Thumbnail {
    fn drop(&mut self) {
        // SAFETY: this is the only owner of the handle returned by DwmRegisterThumbnail.
        let _ = unsafe { DwmUnregisterThumbnail(self.handle) };
    }
}

fn source_rect(pane: &Value, scale: f64, width: u32, height: u32) -> Option<RECT> {
    let x = pane.get("x")?.as_f64()?;
    let y = pane.get("y")?.as_f64()?;
    let edge = |v: f64, limit: u32| (v * scale).round().clamp(0.0, limit as f64) as i32;
    let rect = RECT {
        left: edge(x, width),
        top: edge(y, height),
        right: edge(x + pane.get("width")?.as_f64()?, width),
        bottom: edge(y + pane.get("height")?.as_f64()?, height),
    };
    (rect.left < rect.right && rect.top < rect.bottom).then_some(rect)
}

fn destination(rect: Placement, scale: f64) -> RECT {
    let px = |value: f64| (value * scale).round() as i32;
    RECT {
        left: px(1.0),
        top: px(1.0 + STRIP_HEIGHT),
        right: px(rect.width - 1.0),
        bottom: px(rect.height - 1.0),
    }
}

impl Thumbnail {
    pub(super) fn new(window: &WebviewWindow, pane: &Value, rect: Placement) -> Option<Self> {
        let main = window.get_webview_window(crate::float_windows::MAIN_LABEL)?;
        let size = main.inner_size().ok()?;
        let source = source_rect(pane, main.scale_factor().ok()?, size.width, size.height)?;
        let scale = window.scale_factor().ok()?;
        let (output, input) = (window.hwnd().ok()?, main.hwnd().ok()?);
        // SAFETY: both handles belong to live top-level windows in this process.
        let handle = unsafe { DwmRegisterThumbnail(output, input) }.ok()?;
        let thumbnail = Self { handle };
        thumbnail
            .update(&DWM_THUMBNAIL_PROPERTIES {
                dwFlags: DWM_TNP_RECTDESTINATION
                    | DWM_TNP_RECTSOURCE
                    | DWM_TNP_VISIBLE
                    | DWM_TNP_SOURCECLIENTAREAONLY,
                rcDestination: destination(rect, scale),
                rcSource: source,
                fVisible: true.into(),
                fSourceClientAreaOnly: true.into(),
                opacity: 255,
            })
            .ok()?;
        Some(thumbnail)
    }

    pub(super) fn rescale(&self, rect: Placement, scale: f64) {
        let _ = self.update(&DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION,
            rcDestination: destination(rect, scale),
            ..Default::default()
        });
    }

    fn update(&self, props: &DWM_THUMBNAIL_PROPERTIES) -> windows::core::Result<()> {
        // SAFETY: the registration is live until this owner is dropped.
        unsafe { DwmUpdateThumbnailProperties(self.handle, props) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn source_is_clipped_to_the_client_and_scaled_independently_of_the_preview() {
        let pane = json!({"x": 152, "y": 120, "width": 640, "height": 520});
        let src = source_rect(&pane, 1.25, 980, 800).unwrap();
        assert_eq!(
            (src.left, src.top, src.right, src.bottom),
            (190, 150, 980, 800)
        );
        let rect = super::super::DragGhost::placement(0.0, 0.0, 340.0, 190.0, false);
        let dst = destination(rect, 2.0);
        assert_eq!(
            (dst.left, dst.top, dst.right, dst.bottom),
            (2, 52, 678, 378)
        );
    }

    #[test]
    fn missing_empty_and_offscreen_panes_give_no_thumbnail() {
        for pane in [
            Value::Null,
            json!({"x": 0, "y": 0, "width": 0, "height": 10}),
            json!({"x": 500, "y": 0, "width": 50, "height": 20}),
        ] {
            assert!(source_rect(&pane, 1.0, 500, 300).is_none());
        }
    }
}
