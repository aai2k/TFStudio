"""Check the packaged Windows executable against TFStudio's legacy Python API."""

import argparse
from contextlib import contextmanager
import importlib
import json
import math
import os
from pathlib import Path
from queue import Queue
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
from threading import Event, Thread, Timer


LEGACY_PIN = "7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9"
CHANNELS = ("R", "T", "A", "Rs", "Rp", "Ts", "Tp", "As", "Ap")
CANCEL_SETTINGS = {"method": "dls", "maxIter": 500}
TIMEOUT_SECONDS = 30


def checked_client(legacy):
    def git(*args):
        return subprocess.check_output(["git", "--no-optional-locks", "-C", str(legacy), *args],
                                       text=True).strip()

    assert git("rev-parse", "HEAD") == LEGACY_PIN, f"Expected legacy checkout at {LEGACY_PIN}"
    dirty = git("status", "--porcelain", "--", "python", "src/api", "src/apiServer", "src/utils",
                "src/main/designFile.js", "tests/fixtures/designs", "package.json", "package-lock.json")
    assert not dirty, f"Legacy client, server, or fixture files changed:\n{dirty}"
    # Keep imports read-only even when the checkout already has a Python package cache.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(legacy / "python"))
    return importlib.import_module("tfstudio")


def check_current_client(exe, data):
    source = Path(__file__).resolve().parents[1] / "app/src-tauri/script-runtime/source/python"
    script = """
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import tfstudio

assert Path(tfstudio.__file__).resolve().parents[1] == Path(os.environ["PYTHONPATH"])
with tfstudio.TFStudio(exe=sys.argv[1], data_dir=sys.argv[2]) as tf:
    ar = tf.antireflection_limit(400, 1200, n_l=1.45, n_h=2.35, clusters=10)
    assert abs(ar["rows"][-1]["amotchkinaPercent"] - 0.5687) < 0.0001
    tilted = tf.tilted_admittances(500, 510, materials=["Air"], incident_medium="Air",
                                   angle=60, normalization="modified")
    assert tilted["wavelength"] == [500, 505, 510]
    assert all(abs(n - 1) < 1e-12 for n in tilted["series"][0]["s"]["re"])
    design = tf.new_design(name="Batch")
    worksheet = design.batch_measurements()["worksheet"]
    worksheet["settings"]["thicknessNm"] = 250
    design.set_batch_measurements(worksheet)
    assert design.batch_measurements()["worksheet"]["settings"]["thicknessNm"] == 250
    batch = design.fit_batch_measurements(settings={"thickness_nm": 250})
    assert batch == {"results": [], "completed": 0, "total": 0, "stopped": False}

    design.stack("(HL)^2", H="TiO2", L="SiO2")
    progress = []
    run = design.sample_monte_carlo(runs=4, index_re=0.01, seed=7, threads=1,
                                   progress=lambda p: progress.append(p.trial))
    assert run.n_trials == len(run.trials) == 4 and run.seed == 7
    assert progress == [1, 2, 3, 4] and run.settings["threads"] == 1
    field_view = dict(kind="field", side="front", theta=0, polarization="s",
                      wavelength_nm=550, quantity="amplitude", component="total", x_unit="nm")
    progress.clear()
    field = run.evaluate(field_view, progress=lambda p: progress.append(p.trial))
    assert progress == [0, 1, 2, 3, 4]
    progress.clear()
    assert run.evaluate(field_view, threads=None, progress=lambda p: progress.append(p.trial)) == field
    assert progress == [0, 4]
    assert len(field["layerBounds"]) == 5 and all(count == 4 for count in field["validCounts"])
    stages = []

    def remember_stage(p):
        assert p.stage == p.reported["stage"] and p.stage_done == p.reported["stageDone"]
        stages.append((p.stage, p.stage_done, p.trial, p.total))

    delay = dict(kind="delay", side="front", theta=0, polarization="avg",
                 response="T", quantity="gd", lambda_start=540, lambda_end=550)
    run.evaluate(delay, progress=remember_stage)
    assert stages[0] == ("delayGrid", 0, 0, 4) and ("delayGrid", 4, 2, 4) in stages
    assert ("delayTrials", 0, 2, 4) in stages and stages[-1] == ("delayTrials", 4, 4, 4)
    spectrum = dict(kind="spectrum", side="front", theta=0, polarization="avg",
                    char="R", lambda_start=500, lambda_end=540, lambda_step=20)
    trial = run.evaluate(spectrum, trial=1)
    assert trial["x"] == [500, 520, 540]
    with TemporaryDirectory() as folder:
        path = Path(folder) / "Trial 1.tfs"
        run.trial_design(1, "Trial 1").save(path)
        saved = tf.open_design(path)
        reflectance = saved.spectrum(500, 540, step=20).R
        assert saved.name == "Trial 1" and design.name == "Batch"
        assert len(reflectance) == len(trial["values"])
        assert all(abs(nominal * 100 - value) < 1e-10 for nominal, value in zip(reflectance, trial["values"]))
"""
    subprocess.run([sys.executable, "-B", "-c", script, str(exe), str(data)],
                   cwd=data, env=dict(os.environ, PYTHONPATH=str(source)),
                   check=True, timeout=TIMEOUT_SECONDS)
    print("Passed Python client import, standalone optics, Batch Measurements and Monte Carlo calls")


