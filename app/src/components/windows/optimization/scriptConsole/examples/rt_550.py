d = tf.design
if d is None:
    print("Open a design first.")
else:
    s = d.spectrum(400, 700)

    # Format the fractions as percentages.
    print(f"R = {s.R.at(550):.3%}")
    print(f"T = {s.T.at(550):.3%}")
