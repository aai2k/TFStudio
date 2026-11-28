import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const listen = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/event", () => ({ listen }));

import {
  type DesignEdit,
  appInfo,
  editDesign,
  gradualEvolution,
  listMaterials,
  materialCurves,
  meritValues,
  needleSynthesis,
  newDesign,
  onRefinement,
  openDesignDialog,
  opticalSpectrum,
  saveDesign,
  saveDesignAs,
  startRefinement,
  startupState,
  stopRefinement,
} from "./index";

describe("backend", () => {
  beforeEach(() => invoke.mockReset());

  it("asks Rust for the app info through the app_info command", async () => {
    invoke.mockResolvedValue({ name: "TFStudio", version: "0.1.0" });
    await expect(appInfo()).resolves.toEqual({ name: "TFStudio", version: "0.1.0" });
    expect(invoke).toHaveBeenCalledWith("app_info");
  });

  it("calls the command of each design function and gives back what Rust answers", async () => {
    const calls: [() => Promise<unknown>, string][] = [
      [startupState, "startup_state"],
      [newDesign, "new_design"],
      [openDesignDialog, "open_design_dialog"],
      [saveDesign, "save_design"],
      [saveDesignAs, "save_design_as"],
      [listMaterials, "list_materials"],
    ];
    for (const [call, command] of calls) {
      invoke.mockReset();
      invoke.mockResolvedValue({ answer: command });
      await expect(call()).resolves.toEqual({ answer: command });
      expect(invoke).toHaveBeenCalledWith(command);
    }
  });

  it("sends the material id as the id argument", async () => {
    invoke.mockResolvedValue({ id: "builtin:SiO2", wavelengthsNm: [] });
    await expect(materialCurves("builtin:SiO2")).resolves.toEqual({ id: "builtin:SiO2", wavelengthsNm: [] });
    expect(invoke).toHaveBeenCalledWith("material_curves", { id: "builtin:SiO2" });
  });

  it("sends the spectrum request as the request argument", async () => {
    const request = { lambdaStartNm: 400, lambdaEndNm: 800, lambdaStepNm: 0.5, anglesDeg: [0, 45] };
    invoke.mockResolvedValue({ mode: "front", wavelengthsNm: [], angles: [] });
    await expect(opticalSpectrum(request)).resolves.toEqual({ mode: "front", wavelengthsNm: [], angles: [] });
    expect(invoke).toHaveBeenCalledWith("optical_spectrum", { request });
  });

  it("sends an edit as the edit argument", async () => {
    const edit: DesignEdit = { kind: "removeLayers", side: "back", ids: ["l-1"] };
    invoke.mockResolvedValue({ design: {}, newLayerId: null });
    await expect(editDesign(edit)).resolves.toEqual({ design: {}, newLayerId: null });
    expect(invoke).toHaveBeenCalledWith("edit_design", { edit });
  });

  it("sends the request of each computation as the request argument", async () => {
    const calls: [(request: never) => Promise<unknown>, string][] = [
      [meritValues as (request: never) => Promise<unknown>, "merit_values"],
      [needleSynthesis as (request: never) => Promise<unknown>, "needle_synthesis"],
      [gradualEvolution as (request: never) => Promise<unknown>, "gradual_evolution"],
      [startRefinement as (request: never) => Promise<unknown>, "start_refinement"],
    ];
    for (const [call, command] of calls) {
      invoke.mockReset();
      invoke.mockResolvedValue({ answer: command });
      const request = { design: {} } as never;
      await expect(call(request)).resolves.toEqual({ answer: command });
      expect(invoke).toHaveBeenCalledWith(command, { request });
    }
  });

  it("stops a run by its number and hears its messages as they come", async () => {
    invoke.mockResolvedValue(true);
    await expect(stopRefinement(3)).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("stop_refinement", { run: 3 });

    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    const heard: unknown[] = [];
    await expect(onRefinement((event) => heard.push(event))).resolves.toBe(unlisten);
    const [name, callback] = listen.mock.calls[0] as [string, (message: { payload: unknown }) => void];
    expect(name).toBe("refinement");
    const message = { kind: "started", run: 3, seed: null };
    callback({ payload: message });
    expect(heard).toEqual([message]);
  });});