use tf_design::Design;

/// Which spectrum is the physical answer for a design.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum EvalMode {
    /// The front coating on a semi-infinite substrate, light arriving from the
    /// incident medium.
    Front,
    /// The back coating on a semi-infinite substrate, light arriving from the exit
    /// medium.
    Back,
    /// The front coating, the substrate and the back coating, with the substrate
    /// taken as incoherent: what a detector reads behind the part.
    Total,
}

impl EvalMode {
    /// The name the app uses for the mode: `front`, `back` or `total`.
    pub fn name(self) -> &'static str {
        match self {
            EvalMode::Front => "front",
            EvalMode::Back => "back",
            EvalMode::Total => "total",
        }
    }

    pub fn from_name(name: &str) -> Option<EvalMode> {
        match name {
            "front" => Some(EvalMode::Front),
            "back" => Some(EvalMode::Back),
            "total" => Some(EvalMode::Total),
            _ => None,
        }
    }
}

/// The mode a design is evaluated in, from its surface mode and how it is scored. Every window
/// reads this instead of a mode of its own, so what is shown, what a specification
/// scores and what a tolerance perturbs cannot disagree.
///
/// - `front_only` scored per `side` (the defaults): `Front`
/// - `back_only` scored per `side`: `Back`
/// - `symmetric` or `both_independent`, or any design scored as `total`: `Total`
pub fn resolve_eval_mode(design: &Design) -> EvalMode {
    let surface = design
        .surface_mode
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("front_only");
    let scored = design
        .mf_eval_mode
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("side");
    if matches!(surface, "symmetric" | "both_independent") || scored == "total" {
        EvalMode::Total
    } else if surface == "back_only" {
        EvalMode::Back
    } else {
        EvalMode::Front
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mode(surface: Option<&str>, scored: Option<&str>) -> EvalMode {
        let mut d = Design::new("x");
        d.surface_mode = surface.map(str::to_string);
        d.mf_eval_mode = scored.map(str::to_string);
        resolve_eval_mode(&d)
    }

    #[test]
    fn a_design_with_neither_field_is_front() {
        assert_eq!(mode(None, None), EvalMode::Front);
        assert_eq!(mode(Some(""), Some("")), EvalMode::Front);
    }

    #[test]
    fn one_sided_designs_follow_how_they_are_scored() {
        assert_eq!(mode(Some("front_only"), Some("side")), EvalMode::Front);
        assert_eq!(mode(Some("back_only"), Some("side")), EvalMode::Back);
        assert_eq!(mode(Some("front_only"), Some("total")), EvalMode::Total);
        assert_eq!(mode(Some("back_only"), Some("total")), EvalMode::Total);
    }

    #[test]
    fn two_sided_designs_are_always_total() {
        for surface in ["symmetric", "both_independent"] {
            assert_eq!(mode(Some(surface), Some("side")), EvalMode::Total);
            assert_eq!(mode(Some(surface), None), EvalMode::Total);
        }
    }

    #[test]
    fn the_names_round_trip() {
        for m in [EvalMode::Front, EvalMode::Back, EvalMode::Total] {
            assert_eq!(EvalMode::from_name(m.name()), Some(m));
        }
        assert_eq!(EvalMode::from_name("both"), None);
    }
}
