if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const copy = d.copy();
  // The default side is the back for a back-only design.
  copy.scaleThicknesses(1.02);

  function meanR(design) {
    const s = design.spectrum(420, 680);
    return (100 * s.R.mean()).toFixed(3) + "%";
  }
  console.log("Original R", meanR(d));
  console.log("Copy R", meanR(copy));
}
