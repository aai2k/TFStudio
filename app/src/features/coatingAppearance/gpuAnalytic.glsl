// Stable roots for a*t²+2*b*t+c=0; curvature zero gives a plane.
vec2 distances(float a, float b, float c) {
    if (a == 0.) return vec2(b == 0. ? FAR_T : -.5*c/b, FAR_T);
    float discriminant = b*b-a*c;
    if (discriminant < 0.) return vec2(FAR_T);
    float q = -b - (b < 0. ? -1. : 1.) * sqrt(discriminant);
    if (q == 0.) return vec2(-b/a);
    return vec2(q/a, c/q);
}

void hitCap(vec3 origin, vec3 ray, float nearest, int face, inout Hit best) {
    float side = face == 0 ? 1. : -1.;
    float vertex = side*uHalfThickness;
    float curvature = uCurvature[face];
    vec3 local = origin-vec3(0.,0.,vertex);
    vec2 roots = distances(curvature, curvature*dot(local, ray)+ray.z, curvature*dot(local, local)+2.*local.z);
    for (int i=0; i<2; ++i) {
        float t = roots[i];
        if (t <= nearest || t >= best.t) continue;
        vec3 p = origin + t*ray;
        float axial = 1.+curvature*(p.z-vertex);
        if (axial >= 0. && dot(p.xy,p.xy) <= uAperture*uAperture) {
            best = Hit(t,side*normalize(vec3(p.xy*curvature,axial)),face);
        }
    }
}

Hit intersectPart(vec3 origin, vec3 ray, float nearest) {
    Hit best=miss();
    hitCap(origin, ray, nearest, 0, best);
    hitCap(origin, ray, nearest, 1, best);
    vec2 roots=distances(dot(ray.xy,ray.xy),dot(origin.xy,ray.xy),dot(origin.xy,origin.xy)-uAperture*uAperture);
    for (int i=0; i<2; ++i) {
        float t=roots[i];
        if (t <= nearest || t >= best.t) continue;
        vec3 p=origin+t*ray;
        if (p.z >= uRim.x && p.z <= uRim.y) best=Hit(t,normalize(vec3(p.xy,0.)),2);
    }
    return best;
}
