"""Coating appearance on a design, in the Script Console and standalone Python."""

from ._calls import _absolute
from ._names import api_names
from ._refusals import Words, worded


class Appearance:
    def render_appearance(self, **options):
        """Render the design as a PNG with the CPU Appearance Simulator.

        width and height are pixels (16 to 2048 each, default 320 by 240).
        quality can be "draft", "balanced" or "high". Use snake_case for
        scene settings such as sample_tilt_deg, lamp_azimuth_deg, exposure_ev,
        reflection_only and step_path. exterior_medium is one material ID
        for all faces, default "Air". Use "H2O" for immersion in water.
        illuminant accepts a standard ID or a
        dict with name and power, a list of [wavelength_nm, relative_power] pairs.

        The result gives width, height, quality, backend and pngBase64. Pass
        path to save the PNG and get path in place of pngBase64. Set overwrite
        to True to replace an existing file.

        Example::

            image = design.render_appearance(width=640, height=480, sample_tilt_deg=15)
            print(len(image["pngBase64"]))
        """
        given = api_names(options)
        for key in ("path", "stepPath"):
            if key in given:
                given[key] = _absolute(given[key])
        with worded(Words("renderAppearance", "render_appearance")):
            return self._calls._call("renderAppearance", self._data, given)
