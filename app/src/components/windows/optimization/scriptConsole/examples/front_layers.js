if (!tf.design) {
  console.log("Open a design first.");
} else {
  // Layer 1 is next to the substrate.
  for (const layer of tf.design.layers) {
    const nm = layer.thickness.toFixed(2);
    console.log(layer.number, layer.material, nm, "nm");
  }
}
