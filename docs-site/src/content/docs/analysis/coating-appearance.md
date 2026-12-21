---
title: Appearance Simulator
description: Turn a coated plate, lens or STEP model under a lamp in TFStudio. Apply different coatings to individual faces and compare their reflections.
ribbonIcon: coating-appearance
---

Appearance Simulator shows **what a coated part looks like as you turn it under a lamp**. On a curved lens the center and rim can reflect different colors because they meet the light at different angles. On an imported STEP part, you can give each face its own coating. Open a design and choose **Analysis → Appearance Simulator**.

<!-- shot: coating-appearance | Octagonal BK7 collector in the Softbox studio, High quality, Reflection only. The crown carries a 498 nm long-pass dichroic and the bevels carry two 532 nm coatings. Face 47 selected, highlight off. -->
![Purple and pink reflections on an octagonal BK7 collector in Softbox studio. Face 47 of 50 carries a 498 nm long-pass dichroic.](/screenshots/coating-appearance.png)

## Computed quantities

| Readout | What it shows |
|---|---|
| **Scene** | Light reflected by the coatings and light transmitted through the part, including absorption along its path. Display brightness is relative. |
| **Reflection only** | The first surface reflection and light that returns to the viewer after reflecting inside the part. A polished rear face can produce a second image of the lamp. |
| **Viewing angle** | The angle between the local surface normal and the line to the camera. Point at the sample to read the face and angle, or focus the preview and press Enter to probe its center. At 0° you are looking straight at that surface. |
| **Coating preview** | Layer thicknesses and the stack spectrum. When the materials differ, switch between **Part** and **Library** to compare the selected face with the original substrate and incident medium. **Design bands** uses the specified angle. **Visible at 0°** shows the part of 380–780 nm covered by the materials. |

## Controls and settings

### Substrate

Enter the diameter and center thickness in mm for a **Flat plate** or a lens. **Sample tilt** rotates the part independently of the lamp and camera.

| Shape | Prescription |
|---|---|
| **Ophthalmic base curve** | Both faces use the same signed radius. On the 1.53 lens-clock scale, $R$ in mm is 530 divided by the base curve in diopters. B6 (+6 D) gives 88.3 mm and B8 (+8 D) gives 66.3 mm. |
| **Spherical lens** | Set the radius $R$ in mm or curvature $1/R$ in mm⁻¹ for each face. Use zero for a plane. A positive radius puts the center of curvature toward the rear of the part. |
| **Aspheric lens** | Each face has its own radius, conic constant and even sag terms $A_4$ through $A_{20}$. Expand the higher orders on the face you want to edit. At radial height $r$ in mm, $A_n r^n$ adds to the sag in mm. Positive sag points toward the rear. |
| **Import STEP…** | Load a shaped part from a local STEP or STP file. Use a closed solid for transmission so the ray has an entry and an exit face. Its faces start bare and polished. |

**STEP import** uses occt-import-js under LGPL 2.1 and Open CASCADE Technology under LGPL 2.1 with the Open CASCADE exception. Open **Help → About → STEP import licenses** for the license text and source links. After you load a part, the **Open CASCADE · LGPL 2.1** link in **Substrate** opens the same notice.

**Solid material** starts with the design substrate. Choose another catalog material or a measured *n,k* table from a user catalog. **Use design substrate** restores the link. **Ideal black absorber** absorbs all light reaching a bare face. A coating applied to that backing can still reflect.

**Exterior medium** sets the material around the entire part, including the rim and every STEP face. It starts at **Air** in each view. Choose **H2O (Water)** to see how immersion changes refraction and coating colors. The simulator ignores the Design Editor’s incident and exit media. Your design and its Total T/R/A results stay unchanged.

### Coatings

Plates and lenses start with the design's front and rear stacks and a bare, polished rim. Use **Rim** in **Coatings** to give the cylindrical edge its own coating or a ground finish. Turn the part nearly edge-on to inspect it.

