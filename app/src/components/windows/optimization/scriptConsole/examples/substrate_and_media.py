d = tf.design
if d is None:
    print("Open a design first.")
else:
    glass = d.substrate
    print("Incident", d.incident_medium)
    print("Substrate", glass.material)
    print(f"Thickness {glass.thickness:g} mm")
    print("Exit", d.exit_medium)
