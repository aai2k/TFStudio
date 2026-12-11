use num_complex::Complex64;
use tf_optics::tilted_admittances;

const AIR: Complex64 = Complex64::new(1.0, 0.0);
const GLASS: Complex64 = Complex64::new(1.5, 0.0);

fn close(actual: Complex64, expected: Complex64) {
    assert!((actual - expected).norm() < 1e-12, "{actual} != {expected}");
}

#[test]
fn normal_incidence_preserves_the_tabulated_index_in_the_plotted_convention() {
    let metal = Complex64::new(0.25, 3.2);
    for modified in [false, true] {
        let (s, p) = tilted_admittances(AIR, metal, 0.0, modified).unwrap();
        close(s, metal.conj());
        close(p.unwrap(), metal.conj());
    }
}

#[test]
fn oblique_values_follow_the_fresnel_and_modified_admittances() {
    // sin(30 degrees) = 1/2, so N cos(theta) = sqrt(1.5^2 - 0.5^2).
    let cos0 = 3.0_f64.sqrt() / 2.0;
    let es = 2.0_f64.sqrt();
    let ep = 2.25 / es;
    for (modified, s_ref, p_ref) in [(false, es, ep), (true, es / cos0, ep * cos0)] {
        let (s, p) = tilted_admittances(AIR, GLASS, 30.0, modified).unwrap();
        close(s, s_ref.into());
        close(p.unwrap(), p_ref.into());
    }
}

#[test]
fn the_outgoing_wave_decays_beyond_critical_and_only_p_has_a_pole_at_critical() {
    let (s, p) = tilted_admittances(GLASS, AIR, 60.0, false).unwrap();
    let decay = (1.5_f64.powi(2) * 0.75 - 1.0).sqrt();
    close(s, Complex64::new(0.0, -decay));
    close(p.unwrap(), Complex64::new(0.0, 1.0 / decay));
    for modified in [false, true] {
        let high = Complex64::new(2.0, 0.0);
        let (s, p) = tilted_admittances(high, AIR, 30.0, modified).unwrap();
        assert_eq!(s, Complex64::ZERO);
        assert_eq!(p, None);
        assert!(
            tilted_admittances(high, AIR, 30.000001, modified)
                .unwrap()
                .1
                .is_some()
        );
    }
}

#[test]
fn absorbing_incidence_follows_the_real_invariant_and_normalizes_to_its_own_index() {
    let incident = Complex64::new(1.5, 0.25);
    let (s, p) = tilted_admittances(incident, incident, 60.0, true).unwrap();
    close(s, incident.conj());
    close(p.unwrap(), incident.conj());

    let metal = Complex64::new(0.6, 2.0);
    let normal_wavevector = (metal * metal - 1.5_f64.powi(2) * 0.75).sqrt();
    let (s, p) = tilted_admittances(incident, metal, 60.0, false).unwrap();
    close(s, normal_wavevector.conj());
    close(p.unwrap(), (metal * metal / normal_wavevector).conj());
}

#[test]
fn grazing_matched_media_stay_normalized_and_undefined_inputs_are_refused() {
    let (s, p) = tilted_admittances(GLASS, GLASS, 89.9999999, true).unwrap();
    close(s, GLASS);
    close(p.unwrap(), GLASS);
    for invalid in [f64::NAN, -5.0, 90.0] {
        assert!(tilted_admittances(AIR, GLASS, invalid, false).is_err());
    }
    assert!(tilted_admittances(AIR, Complex64::new(0.3, -0.5), 45.0, false).is_err());
}
