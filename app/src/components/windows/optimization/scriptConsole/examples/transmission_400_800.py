d = tf.design
if d is None:
    print("Open a design first.")
else:
    s = d.spectrum(400, 800, step=50)
    for nm, t in zip(s.wavelength, s.T):
        print(f"{nm:g} nm {t:.2%}")

    total = d.total_thickness()
    print(f"Thickness {total:.2f} nm")
