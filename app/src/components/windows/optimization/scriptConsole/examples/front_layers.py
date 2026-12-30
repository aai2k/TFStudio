d = tf.design
if d is None:
    print("Open a design first.")
else:
    # Layer 1 is next to the substrate.
    for layer in d.layers:
        nm = layer.thickness
        print(layer.number, layer.material,
              f"{nm:.2f} nm")
