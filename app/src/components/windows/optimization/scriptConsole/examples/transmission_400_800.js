if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const s = d.spectrum(400, 800, { step: 50 });

  for (const nm of s.wavelength) {
    const T = 100 * s.T.at(nm);
    console.log(nm, "nm", T.toFixed(2) + "%");
  }
  const total = d.totalThickness();
  console.log("Thickness", total.toFixed(2), "nm");
}
