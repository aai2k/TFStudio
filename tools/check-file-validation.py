"""Check local instrument files and reopen exports with both TFStudio readers."""

import argparse
import csv
import hashlib
import importlib.util
import math
from pathlib import Path
import re
from tempfile import TemporaryDirectory


spec = importlib.util.spec_from_file_location("api_parity", Path(__file__).with_name("check-api-parity.py"))
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)

ANGULAR = ("accurion-", "adap-ellipsometry", "sentech-", "woollam-", "CompleteEase_", "EP4Control_",
           "Single-layer_AR")
HEADER_CORRECTIONS = {
    "adap-ellipsometry-psidel.dat", "avantes-avasoft8-5col.txt", "CompleteEase_2.txt",
    "sentech-spectraray-psidel.txt", "woollam-wvase-multiwavelength.txt",
}
EXPECTED_REFUSALS = {
    "avantes-raw-counts.trt": "detector counts",
    "woollam-wvase-single-wavelength.txt": "angle-only ellipsometry",
}


def header_checks(path, raw, encoding, curves):
    lines = raw.decode(encoding).splitlines()
    name = path.name
    checks = []
    if name == "woollam-wvase-multiwavelength.txt":
        rows = [list(map(float, line.split())) for line in lines[1:] if line.strip()]
        expected = {(quantity, aoi): [[row[0], row[index]] for row in rows if row[1] == aoi]
                    for aoi in {row[1] for row in rows} for quantity, index in (("PSI", 2), ("DEL", 3))}
        actual = {(curve["quantity"], curve["angle"]): list(map(list, zip(curve["wavelength"], curve["values"])))
                  for curve in curves}
        checks.append(("wavelength and sample for each AOI", expected, actual))
    if name.startswith("CompleteEase_"):
        checks.append(("Delta header specifies degrees", [],
                       [curve["angle"] for curve in curves if curve["cosDelta"]]))
        angles = list(map(float, re.findall(r"\d+\.\d+", lines[1].split("\t")[1])))
        first_row = list(map(float, lines[2].split()))
        checks.append(("interleaved Psi/Delta readings and angles",
                       [[angle, first_row[0], first_row[2 * index + offset]]
                        for index, angle in enumerate(angles) for offset in (1, 2)],
                       [[curve["angle"], curve["wavelength"][0], curve["values"][0]] for curve in curves]))
    if name == "sentech-spectraray-psidel.txt":
        _, _, psi_aoi, delta_aoi = lines[0].split()
        x, psi, delta = map(float, lines[1].split())
        checks.append(("angles and first Psi/Delta samples", [[float(psi_aoi), x, psi], [float(delta_aoi), x, delta]],
                       [[curve["angle"], curve["wavelength"][0], curve["values"][0]] for curve in curves]))
    if name == "adap-ellipsometry-psidel.dat":
        samples = [list(map(float, line.split()[1:])) for line in lines[2:] if line.strip()]
        aoi = float(lines[1].split()[-1])
        checks.extend([("Psi in degrees", [aoi, [math.degrees(math.atan(row[1])) for row in samples]],
                        [curves[0]["angle"], curves[0]["values"]]),
                       ("cos Delta retained", [aoi, True, [row[2] for row in samples]],
                        [curves[1]["angle"], curves[1]["cosDelta"], curves[1]["values"]])])
    if name == "filmetrics-semicolon-comma.csv":
        x, y = map(float, lines[1].replace(",", ".").split(";"))
        checks.append(("wavelength nm and fractional reflectance", ["R", 1341, x, y],
                       [curves[0]["quantity"], len(curves[0]["wavelength"]),
                        curves[0]["wavelength"][0], curves[0]["values"][0]]))
    if name == "perkinelmer-1800.dx":
        checks.append(("1/cm to nm and YFACTOR", ["T", 3301, 2500, 1.016],
                       [curves[0]["quantity"], len(curves[0]["wavelength"]),
                        curves[0]["wavelength"][0], curves[0]["values"][0]]))
    if name == "avantes-avasoft8-5col.txt":
        rows = [[float(field) for field in line.split(";")] for line in lines if line.lstrip()[:1].isdigit()]
        checks.append(("only calibrated reflectance", ["R"], [curve["quantity"] for curve in curves]))
        checks.append(("wavelengths and %R from the last column",
                       [[row[0], row[-1] / 100] for row in rows],
                       list(map(list, zip(curves[0]["wavelength"], curves[0]["values"])))))
    if name.startswith("EP4Control_"):
        expected = {}
        for line in lines[2:]:
            roi, x, _, aoi, _, _, _, delta, psi = line.split()
            expected.setdefault(int(roi), []).append([float(x), float(aoi), float(delta), float(psi)])
        for index, (roi, rows) in enumerate(sorted(expected.items())):
            for curve, column in ((curves[index], 2), (curves[index + len(expected)], 3)):
                checks.append((f"ROI {roi} {curve['quantity']}, nm and degrees",
                               [rows[0][1], [row[0] for row in rows], [row[column] for row in rows]],
                               [curve["angle"], curve["wavelength"], curve["values"]]))
    return checks


