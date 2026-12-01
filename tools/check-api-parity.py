"""Compare selected direct stdio calls against the pinned JavaScript API."""

import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from api_stdio import server


LEGACY_PIN = "7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9"
STACK = {
    "id": "parity-design",
    "name": "API parity",
    "incidentMedium": "Air",
    "exitMedium": "Air",
    "substrate": {"material": "BK7", "thickness": 1},
    "surfaceMode": "front_only",
    "referenceWavelength": 550,
    "frontLayers": [
        {"id": "outer", "material": "SiO2", "thickness": 67.25, "locked": False},
        {"id": "inner", "material": "TiO2", "thickness": 39.75, "locked": False},
    ],
    "backLayers": [],
}
MERIT = [
    {"id": "reflection", "type": "RAV", "lambdaStart": 450, "lambdaEnd": 650, "target": 0, "weight": 1}
]
CHECKS = [
    {"id": "reflection", "kind": "R_AVG", "lambdaStart": 450, "lambdaEnd": 650, "cmp": "le", "target": 0.3,
     "enabled": True},
    {"id": "count", "kind": "LAYER_COUNT", "cmp": "le", "target": 2, "enabled": True},
]
MEASURED_T = {"name": "Bench T", "quantity": "T", "angle": 35, "pol": "p",
              "wavelength": [450, 500, 550, 610, 670], "values": [0.94, 0.93, 0.92, 0.95, 0.97]}
MEASURED_BLOCK_FIELDS = ("type", "enabled", "curveName", "quantity", "aoi", "pol", "gridMode",
                         "sampleLambdas", "sampleTargets", "weight")
NUMERIC = (int, float)


def check_legacy(legacy):
    def git(*args):
        return subprocess.check_output(
            ["git", "--no-optional-locks", "-C", str(legacy), *args],
            encoding="utf-8",
        ).strip()

    commit = git("rev-parse", "HEAD")
    if commit != LEGACY_PIN:
        raise RuntimeError(f"Legacy HEAD is {commit}, expected {LEGACY_PIN}")
    # The headless server imports no docking UI.
    dirty = git("status", "--porcelain", "--untracked-files=no", "--", ".", ":(exclude)src/components/docking/**")
    if dirty:
        raise RuntimeError(f"Legacy API checkout contains local changes:\n{dirty}")


def fields(data, *keys):
    return {key: data[key] for key in keys}


def rows(data, key, *keys):
    return [fields(row, *keys) for row in data[key]]


def close(legacy, rust, path, absolute):
    if type(legacy) in NUMERIC and type(rust) in NUMERIC:
        if math.isclose(legacy, rust, abs_tol=absolute, rel_tol=1e-11):
            return
    elif type(legacy) is type(rust):
        close_same_type(legacy, rust, path, absolute)
        return
    raise AssertionError(f"{path} differs: JavaScript={str(legacy)[:240]}, Rust={str(rust)[:240]}")


def close_same_type(legacy, rust, path, absolute):
    if isinstance(legacy, list):
        if len(legacy) != len(rust):
            raise AssertionError(f"{path} length differs: JavaScript={len(legacy)}, Rust={len(rust)}")
        for index, (left, right) in enumerate(zip(legacy, rust)):
            close(left, right, f"{path}[{index}]", absolute)
    elif isinstance(legacy, dict):
        if legacy.keys() != rust.keys():
            raise AssertionError(f"{path} keys differ: JavaScript={list(legacy)}, Rust={list(rust)}")
        for name, value in legacy.items():
            close(value, rust[name], f"{path}.{name}", absolute)
    elif legacy != rust:
        raise AssertionError(f"{path} differs: JavaScript={legacy!r}, Rust={rust!r}")


def checked_result(server, name, answer, project):
    if "error" in answer:
        raise AssertionError(f"{server.label} refused {name}: {answer['error']}")
    result = answer["result"]
    try:
        return result, project(result)
    except (IndexError, KeyError, TypeError) as error:
        raise AssertionError(f"{server.label} {name} returned an unexpected result shape: {error}") from error


