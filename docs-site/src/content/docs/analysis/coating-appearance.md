---
title: Coating Appearance
description: See the reflection and transmission of a coated plate, lens or STEP part under a movable light.
ribbonIcon: coating-appearance
---

Open a design and choose **Analysis → Appearance**, beside **Color**. On a curved sample, the incidence angle changes across the aperture, so the same coating can look different at the center and rim.

![A rectangular studio light reflected in a six-layer mirror on a 12.7 mm diameter, 3 mm thick BK7 plate. The sample tilt is 60° and the camera elevation is 40°.](/screenshots/coating-appearance.png)

Set **Rotation axis** to **Free** and drag horizontally or vertically to orbit the camera. For a fixed scene axis, choose **X** and drag vertically, or choose **Y** or **Z** and drag horizontally. In a head-on view of an upright plate with zero camera roll, +X points right, +Y up and +Z toward you. The camera's up direction rotates with it, so looking along the selected axis lets you roll the image in place. The arrow keys follow the same axis setting. Middle-drag or Shift-drag to pan. The wheel zooms around the point under the pointer. Ctrl with an arrow key pans, and **Reset view** recenters the sample.

## Set up the sample

In **Substrate**, choose a flat plate or a round lens. Set the diameter and center thickness in millimeters. The B6 and B8 presets use the 1.53 lens-clock convention and make a meniscus with equal front and rear radii, about 88.3 mm for B6 and 66.3 mm for B8. **Ophthalmic base curve** accepts a signed value in diopters. On the 1.53 lens clock the radius in millimeters is 530 divided by that value. This preset gives both faces the same radius and keeps the center thickness. For measured geometry, enter each face's signed radius in mm or its reciprocal curvature in mm⁻¹. Zero makes a plane. On either surface, a positive radius places the center of curvature on the rear side of its vertex.

**Even asphere** adds a conic constant *k* and fourth- and sixth-order sag coefficients to each face. Enter A₄ in mm⁻³ and A₆ in mm⁻⁵. The terms add A₄r⁴ and A₆r⁶ to the conic sag, where *r* is the distance from the optical axis in mm. Positive sag points toward the rear. The CPU renderer traces these surfaces. For nonrotational surfaces, import a STEP solid.

**Sample tilt** turns the part independently of the camera and light. A positive tilt raises the front surface normal above the horizontal. **Camera azimuth** and **Camera elevation** set the direction from which you view the sample.

The sample starts with the current design's front and rear coatings. In **Coatings**, choose a bare surface to see the contribution of the polished substrate alone on that face. Choose **Browse coating library** to search the built-in collection or **My coatings**. **Choose TFS design** searches project names and folder paths. Select the source stack, then select the design. **Open TFS file** applies the chosen side of a file from disk. Earlier imports are available under **Imported designs**. A coating assignment changes the appearance scene. The sample keeps its own substrate when you apply another stack.

For a shaped window, import a local `.step` or `.stp` file from **Substrate**. Use a closed solid for a transmission preview so a ray can meet both an entry face and an exit face. Once a ray leaves the solid, it samples the surroundings directly. Paths that strike a second part or return to an exterior concave face need further tracing. The imported part starts with all faces bare. Click a face, or choose it by number in **Coatings**, then assign its stack. Face selections belong to the imported part.

## Choose the body material

The sample initially uses the substrate from the current design. In **Body material**, select another glass or metal for the whole part in this scene. For a polished metal or semiconductor, select **Opaque polished solid** and search for a material such as **Al (Aluminum)** or **Ge (Germanium)**. If you have measured *n,k*, save the table in a user catalog in Material Editor and select it here. **Use design substrate** restores the link to the current design. **Body model** sets what happens to light at the coated face.

| Body model | What you see |
|---|---|
| Transmitting solid | Light refracts into the material and can return from an internal reflection or leave through another face. |
| Opaque polished solid | The selected material's optical constants, *n* and *k*, and the coating determine the specular reflection. Light entering the body is absorbed. Use this for a polished metal that is thick enough to block transmission. |
| Ideal black absorber | Each face has an absorbing backing matched to its exterior medium. A bare face returns zero light. An applied coating can still produce a colored reflection. |

Illumination comes from the external scene. Matte or rough materials require a scattering model, and a hot body that radiates light requires an emission model.

## Look at a lamp reflection

Under **Lighting**, set the light direction and angular size to match the lamp as seen from the sample. Choose daylight D65, incandescent illuminant A, or the neutral LED reference LED-B3. Select the CIE 1931 2° observer for a small field or the CIE 1964 10° observer for a larger one. The observer determines how the spectrum is weighted for color.

Under **Scene setup**, choose **Overhead lamp** to set up a room with the lamp at 80° elevation and the camera at 40° elevation in the same vertical plane. It tilts the sample by 60°, halfway between those directions. A flat face then reflects the lamp toward the camera at a nominal incidence angle of 20°.

In **Scene**, the light reflected from the sample mixes with the light passing through it. Load a background picture to see it through the glass. **Reflection only** shows reflection from the first surface and light returning through the glass toward the viewer. A polished rear face can contribute a second image of the lamp.

## Adjust rendering quality

In **Rendering**, choose **Draft** for quicker adjustments or **High** to inspect fine edges. **Balanced** uses a 1K environment map. **High** loads the 4K HDR capture and refines the image in bands after you stop moving. Its final image averages 16 rays per pixel. Look for differences at narrow reflections, fine background detail and silhouettes. All three modes use the same coating spectra. **Auto (prefer GPU)** tries WebGL 2 and falls back to the CPU if the device cannot draw the scene. **Active renderer** shows which one drew the view. Choose **CPU reference** to compare the same scene using the CPU renderer.

## Compare with a physical sample

Match the part thickness, coatings on both faces and the lamp position before comparing color. Keep the lamp reflection below clipping in a photograph. A bare glass blank beside the coated part gives a reference under the same exposure and white balance. Two lamps sold as neutral white can produce different coating colors. The LED-B3 reference spectrum comes from the [CIE data set for LED lamps](https://doi.org/10.25039/CIE.DS.vgssnyfg).

The window samples coating spectra from 380 to 780 nm in 5 nm steps. For a flat transmitting plate, it also evaluates direct transmission and the first rear reflection spectrally for the assigned pair of coatings. Ray directions use the refractive index at 587.6 nm. Curved surfaces and later internal reflections combine the coating responses in RGB, which can affect the tint of strongly selective coatings. A background photograph supplies color and brightness already recorded by the camera.

For spectral R and T at a specified angle, use [Optical Evaluation](/analysis/optical-evaluation/). To read CIE coordinates under a chosen illuminant and observer, use [Color Evaluation](/analysis/color-evaluation/).

Checks against Mitsuba 3 use a known camera, a square light source and ideal surfaces. They cover the outline and lamp reflection of a tilted plate, the highlight position on a B6 surface, five refracted rays through a flat plate to a background image, and the strength of the two-surface reflection of clear uncoated glass.
