use thiserror::Error;

/// Why a design cannot be evaluated at all.
#[derive(Debug, Error)]
pub enum MeritError {
    /// A material of the design does not resolve, or the kernel refused its stack.
    #[error(transparent)]
    Optics(#[from] tf_optics::OpticsError),
    /// A row has no value where the least-squares problem needs one. `row` counts from 1, as
    /// the merit table does.
    #[error("row {row} {type_code}: {source}")]
    Row {
        row: usize,
        type_code: String,
        source: RowError,
    },
}

/// Why one row of the merit function has no value. The row is then left out of the
/// evaluation's values and the merit of the design is infinite.
#[derive(Clone, Debug, PartialEq, Eq, Error)]
pub enum RowError {
    /// The row's value is not a finite number.
    #[error("its value is not a finite number")]
    NotFinite,
    /// The wavelength grid exceeds the caller's sample budget.
    #[error("the band needs more than {limit} samples")]
    TooManySamples { limit: usize },
    /// A math row reads a row that is disabled, missing, in a reference cycle or without
    /// a value.
    #[error("a row it references is disabled, missing, in a reference cycle, or has no value")]
    ReferenceUnavailable,
    /// The type of the row is not one this program knows. A row saved by a newer
    /// TFStudio may have one.
    #[error("a merit row of type {0} is of a kind this version of TFStudio does not know")]
    UnknownType(String),
    /// This evaluator does not support the row type.
    #[error("a merit row of type {0} is not evaluated yet")]
    NotEvaluatedYet(String),
    /// The calculation does not support averaging over a cone of incidence angles.
    #[error("the design's illumination cone is not evaluated yet")]
    ConeNotEvaluatedYet,
    /// A measurement of one side of the part, scored against the other side.
    #[error(
        "the row expects {requested}-side incidence, but the design merit function evaluates {evaluated}-side incidence"
    )]
    MeasurementSide {
        requested: String,
        evaluated: &'static str,
    },
    /// The row's spectrum could not be computed: a material with no real, positive index
    /// at one of its wavelengths, or an angle that is not a number.
    #[error("{0}")]
    Optics(String),
}
