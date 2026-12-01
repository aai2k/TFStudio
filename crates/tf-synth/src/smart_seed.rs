use std::collections::HashSet;

use tf_design::{Design, DesignError, Layer};

use crate::Seed;

/// A replacement seed must keep the locked layers in the same order on their coating.
pub(crate) fn preserves_locked_layers(before: &[Layer], after: &[Layer]) -> bool {
    fn locked(layers: &[Layer]) -> impl Iterator<Item = (&Option<String>, &Option<String>, f64)> {
        layers
            .iter()
            .filter(|layer| layer.locked == Some(true))
            .map(|layer| (&layer.id, &layer.material, layer.thickness_nm()))
    }

    let mut after = locked(after);
    locked(before).all(|layer| after.any(|entry| entry == layer))
}

impl Seed {
    pub(crate) fn preserves_locked_layers(&self, design: &Design) -> bool {
        preserves_locked_layers(&design.front_layers, &self.front_layers)
            && preserves_locked_layers(&design.back_layers, &self.back_layers)
    }
}

const LOW: usize = 0;
const MEDIUM: usize = 1;
const HIGH: usize = 2;

// Quarter-wave counts in front-stack order, from the incident medium to the substrate.
const TEMPLATES: &[&[(usize, f64)]] = &[
    &[(LOW, 1.0)],
    &[(LOW, 1.0), (HIGH, 1.0)],
    &[(LOW, 1.0), (MEDIUM, 1.0)],
    &[(LOW, 1.0), (HIGH, 2.0), (MEDIUM, 1.0)],
    &[(LOW, 1.0), (MEDIUM, 2.0), (HIGH, 1.0)],
    &[(LOW, 1.0), (MEDIUM, 1.0), (HIGH, 1.0)],
    &[(LOW, 1.0), (HIGH, 2.0), (LOW, 1.0)],
    &[(LOW, 1.0), (HIGH, 1.0), (LOW, 1.0), (HIGH, 1.0)],
    &[(LOW, 1.0), (HIGH, 2.0), (MEDIUM, 2.0), (HIGH, 1.0)],
];

struct Film<'a> {
    id: &'a str,
    name: String,
    index: f64,
}

fn indexed_films<'a>(
    design: &Design,
    pool: &'a [String],
    lambda_nm: f64,
) -> Result<Vec<Film<'a>>, DesignError> {
    let mut films = Vec::new();
    for id in pool {
        let material = design.material(id)?;
        let index = material.nk(lambda_nm).n;
        if index.is_finite() && index > 0.0 {
            films.push(Film {
                id,
                name: material.name().to_owned(),
                index,
            });
        }
    }
    films.sort_by(|a, b| a.index.total_cmp(&b.index));
    Ok(films)
}

fn role_choices<'a>(films: &'a [Film<'a>]) -> [Vec<&'a Film<'a>>; 3] {
    let low = films.iter().take(2).collect();
    let high = films.iter().rev().take(2).collect();
    let medium = if films.len() >= 3 {
        let target = (films[0].index * films[films.len() - 1].index).sqrt();
        let mut ordered: Vec<_> = films.iter().collect();
        ordered.sort_by(|a, b| {
            (a.index - target)
                .abs()
                .total_cmp(&(b.index - target).abs())
        });
        ordered.truncate(2);
        ordered
    } else {
        Vec::new()
    };
    [low, medium, high]
}

fn assignments<'a>(
    template: &[(usize, f64)],
    choices: &[Vec<&'a Film<'a>>; 3],
) -> Vec<[Option<&'a Film<'a>>; 3]> {
    let mut roles = [false; 3];
    let mut assignments = vec![[None; 3]];
    for &(role, _) in template {
        if roles[role] {
            continue;
        }
        roles[role] = true;
        let mut next = Vec::new();
        for assignment in assignments {
            for &film in &choices[role] {
                let mut choice = assignment;
                choice[role] = Some(film);
                next.push(choice);
            }
        }
        assignments = next;
    }
    assignments
}

