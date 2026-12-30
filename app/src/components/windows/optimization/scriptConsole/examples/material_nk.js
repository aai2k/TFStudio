const d = tf.design;
if (!d) {
  console.log("Open a design first.");
} else if (d.totalThickness() === 0) {
  console.log("Add a coating first.");
} else {
  // The profile uses the material data saved in the design.
  const side = { both: "total", back: "back" }[d.sides] ?? "front";
  const profile = d.indexProfile({ wavelength: 550, side });
  const seen = new Set();
  for (const layer of profile.layers) {
    if (!seen.has(layer.material)) {
      console.log(layer.material, "n =", layer.n.toFixed(4), "k =", layer.k);
      seen.add(layer.material);
    }
  }
}
