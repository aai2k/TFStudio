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
float grainHeight(ivec3 cell) {
    uvec3 p=uvec3(cell)*uvec3(73856093u,19349663u,83492791u);
    uint h=p.x^p.y^p.z;
    h=(h^(h>>16u))*0x7feb352du;
    return float((h^(h>>15u))>>8u)/16777216.;
}

vec3 groundNormal(vec3 origin,vec3 normal) {
    vec3 p=origin/GROUND_GRAIN_MM;
    ivec3 cell=ivec3(floor(p));
    vec3 u=fract(p), f=u*u*(3.-2.*u);
    float a=grainHeight(cell), b=grainHeight(cell+ivec3(1,0,0));
    float c=grainHeight(cell+ivec3(0,1,0)), d=grainHeight(cell+ivec3(1,1,0));
    float e=grainHeight(cell+ivec3(0,0,1)), g=grainHeight(cell+ivec3(1,0,1));
    float h=grainHeight(cell+ivec3(0,1,1)), j=grainHeight(cell+ivec3(1,1,1));
    float xy0=mix(a,b,f.x), xy1=mix(c,d,f.x), xy2=mix(e,g,f.x), xy3=mix(h,j,f.x);
    vec3 slope=6.*u*(1.-u)*vec3(
        mix(mix(b-a,d-c,f.y),mix(g-e,j-h,f.y),f.z),
        mix(xy1-xy0,xy3-xy2,f.z),
        mix(xy2,xy3,f.y)-mix(xy0,xy1,f.y));
    return normalize(normal-GROUND_GRAIN_SLOPE*(slope-normal*dot(slope,normal)));
}

vec3 groundDirection(vec3 normal,vec3 dir,int sampleIndex,int event) {
    vec2 uv=groundOffsets[(sampleIndex*(event+1)+7*event)%GROUND_SAMPLES];
    // Duff et al., Building an Orthonormal Basis, Revisited (2017), Listing 2.
    float s=normal.z>=0. ? 1. : -1.;
    float a=-1./(s+dir.z), b=dir.x*dir.y*a;
    vec3 tangent=vec3(1.+s*dir.x*dir.x*a,s*b,-s*dir.x);
    vec3 bitangent=vec3(b,s+dir.y*dir.y*a,-dir.y);
    vec3 ray=sqrt(1.-dot(uv,uv))*dir+uv.x*tangent+uv.y*bitangent;
    return dot(ray,normal)<0. ? reflect(ray,normal) : ray;
}

void groundPower(int row,out vec4 r,out vec4 t) {
    r=texelFetch(uOptics,ivec2(91,row),0);
    t=texelFetch(uOptics,ivec2(91,row+1),0);
}

vec3 entryReflection(vec3 origin,vec3 ray,vec3 normal,vec3 grain,bool ground) {
    if (!ground) return radiance(origin,ray,false);
    vec3 sum=vec3(0.);
    for (int i=0;i<uGroundSamples;i++) sum+=radiance(origin,groundDirection(normal,grain,i,0),true);
    return sum/float(GROUND_SAMPLES);
}
#endif

