import type { CadModel } from './cadModel.js';
import { gpuCadBuffers, gpuCadLayout } from './gpuCadData.js';

export interface GpuCad {
    bind(program: WebGLProgram, firstUnit: number): void;
    dispose(): void;
}

function allocateTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, format: number, width: number, height: number) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    return gl.getError() === gl.NO_ERROR && !gl.isContextLost();
}

/** Returns null when this model cannot fit in two GPU textures. The caller retains its CPU renderer. */
export function createGpuCad(gl: WebGL2RenderingContext, model: CadModel): GpuCad | null {
    const layout = gpuCadLayout(model, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    if (!layout) return null;
    const vertexTexture = gl.createTexture();
    const triangleTexture = gl.createTexture();
    const dispose = () => {
        gl.deleteTexture(vertexTexture);
        gl.deleteTexture(triangleTexture);
    };
    const previous = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    let uploaded = false;
    try {
        if (!vertexTexture || !triangleTexture) return null;
        const { geometry, triangles } = layout;
        if (!allocateTexture(gl, vertexTexture, gl.RGBA32F, geometry.width, geometry.height)
            || !allocateTexture(gl, triangleTexture, gl.RGBA32UI, triangles.width, triangles.height)) return null;
        const { attributes, indices } = gpuCadBuffers(model, layout);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, triangles.width, triangles.height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, indices);
        gl.bindTexture(gl.TEXTURE_2D, vertexTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, geometry.width, geometry.height, gl.RGBA, gl.FLOAT, attributes);
        uploaded = gl.getError() === gl.NO_ERROR && !gl.isContextLost();
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
    } finally {
        gl.bindTexture(gl.TEXTURE_2D, previous);
        if (!uploaded) dispose();
    }
    if (!uploaded) return null;
    return {
        dispose,
        bind(program, firstUnit) {
            const active = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
            gl.activeTexture(gl.TEXTURE0 + firstUnit);
            gl.bindTexture(gl.TEXTURE_2D, vertexTexture);
            gl.uniform1i(gl.getUniformLocation(program, 'uCadGeometry'), firstUnit);
            gl.activeTexture(gl.TEXTURE0 + firstUnit + 1);
            gl.bindTexture(gl.TEXTURE_2D, triangleTexture);
            gl.uniform1i(gl.getUniformLocation(program, 'uCadTriangles'), firstUnit + 1);
            gl.uniform1i(gl.getUniformLocation(program, 'uCadNodes'), layout.nodes);
            gl.activeTexture(active);
        },
    };
}
