import analytic from './gpuAnalytic.glsl?raw';
import asphere from './gpuAsphere.glsl?raw';
import environment from './gpuEnvironment.glsl?raw';
import trace from './gpuTrace.glsl?raw';
import { gpuCadShader } from './gpuCadShader.js';
import type { GpuShaderKind } from './gpuGeometry.js';
import { highSubpixels } from './imageSampling.js';
import { roomHalfSize } from './roomSurround.js';
import { groundGrainMm, groundGrainSlope, groundOffsets, groundSampleCount, groundSampleFootprint } from './groundGlass.js';
import { pictureDistanceInRadii, pictureHeightInRadii } from './groundPicture.js';

const vertexSource = `#version 300 es
void main() {
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(p*2.-1.,0.,1.);
}`;

const declarations = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;
out vec4 fragColor;
uniform mat3 uCamera, uLamp;
uniform vec3 uCameraPivot;
uniform float uAperture,uHalfThickness,uRadius,uMinT,uEyeDistance,uPixelMm;
uniform float uLampIntensity,uLampHalfWidth,uPictureAspect,uExposure,uRowOffset;
uniform vec2 uSize,uRim,uCurvature,uSampleTilt,uPanMm;
uniform vec2 uBulkScale;
uniform vec3 uRoomWalls,uRoomFloor,uRoomCeiling;
uniform int uSurround,uPanelMode,uSamples,uEncounters,uPlateRow;
uniform bool uReflectionOnly;
uniform sampler2D uEnvironment,uPicture,uOptics,uBulk;
uniform isampler2D uFaces;
const float FAR_T=1.e30;
const float PICTURE_DISTANCE=${pictureDistanceInRadii.toFixed(2)}, PICTURE_HEIGHT=${pictureHeightInRadii.toFixed(2)};
const vec3 ROOM_HALF_SIZE=vec3(${roomHalfSize.join(',')});
struct Hit {float t; vec3 n; int face;};
Hit miss() {return Hit(FAR_T,vec3(0.),-1);}
const vec2 highSubpixels[${highSubpixels.length}] = vec2[${highSubpixels.length}](
    ${highSubpixels.map(([x, y]) => `vec2(${x - .5},${.5 - y})`).join(',')}
);
`;

const groundSource = `#define GROUND_GLASS
const int GROUND_SAMPLES=${groundSampleCount};
const float GROUND_FOOTPRINT=${groundSampleFootprint};
const float GROUND_GRAIN_MM=${groundGrainMm}, GROUND_GRAIN_SLOPE=${groundGrainSlope};
uniform int uGroundSamples;
uniform sampler2D uGroundPicture;
const vec2 groundOffsets[GROUND_SAMPLES] = vec2[GROUND_SAMPLES](
    ${groundOffsets.map(([x, y]) => `vec2(${x.toFixed(9)},${y.toFixed(9)})`).join(',')}
);
`;

const cadPart = `
Hit intersectPart(vec3 origin,vec3 direction,float minMm,int previousFace) {
    float distance; vec3 normal; int face;
    if (intersectCad(origin,direction,minMm,distance,normal,face)) return Hit(distance,normal,face);
    return miss();
}`;

const conicCaps = '#define CONIC_CAPS';
const polynomialCaps = `#define POLYNOMIAL_CAPS
uniform ivec2 uPolynomial;
uniform vec4 uFrontAsphere,uBackAsphere;
uniform vec2 uFrontSagBounds,uBackSagBounds;
${asphere}`;

const geometrySource: Record<GpuShaderKind, string> = {
    sphere: analytic,
    conic: [conicCaps, analytic].join('\n'),
    polynomial: [conicCaps, polynomialCaps, analytic].join('\n'),
    'higher-polynomial': [conicCaps, '#define HIGHER_ASPHERE', polynomialCaps, analytic].join('\n'),
    cad: gpuCadShader + cadPart,
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL shader allocation failed.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
}

export function linkGpuProgram(gl: WebGL2RenderingContext, kind: GpuShaderKind, ground = false) {
    const program = gl.createProgram();
    if (!program) throw new Error('WebGL program allocation failed.');
    const shaders: WebGLShader[] = [];
    try {
        shaders.push(compile(gl, gl.VERTEX_SHADER, vertexSource));
        const fragment = [declarations, geometrySource[kind], ground ? groundSource : '', environment, trace].join('\n');
        shaders.push(compile(gl, gl.FRAGMENT_SHADER, fragment));
        for (const shader of shaders) gl.attachShader(program, shader);
        gl.linkProgram(program);
    } catch (error) {
        gl.deleteProgram(program);
        throw error;
    } finally {
        for (const shader of shaders) gl.deleteShader(shader);
    }
    const uniforms = new Map<string, WebGLUniformLocation | null>();
    function location(name: string) {
        if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
        return uniforms.get(name)!;
    }
    return { program, location, validated: false };
}

export type GpuProgram = ReturnType<typeof linkGpuProgram>;

/** Reading LINK_STATUS can synchronously block ANGLE while it translates the shader. */
export function validateProgram(gl: WebGL2RenderingContext, shader: GpuProgram) {
    if (shader.validated) return;
    if (!gl.getProgramParameter(shader.program, gl.LINK_STATUS)) {
        const details = (gl.getAttachedShaders(shader.program) ?? []).map(s => gl.getShaderInfoLog(s));
        throw new Error([gl.getProgramInfoLog(shader.program), ...details].filter(Boolean).join('\n') || 'WebGL program link failed.');
    }
    shader.validated = true;
}
