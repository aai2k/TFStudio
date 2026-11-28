/**
 * Monte Carlo error analysis of a coating (Macleod §13.7, "Tolerances").
 *
 * Statistical evaluation of the influence of random manufacturing errors on a spectral
 * characteristic: each layer's thickness is wrong by RMS_abs + RMS_rel · d, and optionally the
 * Re(n) and Im(n) of each layer or material by an absolute σ, drawn from the chosen distribution.
 * The output is the theoretical curve, the sample mean and the ±kσ corridor of the trials.
 *
 * The run is the backend's (`monteCarloRun`, crate `tf-montecarlo`): the draws from one seeded
 * stream, every spectrum, every check of a specification and the statistics. This folder keeps the
 * request a window sends, the seed helpers and the bands a yield is coloured with.
 */

export { monteCarloRequest, trialCurveRequest } from './errorAnalysis/monteCarloRequest.js';