class Pair:
    def __init__(self, legacy, rust):
        self.servers = (legacy, rust)
        self.count = 0

    def call(self, name, *args, project=lambda data: data, tolerance=1e-11, per_server=None, **extra):
        requests = (args, args) if per_server is None else per_server
        answers = [server.ask(name, *arguments, **extra) for server, arguments in zip(self.servers, requests)]
        (left, selected_left), (right, selected_right) = [
            checked_result(server, name, answer, project) for server, answer in zip(self.servers, answers)
        ]
        close(selected_left, selected_right, name, tolerance)
        self.count += 1
        return left, right

    def refuses(self, name, *args, code, keys):
        for server in self.servers:
            answer = server.ask(name, *args)
            error = answer.get("error", {})
            if error.get("code") != code:
                raise AssertionError(f"{server.label} {name}: expected {code}, got {answer!r}")
            close(keys, fields(error["fields"], *keys), f"{server.label}.{name}.error.fields", 0)
        self.count += 1


def design(pair):
    select_setup = lambda result: {
        **fields(result, "name", "surfaceMode", "referenceWavelength"),
        "substrate": result["substrate"]["material"],
    }
    pair.call("newDesign", {"name": "Checker", "substrate": "SiO2", "referenceWavelength": 600},
              project=select_setup)
    pair.call("setDesignSetup", STACK, {"referenceWavelength": 633}, project=select_setup)
    form = pair.call("stackFromFormula", STACK, {"formula": "(HL)^2", "symbols": {"H": "Ta2O5"}},
                     project=lambda result: rows(result, "frontLayers", "material", "thickness"))
    if len(form[0]["frontLayers"]) != 4:
        raise AssertionError("Expected the formula to produce four layers")


def edits(pair):
    select = lambda result: rows(result, "frontLayers", "material", "thickness", "locked")
    pair.call("insertLayer", STACK, {"material": "MgF2", "thickness": 23, "index": 1}, project=select)
    pair.call("deleteLayer", STACK, {"index": 0}, project=select)
    pair.call("scaleThicknesses", STACK, {"factor": 0.97}, project=select)
    pair.call("quantize", STACK, {"mode": "step", "value": 0.5}, project=select)
    perturbed = pair.call("perturb", STACK, {"percent": 5, "seed": 8},
                          project=lambda result: [result["seed"], select(result["design"])])
    if select(perturbed[0]["design"]) == select(STACK):
        raise AssertionError("A nonzero perturbation left every thickness unchanged")
    pair.refuses("flipLayers", STACK, {"side": "back"}, code="closedSide",
                 keys={"call": "flipLayers", "side": "back", "surfaceMode": "front_only"})


def environments(pair):
    select = lambda result: [fields(result["environments"][0], "id"),
                             fields(result["environments"][1], "id", "name", "incidentMedium")]
    wet = pair.call("addEnvironment", STACK, {"name": "Under water", "incidentMedium": "H2O"}, project=select)
    readings = pair.call("environments", per_server=[(item,) for item in wet])
    if len(readings[0]) != 2 or readings[0][-1]["incidentMedium"] != "H2O":
        raise AssertionError("Expected the second environment to use water")
    pair.refuses("removeEnvironment", wet[0], 3, code="unknownEnvironment",
                 keys={"call": "removeEnvironment", "environment": 3, "numbers": [1, 2], "ids": ["base", "env2"]})


def optics(pair):
    select = lambda result: {"lambda": result["lambda"],
                             **fields(result["angles"]["35"], "R", "T", "A", "Rs", "Rp", "Ts", "Tp")}
    spectrum = pair.call("spectrum", STACK, {"from": 450, "to": 650, "step": 25, "angles": [35]},
                         project=select)
    selected = select(spectrum[0])
    if len(selected["lambda"]) != 9 or max(selected["R"]) <= min(selected["R"]):
        raise AssertionError("Expected nine wavelengths and a varying reflectance")
    for reflection, transmission, absorption in zip(selected["R"], selected["T"], selected["A"]):
        close(1, reflection + transmission + absorption, "energy balance", 1e-12)
    pair.call("layerThicknesses", STACK)


