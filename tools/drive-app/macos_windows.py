"""Drive a packaged TFStudio on an isolated macOS desktop with a native pointer."""

from contextlib import contextmanager
import json
from pathlib import Path
import subprocess
import time


def prepare(data):
    folder = data / "Projects" / "Checks"
    folder.mkdir(parents=True)
    fixtures = Path("crates/tf-design/tests/data/designs")
    for name, fixture in [("Mirror", "builtin-bare-ids-qw-mirror"), ("AR", "environments-media-substrate")]:
        design = json.loads((fixtures / (fixture + ".tfs")).read_text(encoding="utf-8"))
        design["name"] = name
        (folder / (name + ".tfs")).write_text(json.dumps(design), encoding="utf-8")


def center(rect):
    x, y, w, h = rect
    return round(x + w / 2), round(y + h / 2)


def dimensions(frame):
    return [frame["Width"], frame["Height"]]


def under_pointer(frame, position, grip):
    return all(abs(frame[axis] + offset - target) <= 1
               for axis, offset, target in zip(("X", "Y"), grip, position))


def fitted(state):
    plot = state.get("plot")
    return plot and min(plot["drawn"]) > 0 and all(
        abs(a - b) <= 1 for a, b in zip(plot["drawn"], plot["host"]))


class Desktop:
    def __init__(self, app, settings, driver):
        self.app, self.settings, self.driver = app, settings, driver
        self.output = Path("window-checks")
        self.output.mkdir(exist_ok=True)
        self.start = time.monotonic()
        self.failures = []

    def send(self, command, *args):
        print(command, *args, file=self.driver.stdin, flush=True)
        result = self.driver.stdout.readline()
        if not result:
            raise RuntimeError("The macOS pointer driver stopped")
        return json.loads(result)

    def state(self):
        if self.app.poll() is not None:
            raise RuntimeError(f"TFStudio exited with status {self.app.returncode}")
        return json.loads(self.settings.read_text(encoding="utf-8")).get("windowCheck", {})

    def wait(self, name, condition, timeout=8):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            state = self.state()
            if "error" not in state and condition(state):
                return state
            time.sleep(0.1)
        raise TimeoutError(f"{name} timed out. Last sample {state}")

    def record(self, name):
        native = self.send("inspect")
        state = self.state()
        point = dict(step=name, seconds=round(time.monotonic() - self.start, 3), **native, **state)
        print(json.dumps(point))
        with (self.output / "steps.jsonl").open("a") as log:
            print(json.dumps(point), file=log)
        subprocess.run(["screencapture", "-x", str(self.output / (name + ".png"))], check=True)
        return state

    def expect(self, condition, message):
        if not condition:
            self.failures.append(message)
            print("::error::" + message)

    def at(self, rect):
        x, y = center(rect)
        return self.main["X"] + x, self.main["Y"] + y

    def click(self, rect):
        self.send("down", *self.at(rect))
        self.send("up")

    @contextmanager
    def drag(self, start, end):
        self.send("down", *start)
        try:
            self.send("drag", *end)
            yield
        finally:
            self.send("up")

    def design_switch(self):
        state = self.wait("Explorer", lambda s: "Mirror" in s.get("designs", {}), 30)
        self.send("activate")
        for _ in range(200):
            desktop = self.send("inspect")
            if desktop["frames"] and self.state().get("focus"):
                break
        else:
            raise RuntimeError(f"No active TFStudio window on the desktop {desktop}")
        self.main = desktop["frames"][0]
        self.record("explorer")
        if not desktop["input"] or not desktop["capture"]:
            raise RuntimeError(f"Native input or screen capture unavailable {desktop}")
        self.click(state["designs"]["Mirror"])
        state = self.wait("Mirror", lambda s: s.get("toggle") and fitted(s))
        self.click(state["toggle"])
        before = self.wait("Results", lambda s: s.get("value"))
        self.record("mirror")
        self.click(before["designs"]["AR"])
        after = self.wait("AR", lambda s: s.get("value") and s["value"] != before["value"]
                          and s.get("change", {}).get("done") and fitted(s))
        self.record("switched")
        change = after["change"]
        self.expect(after["focus"] and after["explorer"], "Explorer lost focus")
        self.expect(not change["blanks"] and not change["replaced"], "Results or plot disappeared")
        self.click(after["toggle"])
        self.wait("Close Results", lambda s: not s.get("value") and fitted(s))

    def divider(self):
        state = self.state()
        if state["viewport"][0] < 1200 and state.get("hide"):
            self.click(state["hide"])
            state = self.wait("Hide Explorer", lambda s: not s.get("designs") and fitted(s))
        self.send("zoom", *self.at(state["canvas"]))
        time.sleep(0.5)
        before = self.record("zoom")
        zoom = before["plot"]["zoom"]
        self.expect(zoom != [0, 100] and None not in zoom, "Mouse wheel did not zoom the plot")
        x, y = self.at(before["divider"])
        with self.drag((x, y), (x + 80, y)):
            self.record("divider-held")
        time.sleep(0.5)
        after = self.record("divider-released")
        self.expect(after["evaluation"][2] < before["evaluation"][2], "Divider did not resize OE")
        self.expect(fitted(after) and after["plot"]["zoom"] == zoom, "Plot lost fit or zoom")

    def resize(self, floating):
        label = "detached" if floating else "main"
        frame = self.send("inspect")["frames"][0]
        x, y, width, height = (frame[key] for key in ("X", "Y", "Width", "Height"))
        before = self.state()
        if not floating and width <= 1200 and height <= 700:
            print("::warning::Main window fills the entire work area at its minimum size")
            return
        # A detached window can end directly above the Dock. Grab the side away from it.
        if floating:
            start = x + width - 1, y + height // 2
            end = x + width + 60, start[1]
        else:
            start = x + width - 1, y + height - 1
            end = x + width - 92, y + height - 70
        with self.drag(start, end):
            held = self.record(label + "-held")
        time.sleep(0.6)
        after = self.record(label + "-released")
        size = after["floating" if floating else "viewport"]
        native = self.send("inspect")["frames"][0]
        self.expect(dimensions(native) != dimensions(frame), label + " window did not resize")
        self.expect(size == dimensions(native) and fitted(after),
                    label + " window and plot did not settle to the native frame")
        self.expect(before["icon"] and before["icon"] == held["icon"] == after["icon"],
                    "Ribbon icon changed size")
        self.expect(before["plot"]["zoom"] == after["plot"]["zoom"], label + " resize lost zoom")
        if not floating:
            # A moved window must replace the origin read at launch before the next drag.
            title = native["X"] + native["Width"] // 2, native["Y"] + 16
            with self.drag(title, (title[0] + 45, title[1] + 24)):
                pass
            self.main = self.send("inspect")["frames"][0]
            self.expect(self.main["X"] != native["X"], "Main title drag did not move the window")

    def detach(self):
        state = self.state()
        end = self.main["X"] + 180, self.at(state["ribbon"])[1]
        with self.drag(self.at(state["tab"]), end):
            self.wait("Tab drag", lambda s: len(s.get("targets", {})) == 5)
        self.wait("Detach OE", lambda s: s.get("floating") and not s["tab"] and fitted(s))
        time.sleep(0.4)
        frames = self.send("inspect")["frames"]
        self.expect(len(frames) == 2 and frames[1] == self.main, "Expected a new frontmost window")
        expected = [max(420, state["evaluation"][2]), max(340, state["evaluation"][3])]
        self.expect(dimensions(frames[0]) == expected, f"Tear-off should open at {expected}")
        if end[0] - 38 + expected[0] <= state["screen"][0]:
            self.expect(under_pointer(frames[0], end, (38, 12)), "Tear-off missed the pointer")
        self.expect(self.state()["childFocus"], "Detached OE did not receive focus")

    def tab_preview(self):
        state = self.state()
        ribbon = self.main["X"] + 180, self.at(state["ribbon"])[1]

        def preview():
            return next((frame for frame in self.send("inspect")["allFrames"]
                         if under_pointer(frame, ribbon, (38, 12))), {})

        with self.drag(self.at(state["tab"]), self.at(state["editor"])):
            self.wait("Tab preview", lambda s: len(s.get("targets", {})) == 5)
            self.record("tab-preview")
            # Over the ribbon the opaque preview shows only the captured tool.
            self.send("drag", *ribbon)
            self.wait("Opaque tab preview", lambda _: preview().get("alpha") == 1)
            self.record("tab-preview-opaque")
            frame = preview()
            bounds = [str(frame[key]) for key in ("X", "Y", "Width", "Height")]
            check = subprocess.run([self.driver.args[0], "preview", self.output / "tab-preview-opaque.png", *bounds])
            self.expect(check.returncode == 0, "Blank tab preview title or plot")
            self.send("escape")
        self.wait("Cancel tab drag", lambda s: s.get("tab") and not s["targets"] and not preview())
        self.record("tab-cancelled")

    def drop(self, zone):
        frame = self.send("inspect")["frames"][0]
        start = frame["X"] + 60, frame["Y"] + 16
        # A miss leaves the title at the release point. Start the next drag in another direction.
        offset = 300 if start[0] < self.main["X"] + 160 else 100
        end = self.main["X"] + offset, self.at(self.state()["ribbon"])[1]
        with self.drag(start, end):
            state = self.wait("Docking compass", lambda s: len(s.get("targets", {})) == 5)
            if zone != "miss":
                target = "center" if zone == "escape" else zone
                self.send("drag", *self.at(state["targets"][target]))
                self.expect(self.record(zone + "-target").get("lit") == target, "Wrong highlight for " + target)
            else:
                self.record(zone + "-held")
            preview = self.send("inspect")["frames"][0]
            self.expect(0 < preview["alpha"] < 0.5, "Tool covered the docking targets")
            if zone == "escape":
                self.send("escape")
        if zone in ("miss", "escape"):
            self.wait(zone, lambda s: s.get("floating") and not s["targets"])
            frame = self.send("inspect")["frames"][0]
            self.expect(frame["alpha"] == 1, "Tool stayed translucent after " + zone)
            if zone == "miss":
                self.expect(under_pointer(frame, end, (60, 16)), "Window stopped away from the release")
        else:
            state = self.wait(zone, lambda s: s.get("evaluation") and not s["floating"] and fitted(s))
            ox, oy = center(state["evaluation"])
            dx, dy = center(state["editor"])
            placed = {"left": ox < dx, "right": ox > dx, "top": oy < dy,
                      "bottom": oy > dy, "center": state["editor"] == state["evaluation"]}
            self.expect(placed[zone], "Wrong placement for " + zone)
            self.expect(self.send("inspect")["frames"] == [self.main], "Detached window remained open")
        self.record(zone + "-released")

    def run(self):
        self.design_switch()
        self.divider()
        self.resize(False)
        self.tab_preview()
        self.detach()
        self.record("detached")
        self.resize(True)
        for zone in ("miss", "escape", "right", "left", "top", "bottom", "center"):
            if not self.state()["floating"]:
                self.detach()
            self.drop(zone)
        if self.failures:
            raise RuntimeError(", ".join(self.failures))


def check(app, settings, pointer):
    with subprocess.Popen([pointer, str(app.pid)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          text=True) as driver:
        desktop = Desktop(app, settings, driver)
        try:
            desktop.run()
        except Exception:
            desktop.record("failure")
            raise
        finally:
            driver.stdin.close()
