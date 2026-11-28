//! What the filter is asked to do: the sparse points its merit is scored on, and the smooth
//! schematic curve the specification step draws.

/// Which side of the specification a target point belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Band {
    Pass,
    Stop,
}

/// One target point: wavelength, transmittance in percent, band and residual scale.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub lambda_nm: f64,
    pub target: f64,
    pub band: Band,
    pub sigma: f64,
}

/// The polarization a filter is scored in; at normal incidence they agree.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pol {
    S,
    P,
    Avg,
}

impl Pol {
    /// `s`, `p` or anything else for natural light.
    pub fn parse(name: &str) -> Pol {
        match name {
            "s" => Pol::S,
            "p" => Pol::P,
            _ => Pol::Avg,
        }
    }
}

/// The target of a design.
#[derive(Clone, Debug, PartialEq)]
pub struct Target {
    pub points: Vec<Point>,
    pub lambda0_nm: f64,
    pub half_pass_nm: f64,
    pub half_stop_nm: f64,
    /// Working angle inside the embedded design, degrees.
    pub aoi_deg: f64,
    pub pol: Pol,
    /// A second, larger embedded angle the design is scored at as well; 0 or at most `aoi_deg` scores
    /// the working angle only.
    pub hold_aoi_deg: f64,
}

/// Points across the passband, the two outermost carrying the specified pass level and the rest
/// 100 %: 17 reproduces the three (structure, merit) pairs on record to 2 %.
const PASSBAND_POINTS: usize = 17;

/// Stopband points, as multiples of the stop half-width on each side.
const STOPBAND_MULTIPLES: [f64; 4] = [1.0, 1.1, 1.2, 2.0];

/// The residual scale of a stopband point, in percent: five times tighter than a pass point
/// reproduces the searched design's merit.
const STOP_SIGMA: f64 = 0.2;

/// What a target is built from.
#[derive(Clone, Copy, Debug)]
pub struct TargetRequest {
    pub lambda0_nm: f64,
    pub half_pass_nm: f64,
    pub half_stop_nm: f64,
    /// Transmittance the passband half-width is quoted at, percent.
    pub pass_level: f64,
    pub aoi_deg: f64,
    pub pol: Pol,
    pub hold_aoi_deg: f64,
}

impl TargetRequest {
    pub fn new(lambda0_nm: f64, half_pass_nm: f64, half_stop_nm: f64) -> TargetRequest {
        TargetRequest {
            lambda0_nm,
            half_pass_nm,
            half_stop_nm,
            pass_level: 89.13,
            aoi_deg: 0.0,
            pol: Pol::S,
            hold_aoi_deg: 0.0,
        }
    }
}

/// The sparse point set the step-5 designs are scored on, in percent. Every point is one-sided: a
/// passband point counts only when T is below its level and a stopband point only when T is above
/// zero, which lets a design spend the 0.5 dB it was granted instead of being punished for the
/// roll-off. The layout is the same at every angle.
pub fn build_target(r: &TargetRequest) -> Target {
    let mut points = Vec::new();
    let half = ((PASSBAND_POINTS - 1) / 2) as i64;
    for i in -half..=half {
        let level = if i.abs() == half { r.pass_level } else { 100.0 };
        points.push(Point {
            lambda_nm: r.lambda0_nm + (i as f64 / half as f64) * r.half_pass_nm,
            target: level,
            band: Band::Pass,
            sigma: 1.0,
        });
    }
    for side in [-1.0, 1.0] {
        for m in STOPBAND_MULTIPLES {
            points.push(Point {
                lambda_nm: r.lambda0_nm + side * m * r.half_stop_nm,
                target: 0.0,
                band: Band::Stop,
                sigma: STOP_SIGMA,
            });
        }
    }
    Target {
        points,
        lambda0_nm: r.lambda0_nm,
        half_pass_nm: r.half_pass_nm,
        half_stop_nm: r.half_stop_nm,
        aoi_deg: r.aoi_deg,
        pol: r.pol,
        hold_aoi_deg: r.hold_aoi_deg,
    }
}

/// How far out from lambda0 the target reaches, nm: the window a search has to sample.
pub fn target_span(half_pass_nm: f64, half_stop_nm: f64) -> f64 {
    half_pass_nm.max(
        half_stop_nm
            * STOPBAND_MULTIPLES
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max),
    )
}

/// The schematic target curve of the specification step: a maximally flat band-pass bell through
/// the two specification points, `T(x) = 1 / (1 + eps2 x^(2p))`, `x = |l - l0| / halfPass`,
/// `eps2 = 1/passLevel - 1`, `p = ln((1/stopLevel - 1)/eps2) / (2 ln SF)`; transmittance 0 to 1.
pub fn ideal_curve(
    lambda0_nm: f64,
    half_pass_nm: f64,
    half_stop_nm: f64,
    pass_level: f64,
    stop_level: f64,
) -> impl Fn(f64) -> f64 {
    let eps2 = (1.0 / pass_level - 1.0).max(1e-9);
    let shape_factor = half_stop_nm / half_pass_nm;
    let mut p = 4.0;
    if shape_factor > 1.0 && stop_level > 0.0 && stop_level < pass_level {
        let rhs = (1.0 / stop_level - 1.0) / eps2;
        p = rhs.ln() / (2.0 * shape_factor.ln());
    }
    move |lambda| {
        let x = (lambda - lambda0_nm).abs() / half_pass_nm;
        1.0 / (1.0 + eps2 * x.powf(2.0 * p))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_target_has_17_passband_points_and_4_stop_points_on_each_side() {
        let target = build_target(&TargetRequest::new(600.0, 1.5, 4.5));
        assert_eq!(target.points.len(), 17 + 8);
        let pass: Vec<&Point> = target
            .points
            .iter()
            .filter(|p| p.band == Band::Pass)
            .collect();
        assert_eq!(pass.first().unwrap().target, 89.13);
        assert_eq!(pass[8].target, 100.0);
        assert!((pass[0].lambda_nm - 598.5).abs() < 1e-12);
        assert!((target_span(1.5, 4.5) - 9.0).abs() < 1e-12);
    }

    #[test]
    fn the_ideal_curve_passes_through_both_specification_points() {
        let t = ideal_curve(600.0, 1.5, 4.5, 0.8913, 0.001);
        assert!((t(601.5) - 0.8913).abs() < 1e-9);
        assert!((t(604.5) - 0.001).abs() < 1e-9);
        assert!((t(600.0) - 1.0).abs() < 1e-12);
    }
}