vec3 traceInternal(vec3 origin,vec3 dir,vec3 weight,Hit entry,vec3 normal,float angle,float outsideIor,
                   int sampleIndex,inout bool scattered) {
    vec3 result=vec3(0.);
    bool exact=uPlateRow>=0 && entry.face<2;
    int plateRow=uPlateRow+entry.face;
    int limit=uEncounters;
    if (exact) limit=int(texelFetch(uOptics,ivec2(min(89,int(angle)),plateRow),0).a);
    int previousFace=entry.face;
    for (int i=0;i<(exact ? limit : uEncounters);i++) {
        if (!exact && max(weight.x,max(weight.y,weight.z))<.0001) break;
        Hit hit=intersectPart(origin,dir,uMinT,previousFace);
        if (hit.face<0) break;
        int data=faceData(hit.face);
        if (data<0) break;
        previousFace=hit.face;
        origin+=hit.t*dir;
        vec3 n=faceforward(hit.n,dir,hit.n);
        float a=incidence(dir,n);
        int row=data&~3;
        vec4 ri=lookup(row+2,a), ti=lookup(row+3,a);
#ifdef GROUND_GLASS
        bool ground=(data&1)!=0 && ri.a!=ti.a;
        vec3 grain=n;
        if (ground) {
            scattered=true;
            groundPower(row+2,ri,ti);
            grain=groundNormal(origin,hit.n)*sign(dot(n,hit.n));
        }
        vec3 exitRay=ground ? groundDirection(-n,-grain,sampleIndex,2+2*i) : refract(dir,n,ri.a/ti.a);
#else
        vec3 exitRay=refract(dir,n,ri.a/ti.a);
#endif
        weight*=bulkTransmission(hit.t);
        exact=exact && hit.face==((i&1)==0 ? 1-entry.face : entry.face);
        if (dot(exitRay,exitRay)>0.) {
            if (!uReflectionOnly || (i>0 && dot(exitRay,normal)>0.)) {
                vec3 path=weight*ti.rgb;
                if (exact) path=lookup(plateRow+2*(i+1),angle).rgb;
                float ratio=outsideIor/ti.a;
                result+=path*radiance(origin,exitRay,scattered)*ratio*ratio;
            }
        }
        weight*=ri.rgb;
#ifdef GROUND_GLASS
        dir=ground ? groundDirection(n,grain,sampleIndex,3+2*i) : reflect(dir,n);
        if (ground) origin+=uMinT*n;
#else
        dir=reflect(dir,n);
#endif
    }
    return result;
}

vec3 trace(vec2 pixel) {
    vec3 eye=uCameraPivot+uCamera[2]*uEyeDistance, dir=viewRay(pixel);
    Hit entry=intersectPart(eye,dir,uMinT,-1);
    if (entry.face<0) return radiance(eye,dir,false);
    int data=faceData(entry.face);
    if (data<0) return vec3(0.);
    vec3 origin=eye+dir*entry.t;
    vec3 normal=faceforward(entry.n,dir,entry.n);
    float angle=incidence(dir,normal);
    int row=data&~3;
    vec4 r=lookup(row,angle), t=lookup(row+1,angle);
    if (uPlateRow>=0 && entry.face<2) r.rgb=lookup(uPlateRow+entry.face,angle).rgb;
#ifdef GROUND_GLASS
    bool ground=(data&1)!=0 && r.a!=t.a;
    if (ground) groundPower(row,r,t);
    vec3 grain=ground ? groundNormal(origin,entry.n)*sign(dot(normal,entry.n)) : normal;
    vec3 result=r.rgb*entryReflection(origin,reflect(dir,normal),normal,grain,ground);
#else
    vec3 result=r.rgb*radiance(origin,reflect(dir,normal),false);
#endif
    // Macleod, Thin-Film Optical Filters, 5e, Eqs. 2.43–2.44, p. 20.
#ifdef GROUND_GLASS
    if (!ground)
#endif
    dir=refract(dir,normal,r.a/t.a);
    if (dot(dir,dir)==0.) return result;
#ifdef GROUND_GLASS
    vec3 transmission=vec3(0.);
    // At grazing angles a float roundoff in the entry point can give a
    // false hit on the same face. Spawn scattered paths on the inside.
    vec3 insideOrigin=ground ? origin-uMinT*normal : origin;
    for (int i=0;i<uGroundSamples;i++) {
        bool scattered=ground;
        vec3 ray=ground ? groundDirection(-normal,-grain,i,1) : dir;
        transmission+=traceInternal(insideOrigin,ray,t.rgb,entry,normal,angle,r.a,i,scattered);
        if (!ground && !scattered) return result+transmission;
    }
    return result+transmission/float(GROUND_SAMPLES);
#else
    bool scattered=false;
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
    for (int i=0;i<uSamples;++i) sum+=trace(pixel+subpixel(i));
    fragColor=vec4(displayRgb(sum/float(uSamples)),1.);
}
