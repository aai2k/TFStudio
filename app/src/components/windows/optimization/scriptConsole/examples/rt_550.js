if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const s = d.spectrum(400, 700);

  // The API returns fractions. Print percentages.
  const R = s.R.at(550);
  const T = s.T.at(550);
  console.log("R =", (100 * R).toFixed(3) + "%");
  console.log("T =", (100 * T).toFixed(3) + "%");
}
