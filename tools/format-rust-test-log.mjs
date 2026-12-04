import { createInterface } from "node:readline";
import { styleText } from "node:util";

const started = /^\s+Running (?:unittests )?(.+) \((.+)\)$/;
const docTests = /^\s+Doc-tests (\S+)$/;
const result = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; \d+ filtered out; finished in ([\d.]+)s$/;
const progress = /^(?:running \d+ tests?|[.i]+(?:\s+\d+\/\d+)?)?$/;

function suiteName(line) {
    const docs = docTests.exec(line);
    if (docs) return "doc tests " + docs[1];
    const run = started.exec(line);
    if (!run) return null;
    const source = run[1].replaceAll("\\", "/");
    const executable = run[2].replaceAll("\\", "/");
    const crate = /\/build\/([^/]+)\//.exec(executable)?.[1];
    return crate ? crate + "/" + source : source + " (" + executable.split("/").at(-1) + ")";
}

let buildGroup = process.env.GITHUB_ACTIONS === "true";
if (buildGroup) console.log("::group::Compile Rust tests");
function endBuildGroup() {
    if (!buildGroup) return;
    console.log("::endgroup::");
    buildGroup = false;
}

let suite = null;
const total = { passed: 0, failed: 0, ignored: 0 };
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const name = suiteName(line);
    if (name) {
        endBuildGroup();
        if (suite?.header) console.log(suite.header);
        suite = { name, header: line };
        continue;
    }

    const finished = suite && result.exec(line);
    if (finished) {
        const [passed, failed, ignored, measured] = finished.slice(2, 6).map(Number);
        total.passed += passed;
        total.failed += failed;
        total.ignored += ignored;
        const ran = passed + failed + measured;
        const failedSuite = finished[1] === "FAILED";
        const { name: finishedSuite } = suite;
        suite = null;
        if (ran + ignored === 0 && !failedSuite) continue;

        let tag = styleText("yellow", "SKIP");
        if (failedSuite) tag = styleText("red", "FAIL");
        else if (ran > 0) tag = styleText("green", "PASS");
        const duration = Math.round(Number(finished[6]) * 1000).toString().padStart(6) + "ms";
        console.log("  %s  %s  %s (%d passed, %d failed, %d ignored)",
            tag, duration, finishedSuite, passed, failed, ignored);
        continue;
    }

    if (!line && !suite) continue;
    if (suite?.header && progress.test(line)) continue;
    // Keep Cargo diagnostics and the complete output of a failed test.
    if (suite?.header) {
        console.log(suite.header);
        suite.header = null;
    }
    console.log(line);
}

endBuildGroup();
if (suite?.header) console.log(suite.header);
if (total.passed || total.failed || total.ignored) {
    console.log("Rust tests  %d passed, %d failed, %d ignored", total.passed, total.failed, total.ignored);
}