For a STEP part, select a face in the preview or in the **STEP faces** list. Check several faces to give them the same coating. Ctrl-click (Cmd-click on macOS) toggles one face and Shift-click selects a range. **Mixed assignments** means the selected faces currently differ. **Clear selection** or Escape deselects them.

- **Bare polished face** retains the reflection at the interface with the substrate. **Bare ground-glass face** softens the reflected lamp and blurs detail seen through the part.
- **Blackened face** absorbs all light reaching that face from either side. This ideal finish models complete absorption. Real black paint or ink can still reflect some light.
- **Browse coating library…** opens the coatings by class. Search by name, use, tag or material. **Choose TFS design…** opens the project folders. Pick the design's **Front** or **Back** stack. **Open TFS file…** also accepts a design from disk.
- **Apply** assigns the previewed stack to the selected faces. The folder button beside the assigned coating, **Preview or change coating**, reopens that library entry or that exact side of the design. Inspect its layers and spectrum, then close the chooser or apply a replacement.

For example, the 3–5 µm antireflection coating on silicon has no design-band plot on BK7. The BK7 data in this catalog end at 2500 nm. Select **Library** to inspect the design on its original silicon. **Apply** transfers only the layers and leaves the part material unchanged. If the stack has no shared visible data, the simulator names the limiting materials and leaves the view blank. Partial coverage can still make the displayed color uncertain.

### Lighting

**Light source** sets the reference spectrum for coating color. Choose CIE daylight (D50 or D65), A, E, an LED or a fluorescent source, and the CIE 1931 2° or 1964 10° observer. Set the lamp's azimuth, elevation, angular width and intensity to match the lamp as seen from the part.

