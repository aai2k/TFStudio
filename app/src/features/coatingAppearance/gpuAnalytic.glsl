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

void hitCap(vec3 origin, vec3 ray, float nearest, int face, int previousFace, inout Hit best) {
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
    float a = dot(weights * ray, ray);
    float b = dot(weighted, ray) + ray.z;
    float offset = dot(weighted, local) + 2.*local.z;
#else
    float axialCurvature = curvature;
    float a = curvature;
    float b = curvature*dot(local, ray)+ray.z;
    float offset = curvature*dot(local, local)+2.*local.z;
#endif
    // The ray starts on its previous face. Enforce the zero root exactly so a
    // rounded hit cannot cause a self-hit. Keep the second root for a return.
    vec2 roots = distances(a, b, face == previousFace ? 0. : offset);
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
    for (int face = 0; face < uCapCount; ++face) hitCap(origin, ray, nearest, face, previousFace, best);
#else
    hitCap(origin, ray, nearest, 0, previousFace, best);
    hitCap(origin, ray, nearest, 1, previousFace, best);
#endif
    float rimOffset = previousFace == 2 ? 0. : dot(origin.xy,origin.xy)-uAperture*uAperture;
    vec2 roots=distances(dot(ray.xy,ray.xy),dot(origin.xy,ray.xy),rimOffset);
    for (int i=0; i<2; ++i) {
        float t=roots[i];
        if (t <= nearest || t >= best.t) continue;
        vec3 p=origin+t*ray;
        if (p.z >= uRim.x && p.z <= uRim.y) best=Hit(t,normalize(vec3(p.xy,0.)),2);
    }
    return best;
}
