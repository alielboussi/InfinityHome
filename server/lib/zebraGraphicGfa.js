/** Encode a 1-bit packed bitmap as Zebra ^GFA hex. */

export function packMonoBitmapToGfaHex(pixels, width, height) {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  if (!w || !h || !pixels || pixels.length < w * h) {
    throw new Error('Invalid monochrome bitmap');
  }
  const bytesPerRow = Math.ceil(w / 8);
  const bytes = Buffer.alloc(bytesPerRow * h, 0);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const on = pixels[y * w + x] ? 1 : 0;
      if (!on) continue;
      const byteIndex = y * bytesPerRow + Math.floor(x / 8);
      const bit = 7 - (x % 8);
      bytes[byteIndex] |= (1 << bit);
    }
  }
  return {
    bytesPerRow,
    totalBytes: bytes.length,
    hex: bytes.toString('hex').toUpperCase(),
  };
}

export function decodeGfaHexToPixels(hex, width, height) {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  const bytesPerRow = Math.ceil(w / 8);
  const buf = Buffer.from(String(hex || '').replace(/\s+/g, ''), 'hex');
  const pixels = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const byte = buf[y * bytesPerRow + Math.floor(x / 8)] || 0;
      const bit = 7 - (x % 8);
      pixels[y * w + x] = (byte >> bit) & 1;
    }
  }
  return pixels;
}

export function buildGfaZplField({ hex, bytesPerRow, totalBytes, x = 0, y = 0 }) {
  return `^FO${x},${y}^GFA,${totalBytes},${totalBytes},${bytesPerRow},${hex}^FS`;
}
