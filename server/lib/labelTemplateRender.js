import { Resvg } from '@resvg/resvg-js';
import bwipjs from 'bwip-js';
import sharp from 'sharp';
import { dejavuSansFontPath } from './dejavuSansFontPath.js';
import { packMonoBitmapToGfaHex, decodeGfaHexToPixels, buildGfaZplField } from './zebraGraphicGfa.js';
import { decodeCode128FromMonoPixels } from './decodeMonoBarcode.js';
import {
  CLASSIC_TEMPLATE_ID,
  mmToNativeDots,
  printerDpiReadonly,
  validateLabelTemplate,
} from '../../src/utils/labelTemplateContract.js';
import { explodeGroups } from '../../src/utils/labelDesignerModel.js';
import { code128FitAttempts, qrFitAttempts } from '../../src/utils/labelSymbolFit.js';
import {
  renderStoreroomLabelV2,
} from './storeroomLabelV2Render.js';
import { storeroomLabelDotsPerMm } from '../../src/utils/storeroomLabelV2.js';

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isClassicUnmodified(template, roll) {
  const hasGroup = (template?.elements || []).some((el) => el.type === 'group');
  return template?.id === CLASSIC_TEMPLATE_ID
    && hasGroup
    && Number(template.face?.widthMm) === 80
    && Number(template.face?.heightMm) === 68
    && Number(roll?.widthMm) === 80
    && Number(roll?.heightMm) === 68;
}

