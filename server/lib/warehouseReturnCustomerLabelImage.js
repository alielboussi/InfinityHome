/**
 * Raster preview — same millimetre layout as zebraReturnCustomerLabelZpl.js (80×68 mm).
 */
import { Resvg } from '@resvg/resvg-js';
import bwipjs from 'bwip-js';
import sharp from 'sharp';
import { dejavuSansFontPath } from './dejavuSansFontPath.js';
import { buildProductPhotoQrUrl } from './productPhotoBySku.js';
import {
  BARCODE_HEIGHT_MM,
  BARCODE_WIDTH_MM,
  COMPANY_NAME,
  LABEL_HEIGHT_MM,
  LABEL_WIDTH_MM,
} from './warehouseProductionLabelLayout.js';
import {
  formatProductionLabelBlockDate,
  formatProductionLabelBlockTime,
} from './warehouseProductionLabelCatTime.js';
import { computeReturnCustomerLabelDots } from './zebraReturnCustomerLabelZpl.js';

const PX_PER_MM = 10;
const W = Math.round(LABEL_WIDTH_MM * PX_PER_MM);
const H = Math.round(LABEL_HEIGHT_MM * PX_PER_MM);
const DPI = 203;

function dotsToPx(dots) {
  return Math.round((Number(dots) * 25.4 / DPI) * PX_PER_MM);
}

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function makeCode128Png(sku) {
  const targetW = Math.round(BARCODE_WIDTH_MM * PX_PER_MM);
  const targetH = Math.round(BARCODE_HEIGHT_MM * PX_PER_MM);
  const raw = await bwipjs.toBuffer({
    bcid: 'code128',
    text: String(sku || '').toUpperCase(),
    scale: 5,
    height: 14,
    includetext: false,
    paddingwidth: 8,
    paddingheight: 0,
  });
  return sharp(raw).resize(targetW, targetH, { fit: 'fill' }).png().toBuffer();
}

async function makeQrPng(text, sizePx) {
  const qr = await bwipjs.toBuffer({
    bcid: 'qrcode',
    text: String(text || '').trim(),
    eclevel: 'M',
    scale: 6,
    paddingwidth: 4,
    paddingheight: 4,
  });
  return sharp(qr)
    .resize(sizePx, sizePx, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toBuffer();
}

export const CUSTOMER_ORDER_LABEL_SAMPLE = {
  name: 'Dining table oak',
  sku: 'DT-1001',
  quoteNumber: 'QT-2041',
  customerName: 'Jane Phiri',
  customerPhone: '0970000000',
  printedAt: '2026-12-31T10:00:00.000Z',
};

export async function buildWarehouseReturnCustomerLabelPngBuffer(opts = {}) {
  const sku = String(opts.sku || '').trim().toUpperCase();
  const name = String(opts.name || opts.product_name || '').trim();
  const quoteNumber = String(opts.quoteNumber || opts.quote_number || '').trim();
  const customerName = String(opts.customerName || opts.customer_name || '').trim();
  const customerPhone = String(opts.customerPhone || opts.customer_phone || '').trim() || '—';
  const printedAt = opts.printedAt ? new Date(opts.printedAt) : new Date('2026-12-31T10:00:00.000Z');
  const photoQrUrl = String(opts.imageQrUrl || '').trim() || buildProductPhotoQrUrl(sku);
  const banner = String(opts.destinationBanner || '').trim();
  const companyLine = banner ? `${COMPANY_NAME} — ${banner}` : COMPANY_NAME;
  const d = computeReturnCustomerLabelDots({ dpi: DPI, qrDataLength: photoQrUrl.length || 110 });
  const barcode = await makeCode128Png(sku);
  const qrSizePx = dotsToPx(d.qrSize);
  const qr = await makeQrPng(photoQrUrl, qrSizePx);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#fff"/>
  <rect x="${dotsToPx(d.margin)}" y="${dotsToPx(d.margin)}" width="${dotsToPx(d.mainWidth)}" height="${H - dotsToPx(d.margin) * 2}" fill="none" stroke="#1e3a5f" stroke-width="3"/>
  <text x="${W / 2}" y="${dotsToPx(d.companyTextTop) + 12}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="11" font-weight="700" fill="#1e3a5f">${escapeXml(companyLine)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.skuRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">SKU:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.skuRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(sku)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.nameBlockTop) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">Product Name:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.nameBlockTop) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(name)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.quoteRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">QT#:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.quoteRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(quoteNumber)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.customerNameRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">Customer Name:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.customerNameRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(customerName)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.customerPhoneRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">Customer #:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.customerPhoneRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(customerPhone)}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.dateRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">Date:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.dateRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(formatProductionLabelBlockDate(printedAt))}</text>
  <text x="${dotsToPx(d.labelX || d.margin)}" y="${dotsToPx(d.timeRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700">Time:</text>
  <text x="${dotsToPx(d.valueX)}" y="${dotsToPx(d.timeRowY) + 11}" font-family="DejaVu Sans, sans-serif" font-size="10">${escapeXml(formatProductionLabelBlockTime(printedAt))}</text>
</svg>`;
  const fontFile = dejavuSansFontPath();
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: W },
    font: {
      fontFiles: fontFile ? [fontFile] : [],
      loadSystemFonts: true,
      defaultFontFamily: 'DejaVu Sans',
    },
  });
  const base = Buffer.from(resvg.render().asPng());
  return sharp(base)
    .composite([
      { input: barcode, left: Math.round((W - Math.round(BARCODE_WIDTH_MM * PX_PER_MM)) / 2), top: dotsToPx(d.barcodeTop) },
      { input: qr, left: dotsToPx(d.imageQrX), top: dotsToPx(d.qrBlockY) },
    ])
    .png()
    .toBuffer();
}

export async function buildWarehouseReturnCustomerLabelPngBase64(opts) {
  return (await buildWarehouseReturnCustomerLabelPngBuffer(opts)).toString('base64');
}