def scoring(pair):
    fitted = pair.call("setMerit", STACK, MERIT, project=lambda result: rows(
        result, "meritOperands", "id", "type", "lambdaStart", "lambdaEnd", "target", "weight"))
    scored = pair.call("merit", per_server=[(item,) for item in fitted], project=lambda result: {
        **fields(result, "total", "optical"),
        "rows": rows(result, "rows", "type", "value", "target", "weight"),
    }, tolerance=1e-10)
    if not 0 < scored[0]["total"] < 1:
        raise AssertionError("Expected a nonzero reflectance merit")
    specified = pair.call("setSpecification", STACK, CHECKS, project=lambda result: rows(
        result, "qualifiers", "kind", "cmp", "target", "enabled"))
    verdict = pair.call("checkSpecification", per_server=[(item,) for item in specified],
                        project=lambda result: {
                            **fields(result, "passed", "passing", "total", "mode"),
                            "rows": rows(result, "rows", "kind", "value", "passed", "margin"),
                        }, tolerance=1e-10)
    if verdict[0]["total"] != 2 or not verdict[0]["rows"][1]["passed"]:
        raise AssertionError("Expected both checks evaluated and the layer count to pass")
    pair.refuses("checkSpecification", STACK, code="noSpecification", keys={"call": "checkSpecification"})


def production(pair):
    steps = pair.call("processSteps", STACK, {
        "from": 450, "to": 650, "step": 25, "chips": {"layersPerChip": 1, "witnessRatio": 1.2},
    }, project=lambda result: {
        **fields(result, "mode", "quantity", "wavelength", "bare"),
        "steps": rows(result, "steps", "step", "layer", "material", "thickness", "chip", "values"),
    }, tolerance=1e-10)
    if [entry["chip"] for entry in steps[0]["steps"]] != [1, 2]:
        raise AssertionError("Expected one layer per chip")
    pair.call("monitorWorksheet", STACK, {"chips": {"layersPerChip": 1}, "wavelengths": [550, 550]},
              project=lambda result: {
                  **fields(result, "mode", "runLength"),
                  "rows": rows(result, "rows", "step", "layer", "chip", "material", "wavelength", "signal"),
                  "chips": rows(result, "chips", "chip", "wavelength", "initialLevel", "steps"),
              }, tolerance=1e-9)


def measurement_files(pair, data):
    table = data / "Reflectance.csv"
    table.write_text("Wavelength (um);Reflectance (%)\n0,45;4,12\n0,55;5,31\n0,65;6,45\n", encoding="utf-8")
    spectrum, _ = pair.call("readSpectrumFile", str(table), {"angle": 30, "pol": "s"})
    curve = spectrum["curves"][0]
    close([450, 550, 650], curve["wavelength"], "spectrum wavelengths in nm", 1e-12)
    close([0.0412, 0.0531, 0.0645], curve["values"], "reflectance as fractions", 1e-12)

    polarized = data / "Polarized.csv"
    polarized.write_text(
        "Wavelength (nm),Rs at 35 deg,Rp at 35 deg\n450,0.041,0.025\n550,0.053,0.036\n650,0.058,0.039\n",
        encoding="utf-16",
    )
    pair.call("readSpectrumFile", str(polarized), {"angle": 5, "pol": "p"})

    angular = data / "Ellipsometry.txt"
    angular.write_text("Wavelength (nm),Psi,Delta\n450,24.9,242.6\n550,20.7,218.4\n650,18.1,189.5\n",
                       encoding="utf-8")
    angles, _ = pair.call("readEllipsometryFile", str(angular))
    assert [curve["quantity"] for curve in angles["curves"]] == ["PSI", "DEL"]
    pair.call("readEllipsometryFile", str(angular), {
        "angle": 55, "side": "back", "deltaConvention": "reversed", "quantities": ["DEL", "PSI"],
    })

    added, _ = pair.call("addMeasuredCurves", STACK, [curve], project=lambda result: rows(
        result, "measuredCurves", "name", "quantity", "x", "y"))
    jcamp = data / "Reflectance.dx"
    answer = pair.servers[0].ask("exportMeasuredCurves", added, str(jcamp), {"format": "jcamp"})
    checked_result(pair.servers[0], "exportMeasuredCurves", answer, lambda result: result)
    pair.call("readSpectrumFile", str(jcamp))
    pair.refuses("readSpectrumFile", str(jcamp), {"quantity": "R"}, code="unknownOption",
                 keys={"call": "readSpectrumFile", "option": "quantity"})

    pulse = data / "Pulse.csv"
    pulse.write_text("Wavelength (um),Intensity,Phase (rad)\n0.80,1.0,0.05\n0.76,0.25,0.1\n0.84,0.2,-0.06\n",
                     encoding="utf-8")
    stored, _ = pair.call("setPulseSpectrum", STACK, str(pulse), project=lambda result: result["pulseSpectrum"])
    close({"xUnit": "um", "rows": [[0.76, 0.25, 0.1], [0.80, 1.0, 0.05], [0.84, 0.2, -0.06]],
           "source": "Pulse.csv"}, stored["pulseSpectrum"], "pulse file keeps source units and phase", 1e-12)


