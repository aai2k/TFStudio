//! A comparable point on the empirical estimates requires the same incident,
//! substrate and film indices over the band, with no absorption or dispersion.

use serde_json::{Value, json};
use std::collections::HashMap;
use tf_design::{Design, thermal_base_id};
use tf_materials::{Formula, MaterialRecord, range_exceeds};
use tf_merit::{Context, Operand, evaluate_in, with_fringe_sample_counts};
use tf_optics::ArLimitSettings;

// Every supported dispersion formula with only its first coefficient populated
// is constant for positive wavelengths (including Sellmeier with a zero pole).
// Also recognize term pairs whose amplitude or wavelength dependence vanishes.
fn constant_formula(record: &MaterialRecord, band: [f64; 2]) -> bool {
    let c = &record.coefficients;
    let tail = c.get(1..).unwrap_or_default();
    let zero_tail = tail.iter().all(|&x| x == 0.0);
    let constant_pairs = |terms: &[f64]| {
        terms
            .chunks(2)
            .all(|pair| pair[0] == 0.0 || pair.get(1).copied().unwrap_or_default() == 0.0)
    };
    match Formula::from_number(record.formula_num) {
        None => false,
        // Herzberger explicitly evaluates 1/(lambda²-0.028), even for a zero multiplier.
        Some(Formula::Herzberger) => {
            zero_tail && !(band[0]..=band[1]).contains(&(1000.0 * 0.028_f64.sqrt()))
        }
        Some(Formula::Hartmann | Formula::Hartmann2) => {
            tail.first().is_none_or(|&strength| strength == 0.0)
        }
        Some(Formula::Sellmeier1 | Formula::Sellmeier3 | Formula::Sellmeier5) => constant_pairs(c),
        Some(
            Formula::GeneralSellmeier
            | Formula::Sellmeier4
            | Formula::RiiSellmeier
            | Formula::RiiSellmeier2
            | Formula::RiiPolynomial
            | Formula::RiiCauchy,
        ) => constant_pairs(tail),
        Some(Formula::RiiGases) => tail.iter().step_by(2).all(|&strength| strength == 0.0),
        Some(_) => zero_tail,
    }
}

fn constant_index(design: &Design, id: &str, band: [f64; 2]) -> Option<f64> {
    let m = design.material(id).ok()?;
    let r = m.record();
    if thermal_base_id(id).starts_with("herpin-")
        || r.group.as_deref() == Some("Herpin")
        || m.range_nm().is_some_and(|range| range_exceeds(range, band))
        || r.dispersion_fit
            .as_ref()
            .is_some_and(|fit| fit["active"] == true)
    {
        return None;
    }
    if r.formula_num != -1 && !constant_formula(r, band) {
        return None;
    }
    let first = m.nk(band[0]);
    if first.k != 0.0 || !first.n.is_finite() || first.n <= 0.0 {
        return None;
    }
    // TFStudio uses linear or monotone PCHIP interpolation between knots. Matching
    // both band edges and every interior knot establishes a constant value throughout.
    let knots = r
        .tab_data
        .iter()
        .filter_map(|row| row.first().copied().flatten())
        .chain(
            r.k_table
                .iter()
                .filter_map(|row| row.lam_um.map(|um| 1000.0 * um)),
        );
    let constant = knots
        .filter(|&nm| band[0] < nm && nm < band[1])
        .chain(std::iter::once(band[1]))
        .all(|nm| {
            let at = m.nk(nm);
            // Algebraically constant resonances can round by one ulp between evaluations.
            let same_n = if r.formula_num == -1 {
                at.n == first.n
            } else {
                matches_index(at.n, first.n)
            };
            same_n && at.k == 0.0
        });
    constant.then_some(first.n)
}

fn matches_index(actual: f64, expected: f64) -> bool {
    (actual - expected).abs() <= 8.0 * f64::EPSILON * actual.max(expected)
}

fn optical_thickness(design: &Design, settings: &ArLimitSettings) -> Option<f64> {
    let band = [settings.from_nm, settings.to_nm];
    let mut resolved = HashMap::new();
    let mut used = [false; 2];
    let mut total = 0.0;
    for layer in &design.front_layers {
        let d = layer.thickness_nm();
        if d == 0.0 {
            continue;
        }
        if d < 0.0
            || layer
                .other
                .get("herpin")
                .is_some_and(|value| !value.is_null())
        {
            return None;
        }
        let id = layer.material.as_deref()?;
        let n = (*resolved
            .entry(id)
            .or_insert_with(|| constant_index(design, id, band)))?;
        let film = [settings.n_low, settings.n_high]
            .iter()
            .position(|&allowed| matches_index(n, allowed))?;
        used[film] = true;
        total += d * n;
    }
    (used == [true, true] && total.is_finite()).then_some(total)
}

pub(super) fn comparison(mut design: Design, settings: &ArLimitSettings) -> Option<Value> {
    if design.front_layers.is_empty() || design.surface_mode.as_deref() == Some("back_only") {
        return None;
    }
    let band = [settings.from_nm, settings.to_nm];
    let incident = constant_index(&design, design.incident_medium(), band)?;
    let substrate = constant_index(&design, &design.substrate.material, band)?;
    if !matches_index(incident, settings.n0) || !matches_index(substrate, settings.ns) {
        return None;
    }
    let thickness = optical_thickness(&design, settings)?;
    // The model is for a normally incident plane wave and a semi-infinite substrate.
    // Evaluate the matching front face even if the file also defines a rear coating or a cone.
    design.front_layers.retain(|layer| layer.is_present());
    design.back_layers.clear();
    design.exit_medium = None;
    design.surface_mode = Some("front_only".into());
    design.mf_eval_mode = Some("side".into());
    design.other.clear();
    let context = Context::new(&design).ok()?;
    let rav = Operand::from_value(&json!({
        "type":"RAV", "enabled":true, "lambdaStart":band[0], "lambdaEnd":band[1], "aoi":0, "pol":"avg",
    }));
    let rows = with_fringe_sample_counts(&[rav], &context);
    let value = evaluate_in(&context, &rows).values.into_iter().next()??;
    Some(json!({"opticalThicknessNm":thickness, "reflectancePercent":100.0 * value}))
}
