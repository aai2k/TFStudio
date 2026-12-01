import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { processArchive } from "../../demo/processArchive.js";

it("keeps the original paths and text in a browser process export", () => {
    const unzipped = unzipSync(processArchive([
        { subdir: "front", filename: "guide.res", content: "front\n" },
        { subdir: "back/chip-2", filename: "guide.res", content: "back\n" },
        { filename: "измерение.csv", content: "λ,T\n550,0.8\n" },
    ]));
    expect(Object.fromEntries(Object.entries(unzipped).map(([name, data]) => [name, strFromU8(data)]))).toEqual({
        "front/guide.res": "front\n",
        "back/chip-2/guide.res": "back\n",
        "измерение.csv": "λ,T\n550,0.8\n",
    });
});

it("refuses exports that cannot represent every file safely", () => {
    const file = { filename: "guide.res", content: "test" };
    expect(() => processArchive([file, file])).toThrow("same path");
    expect(() => processArchive([{ ...file, subdir: "../outside" }])).toThrow("Invalid export path");
    expect(() => processArchive([])).toThrow("no files");
});
