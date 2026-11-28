// The only place the UI talks to Rust. Every Tauri command has one typed function
// here; nothing else in `src/` imports from `@tauri-apps`.

import { invoke } from "@tauri-apps/api/core";
import { type UnlistenFn, listen } from "@tauri-apps/api/event";
import type { AdmittanceRequest } from "./types/AdmittanceRequest";
import type { AdmittanceView } from "./types/AdmittanceView";
import type { AppInfo } from "./types/AppInfo";
import type { BenchmarkEvent } from "./types/BenchmarkEvent";
import type { BenchmarkRequest } from "./types/BenchmarkRequest";
import type { CharacterizationEvent } from "./types/CharacterizationEvent";
import type { CharacterizationRequest } from "./types/CharacterizationRequest";
import type { ColorRequest } from "./types/ColorRequest";
import type { ColorView } from "./types/ColorView";
import type { DelayRequest } from "./types/DelayRequest";
import type { DelayView } from "./types/DelayView";
import type { DesignEdit } from "./types/DesignEdit";
import type { DesignView } from "./types/DesignView";
import type { Edited } from "./types/Edited";
import type { EllipsometryRequest } from "./types/EllipsometryRequest";
import type { EllipsometryView } from "./types/EllipsometryView";
import type { FieldRequest } from "./types/FieldRequest";
import type { FieldView } from "./types/FieldView";
import type { GradualRequest } from "./types/GradualRequest";
import type { GradualRunRequest } from "./types/GradualRunRequest";
import type { GradualView } from "./types/GradualView";
import type { MaterialCurves } from "./types/MaterialCurves";
import type { MaterialList } from "./types/MaterialList";
import type { MeritRequest } from "./types/MeritRequest";
import type { MeritView } from "./types/MeritView";
import type { NeedleRequest } from "./types/NeedleRequest";
import type { NeedleRunRequest } from "./types/NeedleRunRequest";
import type { NeedleView } from "./types/NeedleView";
import type { RefinementEvent } from "./types/RefinementEvent";
import type { RefinementRequest } from "./types/RefinementRequest";
import type { SpectrumRequest } from "./types/SpectrumRequest";
import type { SpectrumView } from "./types/SpectrumView";
import type { DeepRunRequest } from "./types/DeepRunRequest";
import type { Startup } from "./types/Startup";
import type { StructuralRunRequest } from "./types/StructuralRunRequest";
import type { SynthesisEvent } from "./types/SynthesisEvent";

export type { AdmittanceRequest, AdmittanceView, AppInfo, ColorRequest, ColorView, DelayRequest, DelayView, DesignEdit, DesignView, Edited, EllipsometryRequest, EllipsometryView, FieldRequest, FieldView, GradualRequest, GradualView, MaterialCurves, MaterialList, MeritRequest, MeritView, NeedleRequest, NeedleView, RefinementEvent, RefinementRequest, SpectrumRequest, SpectrumView, Startup };
export type { GradualRow } from "./types/GradualRow";
export type { MeritRowView } from "./types/MeritRowView";
export type { GenerationView } from "./types/GenerationView";
export type { DeepRunRequest, GradualRunRequest, NeedleRunRequest, StructuralRunRequest, SynthesisEvent };
export type { DeepHeldView } from "./types/DeepHeldView";
export type { DeepLayerView } from "./types/DeepLayerView";
export type { DeepStepView } from "./types/DeepStepView";
export type { StructuralRowView } from "./types/StructuralRowView";
export type { StructuralStepView } from "./types/StructuralStepView";
export type { SeedRequest } from "./types/SeedRequest";
export type { ActivityView } from "./types/ActivityView";
export type { RefinementLayers } from "./types/RefinementLayers";
export type { SynthLayer } from "./types/SynthLayer";
export type { AdmittancePlane } from "./types/AdmittancePlane";
export type { AdmittancePoint } from "./types/AdmittancePoint";
export type { AdmittancePolarizationChoice } from "./types/AdmittancePolarizationChoice";
export type { AdmittanceSideChoice } from "./types/AdmittanceSideChoice";
export type { AngleColor } from "./types/AngleColor";
export type { ArcView } from "./types/ArcView";
export type { BoundaryKind } from "./types/BoundaryKind";
export type { BoundaryRow } from "./types/BoundaryRow";
export type { LocusMarksView } from "./types/LocusMarksView";
export type { LocusPolarizationView } from "./types/LocusPolarizationView";
export type { LocusView } from "./types/LocusView";
export type { AngleSpectrum } from "./types/AngleSpectrum";
export type { ColorIlluminant } from "./types/ColorIlluminant";
export type { ColorObserver } from "./types/ColorObserver";
export type { ColorPolarization } from "./types/ColorPolarization";
export type { ColorResponse } from "./types/ColorResponse";
export type { ColorUv } from "./types/ColorUv";
export type { ColorXy } from "./types/ColorXy";
export type { LocusMark } from "./types/LocusMark";
export type { PlanckianMark } from "./types/PlanckianMark";
export type { Curves } from "./types/Curves";
export type { DeltaConventionChoice } from "./types/DeltaConventionChoice";
export type { EllipsometryMode } from "./types/EllipsometryMode";
export type { EllipsometrySideChoice } from "./types/EllipsometrySideChoice";
export type { DelayPolarization } from "./types/DelayPolarization";
export type { DelayResponse } from "./types/DelayResponse";
export type { DelaySide } from "./types/DelaySide";
export type { FieldCurve } from "./types/FieldCurve";
export type { FieldLayerView } from "./types/FieldLayerView";
export type { FieldPolarizationChoice } from "./types/FieldPolarizationChoice";
export type { FieldSideChoice } from "./types/FieldSideChoice";
export type { MaskedPoint } from "./types/MaskedPoint";
export type { OutsideBand } from "./types/OutsideBand";
export type { DormantReason } from "./types/DormantReason";
export type { EvaluationMode } from "./types/EvaluationMode";
export type { DormantView } from "./types/DormantView";
export type { Follows } from "./types/Follows";
export type { LayerView } from "./types/LayerView";
export type { MaterialInfo } from "./types/MaterialInfo";
export type { MaterialRef } from "./types/MaterialRef";
export type { Side } from "./types/Side";
export type { SurfaceMode } from "./types/SurfaceMode";
export type { ThicknessUnit } from "./types/ThicknessUnit";

