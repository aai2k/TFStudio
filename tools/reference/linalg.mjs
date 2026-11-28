// Records what the linear algebra of the JavaScript TFStudio's second-order refinement steps
// gives on random problems, into crates/tf-refine/tests/data/linalg.json: the Cholesky solve,
// the Steihaug conjugate gradient, the box-constrained quadratic program with its Cauchy point,
// and the trust-region step. The Rust tests read that file, so they run without the JavaScript
// app.
//
//   node tools/reference/linalg.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. The problems are
// drawn from the generator of the JavaScript app (mulberry32) with fixed seeds. A number that is
// not finite is written as null.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-refine', 'tests', 'data', 'linalg.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { makeRng } = await load('src/utils/optimizers/base.js');
const { choleskySolve, steihaugCG, solveBoxQP, boxQPValue, boxCauchyPoint, _matVec } = await load('src/utils/physics/optimizer/linalg.js');
const { boxTrustStep } = await load('src/utils/optimizers/trustRegion/boxStep.js');

const finite = v => (Number.isFinite(v) ? v : null);
const rng = makeRng(20261120);
const uniform = (a, b) => a + (b - a) * rng();

const matrix = (n, fill) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => fill(i, j)));

// A symmetric positive definite matrix B B^T + shift I, its entries of a size of `scale`.
function spd(n, scale, shift) {
    const b = matrix(n, () => uniform(-1, 1) * scale);
    return matrix(n, (i, j) => b[i].reduce((s, v, k) => s + v * b[j][k], 0) + (i === j ? shift : 0));
}

// A symmetric matrix of either sign of curvature.
function symmetric(n, scale) {
    const a = matrix(n, () => uniform(-1, 1) * scale);
    return matrix(n, (i, j) => 0.5 * (a[i][j] + a[j][i]));
}

const vector = (n, scale) => Array.from({ length: n }, () => uniform(-1, 1) * scale);
const SIZES = [1, 2, 3, 5, 8, 12, 20];

const cholesky = [];
for (const n of SIZES) {
    for (let k = 0; k < 4; k++) {
        const a = k === 3 ? symmetric(n, 2) : spd(n, 2, 0.1);
        const b = vector(n, 3);
        const x = choleskySolve(a, b);
        cholesky.push({ a, b, x: x ? x.map(finite) : null });
    }
}

const steihaug = [];
for (const n of SIZES) {
    for (let k = 0; k < 6; k++) {
        const h = k % 2 === 0 ? spd(n, 2, 0.1) : symmetric(n, 2);
        const g = vector(n, 4);
        const delta = [0.1, 1, 10][k % 3];
        const maxIter = Math.min(n, 25);
        steihaug.push({ h, g, delta, maxIter, z: steihaugCG(v => _matVec(h, v), g, delta, maxIter).map(finite) });
    }
}

const box = [];
for (const n of SIZES) {
    for (let k = 0; k < 8; k++) {
        const h = spd(n, 2, 0.05);
        const g = vector(n, 3);
        const lo = Array.from({ length: n }, () => (rng() < 0.15 ? 0 : -uniform(0.05, 2)));
        const hi = Array.from({ length: n }, () => (rng() < 0.15 ? 0 : uniform(0.05, 2)));
        const qp = solveBoxQP(h, g, lo, hi);
        const cauchy = boxCauchyPoint(h, g, lo, hi);
        box.push({
            h, g, lo, hi,
            qp: qp ? { delta: qp.delta.map(finite), converged: qp.converged } : null,
            cauchy: cauchy.map(finite),
            cauchyValue: finite(boxQPValue(h, g, cauchy)),
        });
    }
}

const trust = [];
for (const n of SIZES) {
    for (let k = 0; k < 10; k++) {
        const b = k % 3 === 0 ? spd(n, 2, 0.05) : symmetric(n, 2);
        const g = vector(n, 3);
        const delta = [0.3, 2, 20][k % 3];
        const lo = Array.from({ length: n }, () => Math.min(0, Math.max(-uniform(0, 5), -delta)));
        const hi = Array.from({ length: n }, () => Math.max(0, Math.min(uniform(0, 5), delta)));
        const { s, q } = boxTrustStep(b, g, { lo, hi, delta });
        trust.push({ b, g, lo, hi, delta, s: s.map(finite), q: finite(q) });
    }
}

const text = JSON.stringify({
    source: `Written by tools/reference/linalg.mjs from TFStudio ${jsVersion}. choleskySolve, steihaugCG, solveBoxQP with ` +
        'boxCauchyPoint, and boxTrustStep on random problems.',
    cholesky, steihaug, box, trust,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cholesky.length} Cholesky, ${steihaug.length} Steihaug, ${box.length} box, ${trust.length} trust-region problems`);