**Import light spectrum…** opens the selected file in the [curve editor](/data-exchange/measured-spectra/#typing-a-curve-or-changing-its-points). Use a CSV or text table with wavelength in the first column and nonnegative relative spectral power in the second. For example, a row of `550,0.8` gives a relative power of 0.8 at 550 nm. Use distinct wavelengths covering 380–780 nm. The same reader as Measured Spectra detects separators, decimal marks and units. Check the horizontal unit in the editor and correct the points if needed.

**Apply** attaches the light spectrum to this Appearance window for the current design. **Edit spectrum…** reopens the points and units you applied. **Replace…** opens a different file for review. **Cancel** keeps the previous light and edits. Choosing a built-in lamp leaves the attachment available under **Light source**. Only one spectrum is attached at a time. The original file and the design's Measured Spectra list stay unchanged.

New scenes open in **Softbox studio**. Four softboxes light the sample against a charcoal background. The preset uses −0.6 EV and leaves the separate lamp off. Choose another **Scene setup** under **Lighting** to change it.

**Surround** supplies directional light seen in reflections and through the glass. **Custom room** sets the colors of the walls, floor and ceiling. **Panorama** accepts a 2:1 equirectangular Radiance HDR, PNG, JPEG or WebP image up to 4096 × 2048 pixels and 40 MiB. HDR preserves bright lights above display white. **Picture behind glass** places a flat image behind the sample and can be used with any surround.

### Camera and rendering

With **Rotation axis** set to **Free**, drag in any direction to turn the part. Keep dragging vertically to flip it over. To lock the axis, choose X and drag vertically, or Y or Z and drag horizontally.

**Front**, **Rear** and **Edge** center a plate or lens at the current zoom, even if the sample is tilted. For a STEP part, **+Z**, **−Z** and **+X** show which side of the model you look from. In **Coatings**, select one STEP face and click **Normal to face** to center it at the current zoom. For a curved surface, pick a point in the preview first to look straight at that point. **Reset view** restores the starting view and zoom.

Middle-drag or Shift-drag to pan and use the wheel to zoom around the pointer. The arrow keys rotate and Ctrl+arrow pans. **Rendering → Camera** shows the camera angles and zoom. Each design and window copy keeps its scene for the current session.

Use **Draft** while positioning the part. **Balanced** and **High** use 1K and 4K built-in HDR surrounds respectively. **High** refines edges after the camera stops, tracing 16 samples per pixel. All three use the same coating spectra. **Active renderer** identifies WebGL 2 or the CPU. Choose **CPU reference** to compare the same view.

## Reading the reflections on a faceted lens

The octagonal BK7 collector lens in the screenshot has a spherical front and a flat back. The pink arc is the image of a studio light reflected in the front surface, face 47. Its long-pass coating has a 498 nm edge at 45°. The eight upper bevels carry a 532 nm V-coat antireflection stack. The eight lower bevels carry a 532 nm high reflector designed for 45° incidence.

Switch from **Scene** to **Reflection only**. Much of the green in the lower half disappears, while the pink arc remains. This separates light reaching the camera through the part from the reflection on its crown. **Highlight selected faces** is off so you can inspect face 47's color while its coating stays selected.

For a bench comparison with a flat sample, choose **Overhead lamp**. It sets the lamp at 80° elevation, the camera at 40° and the front normal at 60°, giving 20° incidence at the center. Match the plate thickness and both surface finishes. Photograph a bare blank beside the coating at the same white balance and exposure, keeping the lamp highlight below clipping. Use [Optical Evaluation](/analysis/optical-evaluation/) for the spectrum at that angle and [Color Evaluation](/analysis/color-evaluation/) for its CIE coordinates.

## Compare illuminants from a script

In TFStudio 2.3.0, open a design and run this Python example in the [Script Console](/automation/script-console/). It saves two views of the same flat plate at the same tilt, changing only the illuminant. Choose new filenames if the files already exist.

```python
for lamp in ("D65", "FL11"):
    image = tf.design.render_appearance(
        illuminant=lamp, sample_tilt_deg=15, path=f"plate-{lamp}.png"
    )
    print(image["path"])
```

The script uses the simulator's CPU renderer and starts from the default scene. To match a view you set up by hand, supply its camera, geometry, lighting and coating assignments. For a lamp spectrum attached to the window, pass its wavelength and power pairs as `illuminant`. See [renderAppearance](/automation/api-reference/#renderappearance--render_appearance) for JavaScript and Python options, or [AI Agents](/automation/ai-agents/#preview-a-coating-with-mcp) for an inline PNG over MCP.

## Theory

At each incidence angle the simulator weights the coating's reflectance and transmittance by the illuminant spectrum and the observer's color-matching functions. It samples the coating every 1 nm from 380 to 780 nm and adapts the illuminant white to the display white. A lamp line at 502 nm contributes directly at 502 nm. A line at 502.4 nm contributes at 502 and 503 nm. Very narrow coating features can still fall between samples. Ray directions use the refractive index near 587.6 nm.

On a flat plate with two polished faces, each successive reflection can produce a shifted image of the lamp. The simulator calculates each beam through both coatings and the substrate, wavelength by wavelength, separately for s and p polarization. It adds the beam colors in linear light before fitting the result to the display. It follows up to 32 crossings of the plate. On highly reflecting plates, light remaining after that limit can cause a difference from the full sum in **Optical Evaluation**.

On curved faces and after a ray reaches the rim, the simulator combines surface responses in RGB. A ground face uses angle-averaged Fresnel power and Lambertian scatter to approximate a coarse finish. Its grain scale is illustrative. A measured scattering distribution is needed to reproduce a particular grit.

The surround supplies RGB radiance from each direction. The custom room omits light bouncing between walls. For STEP parts, a ray that exits the solid samples the surround directly, so a separate part or an exterior concave face beyond that exit contributes no further reflection.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., §12.2, pp. 457–463, on color from a coating spectrum.
- CIE reference spectra at 1 nm intervals for [LED illuminants](https://doi.org/10.25039/CIE.DS.dhcw57sd) and [fluorescent illuminants](https://doi.org/10.25039/CIE.DS.54hy6srn).
- M. Pharr, W. Jakob and G. Humphreys, *Physically Based Rendering*, 4th ed., [Diffuse Reflection](https://pbr-book.org/4ed/Reflection_Models/Diffuse_Reflection).
