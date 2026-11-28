"""Check the optical results independently of the time spent on each request."""

from math import isclose, isfinite
from statistics import median

from release_benchmark_cases import LEGACY, RUST


SPECTRUM_TOL = 1e-9
MERIT_TOL = 1e-8
THICKNESS_TOL_NM = 1e-5


def result(client, name, *args, **kwargs):
    answer = client.ask(name, *args, **kwargs)
    if "error" in answer:
        raise ValueError(f"{client.label} {name}: {answer['error']}")
    return answer["result"]


def finite(value):
    if type(value) not in (int, float) or not isfinite(value):
        raise ValueError(f"Expected a finite number, got {value!r}")
    return value


def check_energy(values, point_count):
    for pol in ("", "s", "p"):
        channels = [values[quantity + pol] for quantity in "RTA"]
        if any(len(series) != point_count for series in channels):
            raise ValueError(f"Incomplete spectrum for polarization {pol!r}")
        energy_error = max(abs(sum(map(finite, points)) - 1) for points in zip(*channels))
        if energy_error > SPECTRUM_TOL:
            raise ValueError(f"Energy balance differs by {energy_error} for polarization {pol!r}")


def spectrum_check(options, outputs):
    grid = [options["from"] + i * options["step"]
            for i in range(round((options["to"] - options["from"]) / options["step"]) + 1)]
    angles = {str(angle) for angle in options["angles"]}
    maxima = {}
    for version, output in outputs.items():
        if output["lambda"] != grid or set(output["angles"]) != angles:
            raise ValueError(f"{version} returned an unexpected spectrum grid or angle")
        for values in output["angles"].values():
            check_energy(values, len(grid))
    if outputs[LEGACY]["evalMode"] != outputs[RUST]["evalMode"]:
        raise ValueError("Spectrum evaluation modes differ")
    for channel in ("R", "T", "A", "Rs", "Ts", "As", "Rp", "Tp", "Ap"):
        maxima[channel] = max(abs(a - b) for angle in angles for a, b in zip(
            outputs[LEGACY]["angles"][angle][channel], outputs[RUST]["angles"][angle][channel]))
    if max(maxima.values()) > SPECTRUM_TOL:
        raise ValueError(f"Spectrum differences exceed {SPECTRUM_TOL}: {maxima}")
    return {"valid": True, "matched": True, "grid_points": len(grid), "angles": sorted(angles),
            "eval_mode": outputs[RUST]["evalMode"], "max_channel_difference": maxima}


def merit(client, design):
    scores = result(client, "merit", design)
    return {key: finite(scores[key]) for key in ("total", "optical")}


def close(a, b, tolerance=MERIT_TOL):
    return isclose(a, b, abs_tol=tolerance, rel_tol=1e-9)


def scores_agree(scores):
    first = next(iter(scores.values()))
    return all(close(score[key], first[key]) for score in scores.values() for key in first)


def synthesis_constraints(design, options, run):
    # These fixtures grow the front only and start with no locked layers.
    count = sum(not layer.get("locked") for layer in design["frontLayers"])
    limit = options["settings"]["maxLayers"]
    target = options["settings"].get("targetMF", 0)
    issues = []
    if count > limit:
        issues.append(f"{count} free front layers exceed maxLayers={limit}")
    if target > 0 and (run["stopReason"] != "target" or run["mf"] > target):
        issues.append(f"The time-to-target case did not reach {target}")
    return issues


def run_quality(clients, output, case):
    run, design = output["result"], output["design"]
    if run["completed"] is not True:
        raise ValueError(f"Run failed to complete: {run.get('stopReason')}, {run.get('message')}")
    scores = {version: merit(client, design) for version, client in clients.items()}
    reported = finite(run["mf"])
    issues = []
    if not scores_agree(scores):
        issues.append("The two merit evaluators disagree on the returned recipe")
    for version, score in scores.items():
        if not close(reported, score["total"]):
            issues.append(f"Run reported {reported}, {version} scores the returned recipe {score['total']}")
        if run.get("omf") is not None and not close(finite(run["omf"]), score["optical"]):
            issues.append(f"Reported and rescored optical merit differ for {version}")
    work = {key: run[key] for key in ("iter", "iters", "geSteps") if key in run}
    search = run.get("search") or {}
    work.update({key: search[key] for key in ("rounds", "children", "accepted") if key in search})
    recipe = {side: [[layer["material"], finite(layer["thickness"])] for layer in design.get(side, [])]
              for side in ("frontLayers", "backLayers")}
    if case.call == "synthesize":
        issues.extend(synthesis_constraints(design, case.options, run))
    return {"stop": run["stopReason"], "mf": reported, "rescored": scores,
            "work": work, "recipe_nm": recipe, "issues": issues}


def run_check(clients, outputs, case):
    quality = {version: run_quality(clients, output, case) for version, output in outputs.items()}
    valid = not any(run["issues"] for run in quality.values())
    if len(quality) == 1:
        return {"valid": valid, "matched": None, "versions": quality}
    a, b = quality[LEGACY], quality[RUST]
    same = a["stop"] == b["stop"] and a["work"] == b["work"] and close(a["mf"], b["mf"])
    for side, left in a["recipe_nm"].items():
        right = b["recipe_nm"][side]
        same = same and len(left) == len(right) and all(
            x[0] == y[0] and close(x[1], y[1], THICKNESS_TOL_NM) for x, y in zip(left, right))
    return {"valid": valid, "matched": same, "versions": quality}


def timing_summary(samples):
    warm = [sample for sample in samples if sample["stage"] == "warm"]
    if not warm:
        return {}
    summary = {}
    for version in warm[0]["elapsed_ms"]:
        values = [sample["elapsed_ms"][version] for sample in warm]
        summary[version] = {"median_ms": median(values), "min_ms": min(values), "max_ms": max(values)}
    if all(s["quality"]["matched"] is True and s["quality"]["valid"] for s in samples):
        summary["paired_median_2_1_over_2_2"] = median(
            sample["elapsed_ms"][LEGACY] / sample["elapsed_ms"][RUST] for sample in warm)
    return summary
