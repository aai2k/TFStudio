if (!tf.design) {
  console.log("Open a design first.");
} else {
  const d = tf.design;
  const glass = d.substrate;

  console.log("Incident", d.incidentMedium);
  console.log("Substrate", glass.material);
  console.log("Thickness", glass.thickness, "mm");
  console.log("Exit", d.exitMedium);
}
