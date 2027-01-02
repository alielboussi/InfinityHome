import { countryOfOriginName, normalizeCountryOfOrigin } from '../../src/utils/countryOfOrigin.js';
/**
 * Storeroom label V2 — one native-resolution monochrome bitmap for PNG, PDF, and ^GFA.
 * Face only; ^LL uses pitch (face + gap) without drawing into the gap.
 */
import { Resvg } from '@resvg/resvg-js';
import bwipjs from 'bwip-js';
import sharp from 'sharp';
import { COMPANY_NAME } from './warehouseProductionLabelLayout.js';
import { dejavuSansFontPath } from './dejavuSansFontPath.js';
import { buildProductPhotoQrUrl, resolveProductImageUrlForSku } from './productPhotoBySku.js';
import { packMonoBitmapToGfaHex, decodeGfaHexToPixels, buildGfaZplField } from './zebraGraphicGfa.js';
import { packagingHierarchyLines, packagingIsEnabled } from '../../src/utils/storeroomPackaging.js';
import { labelFromMaterialUomCode } from '../../src/constants/carpentryUom.js';
import {
  STOREROOM_LABEL_KIND,
  STOREROOM_LABEL_FACE_WIDTH_MM,
  STOREROOM_LABEL_FACE_HEIGHT_MM,
  STOREROOM_LABEL_GAP_MM,
  STOREROOM_LABEL_REF_DPMM,
  exactStoreroomLabelSku,
  formatStoreroomLabelCatStamp,
  formatStoreroomLabelSize,
  formatStoreroomLabelUom,
  mmToStoreroomDots,
  storeroomLabelDotsPerMm,
  storeroomLabelFaceDots,
  storeroomLabelPitchDots,
  storeroomLabelPitchMm,
  storeroomLabelV2Zones,
  validateStoreroomLabelCopies,
} from '../../src/utils/storeroomLabelV2.js';
import { decodeCode128FromMonoPixels } from './decodeMonoBarcode.js';

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function labelFitError(sku, field, message) {
  const err = new Error(message);
  err.code = 'label-fit';
  err.field = field;
  err.sku = sku;
  return err;
}

function rectsOverlap(a, b, pad = 0) {
  return !(
    a.x + a.w + pad <= b.x
    || b.x + b.w + pad <= a.x
    || a.y + a.h + pad <= b.y
    || b.y + b.h + pad <= a.y
  );
}

function assertInsideFace(box, face, inset, sku, field) {
  if (
    box.x < inset
    || box.y < inset
    || box.x + box.w > face.width - inset
    || box.y + box.h > face.height - inset
  ) {
    throw labelFitError(sku, field, `${field} extends into the ${inset}-dot hardware inset.`);
  }
}

function assertNoCollisions(boxes, sku) {
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (rectsOverlap(boxes[i], boxes[j])) {
        throw labelFitError(
          sku,
          boxes[i].field,
          `${boxes[i].field} intersects ${boxes[j].field}.`,
        );
      }
    }
  }
}

function printerDpi() {
  return Number(process.env.ZEBRA_PRINTER_DPI || 203);
}

export function storeroomLabelPrinterGeometry() {
  const dpi = printerDpi();
  const dpmm = storeroomLabelDotsPerMm(dpi);
  const face = storeroomLabelFaceDots(dpmm);
  return {
    dpi,
    dpmm,
    face,
    pitchDots: storeroomLabelPitchDots(dpmm),
    pitchMm: storeroomLabelPitchMm(),
    gapMm: STOREROOM_LABEL_GAP_MM,
    gapDots: face.gap,
    widthMm: STOREROOM_LABEL_FACE_WIDTH_MM,
    heightMm: STOREROOM_LABEL_FACE_HEIGHT_MM,
    zones: storeroomLabelV2Zones(dpmm),
  };
}

function estimateTextWidth(text, fontPx) {
  return Math.ceil(String(text || '').length * fontPx * 0.62);
}

function uomCountWord(uomDisplay) {
  if (/^Piece/i.test(uomDisplay)) return 'Pieces';
  if (/^Meter/i.test(uomDisplay)) return 'Meters';
  if (/^Liter/i.test(uomDisplay)) return 'Liters';
  if (/^Kilogram/i.test(uomDisplay)) return 'Kilograms';
  const base = String(uomDisplay || 'Units').split(' ')[0];
  return base || 'Units';
}

