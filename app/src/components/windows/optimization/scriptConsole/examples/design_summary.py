d = tf.design
if d is None:
    print("Open a design first.")
else:
    print(d.name)
    print(f"Reference {d.reference:g} nm")
    print("Front layers", len(d.layers))
    print("Back layers", len(d.back_layers))
