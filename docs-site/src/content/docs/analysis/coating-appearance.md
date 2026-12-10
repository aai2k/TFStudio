---
title: Appearance Simulator
description: See the reflection and transmission of a coated plate, lens or STEP part under a movable light.
ribbonIcon: coating-appearance
---

Open a design and choose **Analysis → Appearance Simulator**, beside **Color**. On a curved sample, the incidence angle changes across the aperture, so the same coating can look different at the center and rim.

Each design and window copy keeps its scene during the current session. Record the setup before closing TFStudio if you need to repeat a comparison.

![A rectangular studio light reflected in a six-layer mirror on a 12.7 mm diameter, 3 mm thick BK7 plate. The sample tilt is 60° and the camera elevation is 40°.](/screenshots/coating-appearance.png)

Set **Rotation axis** to **Free** and drag horizontally or vertically to orbit the camera. For a fixed scene axis, choose **X** and drag vertically, or choose **Y** or **Z** and drag horizontally. In a head-on view of an upright plate with zero camera roll, +X points right, +Y up and +Z toward you. The camera's up direction rotates with it, so looking along the selected axis lets you roll the image in place. The arrow keys follow the same axis setting. Middle-drag or Shift-drag to pan. The wheel zooms around the point under the pointer. Ctrl with an arrow key pans, and **Reset view** recenters the sample.

## Set up the sample

In **Substrate**, choose a flat plate or a round lens and enter the diameter and center thickness in millimeters. **Ophthalmic base curve** accepts a signed lens-clock power in diopters. On the 1.53 calibration, the radius in millimeters equals 530 divided by that power. Entering +6 D or +8 D (B6 or B8) gives a radius of about 88.3 or 66.3 mm, respectively. In this preset both faces have the same radius and their vertices are separated by the center thickness. For a **Spherical lens**, enter each face's signed radius in mm or reciprocal curvature in mm⁻¹. Zero makes a plane. A positive radius places the center of curvature behind that surface's vertex.

**Aspheric lens** uses a rotationally symmetric even asphere on each face. Each face has its own signed radius, conic constant *k* and even-order sag coefficients A₄ through A₂₀. Expand the higher-order terms under the face you want to edit. A coefficient of order *n* adds Aₙrⁿ mm to the conic sag, where *r* is the distance from the optical axis in mm and Aₙ is in mm¹⁻ⁿ. Positive sag points toward the rear. Enter small coefficients in scientific notation. Automatic rendering uses WebGL 2 for supported profiles and the CPU reference when the available GPU precision is insufficient. Import a STEP solid for nonrotational surfaces.

**Sample tilt** turns the part independently of the camera and light. A positive tilt raises the front surface normal above the horizontal. Under **Rendering → Camera**, set the azimuth, elevation, roll and zoom to reproduce a viewing position.

Point at the sample to read the viewing angle and the first surface you are looking at. The angle is measured between the line to the camera and the local surface normal, with 0° at normal view. Lamp incidence depends on the direction to the light. The readout names the front, rear, rim, or numbered STEP face. With the preview focused, press **Enter** to read the surface at its center.

The sample starts with the current design's front and rear coatings. In **Coatings**, choose a bare surface to see the contribution of the polished substrate alone on that face. **Browse coating library** shows the same classes and layer strips as the Coating Library. Open a class or search by coating name, use, tag or material. **Choose TFS design** shows the folders from the Project Explorer. Search by design name or folder path, choose **Front** or **Back**, then click **Apply** to assign the previewed stack. **Open TFS file** loads a design from disk. Earlier imports are available under **Imported designs**.

