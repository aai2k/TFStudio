"""Compare production automation calls and exported files with the legacy server."""

import argparse
import json
import math
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory


LEGACY_PIN = "7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9"
BAND = {"from": 450, "to": 681, "step": 15}
SURFACE_SCAN = {"start": 410, "end": 695, "step": 18, "angle": 19}
REPORT_METADATA = re.compile(
    rb"(?m)^(TFStudio Process Deposition Report, version: |Output directory:  |"
    rb"\d{2}\.\d{2}\.\d{4} \d{1,2}:)[^\r\n]*"
)


def coating(layer_id, material, thickness):
    return {"id": layer_id, "material": f"builtin:{material}", "thickness": thickness}


def cases(folder):
    design = {
        "id": "production", "name": "Production / QA", "incidentMedium": "Air", "exitMedium": "Air",
        "surfaceMode": "both_independent", "mfEvalMode": "total", "referenceWavelength": 550,
        "substrate": {"material": "builtin:BK7", "thickness": 1.25, "diameterMm": 25},
        "frontLayers": [coating("l3", "SiO2", 2), coating("l2", "TiO2", 45), coating("l1", "MgF2", 125)],
        "backLayers": [coating("b1", "TiO2", 68)],
        "stress": {"depositionTemperatureC": 240},
    }
    same_index_as_chip = dict(
        design, surfaceMode="front_only", mfEvalMode="side", backLayers=[],
        frontLayers=[coating("equal", "SiO2", 90)],
    )
    qualified = dict(design, qualifiers=[{
        "id": "q", "enabled": True, "kind": "T_AT", "lambda": 550,
        "aoi": 0, "pol": "avg", "cmp": "ge", "target": 0.5,
    }])
    export_band = {"from": 490, "to": 510, "step": 5}
    for subfolder in ("res", "csv", "chips"):
        (folder / subfolder).mkdir(parents=True)
    return [
        ("Back-side process on the part", "processSteps", [design, dict(
            BAND, side="back", otherSide="coated", quantity="R", angle=29, pol="p",
        )]),
        ("Interleaved witness-chip process", "processSteps", [design, dict(
            BAND, chips={"plan": [1, 2, 1], "glass": "builtin:SiO2", "witnessRatio": 1.15},
        )]),
        ("Automatic monitor wavelengths", "monitorWorksheet", [design, {
            "chips": {"plan": [1, 2, 1], "witnessRatio": 1.15}, "wavelengths": "auto", "quantity": "R",
        }]),
        ("Back-side worksheet", "monitorWorksheet", [design, {"side": "back", "wavelengths": [550], "angle": 30}]),
        ("Infinite worksheet termination error", "monitorWorksheet", [same_index_as_chip, {
            "chips": {"glass": "builtin:SiO2"},
        }]),
        ("Bilateral stress report", "stress", [design, {}]),
        ("Bilateral graded interfaces", "inhomogeneities", [design, dict(SURFACE_SCAN, interlayers=[
            {"side": "front", "interface": 2, "profile": "sigmoid", "slices": 6},
            {"side": "back", "interface": 0},
        ])]),
        ("Mixed roughness and thinned layers", "roughness", [design, dict(SURFACE_SCAN, sigma=1.5, interfaces=[
            {"side": "front", "interface": 2, "range": "short", "sigma": 3},
            {"side": "back", "interface": 0, "sigma": 0},
        ])]),
        ("Ambiguous interface side", "inhomogeneities", [design, {"interlayers": [{"interface": 1}]}]),
        ("Invalid roughness", "roughness", [design, {"sigma": -1}]),
        ("Graded specification verdict", "inhomogeneities", [qualified, {
            "interlayers": [{"side": "front", "interface": 2}], "start": 500, "end": 600, "step": 25,
        }]),
        ("Per-step RES files", "exportProcess", [design, str(folder / "res"), export_band]),
        ("CSV process table", "exportProcess", [design, str(folder / "csv"), dict(
            export_band, format="csv", files="table",
        )]),
        ("Chip tables with a decimal comma", "exportProcess", [design, str(folder / "chips"), dict(
            export_band, format="txt", files="table", header="conditions", delimiter=";", decimalMark=",",
            chips={"plan": [1, 2, 1]},
        )]),
    ]


