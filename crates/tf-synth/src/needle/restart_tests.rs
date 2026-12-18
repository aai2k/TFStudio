use super::*;
use serde_json::json;
use tf_design::SurfaceMode;

#[derive(Default)]
struct Log {
    restarts: Vec<Restart>,
}

impl Observer for Log {
    fn restarted(&mut self, restart: &Restart) {
        self.restarts.push(restart.clone());
    }
}

fn stalled(mode: SurfaceMode, lock_front: bool) -> (Design, Log) {
    let mut design = Design::new("Coated plate");
    let mut locked = Layer::new("builtin:SiO2", 80.0);
    locked.locked = Some(true);
    let mut layer = Layer::new("builtin:TiO2", 30.0);
    layer.locked = Some(lock_front);
    design.front_layers = vec![layer, locked];
    design.back_layers = vec![
        Layer::new("builtin:MgF2", 76.0),
        Layer::new("builtin:Al2O3", 103.0),
    ];
    design.set_surface_mode(mode);
    design.set_ignore_other_side(false);
    // A satisfied inequality leaves every trial at zero merit. The restart
    // is visible without any further change from refinement.
    let row = Operand::from_value(&json!({
        "id":"r", "type":"RMX", "enabled":true, "weight":1, "aoi":0,
        "pol":"avg", "lambdaStart":550, "lambdaEnd":551, "target":1
    }));
    let mut log = Log::default();
    let result = run_needle_with(
        &design,
        &[row],
        &["builtin:MgF2".into()],
        &NeedleSettings::default(),
        Stop::never(),
        &mut log,
    )
    .unwrap();
    assert_eq!(result.merit, Some(0.0));
    (design, log)
}

#[test]
fn thicker_start_scales_only_adjustable_faces_and_unlocked_layers() {
    use SurfaceMode::*;
    for mode in [FrontOnly, BackOnly, BothIndependent, Symmetric] {
        let (original, log) = stalled(mode, false);
        assert_eq!(log.restarts.len(), 1);
        let restart = &log.restarts[0];
        let check = |before: &[Layer], after: &[Layer], adjustable: bool| {
            assert_eq!(before.len(), after.len());
            for (a, b) in before.iter().zip(after) {
                let factor = if adjustable && a.locked != Some(true) {
                    restart.factor
                } else {
                    1.0
                };
                assert_eq!(a.material, b.material);
                assert_eq!(b.thickness_nm(), a.thickness_nm() * factor, "{mode:?}");
            }
        };
        check(
            &original.front_layers,
            &restart.front_layers,
            mode != BackOnly,
        );
        check(
            &original.back_layers,
            &restart.back_layers,
            mode != FrontOnly,
        );
    }
}

#[test]
fn an_unlocked_opposite_coating_does_not_trigger_a_restart() {
    let (_, log) = stalled(SurfaceMode::FrontOnly, true);
    assert!(log.restarts.is_empty());
}
