// WindowServer coordinates and WebKit screen coordinates are both in points.
import AppKit

// Some hosted displays start at 1024 x 768, below the editor's minimum size.
// Only change the ephemeral runner session, and only to a mode it advertises.
func configureRunnerDisplay() {
    let display = CGMainDisplayID()
    guard CGDisplayPixelsWide(display) < 1440,
          let modes = CGDisplayCopyAllDisplayModes(display, nil) as? [CGDisplayMode] else { return }
    let usable = modes.filter { $0.width >= 1440 && $0.height >= 900 && $0.isUsableForDesktopGUI() }
    var config: CGDisplayConfigRef?
    guard let mode = usable.min(by: { $0.width < $1.width }),
          CGBeginDisplayConfiguration(&config) == .success else { return }
    guard CGConfigureDisplayWithDisplayMode(config, display, mode, nil) == .success else {
        CGCancelDisplayConfiguration(config)
        return
    }
    print("Runner display", mode.width, mode.height, CGCompleteDisplayConfiguration(config, .forSession))
}

if CommandLine.arguments[1] == "display" {
    if ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true" { configureRunnerDisplay() }
    print("Desktop bounds", CGDisplayBounds(CGMainDisplayID()))
    exit(0)
}

let pid = pid_t(CommandLine.arguments[1])!
let source = CGEventSource(stateID: .hidSystemState)
var cursor = CGPoint.zero
var held = false

func mouse(_ kind: CGEventType, _ point: CGPoint) {
    let event = CGEvent(mouseEventSource: source, mouseType: kind,
                        mouseCursorPosition: point, mouseButton: .left)!
    event.setIntegerValueField(.mouseEventClickState, value: 1)
    event.setIntegerValueField(.mouseEventDeltaX, value: Int64((point.x - cursor.x).rounded()))
    event.setIntegerValueField(.mouseEventDeltaY, value: Int64((point.y - cursor.y).rounded()))
    event.post(tap: .cghidEventTap)
    cursor = point
}

func windows() -> [[String: Any]] {
    let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                          kCGNullWindowID) as? [[String: Any]] ?? []
    return info.compactMap { window in
        guard window[kCGWindowOwnerPID as String] as? Int32 == pid,
              var bounds = window[kCGWindowBounds as String] as? [String: Any]
        else { return nil }
        bounds["layer"] = window[kCGWindowLayer as String]
        bounds["alpha"] = window[kCGWindowAlpha as String]
        return bounds
    }
}

func send(_ args: [String]) {
    switch args[0] {
    case "activate":
        NSRunningApplication(processIdentifier: pid)?.activate(options: [.activateIgnoringOtherApps])
    case "escape":
        for down in [true, false] {
            CGEvent(keyboardEventSource: source, virtualKey: 53, keyDown: down)?.post(tap: .cghidEventTap)
        }
    case "up":
        mouse(.leftMouseUp, cursor)
        held = false
    case "zoom":
        mouse(.mouseMoved, CGPoint(x: Double(args[1])!, y: Double(args[2])!))
        usleep(100_000)
        CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1,
                wheel1: 3, wheel2: 0, wheel3: 0)?.post(tap: .cghidEventTap)
    case "down", "drag":
        let target = CGPoint(x: Double(args[1])!, y: Double(args[2])!)
        if args[0] == "down" {
            mouse(.mouseMoved, target)
            usleep(100_000)
            mouse(.leftMouseDown, target)
            held = true
        } else {
            let from = cursor
            for i in 1...24 {
                let t = CGFloat(i) / 24
                mouse(.leftMouseDragged, CGPoint(x: from.x + t * (target.x - from.x),
                                                 y: from.y + t * (target.y - from.y)))
                usleep(15_000)
            }
        }
    default:
        precondition(args[0] == "inspect")
    }
}

// Keep the same event source while the test waits for a drop target and takes a screenshot.
while let line = readLine() {
    send(line.split(separator: " ").map(String.init))
    usleep(90_000)
    let visible = windows()
    let reply: [String: Any] = [
        // The always-on-top tab preview can be on a different layer from ordinary tools.
        "frames": visible.filter { ($0["layer"] as? Int) == 0 },
        "allFrames": visible,
        "input": CGPreflightPostEventAccess(), "capture": CGPreflightScreenCaptureAccess()
    ]
    let data = try JSONSerialization.data(withJSONObject: reply)
    print(String(decoding: data, as: UTF8.self))
    fflush(stdout)
}
if held { mouse(.leftMouseUp, cursor) }
