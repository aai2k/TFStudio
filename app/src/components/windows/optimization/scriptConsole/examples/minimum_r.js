if (!tf.design) {
  console.log("Open a design first.");
} else {
  const s = tf.design.spectrum(420, 680);
  const low = s.R.min();
  const i = s.R.indexOf(low);

  console.log("Wavelength", s.wavelength[i], "nm");
  console.log("R =", (100 * low).toFixed(3) + "%");
}
