// Threaded bounds and indexed triangles share the CPU intersector's median-split tree and face order.
export const gpuCadShader = /* glsl */ `
uniform highp sampler2D uCadGeometry;
uniform highp usampler2D uCadTriangles;
uniform highp int uCadNodes;

ivec2 cadTexel(int index, int width) {
    return ivec2(index % width, index / width);
}
vec4 cadGeometry(int texel) {
    return texelFetch(uCadGeometry, cadTexel(texel, textureSize(uCadGeometry, 0).x), 0);
}
uvec4 cadTriangle(int slot) {
    return texelFetch(uCadTriangles, cadTexel(slot, textureSize(uCadTriangles, 0).x), 0);
}
vec3 cadVertex(uint vertex, int attributeIndex) {
    return cadGeometry((uCadNodes + int(vertex)) * 2 + attributeIndex).xyz;
}
bool cadBox(vec3 origin, vec3 ray, vec3 lo, vec3 hi, float nearT, float farT) {
    for (int axis = 0; axis < 3; axis++) {
        if (ray[axis] == 0.0) {
            if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return false;
        } else {
            float a = (lo[axis] - origin[axis]) / ray[axis];
            float b = (hi[axis] - origin[axis]) / ray[axis];
            nearT = max(nearT, min(a, b));
            farT = min(farT, max(a, b));
            if (nearT > farT) return false;
        }
    }
    return true;
}

// Same ray-aligned edge functions as the CPU path (Woop, Benthin and Wald, JCGT 2(1)).
bool cadRayTriangle(vec3 a, vec3 b, vec3 c, ivec3 axes, vec3 shear,
                    float minT, inout float nearest, out vec3 weights) {
    int kx = axes.x, ky = axes.y, kz = axes.z;
    vec2 p = vec2(a[kx], a[ky]) - shear.xy * a[kz];
    vec2 q = vec2(b[kx], b[ky]) - shear.xy * b[kz];
    vec2 r = vec2(c[kx], c[ky]) - shear.xy * c[kz];
    vec3 left = vec3(r.x, p.x, q.x) * vec3(q.y, r.y, p.y);
    vec3 right = vec3(r.y, p.y, q.y) * vec3(q.x, r.x, p.x);
    // Reversing a shared edge swaps these products. Treat equal rounded products
    // as zero even when the driver fuses the multiply and subtract.
    vec3 e = mix(left - right, vec3(0.0), equal(left, right));
    if (any(lessThan(e, vec3(0.0))) && any(greaterThan(e, vec3(0.0)))) return false;
    float det = e.x + e.y + e.z;
    if (det == 0.0) return false;
    weights = e / det;
    float t = dot(weights, vec3(a[kz], b[kz], c[kz])) * shear.z;
    if (t <= minT || t >= nearest) return false;
    nearest = t;
    return true;
}

bool intersectCad(vec3 origin, vec3 ray, float minT, out float distance, out vec3 normal, out int face) {
    distance = 1e30;
    face = -1;
    normal = vec3(0.0);
    vec3 magnitude = abs(ray);
    int kz = magnitude.x > magnitude.y && magnitude.x > magnitude.z ? 0 : magnitude.y > magnitude.z ? 1 : 2;
    ivec3 axes = ivec3((kz + 1) % 3, (kz + 2) % 3, kz);
    vec3 shear = vec3(ray[axes.x], ray[axes.y], 1.0) / ray[kz];
    int node = 0;
    uvec4 nearestTriangle = uvec4(0u);
    vec3 barycentric = vec3(0.0);
    while (node < uCadNodes) {
        vec4 lo = cadGeometry(2 * node);
        vec4 hi = cadGeometry(2 * node + 1);
        int descriptor = int(lo.w);
        if (!cadBox(origin, ray, lo.xyz, hi.xyz, minT, distance)) {
            node = descriptor < 0 ? node + 1 : descriptor;
            continue;
        }
        node++;
        if (descriptor >= 0) continue;
        for (int offset = 0; offset < -descriptor; offset++) {
            uvec4 tri = cadTriangle(int(hi.w) + offset);
            vec3 a = cadVertex(tri.x, 0) - origin;
            vec3 b = cadVertex(tri.y, 0) - origin;
            vec3 c = cadVertex(tri.z, 0) - origin;
            vec3 weights;
            if (cadRayTriangle(a, b, c, axes, shear, minT, distance, weights)) {
                nearestTriangle = tri;
                barycentric = weights;
                face = int(tri.w);
            }
        }
    }
    if (face < 0) return false;
    uvec3 tri = nearestTriangle.xyz;
    vec3 smoothNormal = cadVertex(tri.x, 1) * barycentric.x + cadVertex(tri.y, 1) * barycentric.y
                      + cadVertex(tri.z, 1) * barycentric.z;
    if (dot(smoothNormal, smoothNormal) == 0.0) {
        vec3 a = cadVertex(tri.x, 0);
        smoothNormal = cross(cadVertex(tri.y, 0) - a, cadVertex(tri.z, 0) - a);
    }
    normal = normalize(smoothNormal);
    return true;
}
`;
