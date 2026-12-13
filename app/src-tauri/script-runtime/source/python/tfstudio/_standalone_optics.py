"""Optical reports that can be calculated without a coating design."""

from ._design import Design
from ._errors import TFStudioError
from ._names import api_names
from ._refusals import Words, worded


class StandaloneOptics:
    def list_appearance_coatings(self):
        """Return the built-in coatings available for face assignments as a list of dicts with id and name."""
        return self._calls._call("listAppearanceCoatings")

    def _optical_report(self, call, method, options, design):
        if design is not None and not isinstance(design, Design):
            raise TFStudioError("{}: design must be a Design".format(method))
        with worded(Words(call, method, names={"from": "start", "to": "end"})):
            return self._calls._call(call, api_names(options), design._data if design is not None else None)

    def antireflection_limit(self, start=None, end=None, *, n0=None, ns=None, n_l=None,
                             n_h=None, b=None, clusters=None, design=None):
        """Estimate band-average reflectance (%) against coating optical thickness (nm).

        start and end are wavelengths in nm. n0, ns, n_l and n_h are the real
        indices of the incident medium, substrate, low and high index films.
        b is the Amotchkina calibration factor. Each row in the result gives a
        cluster count, opticalThicknessNm, amotchkinaPercent and willeyPercent.
        rInfinityPercent is the Amotchkina asymptote. Pass a Design to compare
        its coated face when its materials match these model assumptions.
        """
        options = {"from": start, "to": end, "n0": n0, "ns": ns, "nL": n_l,
                   "nH": n_h, "b": b, "clusters": clusters}
        return self._optical_report("antireflectionLimit", "antireflection_limit", options, design)

    def tilted_admittances(self, start=None, end=None, *, materials=None, incident_medium=None,
                           angle=None, step=None, normalization=None, design=None):
        """Return wavelength in nm and complex s and p admittances for each material.

        angle is in degrees in the incident medium. normalization is "ordinary"
        or "modified". Pass a Design to resolve its embedded materials. Each
        series gives s and p as re and im arrays, with None for a singularity.
        """
        options = {"from": start, "to": end, "materials": materials, "incidentMedium": incident_medium,
                   "angle": angle, "step": step, "normalization": normalization}
        return self._optical_report("tiltedAdmittances", "tilted_admittances", options, design)
