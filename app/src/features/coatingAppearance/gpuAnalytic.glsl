// Stable roots for a*t²+2*b*t+c=0; curvature zero gives a plane.
vec2 distances(float a, float b, float c) {
    if (a == 0.) return vec2(b == 0. ? FAR_T : -.5*c/b, FAR_T);
    float discriminant = b*b-a*c;
    if (discriminant < 0.) return vec2(FAR_T);
    float q = -b - (b < 0. ? -1. : 1.) * sqrt(discriminant);
    if (q == 0.) return vec2(-b/a);
    return vec2(q/a, c/q);
}

#ifdef CONIC_CAPS
uniform vec2 uAxialCurvature;
#endif
#ifdef POLYNOMIAL_CAPS
uniform int uCapCount;
#endif

void hitCap(vec3 origin, vec3 ray, float nearest, int face, inout Hit best) {
#ifdef POLYNOMIAL_CAPS
    if (uPolynomial[face] != 0) {
        hitPolynomialCap(origin, ray, nearest, face, face == 0 ? uFrontAsphere : uBackAsphere,
            face == 0 ? uFrontSagBounds : uBackSagBounds, best);
        return;
    }
#endif
    float side = face == 0 ? 1. : -1.;
    float vertex = side*uHalfThickness;
    float curvature = uCurvature[face];
    vec3 local = origin-vec3(0.,0.,vertex);
#ifdef CONIC_CAPS
    // c(x²+y²) + (1+k)c z² + 2z = 0 in coordinates relative to the vertex.
    float axialCurvature = uAxialCurvature[face];
    vec3 weights = vec3(vec2(curvature), axialCurvature);
    vec3 weighted = weights * local;
    vec2 roots = distances(dot(weights * ray, ray), dot(weighted, ray) + ray.z, dot(weighted, local) + 2.*local.z);
#else
    float axialCurvature = curvature;
    vec2 roots = distances(curvature, curvature*dot(local, ray)+ray.z, curvature*dot(local, local)+2.*local.z);
#endif
    for (int i=0; i<2; ++i) {
        float t = roots[i];
        if (t <= nearest || t >= best.t) continue;
        vec3 p = origin + t*ray;
        float axial = 1.+axialCurvature*(p.z-vertex);
        if (axial >= 0. && dot(p.xy,p.xy) <= uAperture*uAperture) {
            best = Hit(t,side*normalize(vec3(p.xy*curvature,axial)),face);
        }
    }
}

Hit intersectPart(vec3 origin, vec3 ray, float nearest, int previousFace) {
    Hit best=miss();
#ifdef POLYNOMIAL_CAPS
    // Keep the iterative solver at a single call site for driver compilation.
    for (int face = 0; face < uCapCount; ++face) hitCap(origin, ray, nearest, face, best);
#else
    hitCap(origin, ray, nearest, 0, best);
    hitCap(origin, ray, nearest, 1, best);
#endif
    float rimOffset = dot(origin.xy,origin.xy)-uAperture*uAperture;
#ifdef CONIC_CAPS
    // At a rim hit the cylinder residual is zero. Rounding the hit position
    // can otherwise create a second nearby hit when the reflected ray grazes it.
    if (previousFace == 2) rimOffset = 0.;
#endif
    vec2 roots=distances(dot(ray.xy,ray.xy),dot(origin.xy,ray.xy),rimOffset);
    for (int i=0; i<2; ++i) {
        float t=roots[i];
        if (t <= nearest || t >= best.t) continue;
        vec3 p=origin+t*ray;
        if (p.z >= uRim.x && p.z <= uRim.y) best=Hit(t,normalize(vec3(p.xy,0.)),2);
    }
    return best;
}
