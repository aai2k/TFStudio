//! What a command reports to the UI when it fails.

use serde::{Serialize, Serializer};
use tf_design::DesignError;
use tf_optics::OpticsError;

/// Why a command did not do what it was asked. The UI shows the text.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error(transparent)]
    Design(#[from] DesignError),
    #[error(transparent)]
    Optics(#[from] OpticsError),
    #[error(transparent)]
    Refine(#[from] tf_refine::RefineError),
    #[error(transparent)]
    Merit(#[from] tf_merit::MeritError),
    #[error(transparent)]
    Synth(#[from] tf_synth::SynthError),
    #[error("{value} is not a value the setting {name} takes.")]
    BadSetting { name: String, value: String },
    #[error("No design is open.")]
    NoDesign,
    #[error("The design has no merit function rows to refine against.")]
    NoMeritFunction,
    #[error("The design was changed while the refinement ran, so its result was not applied.")]
    ChangedDuringRefinement,
    #[error("There is no refinement method called {name}.")]
    UnknownRefineMethod { name: String },
    #[error("The wavelength range holds no points. Its start is above its end.")]
    NoWavelengths,
    #[error(
        "That range and step give more than {limit} points, counting every angle. Use a larger step."
    )]
    TooManyPoints { limit: usize },
    #[error("The angle of incidence {angle_deg} is not between 0 and 90 degrees.")]
    Angle { angle_deg: f64 },
    #[error("The library has no material {id}.")]
    UnknownMaterial { id: String },
    #[error("The file dialog could not be shown: {0}")]
    Dialog(String),
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
