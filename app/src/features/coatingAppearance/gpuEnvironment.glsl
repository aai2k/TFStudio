vec3 sceneTexture(sampler2D image, vec2 uv) {
    vec2 size=vec2(textureSize(image,0));
    // The picture card uses sRGB texels with linear filtering.
    return textureLod(image,(.5+uv*(size-1.))/size,0.).rgb;
}

vec3 toRoom(vec3 d) {
    return vec3(d.x,uSampleTilt.x*d.y+uSampleTilt.y*d.z,uSampleTilt.x*d.z-uSampleTilt.y*d.y);
}

vec3 surround(vec3 origin,vec3 dir) {
    if (uSurround==0) return vec3(.012);
    if (uSurround==3) return vec3(.14);
    vec3 w=toRoom(dir);
    if (uSurround==1) {
        float b=dot(origin,dir);
        float t=-b+sqrt(max(0.,b*b-dot(origin,origin)+100.*uRadius*uRadius));
        vec3 roomOrigin=toRoom(origin);
        if (w.y < -1.e-8) {
            float table=(-1.08*uRadius-roomOrigin.y)/w.y;
            if (table>0.) t=min(t,table);
        }
        w=normalize(roomOrigin+t*w);
    }
    float offset=uSurround==1 ? .83 : uSurround==5 ? .5 : .36;
    float longitude=(w.x==0. && w.z==0.) ? 0. : atan(w.x,w.z);
    vec2 uv=vec2(offset+longitude/6.28318530718,.5-asin(clamp(w.y,-1.,1.))/3.14159265359);
    return textureLod(uEnvironment,uv,0.).rgb;
}

float roomExit(float origin,float direction,float extent) {
    return direction==0. ? FAR_T : (sign(direction)*extent-origin)/direction;
}

vec4 roomBoundary(vec3 origin,vec3 direction) {
    vec3 o=toRoom(origin), d=toRoom(direction), extent=uRadius*ROOM_HALF_SIZE;
    float wall=min(roomExit(o.x,d.x,extent.x),roomExit(o.z,d.z,extent.z));
    float horizontal=roomExit(o.y,d.y,extent.y);
    return horizontal<wall ? vec4(d.y>0. ? uRoomCeiling : uRoomFloor,horizontal) : vec4(uRoomWalls,wall);
}

// Returns hit distance, diffuser coverage and emitted radiance.
vec3 panel(vec3 origin,vec3 dir,bool diffuse) {
    float distance=uRadius*12., incidence=dot(dir,uLamp[2]);
    vec3 noHit=vec3(FAR_T,0.,0.);
    if (incidence<=0. || uLampIntensity<=0.) return noHit;
    vec3 delta=origin-distance*uLamp[2];
    float t=-dot(delta,uLamp[2])/incidence;
    if (t<=0.) return noHit;
    vec3 p=delta+t*dir;
    vec2 xy=vec2(dot(p,uLamp[0]),dot(p,uLamp[1]))/uLampHalfWidth;
    if (uPanelMode==0 && !diffuse) return max(abs(xy.x),abs(xy.y))<=1. ? vec3(t,1.,uLampIntensity) : noHit;
    bool studio=uPanelMode==1;
    if (studio) xy=mat2(.93969262,-.34202014,.34202014,.93969262)*xy;
    vec2 extent=studio ? vec2(.55,1.45) : vec2(1.);
#ifdef GROUND_GLASS
    if (diffuse) {
        float footprint=GROUND_FOOTPRINT*(t/uLampHalfWidth)/incidence;
        vec2 overlap=max(vec2(0.),min(extent,xy+footprint)-max(-extent,xy-footprint))/(2.*footprint);
        vec2 uv=clamp(xy/extent,-1.,1.);
        float peak=uPanelMode==0 ? 1. : .70+.30*exp(-dot(uv,uv));
        float coverage=overlap.x*overlap.y;
        return coverage>0. ? vec3(t,coverage,uLampIntensity*peak) : noHit;
    }
#endif
    float edgeR=studio ? .12 : .06;
    vec2 q=abs(xy)-extent+edgeR;
    float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-edgeR;
    float coverage=1.-smoothstep(studio ? -.15 : -.08,0.,sd);
    vec2 uv=xy/extent;
    return coverage>0. ? vec3(t,coverage,uLampIntensity*(.70+.30*exp(-dot(uv,uv)))) : noHit;
}

vec3 radiance(vec3 origin,vec3 dir,bool diffuse) {
    bool customRoom=uSurround==4;
    vec4 room=customRoom ? roomBoundary(origin,dir) : vec4(0.,0.,0.,FAR_T);
    vec3 lamp=panel(origin,dir,diffuse);
    if (lamp.x>=room.w) lamp=vec3(room.w,0.,0.);
    vec3 background;
    if (uPictureAspect>0. && dir.z!=0.) {
        float t=(-PICTURE_DISTANCE*uRadius-origin.z)/dir.z;
        if (t>0. && t<room.w) {
            vec2 uv=vec2(.5)+(origin+t*dir).xy/(PICTURE_HEIGHT*uRadius*vec2(uPictureAspect,-1.));
            if (all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))) {
#ifdef GROUND_GLASS
                background=diffuse ? textureLod(uGroundPicture,uv,0.).rgb : sceneTexture(uPicture,uv);
#else
                background=sceneTexture(uPicture,uv);
#endif
                return t<lamp.x ? background : mix(background,vec3(lamp.z),lamp.y);
            }
        }
    }
    if (lamp.y==1.) return vec3(lamp.z);
    return mix(customRoom ? room.rgb : surround(origin,dir),vec3(lamp.z),lamp.y);
}
