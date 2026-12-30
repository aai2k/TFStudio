d = tf.design
if d is None:
    print("Open a design first.")
elif d.total_thickness() == 0:
    print("Add a coating first.")
else:
    # The profile uses the material data saved in the design.
    side = {"both": "total", "back": "back"}.get(d.sides, "front")
    profile = d.index_profile(wavelength=550, side=side)
    seen = set()
    for layer in profile.layers:
        if layer.material not in seen:
            print(f"{layer.material} n = {layer.n:.4f} k = {layer.k:g}")
            seen.add(layer.material)
