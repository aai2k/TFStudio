function readComponent(bytes: Uint8Array, start: number, component: Uint8Array) {
  let offset = start;
  let pixel = 0;
  while (pixel < component.length) {
    const code = bytes[offset++] ?? 0;
    const repeat = code > 128;
    const count = repeat ? code - 128 : code;
    const end = offset + (repeat ? 1 : count);
    if (count === 0 || pixel + count > component.length || end > bytes.length) throw new Error('Invalid RGBE scanline.');
    if (repeat) component.fill(bytes[offset]!, pixel, pixel + count);
    else component.set(bytes.subarray(offset, end), pixel);
    pixel += count;
    offset = end;
  }
  return offset;
}

function readLegacyScanline(view: DataView, start: number, row: Uint32Array) {
  let offset = start;
  let pixel = 0;
  let repeatPlace = 1;
  while (pixel < row.length) {
    if (offset + 4 > view.byteLength) throw new Error('Invalid RGBE scanline.');
    const word = view.getUint32(offset, true);
    offset += 4;
    if ((word & 0xffffff) === 0x010101) {
      const count = (word >>> 24) * repeatPlace;
      if (pixel === 0 || repeatPlace >= 65536 || pixel + count > row.length) throw new Error('Invalid RGBE scanline.');
      row.fill(row[pixel - 1]!, pixel, pixel + count);
      pixel += count;
      repeatPlace *= 256;
    } else {
      row[pixel++] = word;
      repeatPlace = 1;
    }
  }
  return offset;
}

interface ScanlineLayout {
  start: number;
  width: number;
  height: number;
  scanlineWidth: number;
  firstPixel: number;
  majorStep: number;
  minorStep: number;
}

function readScanline(bytes: Uint8Array, view: DataView, start: number, row: Uint32Array,
  channels: readonly [Uint8Array, Uint8Array, Uint8Array, Uint8Array]) {
  const b = bytes[start + 2] ?? 255;
  if (row.length < 8 || bytes[start] !== 2 || bytes[start + 1] !== 2 || b >= 128) {
    return readLegacyScanline(view, start, row);
  }
  if (b * 256 + bytes[start + 3]! !== row.length) throw new Error('Invalid RGBE scanline width.');
  let offset = start + 4;
  for (const component of channels) offset = readComponent(bytes, offset, component);
  const [red, green, blue, exponent] = channels;
  for (let x = 0; x < row.length; x++) {
    row[x] = red[x]! | (green[x]! << 8) | (blue[x]! << 16) | (exponent[x]! << 24);
  }
  return offset;
}

// Radiance modern and legacy RLE: https://radsite.lbl.gov/radiance/refer/Notes/picture_format.html
export function decodeRgbeScanlines(bytes: Uint8Array, layout: ScanlineLayout): Uint32Array {
  const { start, width, height, scanlineWidth, firstPixel, majorStep, minorStep } = layout;
  const row = new Uint32Array(scanlineWidth);
  const channels = [new Uint8Array(scanlineWidth), new Uint8Array(scanlineWidth),
    new Uint8Array(scanlineWidth), new Uint8Array(scanlineWidth)] as const;
  const data = new Uint32Array(width * height);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = start;
  for (let line = 0; line < data.length / scanlineWidth; line++) {
    offset = readScanline(bytes, view, offset, row, channels);
    for (let x = 0, dest = firstPixel + line * majorStep; x < scanlineWidth; x++, dest += minorStep) data[dest] = row[x]!;
  }
  return data;
}
