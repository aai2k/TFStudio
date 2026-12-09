// A row contains the integrated linear RGB spectral response at 0..89, 89.99 degrees.
int faceData(int face) {
    int width=textureSize(uFaces,0).x;
    return texelFetch(uFaces,ivec2(face%width,face/width),0).r;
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

#ifdef GROUND_GLASS
vec3 groundDirection(vec3 dir,vec3 hemisphere,int sampleIndex,int event) {
    vec2 uv=groundOffsets[(sampleIndex*(event+1)+7*event)%GROUND_SAMPLES];
    // Duff et al., Building an Orthonormal Basis, Revisited (2017), Listing 2.
    float s=dir.z>=0. ? 1. : -1.;
    float a=-1./(s+dir.z), b=dir.x*dir.y*a;
    vec3 tangent=vec3(1.+s*dir.x*dir.x*a,s*b,-s*dir.x);
    vec3 bitangent=vec3(b,s+dir.y*dir.y*a,-dir.y);
    vec3 scattered=normalize(dir+uv.x*tangent+uv.y*bitangent);
    return dot(scattered,hemisphere)<0. ? reflect(scattered,hemisphere) : scattered;
}

vec3 entryReflection(vec3 origin,vec3 ray,vec3 normal,bool ground) {
    if (!ground) return radiance(origin,ray);
    vec3 sum=vec3(0.);
    for (int i=0;i<uGroundSamples;i++) sum+=radiance(origin,groundDirection(ray,normal,i,0));
    return sum/float(GROUND_SAMPLES);
}
#endif

vec3 traceInternal(vec3 origin,vec3 dir,vec3 weight,Hit entry,vec3 normal,float angle,float outsideIor,
                   int sampleIndex,out bool scattered) {
    scattered=false;
    vec3 result=vec3(0.);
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
        int data=faceData(hit.face), row=data&~3;
#ifdef GROUND_GLASS
        bool ground=(data&1)!=0;
#endif
        vec4 ri=lookup(row+2,a), ti=lookup(row+3,a);
        vec3 exitRay=refract(dir,n,ri.a/ti.a);
        weight*=bulkTransmission(hit.t);
        exact=exact && i<2 && hit.face==(i==0 ? 1-entry.face : entry.face);
        if (dot(exitRay,exitRay)>0.) {
#ifdef GROUND_GLASS
            if (ground) exitRay=groundDirection(exitRay,-n,sampleIndex,2+2*i);
#endif
            if (!uReflectionOnly || (i>0 && dot(exitRay,normal)>0.)) {
                vec3 path=weight*ti.rgb;
                if (exact) path=lookup(uPlateRow+2*entry.face+(i==0 ? 1:0),angle).rgb;
                float ratio=outsideIor/ti.a;
                result+=path*radiance(origin,exitRay)*ratio*ratio;
            }
        }
        weight*=ri.rgb;
        dir=reflect(dir,n);
#ifdef GROUND_GLASS
        if (ground) {
            scattered=true;
            dir=groundDirection(dir,n,sampleIndex,3+2*i);
        }
#endif
    }
    return result;
}

vec3 trace(vec2 pixel,out bool selected) {
    selected=false;
    vec3 eye=uCamera[2]*uEyeDistance, dir=viewRay(pixel);
    Hit entry=miss();
    const vec2 neighbors[4]=vec2[4](vec2(2.,0.),vec2(-2.,0.),vec2(0.,2.),vec2(0.,-2.));
    // Keep a single traversal call site for the eye and outline probes. This also
    // avoids drivers compiling four separate copies of the STEP BVH traversal.
    for (int i=0;i<=uOutlineRays;i++) {
        vec3 probe=i==0 ? dir : viewRay(pixel+neighbors[i-1]);
        Hit hit=intersectPart(eye,probe,uMinT,-1);
        if (i==0) {
            entry=hit;
            if (entry.face<0) return radiance(eye,dir);
            if (entry.face!=uSelectedFace) break;
        } else if (hit.face!=entry.face) return FACE_COLOR/uExposure;
    }
    selected=entry.face==uSelectedFace;
    vec3 origin=eye+dir*entry.t;
    vec3 normal=faceforward(entry.n,dir,entry.n);
    float angle=incidence(dir,normal);
    int data=faceData(entry.face), row=data&~3;
    vec4 r=lookup(row,angle), t=lookup(row+1,angle);
#ifdef GROUND_GLASS
    bool ground=(data&1)!=0;
    vec3 result=r.rgb*entryReflection(origin,reflect(dir,normal),normal,ground);
#else
    vec3 result=r.rgb*radiance(origin,reflect(dir,normal));
#endif
    // Macleod, Thin-Film Optical Filters, 5e, Eqs. 2.43–2.44, p. 20.
    dir=refract(dir,normal,r.a/t.a);
    if (dot(dir,dir)==0.) return result;
    bool scattered;
#ifdef GROUND_GLASS
    vec3 transmission=vec3(0.);
    for (int i=0;i<uGroundSamples;i++) {
        vec3 ray=ground ? groundDirection(dir,-normal,i,1) : dir;
        transmission+=traceInternal(origin,ray,t.rgb,entry,normal,angle,r.a,i,scattered);
        if (!ground && !scattered) return result+transmission;
    }
    return result+transmission/float(GROUND_SAMPLES);
#else
    return result+traceInternal(origin,dir,t.rgb,entry,normal,angle,r.a,0,scattered);
#endif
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
    for (int i=0;i<uSamples;++i) {
        bool selected;
        vec3 color=trace(pixel+subpixel(i),selected);
        float white=max(1./uExposure,max(color.r,max(color.g,color.b)));
        sum+=selected ? mix(max(vec3(0.),color),FACE_COLOR*white,FACE_OPACITY) : color;
    }
    fragColor=vec4(displayRgb(sum/float(uSamples)),1.);
}
