if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const s = d.spectrum(400, 700, { angles: [45] });
  const Rs = 100 * s.Rs.at(550);
  const Rp = 100 * s.Rp.at(550);

  console.log("Rs =", Rs.toFixed(3) + "%");
  console.log("Rp =", Rp.toFixed(3) + "%");
}
