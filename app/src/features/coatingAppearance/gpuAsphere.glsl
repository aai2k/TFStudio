#ifdef HIGHER_ASPHERE
uniform float uHigherAsphere[14];
#endif
uniform int uAsphereBracketSteps;

const float ASPHERE_EPS = 1.1920928955e-7;

struct AsphereRay {
    float along, across, z, speed, dz;
    vec4 profile;
    int higherBase;
};

// Coordinates and the ray parameter are in aperture radii. The residual is
// z - vertex + sag, using the same even sag convention as asphere.ts.
vec4 asphereSample(AsphereRay ray, float t) {
    float along = ray.along + t * ray.speed;
    float q = min(1., along * along + ray.across * ray.across);
    vec4 p = ray.profile;
    float axial = sqrt(1. - p.y * q);
    float conic = p.x * q / (1. + axial);
    vec3 terms = vec3(.5 * p.x / axial, 2. * p.z * q, 3. * p.w * q * q);
    vec2 slopes = vec2(dot(max(terms, vec3(0.)), vec3(1.)), dot(min(terms, vec3(0.)), vec3(1.)));
    float polynomial = 0.;
#ifdef HIGHER_ASPHERE
    if (ray.higherBase >= 0) {
        vec2 higherSlopes = vec2(0.);
        for (int i = 6; i >= 0; --i) {
            float coefficient = uHigherAsphere[ray.higherBase + i];
            polynomial = polynomial * q + coefficient;
            higherSlopes = higherSlopes * q + float(i + 4) * vec2(max(0., coefficient), min(0., coefficient));
        }
        polynomial *= q;
        slopes += higherSlopes * (q * q * q);
    }
#endif
    float sag = conic + (q * q) * (p.z + q * (p.w + polynomial));
    vec2 parts = (2. * along * ray.speed) * slopes;
    return vec4(ray.z + t * ray.dz + sag, ray.dz + parts.x + parts.y, parts);
}

vec3 asphereSecondDerivativeTerm(float coefficient, vec2 magnitude) {
    vec2 values = coefficient * (coefficient >= 0. ? magnitude : magnitude.yx);
    return vec3(values, max(abs(values.x), abs(values.y)));
}

// Bounds on F'' / speed². With q = across² + along², the conic term is
// C (1 - B across²) / (1 - B q)^(3/2). Each polynomial term's unsigned
// factor increases with q, so the sum of their separate ranges encloses F''.
bool asphereMonotoneSlope(AsphereRay ray, float lo, float hi, float roundoff) {
    float q0 = ray.across * ray.across;
    float a = ray.along + lo * ray.speed, b = ray.along + hi * ray.speed;
    vec2 radial = min(vec2(1. - q0), vec2(a <= 0. && b >= 0. ? 0. : min(a * a, b * b), max(a * a, b * b)));
    vec2 q = q0 + radial;
    vec4 p = ray.profile;
    vec2 radicands = 1. - p.y * (p.y >= 0. ? q : q.yx);
    vec3 bounds = asphereSecondDerivativeTerm(p.x, ((1. - p.y * q0) / radicands) * inversesqrt(radicands));
    bounds += asphereSecondDerivativeTerm(p.z, 4. * q + 8. * radial);
    bounds += asphereSecondDerivativeTerm(p.w, q * (6. * q + 24. * radial));
#ifdef HIGHER_ASPHERE
    if (ray.higherBase >= 0) {
        vec2 powers = q * q;
        for (int i = 0; i < 7; ++i) {
            float order = float(i + 4);
            bounds += asphereSecondDerivativeTerm(uHigherAsphere[ray.higherBase + i],
                (2. * order) * powers * (q + (2. * (order - 1.)) * radial));
            powers *= q;
        }
    }
#endif
    float guard = 2. * roundoff * bounds.z;
    return bounds.x > guard || bounds.y < -guard;
}

