vec3 sceneTexture(sampler2D image, vec2 uv) {
    vec2 size=vec2(textureSize(image,0));
    // sRGB and logarithmic studio texels are decoded before hardware filtering.
    return textureLod(image,(.5+uv*(size-1.))/size,0.).rgb;
}

vec3 toRoom(vec3 d) {
    return vec3(d.x,uSampleTilt.x*d.y+uSampleTilt.y*d.z,uSampleTilt.x*d.z-uSampleTilt.y*d.y);
}

vec3 surround(vec3 origin,vec3 dir) {
    if (uSurround==0) return vec3(.012);
    vec3 w=toRoom(dir);
    if (uSurround==2) {
        return sceneTexture(uRoom,vec2(fract(1.23+atan(w.x,w.z)/6.28318530718),.5-asin(clamp(w.y,-1.,1.))/3.14159265359));
    }
    float b=dot(origin,dir);
    float t=-b+sqrt(max(0.,b*b-dot(origin,origin)+100.*uRadius*uRadius));
    vec3 roomOrigin=toRoom(origin);
    if (w.y < -1.e-8) {
        float table=(-1.08*uRadius-roomOrigin.y)/w.y;
        if (table>0.) t=min(t,table);
    }
    w=normalize(roomOrigin+t*w);
    return sceneTexture(uStudio,vec2(fract(.5+atan(w.x,w.z)/6.28318530718),.5-asin(clamp(w.y,-1.,1.))/3.14159265359));
}

// Returns hit distance, diffuser coverage and emitted radiance.
vec3 panel(vec3 origin,vec3 dir) {
    float distance=uRadius*12., incidence=dot(dir,uLamp[2]);
    vec3 noHit=vec3(FAR_T,0.,0.);
    if (incidence<=0. || uLampIntensity<=0.) return noHit;
    vec3 delta=origin-distance*uLamp[2];
    float t=-dot(delta,uLamp[2])/incidence;
    if (t<=0.) return noHit;
    vec3 p=delta+t*dir;
    vec2 xy=vec2(dot(p,uLamp[0]),dot(p,uLamp[1]))/uLampHalfWidth;
    if (uPanelMode==0) return max(abs(xy.x),abs(xy.y))<=1. ? vec3(t,1.,uLampIntensity) : noHit;
    bool studio=uPanelMode==1;
    if (studio) xy=mat2(.93969262,-.34202014,.34202014,.93969262)*xy;
    vec2 extent=studio ? vec2(.55,1.45) : vec2(1.);
    float edgeR=studio ? .12 : .06;
    vec2 q=abs(xy)-extent+edgeR;
    float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-edgeR;
    float coverage=1.-smoothstep(studio ? -.15 : -.08,0.,sd);
    vec2 uv=xy/extent;
    return coverage>0. ? vec3(t,coverage,uLampIntensity*(.70+.30*exp(-dot(uv,uv)))) : noHit;
}

vec3 radiance(vec3 origin,vec3 dir) {
    vec3 lamp=panel(origin,dir);
    vec3 background;
    if (uPictureAspect>0. && dir.z!=0.) {
        float t=(-2.2*uRadius-origin.z)/dir.z;
        if (t>0.) {
            vec2 uv=vec2(.5)+(origin+t*dir).xy/(5.*uRadius*vec2(uPictureAspect,-1.));
            if (all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))) {
                background=sceneTexture(uPicture,uv);
                return t<lamp.x ? background : mix(background,vec3(lamp.z),lamp.y);
            }
        }
    }
    if (lamp.y==1.) return vec3(lamp.z);
    return mix(surround(origin,dir),vec3(lamp.z),lamp.y);
}