def measurement_comparison(pair, data):
    curve = {"name": "Transmission", "quantity": "T", "angle": 35, "pol": "p",
             "wavelength": [450, 500, 550, 610, 670], "values": [0.94, 0.93, 0.92, 0.95, 0.97]}
    pair.call("measuredDifference", STACK, curve)
    pair.call("measuredDifference", STACK, curve, {"grid": "uniform", "step": 10, "db": True, "levelFree": True})
    cone = {"enabled": True, "halfAngleDeg": 12, "distribution": "user", "gridPoints": 15,
            "userTable": [{"theta": 0, "intensity": 100}, {"theta": 6, "intensity": 80},
                          {"theta": 12, "intensity": 40}]}
    pair.call("measuredDifference", dict(STACK, cone=cone), curve, {"levelFree": True}, tolerance=1e-9)
    psi = dict(curve, name="Psi", quantity="PSI", pol="avg", angle=60, values=[10, 12, 15, 14, 13])
    pair.call("measuredDifference", STACK, psi, {"grid": "thinned", "thinEvery": 3}, tolerance=1e-8)
    delta = dict(curve, name="Wrapped delta", quantity="DEL", pol="avg", angle=60,
                 values=[178, -179, -170, -150, 160], deltaConvention="reversed")
    pair.call("measuredDifference", STACK, delta, {"grid": "uniform", "step": 20}, tolerance=1e-8)

    file = data / "Comparison spectrum.csv"
    file.write_text("Wavelength (nm),R,T\n450,0.04,0.94\n550,0.05,0.93\n650,0.06,0.92\n", encoding="utf-8")
    pair.call("measuredDifference", STACK, str(file), {"curve": 1, "angle": 35, "pol": "p"})
    pair.refuses("measuredDifference", STACK, curve, {"grid": "fine"}, code="badValue",
                 keys={"call": "measuredDifference", "option": "grid", "value": "fine"})


def measured_merit_view(result):
    return {
        **fields(result, "total", "optical"),
        "rows": rows(result, "rows", "type", "value", "target", "weight", "error"),
    }


def measured_scoring(pair):
    held = pair.call("addMeasuredCurves", STACK, MEASURED_T, project=lambda result: rows(
        result, "measuredCurves", "name", "quantity", "aoi", "pol", "x", "y"))
    project_fit = lambda result: rows(result, "meritOperands", *MEASURED_BLOCK_FIELDS)
    linear = pair.call("fitMeasured", per_server=[(item, MEASURED_T["name"]) for item in held], project=project_fit)
    linear_merit = pair.call("merit", per_server=[(item,) for item in linear],
                            project=measured_merit_view, tolerance=1e-9)
    linear_difference = pair.call("measuredDifference", STACK, MEASURED_T)
    for merit, difference in zip(linear_merit, linear_difference):
        close(difference["rms"], merit["rows"][0]["value"], "linear MCURVE RMS", 1e-9)

    grid = {"grid": "uniform", "step": 25, "db": True}
    fitted = pair.call("fitMeasured", per_server=[
        (item, MEASURED_T["name"], dict(grid, output="replace", weight=2)) for item in linear
    ], project=project_fit)
    requests = []
    for item, fit in zip(held, fitted):
        block, = fit["meritOperands"]
        close(item["measuredCurves"][0]["id"], block["curveId"], "MCURVE curve reference", 0)
        ppef = {"id": "ppef", "type": "PPEF", "refId": block["id"], "target": 0.05, "weight": 3}
        requests.append((fit, [dict(block, levelFree=True), ppef]))
    rated = pair.call("setMerit", per_server=requests, project=lambda result: rows(
        result, "meritOperands", "type", "target", "weight"))
    scored = pair.call("merit", per_server=[(item,) for item in rated],
                       project=measured_merit_view, tolerance=1e-9)
    compared = pair.call("measuredDifference", STACK, MEASURED_T, dict(grid, levelFree=True), tolerance=1e-9)
    for merit, difference in zip(scored, compared):
        block, ppef = merit["rows"]
        close(difference["rms"], block["value"], "level-free MCURVE RMS in dB", 1e-9)
        close(difference["ppef"], ppef["value"], "PPEF against the fitted grid", 1e-9)
        if ppef["value"] <= ppef["target"]:
            raise AssertionError("Expected the PPEF row to exceed its target and contribute to the merit")


