// A row contains the integrated linear RGB spectral response at 0..89, 89.99 degrees.
int coatingRow(int face) {
    int width=textureSize(uFaces,0).x;
    return texelFetch(uFaces,ivec2(face%width,face/width),0).r*4;
}
vec4 lookup(int row, float angle) {
    float theta=clamp(angle,0.,89.99);
    int i=int(floor(theta));
    float t=(theta-float(i))/(i==89 ? .99 : 1.);
    return mix(texelFetch(uOptics,ivec2(i,row),0),texelFetch(uOptics,ivec2(i+1,row),0),t);
}
vec3 bulkTransmission(float distanceMm) {
    int last=textureSize(uBulk,0).x-1;
    if (last==0) return vec3(1.);
    float position=min(float(last),log(1.+distanceMm*uBulkScale.x)/uBulkScale.y);
    int i=min(last-1,int(floor(position)));
    return mix(texelFetch(uBulk,ivec2(i,0),0).rgb,texelFetch(uBulk,ivec2(i+1,0),0).rgb,position-float(i));
}
float incidence(vec3 dir,vec3 normal) { return degrees(acos(clamp(-dot(dir,normal),0.,1.))); }
vec3 viewRay(vec2 pixel) {
    vec2 p=(pixel-.5*uSize)*uPixelMm-uPanMm;
    return normalize(uCamera*vec3(p,-uEyeDistance));
}

vec3 trace(vec2 pixel) {
    vec3 eye=uCamera[2]*uEyeDistance, dir=viewRay(pixel);
    Hit entry=miss();
    const vec2 neighbors[4]=vec2[4](vec2(1.,0.),vec2(-1.,0.),vec2(0.,1.),vec2(0.,-1.));
    // Keep a single traversal call site for the eye and outline probes. This also
    // avoids drivers compiling four separate copies of the STEP BVH traversal.
    for (int i=0;i<=uOutlineRays;i++) {
        vec3 probe=i==0 ? dir : viewRay(pixel+neighbors[i-1]);
        Hit hit=intersectPart(eye,probe,uMinT,-1);
        if (i==0) {
            entry=hit;
            if (entry.face<0) return radiance(eye,dir);
            if (entry.face!=uSelectedFace) break;
        } else if (hit.face!=entry.face) return vec3(.06,.63,1.);
    }
    vec3 origin=eye+dir*entry.t;
    vec3 normal=faceforward(entry.n,dir,entry.n);
    float angle=incidence(dir,normal);
    int row=coatingRow(entry.face);
    vec4 r=lookup(row,angle), t=lookup(row+1,angle);
    vec3 result=r.rgb*radiance(origin,reflect(dir,normal));
    // Macleod, Thin-Film Optical Filters, 5e, Eqs. 2.43–2.44, p. 20.
    dir=refract(dir,normal,r.a/t.a);
    if (dot(dir,dir)==0.) return result;
    vec3 weight=t.rgb;
    bool exact=uPlateRow>=0 && entry.face<2;
    int previousFace=entry.face;
    for (int i=0;i<uEncounters;i++) {
        if (!exact && max(weight.x,max(weight.y,weight.z))<.0001) break;
        Hit hit=intersectPart(origin,dir,uMinT,previousFace);
        if (hit.face<0) break;
        previousFace=hit.face;
        origin+=hit.t*dir;
        vec3 n=faceforward(hit.n,dir,hit.n);
        float a=incidence(dir,n);
        int nextRow=coatingRow(hit.face);
        vec4 ri=lookup(nextRow+2,a), ti=lookup(nextRow+3,a);
        vec3 exitRay=refract(dir,n,ri.a/ti.a);
        weight*=bulkTransmission(hit.t);
        exact=exact && i<2 && hit.face==(i==0 ? 1-entry.face : entry.face);
        if (dot(exitRay,exitRay)>0. && (!uReflectionOnly || (i>0 && dot(exitRay,normal)>0.))) {
            vec3 path=weight*ti.rgb;
            if (exact) path=lookup(uPlateRow+2*entry.face+(i==0 ? 1:0),angle).rgb;
            float ratio=r.a/ti.a;
            result+=path*radiance(origin,exitRay)*ratio*ratio;
        }
        weight*=ri.rgb;
        dir=reflect(dir,n);
    }
    return result;
}

vec3 displayRgb(vec3 linear) {
    vec3 x=max(vec3(0.),linear*uExposure/max(1.,uExposure*max(linear.x,max(linear.y,linear.z))));
    return mix(12.92*x,1.055*pow(x,vec3(1./2.4))-.055,greaterThan(x,vec3(.0031308)));
}
vec2 subpixel(int i) {
    if (uSamples==1) return vec2(0.);
    if (uSamples==2) return i==0 ? vec2(-.25,.25) : vec2(.25,-.25);
    return highSubpixels[i];
}
void main() {
    vec3 sum=vec3(0.);
    vec2 pixel=gl_FragCoord.xy+vec2(0.,uRowOffset);
    for (int i=0;i<uSamples;++i) sum+=trace(pixel+subpixel(i));
    fragColor=vec4(displayRgb(sum/float(uSamples)),1.);
}
