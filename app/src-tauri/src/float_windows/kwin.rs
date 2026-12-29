//! KWin reports the client frames during a compositor move. GTK's Wayland
//! backend reports (0, 0) for both origins. A missing or ambiguous frame
//! leaves the move entirely with the compositor.
use gtk::gio::{self, DBusConnection};
use gtk::glib::{Variant, variant::ToVariant};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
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

// Older KWin versions omit the PID. GTK uses the program name as the
// Wayland application ID, including when the executable has been renamed.
fn belongs_to_app(info: &Properties, program: Option<&str>) -> bool {
    match info.get("pid") {
        Some(pid) => pid.get::<i32>() == Some(std::process::id() as i32),
        None => program.is_some_and(|name| {
            !name.is_empty() && info.get("resourceClass").and_then(Variant::str) == Some(name)
        }),
    }
}

fn window_info(bus: &DBusConnection, id: &str) -> Option<Properties> {
    let info = query(bus, "/KWin", KWIN, "getWindowInfo", (id,))?.get()?;
    belongs_to_app(&info, gtk::glib::prgname().as_deref()).then_some(info)
}

fn visible_frame(info: &Properties, desktop: &str) -> Option<Frame> {
    if info.get("minimized")?.get::<bool>()? {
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

// The window runner's Activate action carries the UUID used by getWindowInfo.
// The runner appends a numbered suffix when windows share a title.
// A desktop name can match the search as well as the caption. KWin then
// returns two Activate rows for one UUID. Only distinct windows are ambiguous.
fn matching_ids(matches: &Variant, title: &str) -> HashSet<String> {
    matches
        .iter()
        .filter_map(|row| {
            let caption = row.try_child_value(1)?;
            let suffix = caption.str()?.strip_prefix(title)?;
            if !suffix.is_empty() && !suffix.starts_with(" <") {
                return None;
            }
            let action = row.try_child_value(0)?;
            Some(action.str()?.strip_prefix("0_")?.to_owned())
        })
        .collect()
}

fn matching(bus: &DBusConnection, title: &str) -> Option<Vec<(String, Properties)>> {
    if title.is_empty() {
        return None;
    }
    let matches = query(bus, "/WindowsRunner", "org.kde.krunner1", "Match", (title,))?;
    Some(
        matching_ids(&matches, title)
            .into_iter()
            .filter_map(|id| window_info(bus, &id).map(|info| (id, info)))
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
        // Check uniqueness before visibility. Without PIDs, a second instance
        // could otherwise stand in for our minimized main window.
        let [(main, info)] = matching(&bus, main_title)?.try_into().ok()?;
        visible_frame(&info, &desktop)?;
        let tools: Vec<_> = matching(&bus, tool_title)?
            .into_iter()
            .filter_map(|(id, info)| Some((id, visible_frame(&info, &desktop)?)))
            .collect();
        (!tools.is_empty()).then_some(Self {
            label,
            bus,
            main,
            source: Source::Candidates(tools),
        })
    }

    fn sample(&mut self) -> Option<Geometry> {
        let desktop = current_desktop(&self.bus)?;
        let read = |id: &str| visible_frame(&window_info(&self.bus, id)?, &desktop);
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
        let frame = visible_frame(&properties(), "one").unwrap();
        assert_eq!((frame.x, frame.y), (-105.5, 5.0));
        assert!(!moved(frame, Frame { x: -103.0, ..frame }));
        assert!(moved(frame, Frame { y: 30.0, ..frame }));
    }

    #[test]
    fn uses_the_gtk_app_id_only_when_kwin_omits_the_pid() {
        let mut info = properties();
        assert!(belongs_to_app(&info, None));
        info.remove("pid");
        assert!(!belongs_to_app(&info, Some("tfstudio")));
        info.insert("resourceClass".into(), "tfstudio".to_variant());
        assert!(belongs_to_app(&info, Some("tfstudio")));
        assert!(!belongs_to_app(&info, Some("another-app")));
        for pid in [0_i32.to_variant(), "unknown".to_variant()] {
            info.insert("pid".into(), pid);
            assert!(!belongs_to_app(&info, Some("tfstudio")));
        }
    }

    #[test]
    fn counts_a_window_once_when_its_desktop_also_matches_the_title() {
        let matches = vec![
            ("0_main", "TFStudio"),
            ("0_main", "TFStudio"),
            ("0_other", "TFStudio <2>"),
            ("0_tool", "Optical Evaluation"),
            ("1_main", "TFStudio"),
        ]
        .to_variant();
        assert_eq!(
            matching_ids(&matches, "TFStudio"),
            HashSet::from(["main".to_owned(), "other".to_owned()])
        );
    }

    #[test]
    fn ignores_unusable_windows() {
        for (key, value) in [
            ("minimized", true.to_variant()),
            ("width", 0_i32.to_variant()),
            ("height", "unknown".to_variant()),
        ] {
            let mut info = properties();
            info.insert(key.into(), value);
            assert!(visible_frame(&info, "one").is_none());
        }
    }

    #[test]
    fn accepts_the_current_desktop_and_pinned_windows_only() {
        let mut info = properties();
        assert!(visible_frame(&info, "two").is_some());
        assert!(visible_frame(&info, "three").is_none());
        info.insert("desktops".into(), Vec::<String>::new().to_variant());
        assert!(visible_frame(&info, "three").is_some());
    }

    #[test]
    fn follows_the_same_tool_back_to_its_origin_and_cancels_if_it_disappears() {
        let origin = visible_frame(&properties(), "one").unwrap();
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
        let origin = visible_frame(&properties(), "one").unwrap();
        let mut source = Source::Candidates(vec![("a".into(), origin), ("b".into(), origin)]);
        assert!(
            source
                .sample(origin, |_| Some(Frame { x: 90.0, ..origin }))
                .is_none()
        );
    }
}
