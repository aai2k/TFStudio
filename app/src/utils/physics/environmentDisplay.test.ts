import { describe, expect, it } from "vitest";
import { environmentContributions, environmentParts, environmentRows } from "./environmentDisplay.js";

const groups = [
  { id: "base", scored: true, mf: 0.1, computed: [0.1, null], errors: [null, null], bandLevels: [null, null], shares: [1, null] },
  { id: "wet", scored: true, mf: 0.2, computed: [null, 0.2], errors: [null, null], bandLevels: [null, 0.01], shares: [null, 1] },
];

describe("the values returned for each environment", () => {
  it("shows the current environment's rows and weights each share by its part of squared merit", () => {
    expect(environmentRows(groups, "wet")?.bandLevels).toEqual([null, 0.01]);
    expect(environmentRows(groups, "off")).toBeNull();
    expect(environmentParts(groups).get("base")).toBeCloseTo(0.2);
    const [dry, wet] = environmentContributions([{}, {}], groups);
    expect(dry).toBeCloseTo(0.2);
    expect(wet).toBeCloseTo(0.8);
  });

  it("leaves shares empty when a scored environment has no merit", () => {
    const incomplete = [groups[0]!, { ...groups[1]!, mf: null }];
    expect(environmentParts(incomplete).size).toBe(0);
    expect(environmentContributions([{}, {}], incomplete)).toEqual([null, null]);
  });
});
