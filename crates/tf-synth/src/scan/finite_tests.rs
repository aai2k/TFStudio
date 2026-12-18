use super::*;
use serde_json::json;

fn plate(side: Side) -> Design {
    let mut design = Design::new("Coated plate");
    design.surface_mode = Some(
        match side {
            Side::Front => "front_only",
            Side::Back => "back_only",
        }
        .into(),
    );
    design.set_ignore_other_side(false);
    design.front_layers = vec![
        Layer::new("builtin:TiO2", 85.0),
        Layer::new("builtin:SiO2", 0.0),
        Layer::new("builtin:Ag", 12.0),
    ];
    design.back_layers = vec![
        Layer::new("builtin:SiO2", 0.004),
        Layer::new("builtin:MgF2", 122.0),
    ];
    design.exit_medium = Some("builtin:SiO2".into());
    design
}

fn rows() -> Vec<Operand> {
    [
        json!({"id":"0","enabled":true,"weight":1,"type":"RAV","lambdaStart":480,"lambdaEnd":640,"aoi":45,"pol":"s","target":0.5}),
        json!({"id":"1","enabled":true,"weight":1,"type":"TGT","lambdaStart":480,"lambdaEnd":640,"rampPoints":17,"aoi":45,"pol":"p","target":0.4}),
        json!({"id":"2","enabled":true,"weight":1,"type":"A","lambdaStart":530,"aoi":0,"pol":"avg","target":0.0}),
        json!({"id":"3","enabled":true,"weight":1,"type":"PSI","lambdaStart":530,"aoi":60,"target":25.0}),
    ].iter().map(Operand::from_value).collect()
}

#[test]
fn total_profiles_and_minima_match_individual_insertions_in_order() {
    let rows = rows();
    let pool = ["builtin:TiO2", "builtin:MgF2", "builtin:Al2O3"].map(String::from);
    let delta = 0.5;
    for side in [Side::Front, Side::Back] {
        let design = plate(side);
        let all = needle_profile(&rows, &design, side, &pool, delta, 0.0, INTRA_SAMPLES).unwrap();
        assert_eq!(all.merit, optical_merit(&design, &rows).unwrap());
        assert!(all.merit.is_finite() && all.merit > 0.0);
        assert!(all.candidates.iter().any(Candidate::is_inside));
        for candidate in &all.candidates {
            let trial = candidate.insert(&design, delta);
            let change = optical_merit(&trial, &rows).unwrap() - all.merit;
            assert_eq!(candidate.d_merit, change, "{candidate:?}");
            assert_eq!(candidate.gradient, change / delta);
        }
        for threads in [1, 2, 8] {
            let mut expected = Vec::new();
            for slice in pool_slices(&pool, threads) {
                let profile = all
                    .candidates
                    .iter()
                    .filter(|c| slice.contains(&c.material));
                expected.extend(intra_minima(profile.cloned().collect()));
            }
            let scan =
                scan_on_threads(&rows, &design, &[side], &pool, delta, 0.0, threads).unwrap();
            assert_eq!(scan, expected, "{side:?}, {threads} threads");
        }
    }
}

#[test]
fn total_trials_with_a_cone_use_each_split_coatings_own_rays() {
    let mut design = plate(Side::Back);
    design.other.insert(
        "cone".into(),
        json!({"enabled": true, "halfAngleDeg": 5.0, "distribution": "uniform", "gridPoints": 5}),
    );
    let pool = ["builtin:Al2O3".to_string()];
    let rows = &rows()[..1];
    let scan = scan_on_threads(rows, &design, &[Side::Back], &pool, 0.25, 4.0, 3).unwrap();
    let base = optical_merit(&design, rows).unwrap();
    assert!(base.is_finite() && base > 0.0 && !scan.is_empty());
    for candidate in scan {
        let trial = candidate.insert(&design, 0.25);
        assert_eq!(
            candidate.d_merit,
            optical_merit(&trial, rows).unwrap() - base
        );
    }
}
