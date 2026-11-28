"""Compare the packaged TFStudio 2.1.0 and 2.2.0 automation services on one machine."""

import argparse
from contextlib import ExitStack
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
from tempfile import TemporaryDirectory
from time import perf_counter_ns

from api_stdio import server
from release_benchmark_cases import LEGACY, RUST, cases
from release_benchmark_results import merit, result, run_check, scores_agree, spectrum_check, timing_summary


ROOT = Path(__file__).resolve().parents[1]
LEGACY_TAG_COMMIT = "2c0e38093533e79433ffa895cd67d66b900b3664"


def sha256(file):
    digest = hashlib.sha256()
    with file.open("rb") as reader:
        for chunk in iter(lambda: reader.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def package_info(exe, version, revision):
    files = {exe.name: sha256(exe)}
    if version == LEGACY:
        for name in ("resources/app.asar", "resources/app.asar.unpacked/build/app/apiServer/server.js",
                     "resources/tmm_kernel.wasm"):
            files[name] = sha256(exe.parent / name)
    return {"executable": exe.name, "source_commit": revision, "sha256": files}


def machine():
    cpu = platform.processor()
    if os.name == "nt":
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
            cpu = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
    return {"cpu": cpu, "logical_cpus": os.cpu_count(), "os": platform.platform(),
            "architecture": platform.machine(), "python": platform.python_version()}


def open_package(stack, exe, version, scratch, timeout):
    profile = scratch / version
    data = profile / "Data"
    (data / "Materials").mkdir(parents=True)
    env = dict(os.environ, TFSTUDIO_USER_DATA_DIR=str(profile), PORTABLE_EXECUTABLE_DIR=str(profile))
    env.pop("ELECTRON_RUN_AS_NODE", None)
    client = stack.enter_context(server([str(exe), "--api", "--data", str(data)], exe.parent,
                                        version, timeout, env=env, leading_blank=version == LEGACY))
    if client.hello.get("version") != version or client.hello.get("wasm") != (version == LEGACY):
        raise ValueError(f"Expected packaged {version}, received {client.hello!r}")
    return client


def sample(case, order, clients, stage):
    outputs, times = {}, {}
    timed = stage != "validation"
    for version in order:
        start = perf_counter_ns() if timed else 0
        outputs[version] = result(clients[version], case.call, case.design, case.options)
        if timed:
            times[version] = (perf_counter_ns() - start) / 1e6
    try:
        quality = (spectrum_check(case.options, outputs) if case.call == "spectrum"
                   else run_check(clients, outputs, case))
    except (ValueError, TypeError, KeyError) as error:
        quality = {"valid": False, "matched": None, "error": str(error)}
    return {"stage": stage, "order": order, "elapsed_ms": times, "quality": quality}


def internal_rows(case, client):
    # History times describe the arrival at a generation, measured inside that run.
    hook = {"needle": "onGeneration", "structural": "onRow", "ge": "onRow"}[case.options["method"]]
    rows = []

    def record(progress):
        row = progress["args"][0]
        if isinstance(row.get("tMs"), (float, int)):
            rows.append({"generation": row.get("genNum"), "mf": row.get("mf"), "t_ms": row["tMs"]})

    result(client, case.call, case.design, case.options, hooks=[hook], on_progress=record)
    return rows


def run_case(case, position, executables, args):
    report = {"name": case.name, "call": case.call, "design": case.design,
              "options": case.options, "versions": case.versions, "samples": []}
    with TemporaryDirectory(prefix="tfstudio-benchmark-") as folder, ExitStack() as stack:
        clients = {v: open_package(stack, executables[v], v, Path(folder), args.timeout) for v in case.versions}
        stages = ["validation"] if args.validate_only else ["first"] + ["warm"] * args.repeats
        for index, stage in enumerate(stages):
            order = list(clients)
            if (position + index) % 2:
                order.reverse()
            report["samples"].append(sample(case, order, clients, stage))
        if case.call != "spectrum":
            report["initial_merit"] = {v: merit(client, case.design) for v, client in clients.items()}
            if not scores_agree(report["initial_merit"]):
                report["error"] = "The releases disagree on the starting total or optical merit"
                for entry in report["samples"]:
                    entry["quality"]["valid"] = False
        report["summary"] = timing_summary(report["samples"])
        if (not args.validate_only and case.call == "synthesize" and case.options["method"] != "deep"):
            report["separate_history_run"] = {v: internal_rows(case, client) for v, client in clients.items()}
    return report


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="list case names and participating releases")
    parser.add_argument("--case", action="append", default=[], help="include a case or case family by prefix")
    parser.add_argument("--legacy", type=Path, help="2.1.0 executable inside its extracted application directory")
    parser.add_argument("--rust", type=Path, help="packaged 2.2.0 executable")
    parser.add_argument("--rust-revision", help="source commit used to build the supplied 2.2.0 executable")
    parser.add_argument("--output", type=Path, help="path for the JSON report")
    parser.add_argument("--workers", type=int, nargs="+", default=[1, 4], help="requested thread counts")
    parser.add_argument("--repeats", type=int, default=6, help="warm samples per release (even number)")
    parser.add_argument("--timeout", type=float, default=180, help="seconds per protocol reply")
    parser.add_argument("--validate-only", action="store_true", help="check each case once without measuring time")
    parser.add_argument("--machine-note", default="", help="power mode and any relevant host conditions")
    args = parser.parse_args()
    if sorted(set(args.workers)) != sorted(args.workers) or min(args.workers) < 1:
        parser.error("--workers must contain unique positive counts")
    if args.repeats < 2 or args.repeats % 2 or args.timeout <= 0:
        parser.error("--repeats must be positive and even (at least two), and --timeout must be positive")
    chosen = [case for case in cases(args.workers) if not args.case or case.name.startswith(tuple(args.case))]
    if not chosen:
        parser.error("no case matched these prefixes")
    if not args.list and not all((args.legacy, args.rust, args.rust_revision, args.output)):
        parser.error("provide --legacy, --rust, --rust-revision and --output")
    return args, chosen


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def main():
    args, chosen = arguments()
    if args.list:
        for case in chosen:
            print(case.name, ", ".join(case.versions))
        return 0
    executables = {LEGACY: args.legacy.resolve(strict=True), RUST: args.rust.resolve(strict=True)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    revisions = {LEGACY: LEGACY_TAG_COMMIT, RUST: git("rev-parse", "--verify", args.rust_revision + "^{commit}")}
    sources = ("benchmark-releases.py", "release_benchmark_cases.py", "release_benchmark_results.py", "api_stdio.py")
    report = {"started_utc": datetime.now(timezone.utc).isoformat(), "runner_commit": git("rev-parse", "HEAD"),
              "runner_sha256": {name: sha256(ROOT / "tools" / name) for name in sources},
              "mode": "validation" if args.validate_only else "timing", "machine": machine(),
              "machine_note": args.machine_note, "warm_repeats": 0 if args.validate_only else args.repeats,
              "packages": {v: package_info(exe, v, revisions[v]) for v, exe in executables.items()},
              "cases": [], "complete": False}
    failed = False
    with args.output.open("x", encoding="utf-8") as output:
        for index, case in enumerate(chosen):
            try:
                test = run_case(case, index, executables, args)
                status = {True: "matched", False: "different endpoint", None: "one release"}
                verdicts = {status[s["quality"]["matched"]] for s in test["samples"] if "error" not in s["quality"]}
                if not all(s["quality"]["valid"] for s in test["samples"]):
                    verdicts.add("quality check failed")
                    failed = True
                print(f"{case.name}  {', '.join(sorted(verdicts))}  {test['summary']}", flush=True)
            except (ValueError, RuntimeError, KeyError, TypeError, OSError) as error:
                failed = True
                test = {"name": case.name, "call": case.call, "design": case.design,
                        "options": case.options, "error": str(error)}
                print(f"{case.name}  ERROR  {error}", flush=True)
            report["cases"].append(test)
            report["complete"] = len(report["cases"]) == len(chosen)
            report["checks_passed"] = not failed
            output.seek(0)
            json.dump(report, output, indent=2, allow_nan=False)
            output.truncate()
            output.flush()
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
