d = tf.design
if d is None:
    print("Open a design first.")
else:
    s = d.spectrum(420, 680)
    print(f"Mean R {s.R.mean():.3%}")
    print(f"Peak R {s.R.max():.3%}")
