if (!tf.design) {
  console.log("Open a design first.");
} else {
  const angles = [0, 15, 30, 45];
  const s = tf.design.spectrum(400, 700, { angles });

  for (const angle of angles) {
    const R = 100 * s.angle(angle).R.at(550);
    console.log(angle + "°", R.toFixed(3) + "%");
  }
}