def instrument_corpus(pair, corpus):
    extensions = (".csv", ".dat", ".dx", ".trt", ".ttt", ".txt")
    files = sorted(path for suffix in extensions for path in corpus.rglob(f"*{suffix}")
                   if path.name.lower() != "readme.txt" and path.parent.name != "ellipsometry-reference")
    failures = 0
    for path in files:
        try:
            failures += check_instrument(pair, corpus, path)
        except AssertionError as error:
            print(f"FAIL {path.relative_to(corpus).as_posix()}: {error}")
            failures += 1
    return failures


def check_instrument(pair, corpus, path):
    raw = path.read_bytes()
    try:
        raw.decode("utf-8")
        encoding = "utf-8"
    except UnicodeDecodeError:
        encoding = "windows-1252"
    label = f"{path.relative_to(corpus).as_posix()} {hashlib.sha256(raw).hexdigest()} {encoding}"
    print(f"FILE {label}")
    read = "readEllipsometryFile" if path.name.startswith(ANGULAR) else "readSpectrumFile"
    expected_refusal = EXPECTED_REFUSALS.get(path.name)
    if expected_refusal or path.name in HEADER_CORRECTIONS:
        reference, candidate = pair.servers
        api.checked_result(reference, read, reference.ask(read, str(path)), lambda result: result)
        answer = candidate.ask(read, str(path))
        if expected_refusal:
            message = answer.get("error", {}).get("message", "")
            assert expected_refusal in message.lower(), f"expected refusal for {expected_refusal}"
            print(f"PASS intentional refusal: {expected_refusal}")
            return 0
        result, _ = api.checked_result(candidate, read, answer, lambda result: result)
    else:
        _, result = pair.call(read, str(path), tolerance=1e-10)
        print("PASS reader parity")
    metadata = {key: value for key, value in result.items() if key != "curves"}
    print(f"  {metadata}")
    for curve in result["curves"]:
        x, y = curve["wavelength"], curve["values"]
        other = {key: value for key, value in curve.items() if key not in ("wavelength", "values", "source")}
        print(f"  {other} {len(x)} points {x[0]:.9g}..{x[-1]:.9g} nm, first/last Y {y[0]:.9g}/{y[-1]:.9g}")
    failures = 0
    for description, expected, actual in header_checks(path, raw, encoding, result["curves"]):
        try:
            api.close(expected, actual, f"{path.name} {description}", 1e-10)
        except AssertionError:
            print(f"FAIL ground truth {path.name} {description}. Expected {str(expected)[:200]}, got {str(actual)[:200]}")
            failures += 1
    return failures


