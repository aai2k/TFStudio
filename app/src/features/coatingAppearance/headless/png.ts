import type { PixelBuffer } from '../imageSampling.js';

// PNG chunks use the reflected CRC-32 of the chunk name and data (PNG specification, section 5.5).
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
});

function chunk(name: string, data: Uint8Array) {
    const bytes = new Uint8Array(12 + data.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, data.length);
    bytes.set(new TextEncoder().encode(name), 4);
    bytes.set(data, 8);
    let crc = 0xffffffff;
    for (const byte of bytes.subarray(4, -4)) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
    view.setUint32(bytes.length - 4, ~crc);
    return bytes;
}

/** PNG, 8-bit RGBA with a zero filter byte before each row, tagged sRGB. */
export async function pngBase64({ width, height, data }: PixelBuffer) {
    const stride = 4 * width;
    const rows = new Uint8Array((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        rows.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const compressed = new Response(rows).body!.pipeThrough(new CompressionStream('deflate'));
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header.set([8, 6], 8);
    const png = new Blob([
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('sRGB', new Uint8Array([0])),
        chunk('IDAT', new Uint8Array(await new Response(compressed).arrayBuffer())), chunk('IEND', new Uint8Array()),
    ], { type: 'image/png' });
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(',')[1]!);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(png);
    });
}
