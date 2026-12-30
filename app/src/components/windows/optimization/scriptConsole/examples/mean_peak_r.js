if (!tf.design) {
  console.log("Open a design first.");
} else {
  const s = tf.design.spectrum(420, 680);
  const mean = 100 * s.R.mean();
  const peak = 100 * s.R.max();

  console.log("Mean R", mean.toFixed(3) + "%");
  console.log("Peak R", peak.toFixed(3) + "%");
}