def execute(command, selected):
    requests = "".join(
        json.dumps({"id": index, "call": name, "args": args}) + "\n"
        for index, (_, name, args) in enumerate(selected)
    )
    result = subprocess.run(command, input=requests, capture_output=True, encoding="utf-8", timeout=30)
    if result.returncode:
        raise RuntimeError(f"{command[0]} exited {result.returncode}: {result.stderr}")
    hello, *answers = (json.loads(line) for line in result.stdout.splitlines())
    if hello.get("error") or sorted(answer.get("id") for answer in answers) != list(range(len(selected))):
        raise RuntimeError(f"{command[0]} returned an unexpected handshake or reply set: {hello}")
    return sorted(answers, key=lambda answer: answer["id"])


def compare(expected, actual, path="answer"):
    if isinstance(expected, dict) and isinstance(actual, dict) and expected.keys() == actual.keys():
        for key in expected:
            compare(expected[key], actual[key], f"{path}.{key}")
        return
    if isinstance(expected, list) and isinstance(actual, list) and len(expected) == len(actual):
        for i, (left, right) in enumerate(zip(expected, actual)):
            compare(left, right, f"{path}[{i}]")
        return
    if type(expected) in (int, float) and type(actual) in (int, float):
        if math.isclose(expected, actual, rel_tol=1e-8, abs_tol=1e-9) or math.isnan(expected) and math.isnan(actual):
            return
    elif type(expected) is type(actual) and expected == actual:
        return
    raise AssertionError(f"{path}: legacy {repr(expected)[:400]}, Rust {repr(actual)[:400]}")


def compare_exports(expected, actual, legacy_output, rust_output):
    reference = [Path(path).relative_to(legacy_output) for path in expected["result"]]
    exported = [Path(path).relative_to(rust_output) for path in actual["result"]]
    compare(reference, exported, "exported paths")
    for path in reference:
        left = REPORT_METADATA.sub(rb"\1", (legacy_output / path).read_bytes())
        right = REPORT_METADATA.sub(rb"\1", (rust_output / path).read_bytes())
        if left != right:
            raise AssertionError(f"Process report bytes differ for {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", required=True, type=Path, help="Path to the Rust TFStudio executable")
    parser.add_argument("--legacy", required=True, type=Path, help="Path to the pinned legacy checkout")
    parser.add_argument("--node", default="node", help="Node.js executable used by the legacy server")
    args = parser.parse_args()
    legacy = args.legacy.resolve(strict=True)
    app = args.app.resolve(strict=True)
    commit = subprocess.check_output(["git", "-C", str(legacy), "rev-parse", "HEAD"], text=True).strip()
    if commit != LEGACY_PIN:
        parser.error(f"Expected legacy checkout at {LEGACY_PIN}, found {commit}")
    modified = subprocess.check_output([
        "git", "--no-optional-locks", "-C", str(legacy), "status", "--porcelain", "--",
        "src/api", "src/apiServer", "src/utils", "src/constants", "src/components/windows",
        "src/tmmcore.js", "package.json", "package-lock.json",
    ], text=True).strip()
    if modified:
        parser.error(f"Legacy production sources differ from the pinned checkout:\n{modified}")
    with TemporaryDirectory(prefix="tfstudio-production-api-") as temporary:
        root = Path(temporary)
        legacy_output, rust_output = root / "legacy", root / "rust"
        legacy_cases, rust_cases = cases(legacy_output), cases(rust_output)
        reference = execute([args.node, str(legacy / "src" / "apiServer" / "server.js")], legacy_cases)
        replies = execute([str(app), "--api"], rust_cases)
        failures = []
        for (label, name, _), expected, actual in zip(rust_cases, reference, replies):
            try:
                if name == "exportProcess" and "result" in expected and "result" in actual:
                    compare_exports(expected, actual, legacy_output, rust_output)
                else:
                    compare(expected, actual)
            except (AssertionError, KeyError) as failure:
                failures.append(f"{label}: {failure}")
            else:
                print(f"PASS {label}")
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"{len(replies)} production parity cases passed")


if __name__ == "__main__":
    main()
