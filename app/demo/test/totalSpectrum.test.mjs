import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { instantiateTmmWasm } from "tmmcore/wasm";
import { makeTotalEvaluator } from "../totalSpectrum.ts";

const bytes = await readFile(new URL(import.meta.resolve("tmmcore/tmm_kernel.wasm")));
const wasm = await instantiateTmmWasm(bytes);
const index = (n, k = 0) => ({ n: [n], k: [k] });
const film = (n, k, d) => ({ ...index(n, k), d });

function whole(incident, substrate, exit, front, back, thickness, angle) {
  return makeTotalEvaluator(wasm, [550], { incident, substrate, layers: front },
    { incident: substrate, substrate: exit, layers: back }, thickness)(angle);
}

function check(spectrum, pol, expected) {
  for (const [i, quantity] of ["R", "T", "A"].entries()) {
    const got = spectrum[quantity + pol][0];
    assert.ok(Math.abs(got - expected[i]) < 2e-13, `${quantity}${pol}: ${got} vs ${expected[i]}`);
  }
}

// Byrnes, tmm 0.2.0: inc_tmm and the sum of inc_absorp_in_each_layer
// over the finite layers. The transverse index is real in all three cases.
test("a lossless coating illuminated from an absorber absorbs zero", () => {
  const result = whole(index(1.5, 0.1), index(1), index(1), [film(2, 0, 100)], [], 1, 0);
  for (const pol of ["s", "p"]) check(result, pol, [0.11978014276305407, 0.8424387486472146, 0]);
});

test("an oblique absorbing substrate attenuates with its complex normal wavevector", () => {
  const result = whole(index(1), index(1.2, 0.5), index(1), [], [], 0.00015, 78);
  check(result, "s", [0.5636130132774261, 0.02898504175410569, 0.40740194496846865]);
  check(result, "p", [0.27150084678507136, 0.048316443524344756, 0.6801827096905838]);
});

test("both coated faces keep the incident transverse index above cutoff", () => {
  const result = whole(index(1.65, 0.08), index(1.2, 0.35), index(1.55, 0.03),
    [film(2.1, 0.02, 100)], [film(1.38, 0, 77)], 0.00023, 58);
  check(result, "s", [0.6076299428304497, 0.005498669633687073, 0.4945642995769075]);
  check(result, "p", [0.16773097465649767, 0.005072985146185663, 0.8820386743624574]);
});
