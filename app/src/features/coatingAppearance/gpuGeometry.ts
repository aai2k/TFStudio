import { asphereProfiles, clearAperture, lensRadius, slopeRange, surfaceSag, type AsphereProfile } from './asphere.js';
import { sag, surfaceRadii, type GeometrySettings } from './geometry.js';
import { gpuAsphereProfile } from './gpuAsphereProfile.js';

type Pair = [number, number];
type PolynomialOrder = 0 | 1 | 2;
type Profile = NonNullable<ReturnType<typeof gpuAsphereProfile>>;
interface Lens {
    radius: number;
    aperture: number;
    halfThickness: number;
    curvature: Pair;
    rim: Pair;
}
type GpuLens = Lens & ({ kind: 'sphere' } | { kind: 'conic'; axialCurvature: Pair }
    | { kind: 'polynomial'; axialCurvature: Pair; front: Profile; back: Profile;
        order: [PolynomialOrder, PolynomialOrder]; higher: Float32Array });
type GpuGeometry = GpuLens | { kind: 'cad' };
export type GpuShaderKind = GpuGeometry['kind'] | 'higher-polynomial';

const geometry = new WeakMap<GeometrySettings, GpuGeometry | null>();
export const gpuHitEpsilon = 2e-6;

function curvature(radius: number) {
    return radius === 0 ? 0 : 1 / radius;
}

function sphericalLens(settings: GeometrySettings): GpuLens | null {
    const aperture = settings.diameterMm / 2, halfThickness = settings.thicknessMm / 2;
    const radius = lensRadius(settings);
    const [front, back] = surfaceRadii(settings);
    const rim: Pair = [-halfThickness - sag(back, aperture), halfThickness - sag(front, aperture)];
    // The nearest opposite face must be beyond the self-intersection cutoff.
    if (!(Math.min(settings.thicknessMm, rim[1] - rim[0]) > gpuHitEpsilon * radius)) return null;
    return { kind: 'sphere', radius, aperture, halfThickness, curvature: [curvature(front), curvature(back)], rim };
}

function polynomialOrder(profile: AsphereProfile): PolynomialOrder {
    if (profile.higher) return 2;
    return profile.a4 !== 0 || profile.a6 !== 0 ? 1 : 0;
}

function maxSlope(profile: AsphereProfile, aperture: number) {
    const [low, high] = slopeRange(profile, 0, 1);
    return 2 * Math.max(Math.abs(low), Math.abs(high)) / aperture;
}

function enoughClearance(lens: Lens, front: AsphereProfile, back: AsphereProfile, sagError: number) {
    // A ray within the cutoff can change the opposite face's sag as well as z.
    const slope = Math.min(maxSlope(front, lens.aperture), maxSlope(back, lens.aperture));
    const allowance = Math.hypot(1, slope) * gpuHitEpsilon * lens.radius + sagError * lens.aperture;
    return clearAperture(front, back, 2 * lens.halfThickness - allowance);
}

function asphericLens(settings: GeometrySettings): GpuLens | null {
    const profiles = asphereProfiles(settings);
    if (!profiles) return null;
    const [front, back] = profiles;
    const order: [PolynomialOrder, PolynomialOrder] = [polynomialOrder(front), polynomialOrder(back)];
    const curvatures: Pair = [curvature(settings.frontRadiusMm), curvature(settings.backRadiusMm)];
    const axialCurvature: Pair = [front.conicFactor * curvatures[0], back.conicFactor * curvatures[1]];
    if (!order[0] && !order[1] && axialCurvature[0] === curvatures[0] && axialCurvature[1] === curvatures[1]) {
        return sphericalLens(settings);
    }

    const aperture = settings.diameterMm / 2, halfThickness = settings.thicknessMm / 2;
    const radius = lensRadius(settings);
    const lens: Lens = { radius, aperture, halfThickness, curvature: curvatures,
        rim: [-halfThickness - surfaceSag(back, 1), halfThickness - surfaceSag(front, 1)] };
    const frontGpu = gpuAsphereProfile(aperture, front), backGpu = gpuAsphereProfile(aperture, back);
    if (!frontGpu || !backGpu || !axialCurvature.every(value => Number.isFinite(Math.fround(value)))
        || !enoughClearance(lens, front, back, frontGpu.sagError + backGpu.sagError)) return null;
    if (!order[0] && !order[1]) return { ...lens, kind: 'conic', axialCurvature };
    const higher = new Float32Array(frontGpu.higher.length + backGpu.higher.length);
    higher.set(frontGpu.higher);
    higher.set(backGpu.higher, frontGpu.higher.length);
    return { ...lens, kind: 'polynomial', axialCurvature, front: frontGpu, back: backGpu, order, higher };
}

function plan(settings: GeometrySettings): GpuGeometry | null {
    if (settings.shape === 'cad') return { kind: 'cad' };
    if (!(settings.diameterMm > 0) || !(settings.thicknessMm > 0)) return null;
    if (settings.shape !== 'asphere') return sphericalLens(settings);
    return asphericLens(settings);
}

export function gpuGeometry(settings: GeometrySettings) {
    if (!geometry.has(settings)) geometry.set(settings, plan(settings));
    return geometry.get(settings)!;
}

export function gpuShaderKind(part: GpuGeometry): GpuShaderKind {
    return part.kind === 'polynomial' && part.order.includes(2) ? 'higher-polynomial' : part.kind;
}

export function bindGpuLens(gl: WebGL2RenderingContext, location: (name: string) => WebGLUniformLocation | null, lens: GpuLens) {
    gl.uniform1f(location('uHalfThickness'), lens.halfThickness);
    gl.uniform1f(location('uAperture'), lens.aperture);
    gl.uniform2f(location('uCurvature'), ...lens.curvature);
    gl.uniform2f(location('uRim'), ...lens.rim);
    if (lens.kind === 'sphere') return;
    gl.uniform2f(location('uAxialCurvature'), ...lens.axialCurvature);
    if (lens.kind !== 'polynomial') return;
    gl.uniform1i(location('uCapCount'), lens.order.length);
    gl.uniform1i(location('uAsphereBracketSteps'), 27);
    gl.uniform2i(location('uPolynomial'), ...lens.order);
    gl.uniform4f(location('uFrontAsphere'), ...lens.front.coefficients);
    gl.uniform4f(location('uBackAsphere'), ...lens.back.coefficients);
    gl.uniform2f(location('uFrontSagBounds'), ...lens.front.sagBounds);
    gl.uniform2f(location('uBackSagBounds'), ...lens.back.sagBounds);
    if (lens.order.includes(2)) gl.uniform1fv(location('uHigherAsphere[0]'), lens.higher);
}
