//! KWin reports the client frames during a compositor move. GTK's Wayland
//! backend reports (0, 0) for both origins. A missing or ambiguous frame
//! leaves the move entirely with the compositor.
use gtk::gio::{self, DBusConnection};
use gtk::glib::{Variant, variant::ToVariant};
use serde::Serialize;
use std::collections::HashMap;
use tauri::{AppHandle, Manager};

const KWIN: &str = "org.kde.KWin";

type Properties = HashMap<String, Variant>;

fn query(
    bus: &DBusConnection,
    path: &str,
    interface: &str,
    method: &str,
    args: impl ToVariant,
) -> Option<Variant> {
    bus.call_sync(
        Some(KWIN),
        path,
        interface,
        method,
        Some(&args.to_variant()),
        None,
        gio::DBusCallFlags::NO_AUTO_START,
        150,
        gio::Cancellable::NONE,
    )
    .ok()?
    .try_child_value(0)
}

#[derive(Clone, Copy, Serialize)]
pub struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize)]
pub struct Geometry {
    main: Frame,
    tool: Option<Frame>,
}

fn moved(a: Frame, b: Frame) -> bool {
    (a.x - b.x).hypot(a.y - b.y) > 4.0
}

fn number(value: &Variant) -> Option<f64> {
    value
        .get::<f64>()
        .or_else(|| value.get::<i32>().map(f64::from))
}

fn current_desktop(bus: &DBusConnection) -> Option<String> {
    query(
        bus,
        "/VirtualDesktopManager",
        "org.freedesktop.DBus.Properties",
        "Get",
        ("org.kde.KWin.VirtualDesktopManager", "current"),
    )?
    .get::<Variant>()?
    .get()
}

fn own_frame(info: &Properties, desktop: &str) -> Option<Frame> {
    if info.get("pid")?.get::<i32>()? != std::process::id() as i32
        || info.get("minimized")?.get::<bool>()?
    {
        return None;
    }
    // KWin lists windows from every desktop. Pinned windows have no desktop IDs.
    let desktops = info.get("desktops")?.get::<Vec<String>>()?;
    if !desktops.is_empty() && !desktops.iter().any(|id| id == desktop) {
        return None;
    }
    let frame = Frame {
        x: number(info.get("x")?)?,
        y: number(info.get("y")?)?,
        width: number(info.get("width")?)?,
        height: number(info.get("height")?)?,
    };
    (frame.width > 0.0 && frame.height > 0.0).then_some(frame)
}

fn frame(bus: &DBusConnection, id: &str, desktop: &str) -> Option<Frame> {
    let properties = query(bus, "/KWin", KWIN, "getWindowInfo", (id,))?.get()?;
    own_frame(&properties, desktop)
}

// The window runner's Activate action carries the UUID used by getWindowInfo.
// Restrict the search to the two titles and verify the PID before using a frame.
fn matching(bus: &DBusConnection, title: &str, desktop: &str) -> Option<Vec<(String, Frame)>> {
    if title.is_empty() {
        return None;
    }
    let matches = query(bus, "/WindowsRunner", "org.kde.krunner1", "Match", (title,))?;
    Some(
        matches
            .iter()
            .filter_map(|row| {
                let caption = row.try_child_value(1)?;
                let suffix = caption.str()?.strip_prefix(title)?;
                if !suffix.is_empty() && !suffix.starts_with(" <") {
                    return None;
                }
                let action = row.try_child_value(0)?;
                let id = action.str()?.strip_prefix("0_")?;
                Some((id.to_owned(), frame(bus, id, desktop)?))
            })
            .collect(),
    )
}

pub(super) struct Drag {
    label: String,
    bus: DBusConnection,
    main: String,
    source: Source,
}

enum Source {
    Candidates(Vec<(String, Frame)>),
    Moving(String),
}

impl Source {
    fn sample(&mut self, main: Frame, read: impl Fn(&str) -> Option<Frame>) -> Option<Geometry> {
        let tool = match self {
            Self::Moving(id) => Some(read(id)?),
            Self::Candidates(tools) => {
                // Copies can share a title. Use movement only to identify the
                // source, then follow that window even if it returns to its origin.
                let mut moving = tools.iter().filter_map(|(id, initial)| {
                    let current = read(id)?;
                    moved(*initial, current).then_some((id, current))
                });
                let Some((id, current)) = moving.next() else {
                    return Some(Geometry { main, tool: None });
                };
                if moving.next().is_some() {
                    return None;
                }
                *self = Self::Moving(id.clone());
                Some(current)
            }
        };
        Some(Geometry { main, tool })
    }
}

