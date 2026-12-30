d = tf.design
if d is None:
    print("Open a design first.")
else:
    print(f"Reference {d.reference:g} nm")
    print(f"Physical {d.total_thickness():.2f} nm")
    optical = d.optical_thickness()
    if optical is None:
        print("Optical thickness unavailable. Check the layer materials.")
    else:
        print(f"Optical {optical:.2f} nm")
