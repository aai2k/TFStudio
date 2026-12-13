import { crc32, deflateSync } from 'node:zlib';
import type { PixelBuffer } from '../imageSampling.js';

function uint32(value: number) {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(value);
    return bytes;
}

function chunk(type: string, data: Buffer) {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
}

/** PNG, 8-bit RGBA with a zero filter byte before each row, tagged sRGB. */
export function encodePng({ width, height, data }: PixelBuffer) {
    const stride = 4 * width;
    const rows = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        rows.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const header = Buffer.concat([uint32(width), uint32(height), Buffer.from([8, 6, 0, 0, 0])]);
    return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('sRGB', Buffer.from([0])),
        chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
    ]);
}