function packagingLines(packaging, uomDisplay) {
  if (!packagingIsEnabled(packaging)) return [];
  return packagingHierarchyLines(packaging, uomCountWord(uomDisplay)).slice(0, 3);
}

export function buildStoreroomLabelPayload(input = {}) {
  const sku = exactStoreroomLabelSku(input.sku);
  if (!sku) throw new Error('SKU is required.');
  const productName = String(input.product_name || input.name || '').trim();
  if (!productName) throw new Error('Product name is required.');
  const variationName = String(input.variation_name || input.variant_name || '').trim();
  const roomName = String(input.room_name || input.storeroom_name || '').trim();
  if (!roomName) throw new Error('Storeroom name is required.');
  const printedAt = input.printed_at ? new Date(input.printed_at) : new Date();
  const size = formatStoreroomLabelSize(input.size || input);
  const skipQr = input.skip_qr === true || input.skipQr === true;
  const photoUrl = buildProductPhotoQrUrl(sku);
  return {
    kind: STOREROOM_LABEL_KIND,
    sku,
    product_name: productName,
    country_of_origin: normalizeCountryOfOrigin(input.country_of_origin),
    variation_name: variationName,
    room_name: roomName,
    company_name: String(input.company_name || COMPANY_NAME || '').trim().toUpperCase(),
    size_line: size.line,
    size_omitted: size.omitted,
    size_ambiguous: size.ambiguous,
    uom_display: formatStoreroomLabelUom(
      input.defaultUom || input.default_uom,
      labelFromMaterialUomCode(input.defaultUom || input.default_uom),
    ),
    packaging_lines: packagingLines(input.packaging, formatStoreroomLabelUom(
      input.defaultUom || input.default_uom,
      labelFromMaterialUomCode(input.defaultUom || input.default_uom),
    )),
    printed_at: printedAt.toISOString(),
    printed_stamp: formatStoreroomLabelCatStamp(printedAt),
    photo_qr_url: skipQr ? '' : photoUrl,
    skip_qr: skipQr,
  };
}

function stampMono(dest, destW, destH, src, srcW, srcH, dx, dy) {
  for (let y = 0; y < srcH; y += 1) {
    const ty = dy + y;
    if (ty < 0 || ty >= destH) continue;
    for (let x = 0; x < srcW; x += 1) {
      const tx = dx + x;
      if (tx < 0 || tx >= destW) continue;
      dest[ty * destW + tx] = src[y * srcW + x];
    }
  }
}

