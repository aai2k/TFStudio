import type { AppearanceScene } from './renderer.js';
import { analyticFaceIds, hasGroundPlateFace } from './coatingSourcesFaces.js';
import type { OpticalResponse } from './optics.js';
import type { RadianceMap } from './environmentMaps.js';
import { groundPicture } from './groundPicture.js';
import { groundPower } from './groundGlass.js';
import type { Vec3 } from './rays.js';

type GL = WebGL2RenderingContext;
export const groundPictureUnit = 7; // Units 5 and 6 are reserved for the CAD mesh.

function makeTexture(gl: GL, unit: number, linear: boolean) {
    const texture = gl.createTexture();
    if (!texture) throw new Error('WebGL texture allocation failed.');
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, unit === 2 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
}

function opticalRows(coatings: OpticalResponse[], plate: AppearanceScene['optics']['plate'],
    hasGround: boolean, rows: number) {
    const width = hasGround ? 92 : 91;
    const values = new Float32Array(width * 4 * rows);
    let row = 0;
    function append(rgb: Float32Array, index: number | Uint8Array, diffuse?: Vec3) {
        // A ground rim widens the texture even for the polished plate rows.
        let offset = row++ * width * 4;
        for (let j = 0; j < rgb.length; j += 3) {
            values[offset++] = rgb[j]!;
            values[offset++] = rgb[j + 1]!;
            values[offset++] = rgb[j + 2]!;
            values[offset++] = typeof index === 'number' ? index : index[j / 3]!;
        }
        if (diffuse && typeof index === 'number') {
            values.set(diffuse, offset);
            values[offset + 3] = index;
        }
    }
    for (const coating of coatings) {
        const outside = hasGround ? groundPower(coating.outside) : undefined;
        const inside = hasGround ? groundPower(coating.inside) : undefined;
        append(coating.outside.reflection, coating.outsideIor, outside?.reflection);
        append(coating.outside.transmission, coating.substrateIor, outside?.transmission);
        append(coating.inside.reflection, coating.substrateIor, inside?.reflection);
        append(coating.inside.transmission, coating.outsideIor, inside?.transmission);
    }
    if (plate) {
        // Front and back rows alternate. The primary rows also carry the ray count per angle interval.
        append(plate.front.primary, plate.front.counts);
        append(plate.back.primary, plate.back.counts);
        plate.front.exits.forEach((beam, i) => {
            append(beam, 0);
            append(plate.back.exits[i]!, 0);
        });
    }
    return { width, values };
}

export class GpuTextures {
    private readonly textures: WebGLTexture[] = [];
    private panorama?: RadianceMap | null;
    private picture?: ImageData | null;
    private diffusePicture?: ImageData | null;
    private readonly limit: number;
    private previous?: Pick<AppearanceScene, 'optics' | 'faceOptics' | 'cad' | 'groundFaces' | 'blackenedFaces'> & { isCad: boolean };
    plateRow = -1;

    constructor(private gl: GL) {
        this.limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        try {
            for (let unit = 0; unit < 5; unit++) this.textures.push(makeTexture(gl, unit, unit === 2 || unit === 3));
            this.textures[groundPictureUnit] = makeTexture(gl, groundPictureUnit, true);
        } catch (error) { this.dispose(); throw error; }
    }