fn stack(
    template: &[(usize, f64)],
    assignment: [Option<&Film<'_>>; 3],
    lambda_nm: f64,
) -> Option<(String, Vec<Layer>)> {
    let mut layers: Vec<Layer> = Vec::new();
    let mut names = Vec::new();
    for &(role, quarters) in template {
        let film = assignment[role]?;
        let thickness_nm = quarters * lambda_nm / (4.0 * film.index);
        if !thickness_nm.is_finite() || thickness_nm <= 0.0 {
            return None;
        }
        names.push(format!(
            "{}{}",
            film.name,
            if quarters == 2.0 { '½' } else { '¼' }
        ));
        if let Some(last) = layers
            .last_mut()
            .filter(|layer| layer.material.as_deref() == Some(film.id))
        {
            last.thickness_nm = Some(last.thickness_nm() + thickness_nm);
        } else {
            layers.push(Layer::new(film.id, thickness_nm));
        }
    }
    Some((format!("{}L · {}", layers.len(), names.join(" ")), layers))
}

// Seed thicknesses are deduplicated at two decimal places. Compare with the
// exact midpoint so a binary value just below it does not round up to a cent.
fn cent_key(nm: f64) -> u128 {
    if nm >= 1e21 {
        return u128::MAX - u128::from(nm.to_bits());
    }
    if nm < 0.005 {
        return 0;
    }
    let bits = nm.to_bits();
    let exponent = (bits >> 52) as i32 - 1023 - 52;
    let mantissa = (bits & ((1_u64 << 52) - 1)) | (1_u64 << 52);
    let cents = u128::from(mantissa) * 100;
    if exponent >= 0 {
        cents << exponent
    } else {
        (cents + (1 << (-exponent - 1))) >> -exponent
    }
}

/// The current design followed by the canonical quarter- and half-wave AR
/// candidates. The caller refines them and keeps the first lowest-merit result.
pub fn ar_seed_candidates(
    design: &Design,
    pool: &[String],
    max_layers: usize,
) -> Result<Vec<Seed>, DesignError> {
    let mut seeds = vec![Seed {
        name: "current".into(),
        front_layers: design.front_layers.clone(),
        back_layers: design.back_layers.clone(),
    }];
    let active = if design.surface_mode() == "back_only" {
        &design.back_layers
    } else {
        &design.front_layers
    };
    if active.iter().any(|layer| layer.locked == Some(true)) {
        return Ok(seeds);
    }
    let lambda_nm = design.reference_wavelength_nm();
    let lambda_nm = if lambda_nm == 0.0 { 550.0 } else { lambda_nm };
    let films = indexed_films(design, pool, lambda_nm)?;
    let roles = role_choices(&films);
    let mut seen = HashSet::new();
    for &template in TEMPLATES
        .iter()
        .filter(|template| template.len() <= max_layers)
    {
        for assignment in assignments(template, &roles) {
            let Some((name, mut layers)) = stack(template, assignment, lambda_nm) else {
                continue;
            };
            let signature: Vec<_> = layers
                .iter()
                .map(|layer| (layer.material.clone(), cent_key(layer.thickness_nm())))
                .collect();
            if !seen.insert(signature) {
                continue;
            }
            let (front_layers, back_layers) = if design.surface_mode() == "back_only" {
                layers.reverse();
                (design.front_layers.clone(), layers)
            } else {
                (layers, design.back_layers.clone())
            };
            seeds.push(Seed {
                name,
                front_layers,
                back_layers,
            });
        }
    }
    Ok(seeds)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| (*id).to_owned()).collect()
    }

    fn stack_is(layers: &[Layer], expected: &[(&str, f64)]) {
        assert_eq!(layers.len(), expected.len());
        for (layer, &(id, nm)) in layers.iter().zip(expected) {
            assert_eq!(layer.material.as_deref(), Some(id));
            assert!((layer.thickness_nm() - nm).abs() < 1e-10);
        }
    }

    // buildARSeedCandidates at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
    #[test]
    fn reference_candidates_keep_the_first_template_for_each_stack() {
        let mut design = Design::new("AR");
        design.front_layers.push(Layer::new("TiO2", 27.0));
        let candidates = ar_seed_candidates(&design, &pool(&["TiO2", "SiO2"]), 4).unwrap();
        let silica = 94.18383085873734;
        let titania = 54.6376359331482;
        let expected: &[&[(&str, f64)]] = &[
            &[("TiO2", 27.0)],
            &[("SiO2", silica)],
            &[("TiO2", titania)],
            &[("SiO2", silica), ("TiO2", titania)],
            &[("SiO2", 2.0 * silica)],
            &[("TiO2", 2.0 * titania)],
            &[("TiO2", titania), ("SiO2", silica)],
            &[("SiO2", silica), ("TiO2", 2.0 * titania), ("SiO2", silica)],
            &[("SiO2", 4.0 * silica)],
            &[("TiO2", 4.0 * titania)],
            &[("TiO2", titania), ("SiO2", 2.0 * silica), ("TiO2", titania)],
            &[
                ("SiO2", silica),
                ("TiO2", titania),
                ("SiO2", silica),
                ("TiO2", titania),
            ],
            &[
                ("TiO2", titania),
                ("SiO2", silica),
                ("TiO2", titania),
                ("SiO2", silica),
            ],
        ];
        assert_eq!(candidates.len(), expected.len());
        assert_eq!(candidates[0].front_layers, design.front_layers);
        for (candidate, stack) in candidates.iter().zip(expected) {
            stack_is(&candidate.front_layers, stack);
        }
    }

    #[test]
    fn templates_only_replace_a_coating_without_locks() {
        let mut design = Design::new("Locked front");
        let mut layer = Layer::new("TiO2", 27.0);
        layer.locked = Some(true);
        design.front_layers.push(layer.clone());
        let materials = pool(&["TiO2", "SiO2"]);
        let seeds = ar_seed_candidates(&design, &materials, 4).unwrap();
        assert_eq!(seeds.len(), 1);
        assert_eq!(seeds[0].front_layers, [layer.clone()]);

        design.surface_mode = Some("back_only".into());
        let seeds = ar_seed_candidates(&design, &materials, 4).unwrap();
        assert!(seeds.len() > 1);
        assert!(
            seeds
                .iter()
                .all(|seed| seed.preserves_locked_layers(&design))
        );

        design.back_layers.push(layer);
        let seeds = ar_seed_candidates(&design, &materials, 4).unwrap();
        assert_eq!(seeds.len(), 1);
        assert!(seeds[0].preserves_locked_layers(&design));
    }

    #[test]
    fn reference_back_candidates_reverse_the_template_and_keep_the_front() {
        let mut design = Design::new("Back AR");
        design.reference_wavelength_nm = Some(633.0);
        design.surface_mode = Some("back_only".into());
        design.front_layers.push(Layer::new("TiO2", 27.0));
        let candidates = ar_seed_candidates(&design, &pool(&["TiO2", "SiO2", "Al2O3"]), 3).unwrap();
        assert_eq!(candidates.len(), 31);
        assert!(
            candidates
                .iter()
                .all(|entry| entry.front_layers == design.front_layers)
        );
        stack_is(
            &candidates[9].back_layers,
            &[
                ("Al2O3", 89.61462070290038),
                ("TiO2", 128.1275658567583),
                ("SiO2", 108.61268573105707),
            ],
        );
    }
}