/** Name and version of the running app. */
export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

/** The design the app opened with, or why the file it was given would not open. */
export function startupState(): Promise<Startup> {
  return invoke<Startup>("startup_state");
}

/** Opens a bare substrate with no file behind it. */
export function newDesign(): Promise<DesignView> {
  return invoke<DesignView>("new_design");
}

/** Asks for a design file and opens it. Null when the dialog is cancelled. */
export function openDesignDialog(): Promise<DesignView | null> {
  return invoke<DesignView | null>("open_design_dialog");
}

/** Saves the open design to its file, asking for one first when it has none. Null when cancelled. */
export function saveDesign(): Promise<DesignView | null> {
  return invoke<DesignView | null>("save_design");
}

/** Asks where to save the open design and saves it there. Null when cancelled. */
export function saveDesignAs(): Promise<DesignView | null> {
  return invoke<DesignView | null>("save_design_as");
}

/** Makes one edit to the open design. Rejects with the reason when Rust refuses it. */
export function editDesign(edit: DesignEdit): Promise<Edited> {
  return invoke<Edited>("edit_design", { edit });
}

/** The material library the pickers list. */
export function listMaterials(): Promise<MaterialList> {
  return invoke<MaterialList>("list_materials");
}

/** n and k of a library material over its range. Rejects when the library has no such material. */
export function materialCurves(id: string): Promise<MaterialCurves> {
  return invoke<MaterialCurves>("material_curves", { id });
}

/** R, T and A of the open design over a wavelength range at each angle. Rejects with the reason when Rust cannot compute it. */
export function opticalSpectrum(request: SpectrumRequest): Promise<SpectrumView> {
  return invoke<SpectrumView>("optical_spectrum", { request });
}

/** Phase, group delay, GDD, TOD and CDC of one coating of the open design over a wavelength range. Rejects with the reason when Rust cannot compute it. */
export function delaySpectrum(request: DelayRequest): Promise<DelayView> {
  return invoke<DelayView>("delay_spectrum", { request });
}

/** The colour of the open design at each angle, with the loci the chromaticity diagrams are drawn from. Rejects with the reason when Rust cannot compute it. */
export function colorReport(request: ColorRequest): Promise<ColorView> {
  return invoke<ColorView>("color_report", { request });
}

/** The admittance loci of one coating of the open design and the table of their boundaries, or null where that coating has no layer. Rejects with the reason when Rust cannot compute it. */
export function admittanceDiagram(request: AdmittanceRequest): Promise<AdmittanceView | null> {
  return invoke<AdmittanceView | null>("admittance_diagram", { request });
}

/** Psi and Delta of one coating of the open design against wavelength or against angle. Rejects with the reason when Rust cannot compute it. */
export function ellipsometry(request: EllipsometryRequest): Promise<EllipsometryView> {
  return invoke<EllipsometryView>("ellipsometry", { request });
}

/** The electric field through one coating of the open design, or null where that coating has no layer. Rejects with the reason when Rust cannot compute it. */
export function electricField(request: FieldRequest): Promise<FieldView | null> {
  return invoke<FieldView | null>("electric_field", { request });
}

/** The value of each merit function row on a design, each row's share of the merit, and the MF and OMF. The design is the one the request carries. */
export function meritValues(request: MeritRequest): Promise<MeritView> {
  return invoke<MeritView>("merit_values", { request });
}

