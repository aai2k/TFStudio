d = tf.design
if d is None:
    print("Open a design first.")
else:
    s = d.spectrum(400, 700, angles=[45])
    print(f"Rs = {s.Rs.at(550):.3%}")
    print(f"Rp = {s.Rp.at(550):.3%}")