async function pngBufferToMono(png) {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(info.width * info.height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = data[i] < 128 ? 1 : 0;
  return { pixels, width: info.width, height: info.height };
}

async function encodeCode128Mono(sku, maxWidth, maxHeight) {
  let lastW = 0;
  for (let scale = 4; scale >= 2; scale -= 1) {
    const raw = await bwipjs.toBuffer({
      bcid: 'code128',
      text: sku,
      scale,
      height: 11,
      includetext: false,
      paddingwidth: 10,
      paddingheight: 0,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });
    const mono = await pngBufferToMono(raw);
    lastW = mono.width;
    if (mono.width <= maxWidth && mono.height <= maxHeight) {
      const decoded = decodeCode128FromMonoPixels(mono.pixels, mono.width, mono.height);
      if (decoded !== sku) {
        throw labelFitError(sku, 'sku', `Encoded Code 128 decoded as "${decoded}" instead of "${sku}".`);
      }
      return { ...mono, scale };
    }
  }
  throw labelFitError(sku, 'sku', `Code 128 with quiet zones is ${lastW} dots wide and does not fit ${maxWidth} dots.`);
}

async function encodeQrMono(url, maxSize) {
  let last = 0;
  for (let scale = 6; scale >= 2; scale -= 1) {
    const raw = await bwipjs.toBuffer({
      bcid: 'qrcode',
      text: url,
      eclevel: 'M',
      scale,
      paddingwidth: 4,
      paddingheight: 4,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });
    const mono = await pngBufferToMono(raw);
    last = mono.width;
    if (mono.width <= maxSize && mono.height <= maxSize) {
      return { ...mono, scale };
    }
  }
  throw labelFitError('', 'qr', `QR including quiet zone is ${last} dots and does not fit ${maxSize} dots.`);
}

// Measure the actual label font. Keep both names separate and reserve the
// remaining panel height for size, unit and packaging before laying out text.
function fitNames(payload, width, fontOptions) {
  const widths = new Map();
  const measure = text => {
    if (!widths.has(text)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="65535" height="64"><text x="0" y="40" font-size="32" font-family="DejaVu Sans, sans-serif" font-weight="700">${escapeXml(text)}</text></svg>`;
      const bounds = new Resvg(svg, { font: fontOptions }).getBBox();
      widths.set(text, bounds ? (bounds.x + bounds.width + 2) / 32 : Math.max(1, text.length));
    }
    return widths.get(text);
  };
  const wrap = (name, size) => {
    const lines = [];
    let rest = name.trim().replace(/\s+/g, ' ');
    while (rest) {
      if (measure(rest) * size <= width) {
        lines.push(rest);
        break;
      }
      const chars = Array.from(rest);
      let lo = 1;
      let hi = chars.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (measure(chars.slice(0, mid).join('')) * size <= width) lo = mid;
        else hi = mid - 1;
      }
      const space = chars.lastIndexOf(' ', lo);
      const cut = space > 0 ? space : lo;
      lines.push(chars.slice(0, cut).join(''));
      rest = chars.slice(cut).join('').trimStart();
    }
    // Avoid leaving a single short word alone on the second line.
    if (lines.length === 2 && lines.join(' ') === name.trim().replace(/\s+/g, ' ')) {
      while (lines[0].includes(' ')) {
        const split = lines[0].lastIndexOf(' ');
        const left = lines[0].slice(0, split);
        const right = lines[0].slice(split + 1) + ' ' + lines[1];
        if (measure(right) >= measure(lines[0]) || measure(right) * size > width) break;
        lines[0] = left;
        lines[1] = right;
      }
    }
    return lines;
  };
  const available = 310 - 84 - 34 - (payload.size_line ? 22 : 0)
    - (payload.uom_display ? 22 : 0) - payload.packaging_lines.length * 20;
  for (let size = 32; size >= 9; size--) {
    const variantSize = Math.max(9, Math.round(size * 0.87));
    const title = wrap(payload.product_name, size);
    const variant = wrap(payload.variation_name, variantSize);
    if (size > 16 && (title.length > 2 || variant.length > 2)) continue;
    const lines = [...title.map(text => ({ text, size })),
      ...variant.map(text => ({ text, size: variantSize }))];
    if (lines.reduce((sum, line) => sum + line.size + Math.ceil(line.size * 0.25), 0) <= available) {
      return lines;
    }
  }
  throw labelFitError(payload.sku, 'name', 'Full name exceeds the printable area. Try without QR for more space.');
}

function textSvg({ geo, payload, withQr, fontOptions }) {
  const { face } = geo;
  const font = 'DejaVu Sans, sans-serif';
  const detailsRight = withQr ? 400 : 613;
  const parts = [];
  let y = 84;
  for (const { text, size } of fitNames(payload, detailsRight - 30, fontOptions)) {
    y += size;
    parts.push(`<text x="28" y="${y}" font-family="${font}" font-size="${size}" font-weight="700" fill="#000">${escapeXml(text)}</text>`);
    y += Math.ceil(size * 0.25);
  }
  y += 10;
  parts.push(`<line x1="26" y1="${y}" x2="${detailsRight}" y2="${y}" stroke="#000" stroke-width="2"/>`);
  y += 24;
  if (payload.size_ambiguous && !payload.size_line) {
    throw labelFitError(payload.sku, 'size', 'SIZE data is present but units or axes are ambiguous.');
  }
  if (payload.size_line) {
    parts.push(`<text x="26" y="${y}" font-family="${font}" font-size="18" font-weight="700" fill="#000">SIZE</text>`);
    parts.push(`<text x="${detailsRight}" y="${y}" text-anchor="end" font-family="${font}" font-size="18" font-weight="600" fill="#000">${escapeXml(payload.size_line)}</text>`);
    y += 22;
  }
  if (payload.uom_display) {
    parts.push(`<text x="26" y="${y}" font-family="${font}" font-size="18" font-weight="700" fill="#000">UOM</text>`);
    parts.push(`<text x="${detailsRight}" y="${y}" text-anchor="end" font-family="${font}" font-size="18" font-weight="600" fill="#000">${escapeXml(payload.uom_display)}</text>`);
    y += 22;
  }
  (payload.packaging_lines || []).forEach((line) => {
    parts.push(`<text x="26" y="${y}" font-family="${font}" font-size="16" font-weight="600" fill="#000">${escapeXml(line)}</text>`);
    y += 20;
  });
  if (y > 310) {
    throw labelFitError(payload.sku, 'name', 'Details overflow the product panel.');
  }
  const skuLabel = `SKU  ${payload.sku}`;
  let skuSize = 32;
  while (skuSize >= 18 && estimateTextWidth(skuLabel, skuSize) > 580) skuSize -= 2;
  if (estimateTextWidth(skuLabel, skuSize) > 580) {
    throw labelFitError(payload.sku, 'sku', 'Human-readable SKU does not fit.');
  }
  const badgeText = payload.room_name.toUpperCase();
  // Reserve the right side for the timestamp, including its CAT suffix.
  const code = payload.country_of_origin;
  let footer = 'ORIGIN  Not set';
  let footerSize = 20;
  if (code) {
    footer = 'ORIGIN  ' + countryOfOriginName(code);
    const proof = `<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="40"><text x="0" y="25" font-family="${font}" font-weight="700" font-size="20">${escapeXml(footer)}</text></svg>`;
    const width = new Resvg(proof, { font: fontOptions }).getBBox()?.width;
    const size = width ? Math.floor(20 * 280 / width) : 0;
    if (size < 16) footer = 'ORIGIN  ' + code;
    else footerSize = Math.min(20, size);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${face.width}" height="${face.height}" viewBox="0 0 640 544">
  <rect width="100%" height="100%" fill="#fff"/>
  <text x="27" y="52" font-family="${font}" font-size="24" font-weight="700" fill="#000">${escapeXml(payload.company_name)}</text>
  <rect x="418" y="20" width="195" height="38" fill="#000"/>
  <text x="515.5" y="46" text-anchor="middle" font-family="${font}" font-size="16" font-weight="700" fill="#fff">${escapeXml(badgeText)}</text>
  <line x1="27" y1="70" x2="613" y2="70" stroke="#000" stroke-width="3"/>
  ${parts.join('\n')}
  ${withQr ? `<text x="516" y="298" text-anchor="middle" font-family="${font}" font-size="14" font-weight="700" fill="#000">PRODUCT PHOTO</text>` : ''}
  <line x1="27" y1="316" x2="613" y2="316" stroke="#000" stroke-width="2"/>
  <text x="320" y="462" text-anchor="middle" font-family="${font}" font-size="${skuSize}" font-weight="700" fill="#000">${escapeXml(skuLabel)}</text>
  <line x1="27" y1="483" x2="613" y2="483" stroke="#000" stroke-width="2"/>
  <text x="27" y="518" font-family="${font}" font-size="${footerSize}" font-weight="700" fill="#000">${escapeXml(footer)}</text>
  <text x="613" y="518" text-anchor="end" font-family="${font}" font-size="21" font-weight="700" fill="#000">${escapeXml(payload.printed_stamp)}</text>
</svg>`;
}

async function pngToMonoPixels(png, width, height) {
  const img = sharp(png).greyscale();
  const meta = await sharp(png).metadata();
  const pipeline = (meta.width === width && meta.height === height)
    ? img
    : img.resize(width, height, { fit: 'fill', kernel: 'nearest' });
  const { data } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = data[i] < 128 ? 1 : 0;
  return pixels;
}

export async function renderStoreroomLabelV2(input = {}) {
  const geo = storeroomLabelPrinterGeometry();
  const payload = buildStoreroomLabelPayload(input);
  const withQr = Boolean(payload.photo_qr_url);
  const boxes = [
    { x: 27, y: 20, w: 370, h: 52, field: 'header' },
    { x: 418, y: 20, w: 195, h: 38, field: 'badge' },
    { x: 26, y: 84, w: withQr ? 374 : 587, h: 219, field: 'details' },
    { x: 27, y: 316, w: 586, h: 2, field: 'sep-mid' },
    { x: 27, y: 337, w: 586, h: 88, field: 'barcode' },
    { x: 27, y: 431, w: 586, h: 43, field: 'sku-text' },
    { x: 27, y: 483, w: 586, h: 2, field: 'sep-foot' },
    { x: 27, y: 494, w: 586, h: 31, field: 'footer' },
  ];
  if (withQr) boxes.push({ x: 414, y: 79, w: 205, h: 226, field: 'qr' });
  // SVG uses the 640 x 544 reference grid. Render machine-readable codes at
  // native resolution so every barcode module occupies whole printer dots.
  const dot = n => Math.round(n * geo.dpmm / STOREROOM_LABEL_REF_DPMM);
  const nativeBoxes = boxes.map(({ x, y, w, h, field }) => ({
    field, x: dot(x), y: dot(y), w: dot(x + w) - dot(x), h: dot(y + h) - dot(y),
  }));
  nativeBoxes.forEach(b => assertInsideFace(b, geo.face, geo.face.inset, payload.sku, b.field));
  assertNoCollisions(nativeBoxes, payload.sku);

  const fontFile = dejavuSansFontPath();
  const fontOptions = {
    fontFiles: fontFile ? [fontFile] : [],
    loadSystemFonts: !fontFile,
    defaultFontFamily: 'DejaVu Sans',
  };
  const svg = textSvg({ geo, payload, withQr, fontOptions });
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: geo.face.width },
    font: fontOptions,
  });
  const canvas = Buffer.from(resvg.render().asPng());
  const pixels = await pngToMonoPixels(canvas, geo.face.width, geo.face.height);

  const bar = await encodeCode128Mono(payload.sku, dot(586), dot(88));
  const barX = dot(27) + Math.floor((dot(586) - bar.width) / 2);
  const barY = dot(337) + Math.floor((dot(88) - bar.height) / 2);
  stampMono(pixels, geo.face.width, geo.face.height, bar.pixels, bar.width, bar.height, barX, barY);

  let qrMeta = null;
  if (withQr) {
    const qr = await encodeQrMono(payload.photo_qr_url, dot(200));
    const qx = dot(414) + Math.floor((dot(205) - qr.width) / 2);
    const qy = dot(79) + Math.floor((dot(200) - qr.height) / 2);
    stampMono(pixels, geo.face.width, geo.face.height, qr.pixels, qr.width, qr.height, qx, qy);
    qrMeta = { x: qx, y: qy, width: qr.width, height: qr.height, scale: qr.scale };
  }

  const gfa = packMonoBitmapToGfaHex(pixels, geo.face.width, geo.face.height);
  const decodedGfa = decodeGfaHexToPixels(gfa.hex, geo.face.width, geo.face.height);
  for (let i = 0; i < pixels.length; i += 1) {
    if (pixels[i] !== decodedGfa[i]) throw new Error('GFA round-trip mismatch');
  }
  const barCrop = new Uint8Array(bar.width * bar.height);
  for (let y = 0; y < bar.height; y += 1) {
    for (let x = 0; x < bar.width; x += 1) {
      barCrop[y * bar.width + x] = pixels[(barY + y) * geo.face.width + (barX + x)];
    }
  }
  const decodedSku = decodeCode128FromMonoPixels(barCrop, bar.width, bar.height);
  if (decodedSku !== payload.sku) {
    throw labelFitError(payload.sku, 'sku', `Final raster Code 128 decoded as "${decodedSku}".`);
  }
  const monoPng = await sharp(Buffer.from(pixels.map((b) => (b ? 0 : 255))), {
    raw: { width: geo.face.width, height: geo.face.height, channels: 1 },
  }).png().toBuffer();
  const zpl = [
    '^XA',
    '^CI28',
    `^PW${geo.face.width}`,
    `^LL${geo.pitchDots}`,
    '^LH0,0',
    buildGfaZplField({ ...gfa, x: 0, y: 0 }),
    `^PQ${validateStoreroomLabelCopies(input.copies ?? 1)},0,1,Y`,
    '^XZ',
  ].join('\n');
  return {
    payload,
    geometry: geo,
    png: monoPng,
    png_base64: monoPng.toString('base64'),
    pixels,
    gfa,
    zpl,
    kind: STOREROOM_LABEL_KIND,
    decoded_sku: decodedSku,
    qr: qrMeta,
    barcode: { x: barX, y: barY, width: bar.width, height: bar.height, scale: bar.scale },
  };
}