async function pngBufferToMono(png) {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(info.width * info.height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = data[i] < 128 ? 1 : 0;
  return { pixels, width: info.width, height: info.height };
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

async function encodeCode128Mono(sku, maxWidth, maxHeight) {
  let lastW = 0;
  for (const attempt of code128FitAttempts(maxWidth, maxHeight)) {
    const raw = await bwipjs.toBuffer({
      bcid: 'code128',
      text: sku,
      scale: attempt.scale,
      height: attempt.height,
      includetext: false,
      paddingwidth: attempt.paddingwidth,
      paddingheight: attempt.paddingheight,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });
    const mono = await pngBufferToMono(raw);
    lastW = mono.width;
    if (mono.width <= maxWidth && mono.height <= maxHeight) {
      const decoded = decodeCode128FromMonoPixels(mono.pixels, mono.width, mono.height);
      if (decoded !== sku) {
        throw new Error(`Encoded Code 128 decoded as "${decoded}" instead of "${sku}".`);
      }
      return { ...mono, scale: attempt.scale, paddingwidth: attempt.paddingwidth };
    }
  }
  throw new Error(`Code 128 with quiet zones is ${lastW} dots wide and does not fit ${maxWidth} dots.`);
}

async function encodeQrMono(url, maxSize) {
  let last = 0;
  for (const attempt of qrFitAttempts()) {
    const raw = await bwipjs.toBuffer({
      bcid: 'qrcode',
      text: url,
      eclevel: attempt.eclevel,
      scale: attempt.scale,
      paddingwidth: attempt.paddingwidth,
      paddingheight: attempt.paddingheight,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });
    const mono = await pngBufferToMono(raw);
    last = mono.width;
    if (mono.width <= maxSize && mono.height <= maxSize) {
      return { ...mono, scale: attempt.scale, eclevel: attempt.eclevel };
    }
  }
  throw new Error(`QR including quiet zone is ${last} dots and does not fit ${maxSize} dots.`);
}

function bindValue(binding, payload, skipQr) {
  switch (binding) {
    case 'company.name': return payload.company_name;
    case 'room.name': return payload.room_name;
    case 'product.price': return payload.price || '';
    case 'product.name': return payload.product_name;
    case 'product.variant': return payload.variation_name;
    case 'product.size': return payload.size_line || payload.variation_name || '';
    case 'product.uom': return payload.uom_display;
    case 'product.packaging': return (payload.packaging_lines || []).join(' · ');
    case 'product.sku': return payload.sku;
    case 'product.photoQr': return skipQr ? '' : payload.photo_qr_url;
    case 'print.timestamp': return payload.printed_stamp;
    case 'customer.name': return payload.customer_name || '';
    case 'customer.phone': return payload.customer_phone || '';
    case 'order.quoteNumber': return payload.quote_number || '';
    case 'sale.receipt': return payload.receipt_number || '';
    case 'sale.set': return payload.set_name || '';
    case 'product.color': return payload.color || '';
    case 'product.catalogNumber': return payload.catalog_number || '';
    case 'product.dimensions': return payload.size_line || '';
    default: return '';
  }
}

function boxDots(box, dpmm) {
  return {
    x: mmToNativeDots(box.xMm, dpmm),
    y: mmToNativeDots(box.yMm, dpmm),
    w: mmToNativeDots(box.widthMm, dpmm),
    h: mmToNativeDots(box.heightMm, dpmm),
  };
}

async function wrapNativeColorPng(png, template, roll, input) {
  const dpi = printerDpiReadonly();
  const dpmm = storeroomLabelDotsPerMm(dpi);
  const width = mmToNativeDots(roll.widthMm, dpmm);
  const height = mmToNativeDots(roll.heightMm, dpmm);
  const gapDots = mmToNativeDots(roll.gapMm ?? template.recommendedGapMm ?? 3, dpmm);
  const pitchDots = height + gapDots;
  const { data } = await sharp(png).greyscale().resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = data[i] < 128 ? 1 : 0;
  const gfa = packMonoBitmapToGfaHex(pixels, width, height);
  const monoPng = await sharp(Buffer.from(pixels.map((b) => (b ? 0 : 255))), {
    raw: { width, height, channels: 1 },
  }).png().toBuffer();
  const sku = String(input.sku || '').trim();
  return {
    geometry: {
      dpi,
      dpmm,
      face: { width, height, gap: gapDots },
      pitchDots,
      widthMm: roll.widthMm,
      heightMm: roll.heightMm,
      gapMm: roll.gapMm,
    },
    png: monoPng,
    png_base64: monoPng.toString('base64'),
    pixels,
    gfa,
    zpl: [
      '^XA',
      '^CI28',
      `^PW${width}`,
      `^LL${pitchDots}`,
      '^LH0,0',
      buildGfaZplField({ ...gfa, x: 0, y: 0 }),
      `^PQ${Math.max(1, Math.floor(Number(input.copies) || 1))},0,1,Y`,
      '^XZ',
    ].join('\n'),
    kind: template.nativeRenderer || template.labelKind,
    decoded_sku: decodeCode128FromMonoPixels(pixels, width, height) || sku,
    template_id: template.id,
    nativeRenderer: template.nativeRenderer,
  };
}

export async function renderResolvedLabel({ template, roll, input }) {
  if (template?.nativeRenderer === 'warehouse_production') {
    const { buildWarehouseProductionLabelPngBuffer } = await import('./warehouseProductionLabelImage.js');
    const { buildWarehouseProductionLabelZpl } = await import('./zebraProductionLabelZpl.js');
    const png = await buildWarehouseProductionLabelPngBuffer({
      name: input.product_name || input.name,
      sku: input.sku,
      printedAt: input.printed_at,
      color: input.color,
      dimLength: input.dim_length,
      dimWidth: input.dim_width,
      dimHeight: input.dim_height,
      catalogNumber: input.catalog_number,
    });
    const wrapped = await wrapNativeColorPng(png, template, roll, input);
    wrapped.zpl = buildWarehouseProductionLabelZpl({
      name: input.product_name || input.name,
      sku: input.sku,
      printedAt: input.printed_at,
      color: input.color,
      dimLength: input.dim_length,
      dimWidth: input.dim_width,
      dimHeight: input.dim_height,
      catalogNumber: input.catalog_number,
      copies: input.copies,
    });
    wrapped.nativeZpl = true;
    return wrapped;
  }
  if (template?.nativeRenderer === 'customer_order') {
    const { buildWarehouseReturnCustomerLabelPngBuffer } = await import('./warehouseReturnCustomerLabelImage.js');
    const { buildWarehouseReturnCustomerLabelZpl } = await import('./zebraReturnCustomerLabelZpl.js');
    const png = await buildWarehouseReturnCustomerLabelPngBuffer({
      name: input.product_name || input.name,
      sku: input.sku,
      quoteNumber: input.quote_number,
      customerName: input.customer_name,
      customerPhone: input.customer_phone,
      printedAt: input.printed_at,
      destinationBanner: input.destination_banner,
    });
    const wrapped = await wrapNativeColorPng(png, template, roll, input);
    wrapped.zpl = buildWarehouseReturnCustomerLabelZpl({
      name: input.product_name || input.name,
      sku: input.sku,
      quoteNumber: input.quote_number,
      customerName: input.customer_name,
      customerPhone: input.customer_phone,
      printedAt: input.printed_at,
      destinationBanner: input.destination_banner,
      copies: input.copies,
    });
    wrapped.nativeZpl = true;
    return wrapped;
  }
  if (template?.nativeRenderer === 'storage_sale') {
    const { buildWarehouseStorageSaleLabelPngBuffer } = await import('./warehouseStorageSaleLabelImage.js');
    const { buildWarehouseStorageSaleLabelZpl } = await import('./zebraWarehouseStorageSaleLabelZpl.js');
    const png = await buildWarehouseStorageSaleLabelPngBuffer({
      name: input.product_name || input.name,
      sku: input.sku,
      customerName: input.customer_name,
      customerPhone: input.customer_phone,
      receiptNumber: input.receipt_number,
      setName: input.set_name,
      saleDate: input.printed_at,
    });
    const wrapped = await wrapNativeColorPng(png, template, roll, input);
    wrapped.zpl = buildWarehouseStorageSaleLabelZpl({
      name: input.product_name || input.name,
      sku: input.sku,
      customerName: input.customer_name,
      customerPhone: input.customer_phone,
      receiptNumber: input.receipt_number,
      setName: input.set_name,
      saleDate: input.printed_at,
      copies: input.copies,
    });
    wrapped.nativeZpl = true;
    return wrapped;
  }
  if (isClassicUnmodified(template, roll)) {
    return renderStoreroomLabelV2({
      ...input,
      copies: input.copies,
    });
  }
  const tmpl = validateLabelTemplate(explodeGroups(template));
  const dpi = printerDpiReadonly();
  const dpmm = storeroomLabelDotsPerMm(dpi);
  const width = mmToNativeDots(roll.widthMm, dpmm);
  const height = mmToNativeDots(roll.heightMm, dpmm);
  const gapDots = mmToNativeDots(roll.gapMm ?? tmpl.recommendedGapMm, dpmm);
  const pitchDots = height + gapDots;
  const { buildStoreroomLabelPayload } = await import('./storeroomLabelV2Render.js');
  const payload = { ...input, ...buildStoreroomLabelPayload({
    ...input, room_name: input.room_name || (tmpl.labelKind === 'storeroom' ? '' : 'Warehouse'),
  }) };
  if (input.size_line) payload.size_line = input.size_line;
  if (input.packaging_lines) payload.packaging_lines = input.packaging_lines;
  if (input.photo_qr_url) payload.photo_qr_url = input.photo_qr_url;
  const skipQr = payload.skip_qr === true;
  const font = 'DejaVu Sans, sans-serif';
  const parts = [];
  const barcodes = [];
  const qrs = [];
  const symbols = [];
  for (const el of tmpl.elements) {
    const b = boxDots(el.box, dpmm);
    const text = el.staticText || bindValue(el.binding, payload, skipQr);
    if (el.type === 'line') {
      parts.push(`<line x1="${b.x}" y1="${b.y}" x2="${b.x + b.w}" y2="${b.y}" stroke="#000" stroke-width="${Math.max(2, b.h)}"/>`);
    } else if (el.type === 'rect' && el.invert) {
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#000"/>`);
      if (text) {
        parts.push(`<text x="${b.x + b.w / 2}" y="${b.y + b.h * 0.7}" text-anchor="middle" font-family="${font}" font-size="${Math.max(10, Math.round(b.h * 0.45))}" font-weight="700" fill="#fff">${escapeXml(String(text).toUpperCase())}</text>`);
      }
    } else if (el.type === 'barcode_code128') {
      barcodes.push({ box: b, sku: payload.sku });
    } else if (el.type === 'qr') {
      if (!skipQr && payload.photo_qr_url) qrs.push({ box: b, url: payload.photo_qr_url });
    } else if (el.type === 'ellipse' || el.type === 'roundrect') {
      const rx = el.type === 'ellipse' ? b.w / 2 : Math.min(b.w, b.h) * 0.12;
      const ry = el.type === 'ellipse' ? b.h / 2 : rx;
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}" ry="${ry}" fill="${el.fill === 'black' ? '#000' : 'none'}" stroke="#000" stroke-width="2"/>`);
    } else if (el.type === 'triangle') {
      parts.push(`<polygon points="${b.x + b.w / 2},${b.y} ${b.x + b.w},${b.y + b.h} ${b.x},${b.y + b.h}" fill="${el.fill === 'black' ? '#000' : 'none'}" stroke="#000" stroke-width="2"/>`);
    } else if (text) {
      const size = Math.max(10, mmToNativeDots(el.fontMm || 3, dpmm));
      const anchor = el.align === 'right' ? 'end' : el.align === 'center' ? 'middle' : 'start';
      const x = el.align === 'right' ? b.x + b.w : el.align === 'center' ? b.x + b.w / 2 : b.x;
      parts.push(`<text x="${x}" y="${b.y + size}" text-anchor="${anchor}" font-family="${font}" font-size="${size}" font-weight="${el.weight || 700}" fill="#000">${escapeXml(text)}</text>`);
    }
  }
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#fff"/>
  ${parts.join('\n')}
</svg>`;
  const fontFile = dejavuSansFontPath();
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: {
      fontFiles: fontFile ? [fontFile] : [],
      loadSystemFonts: true,
      defaultFontFamily: 'DejaVu Sans',
    },
  });
  const canvas = Buffer.from(resvg.render().asPng());
  const { data } = await sharp(canvas).greyscale().resize(width, height, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = data[i] < 128 ? 1 : 0;
  for (const bar of barcodes) {
    const mono = await encodeCode128Mono(bar.sku, bar.box.w, bar.box.h);
    const x = bar.box.x + Math.floor((bar.box.w - mono.width) / 2);
    const y = bar.box.y + Math.floor((bar.box.h - mono.height) / 2);
    stampMono(pixels, width, height, mono.pixels, mono.width, mono.height, x, y);
    symbols.push({
      type: 'code128',
      x, y, width: mono.width, height: mono.height,
      scale: mono.scale,
      paddingwidth: mono.paddingwidth,
    });
  }
  for (const qr of qrs) {
    const size = Math.min(qr.box.w, qr.box.h);
    const mono = await encodeQrMono(qr.url, size);
    const x = qr.box.x + Math.floor((qr.box.w - mono.width) / 2);
    const y = qr.box.y + Math.floor((qr.box.h - mono.height) / 2);
    stampMono(pixels, width, height, mono.pixels, mono.width, mono.height, x, y);
    symbols.push({
      type: 'qr',
      x, y, width: mono.width, height: mono.height,
      scale: mono.scale,
      eclevel: mono.eclevel,
    });
  }
  const gfa = packMonoBitmapToGfaHex(pixels, width, height);
  const decodedGfa = decodeGfaHexToPixels(gfa.hex, width, height);
  for (let i = 0; i < pixels.length; i += 1) {
    if (pixels[i] !== decodedGfa[i]) throw new Error('GFA round-trip mismatch');
  }
  const monoPng = await sharp(Buffer.from(pixels.map((b) => (b ? 0 : 255))), {
    raw: { width, height, channels: 1 },
  }).png().toBuffer();
  const zpl = [
    '^XA',
    '^CI28',
    `^PW${width}`,
    `^LL${pitchDots}`,
    '^LH0,0',
    buildGfaZplField({ ...gfa, x: 0, y: 0 }),
    `^PQ${Math.max(1, Math.floor(Number(input.copies) || 1))},0,1,Y`,
    '^XZ',
  ].join('\n');
  return {
    payload,
    geometry: {
      dpi,
      dpmm,
      face: { width, height, gap: gapDots },
      pitchDots,
      widthMm: roll.widthMm,
      heightMm: roll.heightMm,
      gapMm: roll.gapMm,
    },
    png: monoPng,
    png_base64: monoPng.toString('base64'),
    pixels,
    gfa,
    zpl,
    kind: 'storeroom',
    decoded_sku: decodeCode128FromMonoPixels(pixels, width, height) || payload.sku,
    template_id: tmpl.id,
    symbols,
  };
}

