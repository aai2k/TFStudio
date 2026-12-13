#[derive(Clone, Copy)]
pub(super) enum Route {
    Live,
    Design,
    DesignEdit,
    Environments,
    Optics,
    OpticalReports,
    AnalysisReports,
    Appearance,
    Scoring,
    Production,
    SynthesisEdit,
    EdgeFilter,
    Coatings,
    Measured,
    MeasuredDifference,
    MeasurementReaders,
    BatchMeasurements,
    MeasurementFit,
    RunHooks,
    Refine,
    Synthesize,
    Tolerancing,
    ToleranceDesign,
}

use Route::*;

pub(super) const CALLS: &[(&str, Route)] = &[
    ("openDesign", Design),
    ("saveDesign", Design),
    ("setLayer", Design),
    ("newDesign", DesignEdit),
    ("setDesignSetup", DesignEdit),
    ("insertLayer", DesignEdit),
    ("deleteLayer", DesignEdit),
    ("scaleThicknesses", DesignEdit),
    ("quantize", DesignEdit),
    ("perturb", DesignEdit),
    ("flipLayers", DesignEdit),
    ("copySide", DesignEdit),
    ("designDifferences", DesignEdit),
    ("cleanDesign", DesignEdit),
    ("stackFromFormula", DesignEdit),
    ("environments", Environments),
    ("addEnvironment", Environments),
    ("setEnvironment", Environments),
    ("removeEnvironment", Environments),
    ("findMaterials", Optics),
    ("materialNK", Optics),
    ("spectrum", Optics),
    ("admittance", OpticalReports),
    ("antireflectionLimit", OpticalReports),
    ("tiltedAdmittances", OpticalReports),
    ("electricField", OpticalReports),
    ("color", OpticalReports),
    ("colorDifference", OpticalReports),
    ("renderAppearance", Appearance),
    ("listAppearanceCoatings", Appearance),
    ("integrals", OpticalReports),
    ("ellipsometry", OpticalReports),
    ("ellipsometryVsAngle", OpticalReports),
    ("groupDelay", OpticalReports),
    ("materialDispersion", OpticalReports),
    ("summarize", AnalysisReports),
    ("bandFeature", AnalysisReports),
    ("edgeShift", AnalysisReports),
    ("indexProfile", AnalysisReports),
    ("layerThicknesses", AnalysisReports),
    ("designFacts", AnalysisReports),
    ("pulseAnalysis", AnalysisReports),
    ("setPulseSpectrum", AnalysisReports),
    ("setMerit", Scoring),
    ("merit", Scoring),
    ("setSpecification", Scoring),
    ("checkSpecification", Scoring),
    ("layerSensitivity", Scoring),
    ("processSteps", Production),
    ("exportProcess", Production),
    ("monitorWorksheet", Production),
    ("inhomogeneities", Production),
    ("roughness", Production),
    ("stress", Production),
    ("needleProfile", SynthesisEdit),
    ("insertNeedle", SynthesisEdit),
    ("edgeFilter", EdgeFilter),
    ("applyEdgeFilter", EdgeFilter),
    ("saveZemaxCoating", Coatings),
    ("readZemaxCoating", Coatings),
    ("importZemaxCoating", Coatings),
    ("saveCodevCoating", Coatings),
    ("readCodevCoating", Coatings),
    ("importCodevCoating", Coatings),
    ("readSpectrumFile", MeasurementReaders),
    ("readEllipsometryFile", MeasurementReaders),
    ("measuredDifference", MeasuredDifference),
    ("addMeasuredCurves", Measured),
    ("exportMeasuredCurves", Measured),
    ("fitMeasured", Measured),
    ("batchMeasurements", BatchMeasurements),
    ("setBatchMeasurements", BatchMeasurements),
    ("batchMeasurementSurface", BatchMeasurements),
    ("characterizeFilm", MeasurementFit),
    ("fitBatchMeasurements", MeasurementFit),
    ("runHooks", RunHooks),
    ("refine", Refine),
    ("synthesize", Synthesize),
    ("monteCarlo", Tolerancing),
    ("estimateYield", Tolerancing),
    ("sampleMonteCarlo", Tolerancing),
    ("monteCarloView", Tolerancing),
    ("monteCarloTrialDesign", ToleranceDesign),
];

pub(super) fn lookup(name: &str) -> Option<Route> {
    if super::live::names(name).is_some() {
        return Some(Live);
    }
    CALLS
        .iter()
        .find(|&&(call, _)| name == call)
        .map(|&(_, route)| route)
}

pub(super) fn hooks(method: &str) -> &'static [&'static str] {
    match method {
        "refine" => &[
            "signal",
            "onStart",
            "onProgress",
            "onMethodStart",
            "onRecord",
        ],
        "needle" => &["signal", "onStart", "onProgress", "onGeneration"],
        "ge" | "structural" => &["signal", "onStart", "onProgress", "onRow"],
        "deep" => &["signal", "onStart", "onEvent"],
        "characterizeFilm" | "fitBatchMeasurements" | "sampleMonteCarlo" | "monteCarloView" => {
            &["signal", "onProgress"]
        }
        _ => &[],
    }
}

impl Route {
    pub(super) fn is_job(self) -> bool {
        matches!(self, Refine | Synthesize | Tolerancing | MeasurementFit)
    }
}