@contextmanager
def client_deadline(clients, end_by_force):
    # The pinned client's call waits are unbounded. Keep the two child handles so
    # a lost reply can be interrupted without changing the client's request path.
    children = [client._calls._connection._process for client in clients]
    expired = Event()

    def stop_servers():
        expired.set()
        for process in children:
            if process.poll() is None:
                end_by_force(process)

    timer = Timer(TIMEOUT_SECONDS, stop_servers)
    timer.start()
    try:
        yield
    finally:
        timer.cancel()
        timer.join()
        if expired.is_set():
            raise TimeoutError(f"Python client checks exceeded {TIMEOUT_SECONDS} seconds")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def at_path(value, path):
    for key in path.split("."):
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def same_samples(actual, expected, label):
    assert len(actual) == len(expected) and len(expected) > 0, f"{label}: sample count differs"
    for i, (a, b) in enumerate(zip(actual, expected)):
        assert math.isfinite(a) and math.isfinite(b), f"{label} sample {i}: nonfinite value {a}, {b}"
        assert math.isclose(a, b, abs_tol=1e-9, rel_tol=1e-9), f"{label} sample {i}: {a} != {b}"


def compare_spectra(packaged, legacy, case):
    start, end, step = case["spectrum"]
    angles = case["angles"]
    actual = packaged.spectrum(start, end, step=step, angles=angles)
    expected = legacy.spectrum(start, end, step=step, angles=angles)
    assert actual.angles == expected.angles == angles
    assert actual.mode == expected.mode
    assert actual.wavelength == expected.wavelength == list(range(start, end + 1, step))
    for angle in angles:
        at_angle, reference = actual.angle(angle), expected.angle(angle)
        for channel in CHANNELS:
            same_samples(getattr(at_angle, channel), getattr(reference, channel),
                         f"{packaged.name} {angle} degrees {channel}")


def check_material(clients, material_id, catalog, wavelengths):
    packaged, reference = clients
    query = material_id if catalog == "builtin" else catalog
    assert any((m.id, m.catalog) == (material_id, catalog) for m in packaged.materials.find(query))
    actual = packaged.materials[material_id]
    expected = reference.materials[material_id]
    assert (actual.id, actual.name, actual.catalog, actual.range) == (
        expected.id, expected.name, expected.catalog, expected.range)
    for quantity, values, baseline in zip(("n", "k"), actual.nk(wavelengths), expected.nk(wavelengths)):
        same_samples(values, baseline, f"{material_id} {quantity}")


def check_round_trip(tfstudio, clients, fixtures, cases, scratch):
    packaged, legacy = clients
    case = "newer-release-unknown-fields"
    source = fixtures / case / "Newer release AR.tfs"
    original = read_json(source)
    check_material(clients, "MgF2", "builtin", cases[case]["nk"])
    design, reference = packaged.open_design(source), legacy.open_design(source)
    assert design.name == reference.name == original["name"]
    compare_spectra(design, reference, cases[case])
    same_samples(design.spectrum(500, 600, env=1).R,
                 reference.spectrum(500, 600, env=1).R, "explicit base environment reflectance")
    thickness = design.layers[1].thickness + 12.5
    design.layers[1].thickness = reference.layers[1].thickness = thickness
    saved = scratch / "edited AR.tfs"
    design.save(saved)
    first_write = saved.read_bytes()
    design.layers[1].thickness = thickness + 10
    try:
        design.save(saved)
    except tfstudio.TFStudioError as error:
        assert "overwrite=True" in str(error), str(error)
    else:
        raise AssertionError("A save to an existing file should ask for overwrite=True")
    assert saved.read_bytes() == first_write, "A refused save changed the target file"
    reopened = packaged.open_design(saved)
    assert reopened.layers[1].thickness == thickness
    compare_spectra(reopened, reference, cases[case])

    design.save(saved, overwrite=True)
    assert packaged.open_design(saved).layers[1].thickness == thickness + 10
    after = read_json(saved)
    for field in cases[case]["keeps"]:
        assert at_path(after, field) == at_path(original, field), f"Round trip changed {field}"
    assert read_json(source) == original, "The source design changed"
    print("Passed design open, edit, save, reopen, overwrite, field preservation and spectrum parity")