impl Drag {
    fn begin(label: String, main_title: &str, tool_title: &str) -> Option<Self> {
        let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
        let desktop = current_desktop(&bus)?;
        let [(main, _)] = matching(&bus, main_title, &desktop)?.try_into().ok()?;
        let tools = matching(&bus, tool_title, &desktop)?;
        (!tools.is_empty()).then_some(Self {
            label,
            bus,
            main,
            source: Source::Candidates(tools),
        })
    }

    fn sample(&mut self) -> Option<Geometry> {
        let desktop = current_desktop(&self.bus)?;
        let read = |id: &str| frame(&self.bus, id, &desktop);
        self.source.sample(read(&self.main)?, read)
    }
}

/// Read the two client rectangles in the same logical coordinate system.
/// Calls run off the GTK thread and only for the lifetime of a title drag.
#[tauri::command]
pub async fn host_float_drag_geometry(
    app: AppHandle,
    label: String,
    start: bool,
) -> Option<Geometry> {
    if !super::is_float(&label) {
        return None;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let floats = app.state::<super::FloatWindows>();
        let mut drag = floats.drag.lock().ok()?;
        if start {
            let main = app.get_webview_window(super::MAIN_LABEL)?.title().ok()?;
            let tool = app.get_webview_window(&label)?.title().ok()?;
            *drag = Drag::begin(label.clone(), &main, &tool);
        }
        drag.as_mut().filter(|d| d.label == label)?.sample()
    })
    .await
    .ok()?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn properties() -> Properties {
        Properties::from([
            ("pid".into(), (std::process::id() as i32).to_variant()),
            ("minimized".into(), false.to_variant()),
            ("desktops".into(), vec!["one", "two"].to_variant()),
            ("x".into(), (-105.5_f64).to_variant()),
            ("y".into(), 5_i32.to_variant()),
            ("width".into(), 600_i32.to_variant()),
            ("height".into(), 400.0_f64.to_variant()),
        ])
    }

    #[test]
    fn accepts_fractional_and_integer_frames_and_ignores_clicks() {
        let frame = own_frame(&properties(), "one").unwrap();
        assert_eq!((frame.x, frame.y), (-105.5, 5.0));
        assert!(!moved(frame, Frame { x: -103.0, ..frame }));
        assert!(moved(frame, Frame { y: 30.0, ..frame }));
    }

    #[test]
    fn ignores_another_process_and_unusable_windows() {
        for (key, value) in [
            ("pid", 0_i32.to_variant()),
            ("minimized", true.to_variant()),
            ("width", 0_i32.to_variant()),
            ("height", "unknown".to_variant()),
        ] {
            let mut info = properties();
            info.insert(key.into(), value);
            assert!(own_frame(&info, "one").is_none());
        }
    }

    #[test]
    fn accepts_the_current_desktop_and_pinned_windows_only() {
        let mut info = properties();
        assert!(own_frame(&info, "two").is_some());
        assert!(own_frame(&info, "three").is_none());
        info.insert("desktops".into(), Vec::<String>::new().to_variant());
        assert!(own_frame(&info, "three").is_some());
    }

    #[test]
    fn follows_the_same_tool_back_to_its_origin_and_cancels_if_it_disappears() {
        let origin = own_frame(&properties(), "one").unwrap();
        let away = Frame { x: 90.0, ..origin };
        let mut source = Source::Candidates(vec![("a".into(), origin), ("b".into(), origin)]);
        let initial = source.sample(origin, |_| Some(origin)).unwrap();
        assert!(initial.tool.is_none());
        let moving = source
            .sample(origin, |id| Some(if id == "b" { away } else { origin }))
            .unwrap();
        assert_eq!(moving.tool.unwrap().x, away.x);
        let returned = source
            .sample(origin, |id| Some(if id == "b" { origin } else { away }))
            .unwrap();
        assert_eq!(returned.tool.unwrap().x, origin.x);
        assert!(
            source
                .sample(origin, |id| (id == "a").then_some(away))
                .is_none()
        );
    }

    #[test]
    fn cancels_if_two_same_title_windows_move_before_identification() {
        let origin = own_frame(&properties(), "one").unwrap();
        let mut source = Source::Candidates(vec![("a".into(), origin), ("b".into(), origin)]);
        assert!(
            source
                .sample(origin, |_| Some(Frame { x: 90.0, ..origin }))
                .is_none()
        );
    }
}