def reopen_measured(pair, data, source, angular, opts):
    read = "readEllipsometryFile" if angular else "readSpectrumFile"
    add = "addMeasuredCurves"
    suffix = "dx" if opts["format"] == "jcamp" else "csv"
    outputs = [data / label / f"{source.stem}.{suffix}" for label in ("js", "rs")]
    for path in outputs:
        path.parent.mkdir(exist_ok=True)
    original = [item["curves"] for item in pair.call(read, str(source))]
    designs = [api.checked_result(server, add, server.ask(add, api.STACK, curves), lambda result: result)[0]
               for server, curves in zip(pair.servers, original)]
    export = "exportMeasuredCurves"
    args = [(item, str(path), opts) for item, path in zip(designs, outputs)]
    pair.call(export, per_server=args)
    texts = [path.read_bytes() for path in outputs]
    pair.refuses(export, designs[0], str(outputs[0]), opts, code="fileExists", keys={"call": export})
    assert texts == [path.read_bytes() for path in outputs], "overwrite refusal changed bytes"
    pair.call(export, per_server=[(item, path, dict(options, overwrite=True)) for item, path, options in args])

    failures = []
    jcamp_conditions = opts["format"] == "jcamp" and any(
        (curve["angle"], curve["pol"]) != (0, "avg") for curve in original[1])
    if not jcamp_conditions and texts[0] != texts[1]:
        failures.append("emitted bytes differ")
    conditions = ("angle", "side", "cosDelta", "deltaConvention") if angular else ("angle", "pol")
    keys = ("quantity", "wavelength", "values", *conditions)
    for writer, path in enumerate(outputs):
        for reader, (server, curves) in enumerate(zip(pair.servers, original)):
            actual, _ = api.checked_result(server, read, server.ask(read, str(path)), lambda result: result)
            if jcamp_conditions and (writer, reader) != (1, 1):
                curves = [dict(curve, angle=0, pol="avg") for curve in curves]
            expected = [api.fields(curve, *keys) for curve in curves]
            reopened = [api.fields(curve, *keys) for curve in actual["curves"]]
            try:
                api.close(expected, reopened, path.name, 1e-7)
            except AssertionError as error:
                explanation = str(error).replace("JavaScript=", "expected=").replace("Rust=", "actual=")
                failures.append(f"{path.parent.name} export reopened in {server.label}: {explanation}")
    assert not failures, "\n  ".join(failures)
    if jcamp_conditions:
        print("Legacy JCAMP-DX export and import use 0 deg avg. Rust export reopened in Rust keeps each curve's conditions.")


def zemax(pair, data):
    design = dict(api.STACK, surfaceMode="both_independent", backLayers=[
        {"id": "back", "material": "MgF2", "thickness": 82.5, "locked": False},
    ])
    save, read, apply = "saveZemaxCoating", "readZemaxCoating", "importZemaxCoating"
    for side in ("front", "back"):
        outputs = [data / label / f"{side}.dat" for label in ("js", "rs")]
        for path in outputs:
            path.parent.mkdir(exist_ok=True)
        pair.call(save, per_server=[(design, str(path), {"side": side}) for path in outputs])
        assert outputs[0].read_bytes() == outputs[1].read_bytes(), f"{side} Zemax bytes differ"
        pair.refuses(save, design, str(outputs[0]), {"side": side}, code="fileExists", keys={"call": save})
        pair.call(save, per_server=[(design, str(path), {"side": side, "overwrite": True}) for path in outputs])
        file_args = [(str(path),) for path in outputs]
        pair.call(read, per_server=file_args)
        layer_key = f"{side}Layers"
        imported = pair.call(apply, per_server=[(design, str(path), {"side": side}) for path in outputs],
                             project=lambda result: api.rows(result["design"], layer_key, "thickness"))
        api.close(api.rows(design, layer_key, "thickness"),
                  api.rows(imported[0]["design"], layer_key, "thickness"), f"{side} thickness in nm", 1e-8)
        pair.call("spectrum", per_server=[(result["design"], {"from": 450, "to": 650, "step": 25,
                                                             "angles": [0, 45]}) for result in imported],
                  project=lambda result: api.fields(result, "lambda", "angles"), tolerance=1e-9)