def check_user_catalog(clients, fixtures, cases):
    packaged, legacy = clients
    case = "user-catalog-no-copy"
    check_material(clients, "user_lab:Ta2O5", "user_lab", cases[case]["nk"])
    source = fixtures / case / "Lab Ta2O5 mirror.tfs"
    compare_spectra(packaged.open_design(source), legacy.open_design(source), cases[case])
    print("Passed user catalog material lookup, dispersion and spectrum parity")


def write_refinement_design(path, thicknesses, operand):
    design = {
        "tfs_version": "1.0", "id": path.stem, "name": path.stem,
        "incidentMedium": "Air", "exitMedium": "Air", "surfaceMode": "front_only", "mfEvalMode": "side",
        "substrate": {"material": "BK7", "thickness": 1}, "referenceWavelength": 550,
        "frontLayers": [
            {"id": f"l{i}", "material": ("TiO2", "SiO2")[i % 2], "thickness": thickness, "locked": False}
            for i, thickness in enumerate(thicknesses)
        ],
        "backLayers": [],
        "meritOperands": [{"id": "merit", "enabled": True, "lambdaStart": 450, "lambdaEnd": 650,
                           "aoi": 0, "pol": "avg", "weight": 1, **operand}],
    }
    path.write_text(json.dumps(design), encoding="utf-8")
    return design


def thicknesses(design):
    return [layer.thickness for layer in design.layers]


def check_refinement(tfstudio, packaged, small, long):
    design = packaged.open_design(small)
    original = thicknesses(design)
    progress = []
    run = design.refine("dls", max_iter=20, progress=progress.append)
    assert run.completed is True and progress, run
    assert run.merit < run.initial_merit, run
    answer = thicknesses(design)
    assert len(answer) == len(original) and answer != original, "Completed refinement changed no thicknesses"

    design = packaged.open_design(small)
    stop = tfstudio.Stop()
    stop.stop()
    run = design.refine("dls", max_iter=20, stop=stop)
    assert run.completed is False and run.stop_reason == "stopped", run
    assert thicknesses(design) == original, "Pre-stopped refinement changed the design"

    design = packaged.open_design(long)
    original = thicknesses(design)
    stop = tfstudio.Stop()

    def started(progress):
        if not stop.stopped and progress.iteration is not None and progress.iteration > 0:
            stop.stop()

    run = design.refine("dls", max_iter=CANCEL_SETTINGS["maxIter"], progress=started, stop=stop)
    assert stop.stopped and run.completed is False and run.stop_reason == "stopped", run
    assert thicknesses(design) == original, "In-flight Stop changed the design"
    assert packaged.open_design(small).refine("dls", max_iter=20).completed is True
    print("Passed DLS refinement, pre-stopped and in-flight Stop, and reuse after Stop")


def wait_for_active_run(receive):
    refused = started = False
    while not (refused and started):
        message = receive()
        if message.get("id") == 2:
            assert "running" in message.get("error", {}).get("message", ""), message
            refused = True
        else:
            progress = message.get("progress", {})
            assert message.get("id") == 1 and progress.get("hook") == "onProgress", message
            started |= progress["args"][0].get("iter", 0) > 0


