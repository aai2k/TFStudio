use super::{
    Materials, MonitorError, SimulationSettings, Simulator, optical::select, plan_for, rate::Rng,
    witness,
};
use serde::Serialize;
use tf_design::Design;
use tf_optics::{chip_signal, wavelength_grid_up_to};

/// Nominal and noisy witness readings for the monitoring-system and signal-error pages.
#[derive(Serialize)]
pub struct SimulationPreview {
    pub axis: Vec<f64>,
    pub nominal: Vec<f64>,
    pub measured: Vec<f64>,
    pub target: Option<f64>,
}

pub fn monitor_preview(
    design: &Design,
    simulator: Simulator,
    settings: &SimulationSettings,
    index: usize,
    revision: u32,
) -> Result<SimulationPreview, MonitorError> {
    let Some(layer) = design.front_layers.get(index) else {
        return Err(MonitorError::Settings(
            "The selected layer does not exist".into(),
        ));
    };
    let materials = Materials::new(design, settings, &mut Rng::new(settings.seed))?;
    let chip = witness(design, settings, &materials);
    let target = layer.thickness_nm.unwrap_or(0.0).max(0.0);
    let mut thicknesses = design.front_layers[index..]
        .iter()
        .map(|l| l.thickness_nm.unwrap_or(0.0))
        .collect::<Vec<_>>();
    let mono = simulator == Simulator::Monochromatic;
    let mut signal = |lambda: f64, d: f64| {
        thicknesses[0] = d;
        let layers = materials.nominal[index..]
            .iter()
            .zip(&thicknesses)
            .filter(|(_, d)| **d > 0.0)
            .map(|(m, &d)| (m.nk(lambda).complex(), d))
            .collect::<Vec<_>>();
        chip_signal(
            lambda,
            chip.angle_deg,
            chip.ambient.nk(lambda).complex(),
            chip.glass.nk(lambda).complex(),
            chip.thickness_mm,
            &layers,
        )
        .map(|s| select(s, chip.quantity, chip.polarization))
    };
    let (axis, nominal) = if mono {
        let (plan, _) = plan_for(design, settings, index);
        let end = (2.0 * target).max(target + 50.0);
        let mut axis = (0..70).map(|i| (i as f64 / 69.0) * end).collect::<Vec<_>>();
        if target > 0.0 && !axis.contains(&target) {
            let position = axis.partition_point(|&d| d < target);
            axis.insert(position, target);
        }
        let nominal = axis
            .iter()
            .map(|&d| signal(plan.lambda, d))
            .collect::<Result<Vec<_>, _>>()?;
        (axis, nominal)
    } else {
        let lo = settings.mon.lambda_start;
        let hi = settings.mon.lambda_end;
        let axis = wavelength_grid_up_to(lo, hi, ((hi - lo) / 200.0).max(0.5), 202)?;
        let nominal = axis
            .iter()
            .map(|&lambda| signal(lambda, target))
            .collect::<Result<Vec<_>, _>>()?;
        (axis, nominal)
    };
    let mut rng = Rng::new(revision.wrapping_add(if mono { 17 } else { 7 }));
    let sigma = settings.sig.random_pct.max(0.0);
    let floor = if mono {
        settings.sig.abs_noise_pct
    } else {
        0.0
    };
    let measured = nominal
        .iter()
        .map(|&y| {
            let relative = if sigma > 0.0 || floor > 0.0 {
                rng.normal_pair()[0] * sigma / 100.0
            } else {
                0.0
            };
            y * (1.0 + relative) + rng.noise(floor) / 100.0
        })
        .collect();
    Ok(SimulationPreview {
        axis,
        nominal,
        measured,
        target: mono.then_some(target),
    })
}