def wvase_stack(pair, corpus):
    materials = {}
    for name in ("silicon", "silica", "pnipam"):
        with (corpus / "ellipsometry-reference" / f"{name}.csv").open(encoding="utf-8", newline="") as file:
            reader = csv.reader(file)
            next(reader)
            table = [[1000 * float(x), float(n), float(k)] for x, n, k in reader]
        materials[f"wvase:{name}"] = {"id": name, "name": name, "formulaNum": -1,
                                     "interp": "linear", "tabData": sorted(table)}
    design = dict(api.STACK, materials=materials, substrate={"material": "wvase:silicon", "thickness": 1},
                  frontLayers=[{"id": name, "material": f"wvase:{name}", "thickness": nm, "locked": False}
                               for name, nm in (("pnipam", 20), ("silica", 2))])
    lines = (corpus / "woollam-wvase-multiwavelength.txt").read_text(encoding="utf-8").splitlines()
    measured = {(float(x), float(aoi)): (float(psi), float(delta))
                for x, aoi, psi, delta in map(str.split, filter(str.strip, lines[1:]))}
    for sign, expected_delta in (("azzam", 0.71), ("reversed", 62.63)):
        _, result = pair.call("ellipsometry", design, {"from": 600, "to": 700, "step": 100,
                                                      "angles": [50, 55, 60, 65, 70], "deltaConvention": sign},
                              tolerance=1e-8)
        errors = []
        for series in result["angles"]:
            for x, psi, delta in zip(result["wavelength"], series["psi"], series["delta"]):
                measured_psi, measured_delta = measured[x, series["angle"]]
                errors.append((psi - measured_psi, (delta - measured_delta + 180) % 360 - 180))
        psi_rms, delta_rms = [math.sqrt(sum(value ** 2 for value in series) / len(measured))
                              for series in zip(*errors)]
        print(f"  WVASE {sign} RMS Psi {psi_rms:.6f} deg, Delta {delta_rms:.6f} deg")
        api.close([0.07, expected_delta], [psi_rms, delta_rms], sign, 0.005)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("--legacy", type=Path, required=True)
    parser.add_argument("--corpus", type=Path, required=True)
    args = parser.parse_args()
    exe, legacy, corpus = (path.resolve(strict=True) for path in (args.exe, args.legacy, args.corpus))
    api.check_legacy(legacy)
    print(f"JavaScript {api.LEGACY_PIN}, exe SHA-256 {hashlib.sha256(exe.read_bytes()).hexdigest()}", flush=True)
    with TemporaryDirectory(prefix="tfstudio-file-validation-") as tmp:
        data = Path(tmp)
        (data / "Materials").mkdir()
        with api.server(["node", str(legacy / "src/apiServer/server.js"), "--data", str(data)], legacy,
                        "JavaScript", 20) as reference, api.server(
            [str(exe), "--api", "--data", str(data)], exe.parent, "Rust", 20,
        ) as candidate:
            failures = instrument_corpus(api.Pair(reference, candidate), corpus)
            polarized = data / "polarized.csv"
            polarized.write_text("# AOI 35 deg\n# Polarization: s\nWavelength (nm),R\n"
                                 "450,0.041\n550,0.053\n650,0.058\n",
                                 encoding="utf-8")
            filmetrics = corpus / "filmetrics-semicolon-comma.csv"
            angular = corpus / "EllipsometryData/Single-layer_AR_MgF2_3__measured_psi_delta.csv"
            groups = [
                ("WVASE known stack", wvase_stack, (corpus,)),
                ("measured CSV", reopen_measured, (data, filmetrics, False, {"format": "csv", "xUnit": "um"})),
                ("measured JCAMP-DX", reopen_measured, (data, filmetrics, False, {"format": "jcamp"})),
                ("polarized measured CSV", reopen_measured, (data, polarized, False, {"format": "csv"})),
                ("polarized measured JCAMP-DX", reopen_measured, (data, polarized, False, {"format": "jcamp"})),
                ("measured Psi/Delta CSV", reopen_measured, (data, angular, True, {"format": "csv"})),
                ("Zemax", zemax, (data,)),
                ("CODE V", api.codev, (data, legacy)),
            ]
            for label, check, arguments in groups:
                pair = api.Pair(reference, candidate)
                try:
                    check(pair, *arguments)
                except (AssertionError, KeyError) as error:
                    print(f"FAIL {label}: {error}", flush=True)
                    failures += 1
                else:
                    print(f"PASS {label} ({pair.count} comparisons)", flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