def check_stdio(command, data, long_design, close_timeout):
    env = dict(os.environ)
    env.pop("ELECTRON_RUN_AS_NODE", None)
    with TemporaryFile() as stderr, subprocess.Popen(
        [*command, "--data", str(data)], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=stderr,
        encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as server:
        lines = Queue()

        def read_stdout():
            for line in server.stdout:
                lines.put(line)
            lines.put(None)

        reader = Thread(target=read_stdout, daemon=True)
        reader.start()

        def receive():
            line = lines.get(timeout=TIMEOUT_SECONDS)
            assert line is not None, "Server closed stdout before answering"
            message = json.loads(line)
            assert isinstance(message, dict), f"Unexpected stdout: {line}"
            return message

        def send(*messages):
            server.stdin.write("".join(json.dumps(message) + "\n" for message in messages))
            server.stdin.flush()

        try:
            hello = receive()
            assert hello.get("hello") == "tfstudio-api" and hello.get("protocol") == 1, hello
            assert "error" not in hello and hello.get("version") and hello.get("live") is False, hello
            assert Path(hello["dataDir"]).resolve() == data and hello.get("unreadable") == [], hello
            assert {"openDesign", "saveDesign", "findMaterials", "materialNK", "setLayer", "spectrum",
                    "runHooks", "refine"}.issubset(hello["calls"]), hello

            server.stdin.write('{"id": 99, "call": \n')
            server.stdin.flush()
            malformed = receive()
            assert malformed.get("id", 99) is None, malformed
            assert "one JSON message" in malformed.get("error", {}).get("message", ""), malformed
            send({"id": "unknown", "call": "evaporate"})
            unknown = receive()
            assert unknown.get("id") == "unknown", unknown
            assert unknown.get("error", {}).get("message", "").startswith("unknown call"), unknown
            send({"id": "nonfinite", "call": "materialNK", "args": ["MgF2", [float("nan")]]})
            nonfinite = receive()
            assert nonfinite.get("id") == "nonfinite", nonfinite
            assert "finite numbers" in nonfinite.get("error", {}).get("message", ""), nonfinite

            args = [long_design, CANCEL_SETTINGS]
            first = {"id": 1, "call": "refine", "args": args, "hooks": ["onProgress"]}
            send(first, {"id": 2, "call": "refine", "args": args})
            wait_for_active_run(receive)
            server.stdin.close()
            assert server.wait(timeout=close_timeout) == 0, "Server failed to exit cleanly on EOF"
            reader.join(timeout=TIMEOUT_SECONDS)
            stopped_on_eof = []
            while (line := lines.get(timeout=TIMEOUT_SECONDS)) is not None:
                message = json.loads(line)
                assert message.get("id") == 1, message
                if "result" in message:
                    outcome = message["result"]["result"]
                    assert outcome["completed"] is False and outcome["stopReason"] == "stopped", outcome["stopReason"]
                    stopped_on_eof.append(message["result"]["design"])
                else:
                    assert message.get("progress", {}).get("hook") == "onProgress", message
            assert stopped_on_eof == [long_design], "EOF did not return one stopped refinement with its input design"
        except Exception:
            if server.poll() is None:
                server.kill()
                server.wait(timeout=TIMEOUT_SECONDS)
            stderr.seek(0)
            print(stderr.read().decode("utf-8", errors="replace"), file=sys.stderr)
            raise
    print("Passed protocol hello, refusals, concurrent refinement rejection, stdout and EOF")


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog=(
        f"The legacy source checkout must be at {LEGACY_PIN}, with npm dependencies already installed. "
        "Requires Node.js and Git on PATH. Uses temporary data folders and leaves the checkout read-only."))
    parser.add_argument("exe", type=Path, help="Windows release executable from the package under test")
    parser.add_argument("legacy", type=Path, help="pinned legacy TFStudio source checkout")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run Python with assertions enabled")
    exe, legacy = args.exe.resolve(), args.legacy.resolve()
    if not exe.is_file() or exe.suffix.lower() != ".exe":
        parser.error(f"Expected a Windows release executable at {exe}")
    tfstudio = checked_client(legacy)
    legacy_process = importlib.import_module("tfstudio._process")
    fixtures = legacy / "tests" / "fixtures" / "designs"
    cases = read_json(fixtures / "manifest.json")["fixtures"]
    user_catalog = fixtures / "user-catalog-no-copy" / "catalogs" / "catalog-present" / "user"
    with TemporaryDirectory(prefix="tfstudio-packaged-api-") as tmp:
        scratch = Path(tmp).resolve()
        packaged_data, legacy_data = scratch / "packaged", scratch / "legacy"
        for data in (packaged_data, legacy_data):
            shutil.copytree(user_catalog, data / "Materials" / "user")
        check_current_client(exe, packaged_data)
        small, long = scratch / "small.tfs", scratch / "long.tfs"
        write_refinement_design(small, [25, 40, 110, 85], {"type": "RAV", "target": 0})
        long_design = write_refinement_design(long, [25 + i * 13 % 95 for i in range(60)],
                                              {"type": "TGT", "target": 0.1, "targetEnd": 0.9, "rampPoints": 501})
        with tfstudio.TFStudio(exe, data_dir=packaged_data) as packaged, \
             tfstudio.TFStudio(legacy, data_dir=legacy_data) as reference:
            clients = (packaged, reference)
            with client_deadline(clients, legacy_process.end_by_force):
                check_round_trip(tfstudio, clients, fixtures, cases, scratch)
                check_user_catalog(clients, fixtures, cases)
                check_refinement(tfstudio, packaged, small, long)
        check_stdio([str(exe), "--api"], packaged_data, long_design, legacy_process.CLOSE_WAIT_S)


if __name__ == "__main__":
    main()
