"""Common inputs to the packaged spectrum, refinement and synthesis benchmarks."""

from dataclasses import dataclass
import json
from pathlib import Path


CRATES = Path(__file__).resolve().parents[1] / "crates"
LEGACY = "2.1.0"
RUST = "2.2.0"
VERSIONS = (LEGACY, RUST)
REFINERS = ("sqp", "dls", "cg", "newton", "newton-cg", "dls-multi", "de", "sa", "trust-region")


@dataclass
class Case:
    name: str
    call: str
    design: dict
    options: dict
    versions: tuple = VERSIONS


def fixture(name):
    file = CRATES / "tf-design/tests/data/designs" / (name + ".tfs")
    return json.loads(file.read_text(encoding="utf-8"))


def long_mirror():
    mirror = fixture("builtin-bare-ids-qw-mirror")
    layers = mirror["frontLayers"]
    mirror["frontLayers"] = [dict(layer, id=f"bench-{i}")
                             for i, layer in enumerate(layers[:-1] * 5 + layers[-1:])]
    return mirror


def spectrum_cases(short):
    mirror = long_mirror()
    plate = dict(fixture("absorbing-substrate-both-sides-total"), mfEvalMode="total")
    for label, design, low, high in (
        ("two-layer", short, 420, 680), ("51-layer-mirror", mirror, 420, 680),
        ("two-sided-silicon", plate, 850, 1150),
    ):
        for step in (10, 0.5):
            yield Case(f"spectrum/{label}/{step:g}nm", "spectrum", design,
                       {"from": low, "to": high, "step": step, "angles": [0, 45]})
    yield Case("spectrum/user-cone", "spectrum", fixture("cone-user-distribution"),
               {"from": 450, "to": 650, "step": 2, "angles": [0, 15]})


def refinement_cases(workers, design):
    for method in REFINERS:
        parallel = method in ("de", "dls-multi")
        versions = (RUST,) if method == "trust-region" else VERSIONS
        for count in workers if parallel else (1,):
            settings = {"method": method, "maxIter": 12, "threads": count}
            if method in ("sa", "de", "dls-multi"):
                settings["seed"] = 7
            if method == "dls-multi":
                settings.update(nRestarts=4, perturbPct=30)
            yield Case(f"refine/{method}/{count}", "refine", design, settings, versions)


def synthesis_cases(workers, design, pool):
    methods = {
        "needle": {"maxLayers": 6, "refineIter": 10, "targetMF": 0},
        "ge": {"maxLayers": 6, "maxGeCycles": 2, "refineIter": 10, "targetMF": 0},
        "structural": {"maxLayers": 6, "maxIter": 3, "refineIter": 5, "seed": 7, "targetMF": 0},
        "deep": {"maxLayers": 6, "dMin": 20, "seed": 7, "method": {"search": {"rounds": 2, "children": 3}}},
    }
    for method, options in methods.items():
        for count in workers:
            request = {"method": method, "pool": pool, "settings": dict(options, threads=count)}
            yield Case(f"synthesis/{method}/{count}", "synthesize", design, request)
    grouped = dict(design, environments=[{"id": "base"}, {"id": "wet", "incidentMedium": "H2O"}])
    yield Case("synthesis/structural/air-and-water", "synthesize", grouped,
               {"method": "structural", "pool": pool, "settings": dict(methods["structural"], threads=1)})
    yield Case("synthesis/needle/to-0.02", "synthesize", design,
               {"method": "needle", "pool": pool, "settings": dict(methods["needle"], threads=1, targetMF=0.02)})


def long_cases(multiband):
    # Fixed-grid band averages let an independent merit call use the same samples as synthesis.
    bands = [dict(row, type="TAV", flag=-0.5) for row in multiband["ops"]]
    start = dict(multiband["start"], meritOperands=bands)
    yield Case("synthesis/needle/21-layer-multiband", "synthesize", start,
               {"method": "needle", "pool": multiband["pool"],
                "settings": {"threads": 1, "maxLayers": 21, "refineIter": 24, "targetMF": 0}})

    mirror = long_mirror()
    for i, layer in enumerate(mirror["frontLayers"]):
        layer["thickness"] *= 1 + ((7 * i) % 13 - 6) / 200
    mirror["meritOperands"] = [
        {"id": label, "type": kind, "lambdaStart": low, "lambdaEnd": high,
         "aoi": 0, "pol": "avg", "target": 1, "targetEnd": 1, "weight": 1, "enabled": True, "flag": -0.5}
        for label, kind, low, high in (
            ("lower-passband", "TGT", 400, 450), ("reflection", "RGT", 475, 625),
            ("upper-passband", "TGT", 650, 700),
        )
    ]
    yield Case("refine/dls/51-layer-mirror", "refine", mirror, {"method": "dls", "maxIter": 25, "threads": 1})


def cases(workers):
    benchmarks = json.loads((CRATES / "tf-synth/tests/data/benchmark.json").read_text(encoding="utf-8"))
    broadband = next(case for case in benchmarks["synth"] if case["name"] == "ge-bbar")
    start = dict(broadband["start"], meritOperands=broadband["ops"])
    yield from spectrum_cases(start)
    methods = json.loads((CRATES / "tf-refine/tests/data/methods.json").read_text(encoding="utf-8"))
    four_layers = dict(fixture("operand-families"), meritOperands=methods["lists"]["flat"])
    yield from refinement_cases(workers, four_layers)
    yield from synthesis_cases(workers, start, broadband["pool"])
    yield from long_cases(next(case for case in benchmarks["synth"] if case["name"] == "needle-otf4"))
