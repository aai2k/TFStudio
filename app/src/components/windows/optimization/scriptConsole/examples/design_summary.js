const d = tf.design;
if (!d) {
  console.log("Open a design first.");
} else {
  console.log(d.name);
  console.log("Reference", d.reference, "nm");
  console.log("Front layers", d.layers.length);
  console.log("Back layers", d.backLayers.length);
}