    private bind(unit: number) {
        this.gl.activeTexture(this.gl.TEXTURE0 + unit);
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.textures[unit]!);
    }

    environment(image: RadianceMap | null = null) {
        const gl = this.gl;
        this.bind(2);
        if (this.panorama === image) return;
        const map = image && image.width > this.limit ? image.preview : image;
        if (image && !map) throw new RangeError('Environment exceeds the WebGL texture size.');
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB9_E5, map?.width ?? 1, map?.height ?? 1, 0,
            gl.RGB, gl.UNSIGNED_INT_5_9_9_9_REV, map?.data ?? new Uint32Array(1));
        if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL environment upload failed.');
        this.panorama = image;
    }

    private uploadPicture(image: ImageData | null) {
        const gl = this.gl;
        const w = image?.width ?? 1, h = image?.height ?? 1;
        if (Math.max(w, h) > this.limit) throw new RangeError('Image exceeds the WebGL texture size.');
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0,
            gl.RGBA, gl.UNSIGNED_BYTE, image?.data ?? new Uint8Array(4));
        if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL background upload failed.');
    }

    background(image: ImageData | null = null, diffuse = false) {
        this.bind(3);
        if (this.picture !== image) {
            this.uploadPicture(image);
            this.picture = image;
        }
        if (diffuse) {
            this.bind(groundPictureUnit);
            const filtered = image && groundPicture(image);
            if (this.diffusePicture !== filtered) {
                this.uploadPicture(filtered);
                this.diffusePicture = filtered;
            }
        }
    }

    optics(scene: AppearanceScene) {
        const previous = this.previous;
        const isCad = scene.settings.shape === 'cad';
        const samePart = previous?.cad === scene.cad && previous?.isCad === isCad;
        const sameFinishes = previous?.groundFaces === scene.groundFaces && previous?.blackenedFaces === scene.blackenedFaces;
        if (samePart && sameFinishes && previous?.optics === scene.optics && previous.faceOptics === scene.faceOptics) {
            this.bind(0);
            this.bind(1);
            this.bind(4);
            return;
        }
        const { front, back, bare, bulkTransmission } = scene.optics;
        const plate = hasGroundPlateFace(scene.groundFaces) ? undefined : scene.optics.plate;
        const cad = isCad && scene.cad;
        const maps = scene.faceOptics ?? {};
        const faceIds = cad ? cad.faces.map(f => f.id) : analyticFaceIds;
        const defaults: Readonly<Record<string, OpticalResponse>> = cad ? {} : { front, back };
        const faces = faceIds.map(id => maps[id] ?? defaults[id] ?? bare);
        const coatings = [...new Set(faces)];
        this.plateRow = plate ? 4 * coatings.length : -1;
        const rows = 4 * coatings.length + (plate ? 2 * (1 + plate.front.exits.length) : 0);
        if (rows > this.limit || faces.length > this.limit ** 2) throw new RangeError('Optical table exceeds the WebGL texture size.');
        const { width: opticsWidth, values } = opticalRows(coatings, plate, !!scene.groundFaces?.size, rows);
        const indices = new Map<OpticalResponse, number>(coatings.map((c, i) => [c, i]));
        const width = Math.min(this.limit, faces.length), height = Math.ceil(faces.length / width);
        const ids = new Int32Array(width * height);
        // A negative ID absorbs the ray. Otherwise four rows encode a coating and the low bit marks ground glass.
        faces.forEach((face, i) => {
            const id = faceIds[i]!;
            const row = 4 * indices.get(face)!;
            ids[i] = scene.blackenedFaces?.has(id) ? -1 : row + Number(scene.groundFaces?.has(id) ?? false);
        });
        const gl = this.gl;
        this.bind(0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, opticsWidth, rows, 0, gl.RGBA, gl.FLOAT, values);
        this.bind(1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, width, height, 0, gl.RED_INTEGER, gl.INT, ids);
        const bulk = bulkTransmission?.rgb ?? new Float32Array([1, 1, 1]);
        this.bind(4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, bulk.length / 3, 1, 0, gl.RGB, gl.FLOAT, bulk);
        if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL coating data upload failed.');
        this.previous = { optics: scene.optics, faceOptics: scene.faceOptics, cad: scene.cad,
            groundFaces: scene.groundFaces, blackenedFaces: scene.blackenedFaces, isCad };
    }

    dispose() {
        this.textures.forEach(texture => this.gl.deleteTexture(texture));
        this.panorama = undefined;
        this.picture = undefined;
        this.diffusePicture = undefined;
        this.previous = undefined;
    }
}