Choose **Bare ground-glass face** on either side of a plate or lens, or on an individual STEP face. One ground face softens the light reflected from that side and blurs objects seen through the part. The coarse preview uses [Lambertian scatter](https://pbr-book.org/4ed/Reflection_Models/Diffuse_Reflection), with reflected and transmitted power averaged over the angles at the bare interface. The grain is attached to the part and uses 0.55 mm cells as a preview scale. The surface shape and bulk absorption still determine what light can reach the eye. Measured haze and scatter depend on the finish of the actual part.

The preview shows layer thicknesses and the spectrum of the selected stack on the sample substrate, using the exterior medium of the face receiving the coating. With **Ideal black absorber**, it shows reflectance from the stack on an index-matched backing. Library entries open at their specified incidence angle and mark the design bands. Use **Visible at 0°** to check 380–780 nm at normal incidence. Project and imported designs show their reference wavelength and use the visible preview. The spectrum ends where the material data ends.

For a shaped window, import a local `.step` or `.stp` file from **Substrate**. Use a closed solid for a transmission preview so a ray can meet both an entry face and an exit face. Once a ray leaves the solid, it samples the surroundings directly. Paths that strike a second part or return to an exterior concave face need further tracing.

In **Coatings**, the **STEP faces** list shows the coating or finish on every face. Imported faces start bare and polished. Click a face in the preview or its name in the list to select it. If it is the only selected face, clicking it again clears the selection. Clicking empty space in the preview also clears it.

To coat several faces, check their boxes or choose **Select all**. In the preview or list, Ctrl-click (Cmd-click on macOS) adds or removes a face. Shift-click selects a range in face-number order. Shift-drag still pans the preview. With the list focused, Space toggles a face and Ctrl/Cmd+arrow moves the keyboard focus without changing the selection. Use **Clear selection** or press Escape in the list or preview to deselect.

The coating field shows **Mixed assignments** when the selected faces have different finishes or coatings. Choosing a finish applies it to every selected face. In the design or library chooser, **Apply** assigns the previewed stack to those faces. Clear **Highlight selected faces** to inspect their optical appearance while keeping the selection.

## Choose the solid material

The sample starts with the substrate from the current design. Open **Solid material** to choose a different material for the preview. Browse the usual catalogs or use the **Metals**, **Polymers** and **Semiconductors** tabs. A measured *n,k* table saved in a user catalog in Material Editor is available in the same picker. **Use design substrate** restores the link to the design.

The coating and the material's optical constants determine the surface reflection. Absorption also depends on how far light travels inside the part. On a 3 mm N-BK7 plate you can see a picture through the glass and a second lamp reflection from the polished back. A gold part of the same thickness shows the front reflection because the metal absorbs the light entering it.

Choose **Ideal black absorber** for a perfectly absorbing backing. A bare face returns zero light. An applied coating can still produce a colored reflection.

Illumination comes from the external scene.

## Look at a lamp reflection

The illuminant supplies the reference spectrum for calculating coating colors. The lamp adds light from its position. The surround supplies directional RGB light that appears in reflections, through the sample and beyond its edges.

Under **Lighting**, set the light direction and angular size to match the lamp as seen from the sample. **Light source** offers CIE D65 and D50 daylight, A incandescent, E equal energy, LED-B1, LED-B3 and LED-B5, and fluorescent FL2, FL7 and FL11. Select the CIE 1931 2° observer for a small field or CIE 1964 10° for a larger field. The simulator uses the selected observer to integrate color and adapts the source white to the display white. [CIE fluorescent lamp data](https://doi.org/10.25039/CIE.DS.ukaymjdn)

To match a measured lamp, choose **Import light spectrum…** and open a two-column text file (CSV, TSV, TXT or DAT) with wavelength first and relative spectral power second. Use unquoted values separated by commas, tabs, spaces or semicolons. Wavelengths default to nm. For µm, use a heading such as `wavelength_um`. Supply distinct positive wavelengths covering 380–780 nm and finite, nonnegative powers. The renderer interpolates onto a 5 nm grid, so features narrower than that grid can be missed. The imported source is selected immediately and stays in **Light source** for this design and window session when you switch back to a CIE source. Importing the same filename again replaces its spectrum.

Under **Scene setup**, choose **Overhead lamp** to set up a room with the lamp at 80° elevation and the camera at 40° elevation in the same vertical plane. It tilts the sample by 60°, halfway between those directions. A flat face then reflects the lamp toward the camera at a nominal incidence angle of 20°.

Choose **Custom** to start with an editable room at the current viewing angle. Set the wall, floor and ceiling colors or choose another surround. After trying a preset, select **Custom** again to return to your last surround, sample tilt, camera and lamp position in this window.

Under **Lighting → Surround**, choose **Panorama** and import a 2:1 equirectangular image up to 4096 × 2048 pixels and 40 MiB. The image wraps around the sample and appears in reflections, through the glass and beyond its edges. **Picture behind glass** puts a flat image behind the sample. Both images can be used in the same scene.

Radiance RGBE `.hdr` preserves brightness above white. The preview treats its stored values as linear RGB with sRGB primaries and does not apply the file’s calibration metadata. Very bright captures are scaled together to fit the texture range. PNG, JPEG and WebP are decoded to linear light from their display colors, so a clipped light in a photograph stays clipped.

Choose **Custom room** to set one color for all four walls and individual colors for the floor and ceiling. As you orbit the sample, rays meet different surfaces in the room. These colors supply the outgoing light from each surface for the preview. The model omits light bouncing between room surfaces.

In **Scene**, the light reflected from the sample mixes with the light passing through it. **Reflection only** shows reflection from the first surface and light returning through the glass toward the viewer. A polished rear face can contribute a second image of the lamp.

## Adjust rendering quality

In **Rendering**, choose **Draft** for quicker adjustments or **High** to inspect fine edges. For the built-in HDR surrounds, **Balanced** uses a 1K image and **High** uses a 4K image. Imported panoramas keep their original resolution. **High** refines the preview in bands after you stop moving. Its final image averages 16 rays per pixel. Look for differences at narrow reflections, fine background detail and silhouettes. All three modes use the same coating spectra. **Auto (prefer GPU)** tries WebGL 2 and falls back to the CPU if the device cannot draw the scene. **Active renderer** shows which one drew the view. Choose **CPU reference** to compare the same scene using the CPU renderer.

## Compare with a physical sample

Match the part thickness, coatings on both faces and the lamp position before comparing color. Keep the lamp reflection below clipping in a photograph. A bare glass blank beside the coated part gives a reference under the same exposure and white balance. Two lamps sold as neutral white can produce different coating colors. The LED-B3 reference spectrum comes from the [CIE data set for LED lamps](https://doi.org/10.25039/CIE.DS.vgssnyfg).

The window samples coating spectra from 380 to 780 nm in 5 nm steps. For a flat transmitting plate with polished faces, it also evaluates direct transmission and the first rear reflection spectrally for the assigned pair of coatings. Ray directions use the refractive index at 587.6 nm. Curved or ground faces and later internal reflections combine the coating responses in RGB, which can affect the tint of strongly selective coatings. A background photograph supplies color and brightness already recorded by the camera.

For spectral R and T at a specified angle, use [Optical Evaluation](/analysis/optical-evaluation/). To read CIE coordinates under a chosen illuminant and observer, use [Color Evaluation](/analysis/color-evaluation/).

Checks against Mitsuba 3 use a known camera, a square light source and ideal surfaces. They cover the outline and lamp reflection of a tilted plate, the highlight position on a B6 surface, five refracted rays through a flat plate to a background image, and the strength of the two-surface reflection of clear uncoated glass.
