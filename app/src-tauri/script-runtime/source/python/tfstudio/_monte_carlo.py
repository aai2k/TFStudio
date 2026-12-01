"""A Monte Carlo sample that can be read in several views."""

from collections.abc import Mapping
from copy import deepcopy

from ._errors import TFStudioError
from ._names import api_names
from ._refusals import Words, worded
from ._stop import run_hooks


class MonteCarloRun:
    """The recorded trials and original design from Design.sample_monte_carlo()."""

    def __init__(self, calls, sampled):
        self._calls = calls
        self._sampled = sampled

    @property
    def n_trials(self):
        """Number of completed trials."""
        return self._sampled["nTrials"]

    @property
    def seed(self):
        """Random seed used to draw the trials."""
        return self._sampled["seed"]

    @property
    def settings(self):
        """Settings used to draw and score the trials, as a dictionary."""
        return deepcopy(self._sampled["settings"])

    @property
    def spec(self):
        """Specification yield and failures, or None without a specification."""
        return deepcopy(self._sampled["spec"])

    @property
    def trials(self):
        """Copies of the layer errors and specification verdict for each trial."""
        return deepcopy(self._sampled["trials"])

    def evaluate(self, view, **settings):
        """Evaluate a spectrum, electric field or delay view from the recorded errors.

        The view is a dictionary with kind, side and the view's settings in
        snake_case. The optional env selects a recorded environment by number
        or ID. Pass a one-based trial number for that trial's curve. Otherwise
        the result contains statistics over the run in the view's display units.
        Pass threads to override the run's maximum worker count, or None for Auto.
        Progress and stop use the same hooks as Design.sample_monte_carlo().
        """
        if not isinstance(view, Mapping):
            raise TFStudioError("evaluate: view is a dictionary of Monte Carlo view settings")
        hooks = run_hooks(settings, lambda: ["onProgress"])
        options = api_names(settings)
        if "threads" in settings:
            options["threads"] = settings["threads"]
        with worded(Words("monteCarloView", "evaluate", extra=("progress", "stop"))):
            return self._calls.monteCarloView(
                self._sampled, api_names(view), options, hooks)

    def trial_design(self, number, name=None):
        """An independent Design for the one-based trial number, ready to save."""
        from ._design import Design

        with worded(Words("monteCarloTrialDesign", "trial_design")):
            return Design(self._calls, self._calls.monteCarloTrialDesign(self._sampled, number, name))