/** Grows a design by needle optimization against its merit function rows and reports the generations and the layers it ends on. Rejects with the reason when it cannot run. */
export function needleSynthesis(request: NeedleRequest): Promise<NeedleView> {
  return invoke<NeedleView>("needle_synthesis", { request });
}

/** Grows a design by gradual evolution against its merit function rows and reports the history and the layers it ends on. Rejects with the reason when it cannot run. */
export function gradualEvolution(request: GradualRequest): Promise<GradualView> {
  return invoke<GradualView>("gradual_evolution", { request });
}

/** Starts a refinement run on a thread of its own and gives its number at once; its messages come to `onRefinement`. Rejects with the reason when the settings or the design cannot be taken. */
export function startRefinement(request: RefinementRequest): Promise<number> {
  return invoke<number>("start_refinement", { request });
}

/** Asks run `run` to stop. It ends between iterations with the best design it had, which its last message carries. False where no such run is going. */
export function stopRefinement(run: number): Promise<boolean> {
  return invoke<boolean>("stop_refinement", { run });
}

/** Hears the messages of every refinement run as they come, the last of each saying how it ended. Resolves to the function that stops listening. */
export function onRefinement(handler: (event: RefinementEvent) => void): Promise<UnlistenFn> {
  return listen<RefinementEvent>("refinement", (message) => handler(message.payload));
}

/** Starts a needle run on a thread of its own and gives its number at once; its messages come to `onSynthesis`. Rejects with the reason when the design or the settings cannot be taken. */
export function startNeedle(request: NeedleRunRequest): Promise<number> {
  return invoke<number>("start_needle", { request });
}

/** Starts a gradual evolution run on a thread of its own and gives its number at once; its messages come to `onSynthesis`. Rejects with the reason when the design or the settings cannot be taken. */
export function startGradual(request: GradualRunRequest): Promise<number> {
  return invoke<number>("start_gradual", { request });
}

/** Starts a structural optimization run on a thread of its own and gives its number at once; its messages come to `onSynthesis`. Rejects with the reason when the design or the settings cannot be taken. */
export function startStructural(request: StructuralRunRequest): Promise<number> {
  return invoke<number>("start_structural", { request });
}

/** Starts a deep synthesis run on a thread of its own and gives its number at once; its messages come to `onSynthesis`. Rejects with the reason when the design or the settings cannot be taken. */
export function startDeep(request: DeepRunRequest): Promise<number> {
  return invoke<number>("start_deep", { request });
}

/** Asks the synthesis run `run` to stop. It ends between iterations; the generations it had accepted were reported. False where no such run is going. */
export function stopSynthesis(run: number): Promise<boolean> {
  return invoke<boolean>("stop_synthesis", { run });
}

/** Hears the messages of every synthesis run as they come, the last of each saying how it ended. Resolves to the function that stops listening. */
export function onSynthesis(handler: (event: SynthesisEvent) => void): Promise<UnlistenFn> {
  return listen<SynthesisEvent>("synthesis", (message) => handler(message.payload));
}

/** Starts an n, k and thickness fit on a thread of its own and gives its number at once; its messages come to `onCharacterization`. Rejects with the reason when the curves or the witness's materials cannot be taken. */
export function startCharacterization(request: CharacterizationRequest): Promise<number> {
  return invoke<number>("start_characterization", { request });
}

/** Asks the fit `run` to stop; it ends at once with no answer. False where no such run is going. */
export function stopCharacterization(run: number): Promise<boolean> {
  return invoke<boolean>("stop_characterization", { run });
}

/** Hears the messages of every n, k fit as they come, the last of each saying how it ended. Resolves to the function that stops listening. */
export function onCharacterization(handler: (event: CharacterizationEvent) => void): Promise<UnlistenFn> {
  return listen<CharacterizationEvent>("characterization", (message) => handler(message.payload));
}

/** Starts a Needle, Gradual Evolution or seed cell of the Optimizer Benchmark on a thread of its own and gives its number at once; its messages come to `onBenchmark`. Rejects with the reason when the request is not one a run can be made from. */
export function startBenchmark(request: BenchmarkRequest): Promise<number> {
  return invoke<number>("start_benchmark", { request });
}

/** Asks the benchmark run `run` to stop; it ends at the next refinement iteration with no answer. False where no such run is going. */
export function stopBenchmark(run: number): Promise<boolean> {
  return invoke<boolean>("stop_benchmark", { run });
}

/** Hears the messages of every benchmark run as they come, the last of each saying how it ended. Resolves to the function that stops listening. */
export function onBenchmark(handler: (event: BenchmarkEvent) => void): Promise<UnlistenFn> {
  return listen<BenchmarkEvent>("benchmark", (message) => handler(message.payload));
}