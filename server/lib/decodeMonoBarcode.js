/** Decode Code 128 from a 1-bit packed row (black=1). */

const PATTERNS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100', '11000111010',
];
const START_A = 103;
const START_B = 104;
const START_C = 105;
const STOP = '1100011101011';
const LOOKUP = new Map(PATTERNS.map((p, i) => [p, i]));

function rowRuns(pixels, width, y) {
  const runs = [];
  let cur = pixels[y * width];
  let len = 1;
  for (let x = 1; x < width; x += 1) {
    const v = pixels[y * width + x];
    if (v === cur) len += 1;
    else {
      runs.push({ color: cur, len });
      cur = v;
      len = 1;
    }
  }
  runs.push({ color: cur, len });
  return runs;
}

function modulesFromRuns(runs) {
  const black = runs.filter((r) => r.color);
  if (!black.length) return '';
  const module = Math.max(1, Math.round(Math.min(...black.map((r) => r.len))));
  let bits = '';
  runs.forEach((r) => {
    const n = Math.max(1, Math.round(r.len / module));
    bits += (r.color ? '1' : '0').repeat(n);
  });
  return bits.replace(/^0+/, '');
}

function code128Value(code, set) {
  if (set === 'C') {
    return String(code).padStart(2, '0');
  }
  if (set === 'A') {
    if (code < 64) return String.fromCharCode(code + 32);
    if (code < 96) return String.fromCharCode(code - 64);
    return '';
  }
  if (code < 95) return String.fromCharCode(code + 32);
  return '';
}

export function decodeCode128FromMonoPixels(pixels, width, height) {
  const mid = Math.floor(height / 2);
  for (let y = mid - 8; y <= mid + 8; y += 1) {
    if (y < 0 || y >= height) continue;
    const bits = modulesFromRuns(rowRuns(pixels, width, y));
    // A stop-like sequence may span two data symbols. Only the terminal bars count.
    const bars = bits.replace(/0+$/, '');
    if (!bars.endsWith(STOP)) continue;
    const stopAt = bars.length - STOP.length;
    if (stopAt < 11) continue;
    const body = bits.slice(0, stopAt);
    if (body.length % 11 !== 0) continue;
    const codes = [];
    for (let i = 0; i < body.length; i += 11) {
      const sym = LOOKUP.get(body.slice(i, i + 11));
      if (sym == null) {
        codes.length = 0;
        break;
      }
      codes.push(sym);
    }
    if (codes.length < 3) continue;
    const start = codes[0];
    if (start !== START_A && start !== START_B && start !== START_C) continue;
    let set = start === START_A ? 'A' : start === START_C ? 'C' : 'B';
    const dataCodes = codes.slice(1, -1);
    const check = codes[codes.length - 1];
    let sum = start;
    let text = '';
    dataCodes.forEach((code, idx) => {
      sum += code * (idx + 1);
      // In set C, 99 is a digit pair. Only A and B use it to enter set C.
      if (code === 99 && set !== 'C') {
        set = 'C';
        return;
      }
      if (code === 100) {
        set = 'B';
        return;
      }
      if (code === 101) {
        set = 'A';
        return;
      }
      text += code128Value(code, set);
    });
    if ((sum % 103) !== check) continue;
    return text;
  }
  return '';
}

export function decodeQrPayloadFromPng(pngBuffer) {
  return pngBuffer;
}
