//! Synthesis of thin-film stacks, with thickness refinement from `tf-refine`.
//!
//! # Method
//!
//! Needle optimization and gradual evolution grow a design by inserting thin layers where they
//! improve the merit function. They refine the layer thicknesses after insertion.
//!
//! - [`run_needle`]: each cycle scans every place a needle could go and every material of the pool
//!   for the needles that lower the optical merit, with the analytic needle function of Tikhonravov,
//!   Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996) and Sullivan and Dobrowolski, Appl. Opt.
//!   35, 5484 (1996) ([`tf_merit::needle_slopes`]), refines the best few and keeps the best
//!   result that lowers the merit enough to count. It ends on the layer limit, the target merit
//!   or the lack of an improving needle, after one thicker restart.
//! - [`run_gradual_evolution`]: needle optimization with forced increases of the total optical
//!   thickness between optimizations (Tikhonravov, Trubetskov and DeBell, Appl. Opt. 46, 704
//!   (2007)); at the layer limit it frees a layer instead. Its best design is consolidated.
//! - [`run_bench_synthesis`] and [`rank_bench_seeds`]: the simpler needle and gradual evolution
//!   loop of the optimizer benchmark, which keeps the first needle that helps and has a time
//!   limit, and its ranking of starting designs.
//!
//! Needle, gradual evolution, Structural and Deep can score multiple environments using
//! the same recipe. Each candidate is evaluated on the deposited stack of each environment.
//! The merit evaluator supports illumination cones and sampled measured curves.
//!
//! Units: thicknesses in nm, merit dimensionless.
//!
//! All arithmetic is `f64`.

mod bench;
mod candidate;
mod candidate_merit;
mod deep;
mod error;
mod ge;
mod grid;
mod hooks;
mod needle;
mod parallel;
mod parked;
#[cfg(test)]
mod reference_tests;
mod refine;
mod rows;
mod scan;
mod smart_seed;
mod structural;

pub use bench::{
    BenchOutcome, BenchSettings, BenchTick, FORCED_PATIENCE, rank_bench_seeds, run_bench_synthesis,
};
pub use candidate_merit::{CandidateEnvironments, CandidateMerit};
pub use deep::{
    CombSeed, DEFAULT_FLOOR_NM, DEFAULT_MAX_LAYERS, DESTROYS, DeepEvent, DeepMethod, DeepObserver,
    DeepOutcome, DeepSettings, Film, GeOpts, GeStop, Held, Mute, Parts, Phase, REPAIRS, RaceOpts,
    RefineOpts, RefineParts, SearchOpts, SearchStats, Stack, StartKind, StartSummary, Trace,
    build_seed, run_deep_synthesis_in_environments, run_deep_synthesis_with,
};
pub use error::SynthError;
pub use ge::{
    GeEnd, GeOutcome, GeRow, GeSettings, PRESERVE_BULK_ITERATIONS, RowKind, run_gradual_evolution,
    run_gradual_evolution_in_environments, run_gradual_evolution_with,
};
pub use hooks::{
    Activity, CandidatePreview, Observer, Report, Restart, RowInfo, Seeded, Silent, Stop,
};
pub use needle::{
    EnvironmentNeedleProfile, Generation, INTRA_SAMPLES, NeedleEnd, NeedleEnvironments,
    NeedleOutcome, NeedleSettings, Seed, run_needle, run_needle_in_environments, run_needle_with,
};
pub use refine::{MIN_GAIN, Scored};
pub use rows::without_ppef;
pub use scan::{
    Candidate, Insertion, Place, Scan, needle_profile, optimal_needle_thickness,
    optimal_needle_thickness_by, optimal_needle_thickness_within,
};
pub use smart_seed::ar_seed_candidates;
pub use structural::{
    History, MUTATIONS, Mutation, MutationContext, Proposed, Shown, StructuralActivity,
    StructuralEnd, StructuralObserver, StructuralOutcome, StructuralRow, StructuralSeed,
    StructuralSettings, StructuralStep, basin_kick, deep_temperature, metropolis_accept,
    pick_accepted_move, propose_mutation, run_structural_in_environments, run_structural_with,
    temperature_at,
};
