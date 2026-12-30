d = tf.design
if d is None:
    print("Open a design first.")
else:
    s = d.spectrum(420, 680)
    low = s.R.min()
    i = s.R.index(low)

    print(f"Wavelength {s.wavelength[i]:g} nm")
    print(f"R = {low:.3%}")
