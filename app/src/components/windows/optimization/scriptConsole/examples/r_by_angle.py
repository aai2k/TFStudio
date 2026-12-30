d = tf.design
if d is None:
    print("Open a design first.")
else:
    angles = [0, 15, 30, 45]
    s = d.spectrum(400, 700, angles=angles)

    for angle in angles:
        r = s.angle(angle).R.at(550)
        print(f"{angle}° {r:.3%}")