def angular_measured_scoring(pair):
    delta = dict(MEASURED_T, name="Bench Delta", quantity="DEL", angle=60, pol="avg",
                 values=[178, -179, -170, -20, 30], deltaConvention="reversed")
    held = pair.call("addMeasuredCurves", STACK, delta, project=lambda result: rows(
        result, "measuredEllipsometry", "name", "quantity", "aoi", "side", "deltaConvention", "x", "y"))
    grid = {"grid": "uniform", "step": 25}
    fitted = pair.call("fitMeasured", per_server=[(item, delta["name"], grid) for item in held],
                       project=lambda result: rows(result, "meritOperands", *MEASURED_BLOCK_FIELDS,
                                                   "side", "deltaConvention"))
    scored = pair.call("merit", per_server=[(item,) for item in fitted],
                       project=measured_merit_view, tolerance=1e-8)
    compared = pair.call("measuredDifference", STACK, delta, grid, tolerance=1e-8)
    for merit, difference in zip(scored, compared):
        close(difference["rms"], merit["rows"][0]["value"], "wrapped Delta MCURVE RMS in degrees", 1e-8)
        if abs(difference["design"][-1] - difference["measured"][-1]) <= 180:
            raise AssertionError("Expected the last Delta sample to require a wrapped residual")


def ppef_specification(pair):
    held = pair.call("addMeasuredCurves", STACK, MEASURED_T, project=lambda result: rows(
        result, "measuredCurves", "name", "quantity", "aoi", "pol", "x", "y"))
    requests = [(item, [{"kind": "PPEF", "cmp": "le", "target": limit, "enabled": True,
                        "curveId": item["measuredCurves"][0]["id"]} for limit in (0.5, 0.01)]) for item in held]
    specified = pair.call("setSpecification", per_server=requests, project=lambda result: rows(
        result, "qualifiers", "kind", "cmp", "target", "enabled"))
    project_verdict = lambda result: {
        **fields(result, "passed", "passing", "total", "mode"),
        "rows": rows(result, "rows", "kind", "value", "unit", "passed", "margin", "reason"),
    }
    verdicts = pair.call("checkSpecification", per_server=[(item,) for item in specified],
                         project=project_verdict, tolerance=1e-9)
    compared = pair.call("measuredDifference", STACK, MEASURED_T)
    for verdict, difference in zip(verdicts, compared):
        close([True, False], [row["passed"] for row in verdict["rows"]], "PPEF pass and fail", 0)
        for row in verdict["rows"]:
            close(difference["ppef"], row["value"], "PPEF on the original measured grid", 1e-9)
    pair.call("checkSpecification", per_server=[(dict(item, measuredCurves=[]),) for item in specified],
              project=project_verdict)


def cone_merit(pair):
    # A narrow Fabry-Perot passband exercises adaptive angular quadrature and
    # the off-grid extremum search. Its point row must keep its own node counts.
    low = ("SiO2", 560 / 4 / 1.46)
    high = ("TiO2", 560 / 4 / 2.35)
    mirror = [high, low] * 7
    layers = [*mirror, low, low, *reversed(mirror)]
    design = dict(STACK, cone={"enabled": True, "halfAngleDeg": 20, "distribution": "uniform", "gridPoints": 15},
                  frontLayers=[{"id": f"film-{i}", "material": material, "thickness": thickness, "locked": False}
                               for i, (material, thickness) in enumerate(layers)])
    point = {"id": "point", "type": "T", "lambdaStart": 556.75, "lambdaEnd": 556.75, "target": 0, "weight": 1}
    band = {"lambdaStart": 550, "lambdaEnd": 565, "flag": -0.08, "weight": 1}
    rows = [point, dict(band, id="peak", type="TMX", target=1),
            dict(band, id="peak-nm", type="MXWT", target=557, aoi=15),
            dict(band, id="average", type="RAV", target=0.1, aoi=15, pol="s")]

    def score(operands):
        saved = pair.call("setMerit", design, operands,
                          project=lambda result: [row["type"] for row in result["meritOperands"]])
        return pair.call("merit", per_server=[(item,) for item in saved],
                         project=measured_merit_view, tolerance=1e-8)

    alone, together = score([point]), score(rows)
    for single, combined in zip(alone, together):
        close(single["rows"][0]["value"], combined["rows"][0]["value"], "cone row isolation", 0)
        if not all(math.isfinite(row["value"]) for row in combined["rows"]):
            raise AssertionError("Expected finite coned point, band, and extremum rows")