bool asphereCrosses(float a, float b) {
    return a != 0. && b != 0. && (a < 0.) != (b < 0.);
}

// Refine a sign bracket. Newton is used only while it stays well inside the
// bracket. Bisection remains available for both F and its derivative.
float asphereBracket(AsphereRay ray, vec2 span, vec2 values, bool stationary) {
    float t = mix(span.x, span.y, values.x / (values.x - values.y));
    for (int i = 0; i < uAsphereBracketSteps; ++i) {
        if (t <= span.x || t >= span.y) return abs(values.x) <= abs(values.y) ? span.x : span.y;
        vec2 measured = asphereSample(ray, t).xy;
        float value = stationary ? measured.y : measured.x;
        if (value == 0.) return t;
        float delta = measured.x / measured.y;
        if (!stationary && abs(delta) <= ASPHERE_EPS * max(.5, t)) return t;
        if ((value < 0.) == (values.x < 0.)) {
            span.x = t;
            values.x = value;
        } else {
            span.y = t;
            values.y = value;
        }
        float middle = .5 * (span.x + span.y), margin = (span.y - span.x) * .125;
        float next = t - delta;
        t = !stationary && i < 3 && next > span.x + margin && next < span.y - margin ? next : middle;
    }
    return .5 * (span.x + span.y);
}

float asphereContactTolerance(AsphereRay ray, float t) {
    float along = ray.along + t * ray.speed;
    float q = min(1., along * along + ray.across * ray.across);
    vec4 p = abs(ray.profile);
    float higher = 0.;
#ifdef HIGHER_ASPHERE
    if (ray.higherBase >= 0) {
        for (int i = 6; i >= 0; --i) higher = higher * q + abs(uHigherAsphere[ray.higherBase + i]);
    }
#endif
    float conic = p.x * q / (1. + sqrt(1. - ray.profile.y * q));
    float polynomial = (q * q) * (p.z + q * (p.w + q * higher));
    // At a stationary point, use the magnitude of the terms evaluated at
    // that radius. Rim bounds are too wide to classify a nearby miss.
    return 2. * ASPHERE_EPS * (abs(ray.z) + abs(t * ray.dz) + conic + polynomial);
}

float asphereRootOnSpan(AsphereRay ray, vec2 span, vec2 left, vec2 right, bool mayTurn, float minT) {
    if (left.x == 0. && span.x > minT) return span.x;
    bool stationary = mayTurn && asphereCrosses(left.y, right.y);
    vec2 values = stationary ? vec2(left.y, right.y) : vec2(left.x, right.x);
    while (asphereCrosses(values.x, values.y)) {
        float middle = asphereBracket(ray, span, values, stationary);
        if (!stationary) return middle;
        float value = asphereSample(ray, middle).x;
        if (middle > minT && abs(value) <= asphereContactTolerance(ray, middle)) return middle;
        if (asphereCrosses(left.x, value)) {
            span.y = middle;
            values = vec2(left.x, value);
        } else {
            span.x = middle;
            values = vec2(value, right.x);
        }
        stationary = false;
    }
    if (values.y == 0. && span.y > minT) return span.y;
    return FAR_T;
}

