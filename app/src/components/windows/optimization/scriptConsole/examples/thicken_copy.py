d = tf.design
if d is None:
    print("Open a design first.")
else:
    trial = d.copy()
    # The default side is the back for a back-only design.
    trial.scale_thicknesses(1.02)

    before = d.spectrum(420, 680)
    after = trial.spectrum(420, 680)
    print(f"Original R {before.R.mean():.3%}")
    print(f"Copy R {after.R.mean():.3%}")