def grouped_synthesis(pair):
    # All four methods must score the changed recipe in both material systems.
    design = dict(STACK, frontLayers=[
        {"id": f"group-{i}", "material": "TiO2" if i % 2 == 0 else "SiO2", "thickness": thickness}
        for i, thickness in enumerate((24, 32, 110, 92))
    ], environments=[
        {"id": "base"},
        {"id": "wet", "incidentMedium": "H2O", "substrate": {"material": "Al2O3"}},
        {"id": "edge", "thicknessFactors": {"TiO2": 0.9}, "materialSwaps": {"SiO2": "MgF2"}},
    ])
    design["meritOperands"] = [
        dict(id=f"r{wavelength}", type="R", enabled=True, lambdaStart=wavelength,
             aoi=angle, pol="avg", target=0, weight=weight)
        for wavelength, angle, weight in ((480, 0, 1), (560, 20, 2), (640, 0, 1))
    ] + [
        {"id": "wet-t", "type": "T", "enabled": True, "lambdaStart": 520, "aoi": 0,
         "pol": "avg", "target": 0.99, "weight": 1, "env": "wet"},
        {"id": "wet-value", "type": "OPVA", "enabled": True, "refId": "wet-t", "target": 1, "weight": 1},
        {"id": "base-r", "type": "R", "enabled": True, "lambdaStart": 600, "aoi": 0,
         "pol": "avg", "target": 0, "weight": 1, "env": "base"},
    ]
    base = pair.call("merit", design, project=lambda result: result["total"])
    runs = {
        "needle": {"maxLayers": 6},
        "ge": {"maxLayers": 6, "maxGeCycles": 1},
        "structural": {"seed": 11, "maxIter": 6, "refineIter": 5},
        "deep": {"dMin": 20, "maxLayers": 6, "seed": 7, "method": {"search": {"rounds": 2, "children": 3}}},
    }
    for method, settings in runs.items():
        answers = pair.call("synthesize", design, {
            "method": method, "pool": ["TiO2", "SiO2", "MgF2"], "settings": dict(settings, threads=1),
        }, project=lambda answer: answer["result"]["completed"])
        for server, initial, answer in zip(pair.servers, base, answers):
            final = checked_result(server, "merit", server.ask("merit", answer["design"]),
                                   lambda result: result["total"])[1]
            if not answer["result"]["completed"] or not final < initial["total"]:
                raise AssertionError(f"{server.label} {method} did not lower grouped merit: {answer['result']}")
            close(final, answer["result"]["mf"], f"{server.label} {method} reported grouped merit", 1e-10)


def codev(pair, data, legacy):
    sample_dir = legacy / "tests" / "reference" / "codev"
    samples = sorted([*sample_dir.glob("*.seq"), *sample_dir.glob("*.mul")])
    assert len(samples) == 15, f"expected the 15 legacy CODE V samples, got {len(samples)}"
    for sample in samples:
        pair.call("readCodevCoating", str(sample))

    outputs = []
    for name in ("jscodev", "rustcodev"):
        folder = data / name
        folder.mkdir()
        outputs.append(folder / "stack.seq")
    opts = {"from": 450, "to": 650, "step": 25, "angles": [0, 45], "wavelength": 550}
    half_digit = dict(STACK["frontLayers"][0], thickness=62.03125)
    for_export = dict(STACK, frontLayers=[half_digit, *STACK["frontLayers"][1:]])
    pair.call("saveCodevCoating", per_server=[(for_export, str(path), opts) for path in outputs])
    assert outputs[0].read_bytes() == outputs[1].read_bytes(), "CODE V export bytes differ"
    pair.refuses("saveCodevCoating", STACK, str(outputs[0]), opts, code="fileExists",
                 keys={"call": "saveCodevCoating"})
    pair.call("saveCodevCoating", per_server=[(for_export, str(path), dict(opts, overwrite=True)) for path in outputs])
    pair.call("readCodevCoating", per_server=[(str(path),) for path in outputs])

    imported = pair.call("importCodevCoating", per_server=[(STACK, str(path)) for path in outputs],
                         project=lambda result: {
                             "warnings": result["warnings"],
                             "layers": rows(result["design"], "frontLayers", "thickness", "locked"),
                         })
    scan = fields(opts, "from", "to", "step", "angles")
    pair.call("spectrum", per_server=[(result["design"], scan) for result in imported],
              project=lambda result: fields(result, "lambda", "angles"), tolerance=1e-9)
    pair.call("importCodevCoating", dict(STACK, surfaceMode="both_independent"), str(sample_dir / "tfs_ar4.mul"),
              {"side": "back"}, project=lambda result: {
                  "warnings": result["warnings"],
                  "front": rows(result["design"], "frontLayers", "material", "thickness", "locked"),
                  "back": rows(result["design"], "backLayers", "thickness", "locked"),
              })


