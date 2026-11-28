use serde_json::json;
use tf_design::{Design, Layer, Side};
use tf_merit::{
    Context, NeedleScanSpec, NeedleSite, Operand, evaluate_in, jacobian, needle_slopes,
};
use tf_optics::{cone::MeritConeGrid, resolve_eval_mode};

// The single-cavity filter in tests/_coneFilter.mjs at JavaScript commit 7c9762f.
fn filter(half_angle_deg: f64) -> Design {
    let mut design = Design::new("1550 nm filter");
    design.substrate.material = "Sub".into();
    design.materials = Some(
        [("H", 2.35), ("L", 1.46), ("Sub", 1.52)]
            .into_iter()
            .map(|(id, n)| {
                (
                    id.into(),
                    json!({"id": id, "name": id, "formulaNum": -1,
                    "tabData": [[1, n, 0], [10000, n, 0]]}),
                )
            })
            .collect(),
    );
    design.other.insert(
        "cone".into(),
        json!({"enabled": true, "halfAngleDeg": half_angle_deg,
            "distribution": "uniform", "gridPoints": 15}),
    );
    let h = || Layer::new("H", 1550.0 / (4.0 * 2.35));
    let l = || Layer::new("L", 1550.0 / (4.0 * 1.46));
    design.front_layers = (0..6).flat_map(|_| [h(), l()]).collect();
    design
        .front_layers
        .extend([h(), Layer::new("L", 2.0 * l().thickness_nm()), h()]);
    design.front_layers.extend((0..6).flat_map(|_| [l(), h()]));
    design
}

fn rows(axis: f64) -> [Operand; 3] {
    [
        json!({"id": "a", "type": "TGT", "enabled": true, "lambdaStart": 1545, "lambdaEnd": 1552,
            "aoi": axis, "pol": "avg", "target": 0.5, "weight": 1, "rampPoints": 29}),
        json!({"id": "b", "type": "TAV", "enabled": true, "lambdaStart": 1500, "lambdaEnd": 1520,
            "aoi": axis, "pol": "avg", "target": 0, "weight": 2, "bandPoints": 21}),
        json!({"id": "c", "type": "R", "enabled": true, "lambdaStart": 1548,
            "aoi": axis, "pol": "s", "target": 0, "weight": 1}),
    ]
    .map(|row| Operand::from_value(&row))
}

fn close(got: f64, want: f64, tolerance: f64) {
    assert!((got - want).abs() < tolerance, "{got:.16e} vs {want:.16e}");
}

#[test]
fn coned_jacobian_matches_the_pinned_filter() {
    // DLSOptimizer._analyticJacobian at 7c9762f, columns 0, 13 and 26.
    let wide = [
        [
            1.6778627925855553e-7,
            2.980477579174046e-5,
            9.076765083722164e-8,
        ],
        [
            1.607003345200305e-5,
            0.005978174375153499,
            1.141824216710356e-5,
        ],
        [
            -6.995537633829337e-6,
            -0.0031430972514139726,
            -5.26400148436886e-6,
        ],
        [
            -2.28828994484569e-6,
            -0.0010736437481258683,
            -1.541574422741644e-6,
        ],
    ];
    let tilted = [
        [
            8.864833707162734e-6,
            0.003254713620220055,
            6.261650857093523e-6,
        ],
        [
            1.4806469892763204e-7,
            8.902748560670957e-5,
            1.0520393156245098e-7,
        ],
        [
            3.343430175540621e-7,
            -5.3688131945788224e-5,
            2.3726132239280703e-7,
        ],
        [
            -3.0927183368352e-6,
            -0.0013798996373024024,
            -2.1972951428207322e-6,
        ],
    ];
    for (axis, half_angle, expected) in [(0.0, 20.0, wide), (12.0, 5.0, tilted)] {
        let context = Context::new(&filter(half_angle)).unwrap();
        let operands = rows(axis);
        let evaluation = evaluate_in(&context, &operands);
        let j = jacobian(&context, &operands, &evaluation, &[0, 13, 26])
            .unwrap()
            .expect("fixed-grid photometric rows have analytic slopes");
        for (i, expected) in [0, 20, 29, 30].into_iter().zip(expected) {
            for (&got, want) in j[i].iter().zip(expected) {
                close(got, want, 1e-10);
            }
        }
    }
}

#[test]
fn high_q_derivative_holds_the_neighbour_raised_counts() {
    let design = filter(20.0);
    let context = Context::new(&design).unwrap();
    let operands = rows(0.0);
    let evaluation = evaluate_in(&context, &operands);
    let j = jacobian(&context, &operands, &evaluation, &[13])
        .unwrap()
        .unwrap();
    let mode = resolve_eval_mode(&design);
    let lambdas: Vec<_> = (0..29).map(|n| 1545.0 + 0.25 * f64::from(n)).collect();
    let mut grid = MeritConeGrid::new(&design, 0.0, mode);
    grid.seed(&lambdas, |spectrum| &spectrum.average.transmittance)
        .unwrap();
    let step_nm = 1e-4;
    let coating = |shift: f64| {
        let mut shifted = design.clone();
        shifted.front_layers[13].thickness_nm =
            Some(design.front_layers[13].thickness_nm() + shift);
        shifted
    };
    let [plus, minus] = [coating(step_nm), coating(-step_nm)];
    let plus = MeritConeGrid::new(&plus, 0.0, mode);
    let minus = MeritConeGrid::new(&minus, 0.0, mode);
    // The JS normal-axis grid has one ray more than its settled count.
    for (i, count) in [(0, 240), (13, 240), (14, 120), (20, 60), (22, 30), (28, 30)] {
        let lambda = lambdas[i];
        let rays = grid.nodes_at(lambda).unwrap();
        assert_eq!(rays.len(), count + 1);
        let sample = |grid: &MeritConeGrid<'_>| {
            grid.sample_on_nodes(lambda, &rays, |spectrum| &spectrum.average.transmittance)
                .unwrap()
        };
        let q: f64 = if i == 0 || i == 28 {
            0.5 / 28.0
        } else {
            1.0 / 28.0
        };
        close(
            j[i][0],
            q.sqrt() * (sample(&plus) - sample(&minus)) / (2.0 * step_nm),
            2e-9,
        );
    }
}

#[test]
fn coned_needle_gradient_matches_the_pinned_filter() {
    let design = filter(20.0);
    let context = Context::new(&design).unwrap();
    let operands = rows(0.0);
    let spec = NeedleScanSpec::for_design(
        &design,
        Side::Front,
        &["H".into(), "L".into()],
        &[1.0 / 3.0, 2.0 / 3.0],
        0.0,
    );
    let result = needle_slopes(&context, &operands, &spec, 0.5)
        .unwrap()
        .unwrap();
    close(result.merit, 0.5381911422668321, 1e-10);
    // scanNeedlesAnalytic at 7c9762f, H at a gap and inside the cavity.
    for (site, want) in [
        (NeedleSite::Gap(0), -4.243421487415841e-6),
        (NeedleSite::Gap(13), -0.0016875289855975968),
        (
            NeedleSite::Inside {
                layer: 13,
                fraction: 0,
            },
            -0.003766086829559486,
        ),
    ] {
        let i = spec
            .descriptors
            .iter()
            .position(|d| d.site == site && d.candidate == 0)
            .unwrap();
        close(
            result.numerators[i] / (result.merit * result.weight_sum),
            want,
            1e-10,
        );
    }
}