float firstAsphereRoot(AsphereRay ray, float lengthT, float minT, float tolerance) {
    // Implicit dyadic tree in increasing ray order, with a leaf width of
    // 2^-22 of the chord. The two clipping intervals bound that width even
    // when the ray is almost parallel to the axis or to the vertex plane.
    const int grid = 1 << 22;
    float roundoff = 8. * ASPHERE_EPS / (1. - max(0., ray.profile.y));
    int start = 0, width = grid;
    vec4 left = asphereSample(ray, 0.);
    while (start < grid) {
        vec2 span = lengthT * (vec2(start, start + width) / float(grid));
        vec4 right = asphereSample(ray, span.y);
        // The positive terms in F' increase with t, and the negative terms
        // decrease. Their endpoint ranges enclose the derivative on the span.
        vec2 slopes = ray.dz + vec2(left.z + right.w, right.z + left.w);
        float guard = roundoff * (abs(ray.dz) + dot(abs(left.zw) + abs(right.zw), vec2(1.)));
        bool mayTurn = slopes.x < guard && slopes.y > -guard;
        bool possible = true;
        if (mayTurn) {
            // A derivative range [a,b] bounds the chord error by (b-a)*width/4.
            float error = .25 * (span.y - span.x) * (slopes.y - slopes.x + 2. * guard) + tolerance;
            possible = min(left.x, right.x) <= error && max(left.x, right.x) >= -error;
            if (possible && width > 1 && span.x < span.y && !asphereMonotoneSlope(ray, span.x, span.y, roundoff)) {
                width /= 2;
                continue;
            }
        }
        if (possible) {
            float root = asphereRootOnSpan(ray, span, left.xy, right.xy, mayTurn, minT);
            if (root < FAR_T) return root;
        }
        left = right;
        start += width;
        while (width < grid && (start & width) == 0) width *= 2;
    }
    return FAR_T;
}

void hitPolynomialCap(vec3 origin, vec3 ray, float nearest, int face, vec4 profile, vec2 sagBounds, inout Hit best) {
    float side = face == 0 ? 1. : -1.;
    vec2 xy = origin.xy / uAperture;
    float z = (origin.z - side * uHalfThickness) / uAperture;
    float speed = length(ray.xy);
    vec2 heading = speed > 0. ? ray.xy / speed : vec2(1., 0.);
    vec2 perpendicular = vec2(-heading.y, heading.x);
    float along = dot(heading, xy), across = dot(perpendicular, xy);
    float minT = nearest / uAperture;
    float lo = minT, hi = best.t / uAperture;
    if (speed > 0.) {
        if (abs(across) > 1.) return;
        float edge = sqrt((1. - abs(across)) * (1. + abs(across)));
        lo = max(lo, (-edge - along) / speed);
        hi = min(hi, (edge - along) / speed);
    } else if (dot(xy, xy) > 1.) return;
    float pad = 4. * ASPHERE_EPS * (abs(z) + max(abs(sagBounds.x), abs(sagBounds.y)));
    vec2 heights = -sagBounds.yx + vec2(-pad, pad);
    if (ray.z != 0.) {
        vec2 axial = (heights - z) / ray.z;
        lo = max(lo, min(axial.x, axial.y));
        hi = min(hi, max(axial.x, axial.y));
    } else if (z < heights.x || z > heights.y) return;
    if (hi < lo) return;

    int higherBase = -1;
#ifdef HIGHER_ASPHERE
    if (uPolynomial[face] > 1) higherBase = 7 * face;
#endif
    AsphereRay local = AsphereRay(along + lo * speed, across, z + lo * ray.z, speed, ray.z, profile, higherBase);
    float tolerance = 2. * ASPHERE_EPS * (abs(local.z) + abs((hi - lo) * ray.z) + sagBounds.y - sagBounds.x);
    float root = firstAsphereRoot(local, hi - lo, minT - lo, tolerance);
    if (root == FAR_T) return;
    float distance = (lo + root) * uAperture;
    if (distance <= nearest || distance >= best.t) return;
    vec2 radial = (local.along + root * speed) * heading + across * perpendicular;
    float q = min(1., dot(radial, radial));
    float axial = sqrt(1. - profile.y * q);
    float higherSlope = 0.;
#ifdef HIGHER_ASPHERE
    if (higherBase >= 0) {
        for (int i = 6; i >= 0; --i) {
            higherSlope = higherSlope * q + float(i + 4) * uHigherAsphere[higherBase + i];
        }
        higherSlope *= q * q;
    }
#endif
    float transverse = profile.x / axial + q * (4. * profile.z + 6. * profile.w * q + 2. * higherSlope);
    best = Hit(distance, side * normalize(vec3(radial * transverse, 1.)), face);
}