def edge_filters(pair):
    options = {"a": "builtin:SiO2", "b": "builtin:TiO2", "periods": 3}
    normal, _ = pair.call("edgeFilter", STACK, options)
    assert len(normal["solutions"]) == 2 and normal["solutions"][0]["c"] is None
    pair.call("edgeFilter", STACK, dict(options, angle=45, edge=620, **{"pass": "long"}), tolerance=1e-9)

    select_stack = lambda result: rows(result, "frontLayers", "material", "thickness", "locked")
    pair.call("applyEdgeFilter", STACK, dict(options, mode="replace"), project=select_stack)
    pair.call("applyEdgeFilter", STACK, dict(options, mode="append", solution=1), project=select_stack)
    pair.refuses("applyEdgeFilter", STACK, dict(options, mode="new"), code="badValue",
                 keys={"call": "applyEdgeFilter", "option": "mode", "value": "new"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path, help="TFStudio candidate executable")
    parser.add_argument("--legacy", type=Path, required=True, help="legacy checkout at the pinned commit")
    parser.add_argument("--node", default="node", help="Node executable for the legacy API server")
    parser.add_argument("--timeout", type=float, default=20, help="seconds to allow for each response")
    args = parser.parse_args()
    if not math.isfinite(args.timeout) or args.timeout <= 0:
        parser.error("--timeout must be a positive finite number")
    legacy = args.legacy.resolve(strict=True)
    exe = args.exe.resolve(strict=True)
    check_legacy(legacy)
    failures = []
    with TemporaryDirectory(prefix="tfstudio-api-parity-") as temporary:
        data = Path(temporary)
        (data / "Materials").mkdir()
        with server([args.node, str(legacy / "src/apiServer/server.js"), "--data", str(data)], legacy,
                    "JavaScript", args.timeout) as reference, server(
            [str(exe), "--api", "--data", str(data)], exe.parent, "Rust", args.timeout
        ) as candidate:
            expected = set(reference.hello["calls"])
            actual = set(candidate.hello["calls"])
            missing = expected - actual
            if missing:
                failures.append("advertised calls")
                print(f"FAIL advertised calls: missing legacy calls {sorted(missing)}", file=sys.stderr)
            else:
                print(f"PASS advertised calls ({len(expected)} legacy calls)", flush=True)
            if extensions := sorted(actual - expected):
                print(f"Rust extensions: {', '.join(extensions)}", flush=True)
            groups = (design, edits, environments, optics, scoring, production,
                      measurement_files, measurement_comparison, measured_scoring, angular_measured_scoring,
                      ppef_specification, cone_merit, grouped_synthesis, codev, edge_filters)
            extra_args = {measurement_files: (data,), measurement_comparison: (data,), codev: (data, legacy)}
            for group in groups:
                pair = Pair(reference, candidate)
                try:
                    group(pair, *extra_args.get(group, ()))
                except (AssertionError, IndexError, KeyError, RuntimeError, TypeError) as error:
                    failures.append(group.__name__)
                    print(f"FAIL {group.__name__} after {pair.count} comparisons: {error}", file=sys.stderr)
                else:
                    print(f"PASS {group.__name__} ({pair.count} comparisons)", flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