export async function renderStoreroomCalibrationLabel() {
  const geo = storeroomLabelPrinterGeometry();
  const { face } = geo;
  const inset = face.inset;
  const lineDots = mmToStoreroomDots(50, geo.dpmm);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${face.width}" height="${face.height}" viewBox="0 0 ${face.width} ${face.height}">
  <rect width="100%" height="100%" fill="#fff"/>
  <rect x="${inset}" y="${inset}" width="${face.width - inset * 2}" height="${face.height - inset * 2}" fill="none" stroke="#000" stroke-width="2"/>
  <line x1="${inset}" y1="${inset}" x2="${inset + 24}" y2="${inset}" stroke="#000" stroke-width="3"/>
  <line x1="${inset}" y1="${inset}" x2="${inset}" y2="${inset + 24}" stroke="#000" stroke-width="3"/>
  <line x1="${face.width - inset}" y1="${inset}" x2="${face.width - inset - 24}" y2="${inset}" stroke="#000" stroke-width="3"/>
  <line x1="${face.width - inset}" y1="${inset}" x2="${face.width - inset}" y2="${inset + 24}" stroke="#000" stroke-width="3"/>
  <line x1="${inset}" y1="${face.height - inset}" x2="${inset + 24}" y2="${face.height - inset}" stroke="#000" stroke-width="3"/>
  <line x1="${inset}" y1="${face.height - inset}" x2="${inset}" y2="${face.height - inset - 24}" stroke="#000" stroke-width="3"/>
  <line x1="${face.width - inset}" y1="${face.height - inset}" x2="${face.width - inset - 24}" y2="${face.height - inset}" stroke="#000" stroke-width="3"/>
  <line x1="${face.width - inset}" y1="${face.height - inset}" x2="${face.width - inset}" y2="${face.height - inset - 24}" stroke="#000" stroke-width="3"/>
  <line x1="${inset + 20}" y1="${Math.round(face.height / 2)}" x2="${inset + 20 + lineDots}" y2="${Math.round(face.height / 2)}" stroke="#000" stroke-width="4"/>
  <text x="${face.width / 2}" y="${Math.round(face.height / 2) - 16}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="18" font-weight="700" fill="#000">50 mm REFERENCE</text>
  <text x="${face.width / 2}" y="${face.height - inset - 12}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#000">CALIBRATION · ${STOREROOM_LABEL_FACE_WIDTH_MM}×${STOREROOM_LABEL_FACE_HEIGHT_MM} mm face · gap ${STOREROOM_LABEL_GAP_MM} mm outside</text>
</svg>`;
  const fontFile = dejavuSansFontPath();
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: face.width },
    font: {
      fontFiles: fontFile ? [fontFile] : [],
      loadSystemFonts: true,
      defaultFontFamily: 'DejaVu Sans',
    },
  });
  const png = Buffer.from(resvg.render().asPng());
  const pixels = await pngToMonoPixels(png, face.width, face.height);
  const gfa = packMonoBitmapToGfaHex(pixels, face.width, face.height);
  const monoPng = await sharp(Buffer.from(pixels.map((b) => (b ? 0 : 255))), {
    raw: { width: face.width, height: face.height, channels: 1 },
  }).png().toBuffer();
  const zpl = [
    '^XA',
    '^CI28',
    `^PW${face.width}`,
    `^LL${geo.pitchDots}`,
    '^LH0,0',
    buildGfaZplField({ ...gfa, x: 0, y: 0 }),
    '^PQ1,0,1,Y',
    '^XZ',
  ].join('\n');
  return {
    kind: 'storeroom_calibration',
    geometry: geo,
    png: monoPng,
    png_base64: monoPng.toString('base64'),
    zpl,
    reference_line_mm: 50,
    reference_line_dots: lineDots,
    note: 'Software proof only. Measure on the physical printer before bulk use.',
  };
}

export async function previewNeedsPhotoWarning(db, sku) {
  if (!db) return false;
  try {
    const url = await resolveProductImageUrlForSku(db, sku);
    return !String(url || '').trim();
  } catch {
    return true;
  }
}
