if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const physical = d.totalThickness();
  const optical = d.opticalThickness();

  console.log("Reference", d.reference, "nm");
  console.log("Physical", physical.toFixed(2), "nm");
  if (optical === null) {
    console.log("Optical thickness unavailable. Check the layer materials.");
  } else {
    console.log("Optical", optical.toFixed(2), "nm");
  }
}
