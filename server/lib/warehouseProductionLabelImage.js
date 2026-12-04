/**
 * Raster preview — same layout as zebraProductionLabelZpl.js.
 */
import { Resvg } from '@resvg/resvg-js';
import bwipjs from 'bwip-js';
import path from 'path';
import sharp from 'sharp';
import { buildProductPhotoQrUrl } from './productPhotoBySku.js';
import {
  assertProductionLabelFits,
  BARCODE_HEIGHT_MM,
  BARCODE_WIDTH_MM,
  COMPANY_NAME,
  COMPANY_TEXT_HEIGHT_MM,
  computeProductionLabelLayout,
  FIELD_LABELS,
  FONT_PT,
  LABEL_COL_MM,
  LABEL_HEIGHT_MM,
  LABEL_MARGIN_MM,
  LABEL_WIDTH_MM,
  NAME_LINE_HEIGHT_MM,
  ROW_TEXT_MM,
  rowTextBaselineMm,
} from './warehouseProductionLabelLayout.js';
import { formatBlockDate, formatBlockTime } from './zebraProductionLabelZpl.js';
import {
  normalizeProductionLabelColor,
  productionLabelIncludesColorRow,
} from './warehouseProductionLabelColor.js';
import {
  productionLabelIncludesBoxRow,
  resolveProductionLabelBoxLine,
  resolveProductionLabelBoxRowLabel,
} from './warehouseProductionLabelBox.js';
import {
  formatProductionLabelDimensionsLine,
  productionLabelIncludesDimensionsRow,
} from './warehouseProductionLabelDimensions.js';
import { wrapProductionLabelNameLines } from './warehouseProductionLabelName.js';
import { productionLabelIncludesCatalogRow } from '../../src/utils/farmBoardCatalogNumber.js';

const PX_PER_MM = 10;
const W = Math.round(LABEL_WIDTH_MM * PX_PER_MM);
const H = Math.round(LABEL_HEIGHT_MM * PX_PER_MM);
const BORDER = '#1e3a5f';

const COMPANY_FONT_PX = 11;
const ROW_FONT_PX = FONT_PT;
export function buildProductionLabelMeta({
  name, sku, printedAt, color, boxLine, boxUnitsPerCarton, boxRowKind, boxRowLabel, dimensionsLine, dimLength, dimWidth, dimHeight,
  photoFloor, catalogNumber, catalog_number,
} = {}) {
  const at = printedAt ? new Date(printedAt) : new Date();
  if (Number.isNaN(at.getTime())) {
    throw new Error('Invalid printedAt');
  }
  const cleanSku = String(sku || '').trim().toUpperCase();
  const cleanName = String(name || '').trim();
  const cleanColor = normalizeProductionLabelColor(color);
  const cleanBoxLine = resolveProductionLabelBoxLine({ boxLine, boxUnitsPerCarton });
  const cleanDimensions = formatProductionLabelDimensionsLine({
    dimLength,
    dimWidth,
    dimHeight,
    dimensionsLine,
  });
  return {
    sku: cleanSku,
    name: cleanName,
    color: cleanColor,
    box_line: cleanBoxLine,
    box_row_label: resolveProductionLabelBoxRowLabel({ boxRowKind, boxRowLabel }),
    dimensions_line: cleanDimensions,
    catalog_number: String(catalogNumber || catalog_number || '').trim().toUpperCase(),
    image_qr_url: buildProductPhotoQrUrl(cleanSku, { photoFloor }),
    printed_at: at.toISOString(),
    print_date: formatBlockDate(at),
    print_time: formatBlockTime(at),
  };
}

function mmToPx(mm) {
  return Math.round(mm * PX_PER_MM);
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
  return sharp(raw)
    .resize(targetW, targetH, { fit: 'fill' })
    .png()
    .toBuffer();
}

async function makeQrPng(text, sizePx) {
  const qr = await bwipjs.toBuffer({
    bcid: 'qrcode',
    text: String(text || '').trim(),
    eclevel: 'M',
    scale: 6,
    paddingwidth: 2,
    paddingheight: 2,
  });
  return sharp(qr)
    .resize(sizePx, sizePx, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toBuffer();
}

function dejavuSansFontPath() {
  return path.join(process.cwd(), 'node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
}

function rasterizeLabelSvg(textSvg) {
  const resvg = new Resvg(textSvg, {
    fitTo: { mode: 'width', value: W },
    font: {
      fontFiles: [dejavuSansFontPath()],
      loadSystemFonts: false,
      defaultFontFamily: 'DejaVu Sans',
    },
  });
  return Buffer.from(resvg.render().asPng());
}

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rowSvg({
  labelXpx,
  valueXpx,
  rowYpx,
  label,
  value,
}) {
  return `
  <text x="${labelXpx}" y="${rowYpx}" text-anchor="start" font-family="DejaVu Sans, sans-serif" font-size="${ROW_FONT_PX}" font-weight="700" fill="#111">${escapeXml(label)}</text>
  <text x="${valueXpx}" y="${rowYpx}" text-anchor="start" font-family="DejaVu Sans, sans-serif" font-size="${ROW_FONT_PX}" font-weight="600" fill="#000">${escapeXml(value)}</text>
  `;
}

function catalogBadgeSvg({ leftPx, topPx, sizePx, value }) {
  const cx = leftPx + sizePx / 2;
  const cy = topPx + sizePx / 2;
  const r = sizePx / 2 - 1;
  const innerR = r * 0.62;
  const fontSize = String(value || '').length <= 2
    ? sizePx * 0.42
    : String(value || '').length <= 4
      ? sizePx * 0.3
      : sizePx * 0.22;
  return `
  <polygon points="${cx - r * 0.55},${cy + r * 0.35} ${cx - r * 0.92},${cy + r * 0.95} ${cx - r * 0.22},${cy + r * 0.52}" fill="#c9a227"/>
  <polygon points="${cx + r * 0.55},${cy + r * 0.35} ${cx + r * 0.92},${cy + r * 0.95} ${cx + r * 0.22},${cy + r * 0.52}" fill="#c9a227"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="#e8c547" stroke="#8a6d12" stroke-width="2"/>
  <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#fff8e1" stroke="#d4af37" stroke-width="2"/>
  <text x="${cx}" y="${cy + fontSize * 0.35}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="${fontSize}" font-weight="700" fill="#7a5a00">${escapeXml(value)}</text>
  `;
}

export async function buildWarehouseProductionLabelPngBuffer({
  name, sku, printedAt, color, boxLine, boxUnitsPerCarton, boxRowKind, boxRowLabel, dimensionsLine, dimLength, dimWidth, dimHeight,
  photoFloor, catalogNumber, catalog_number,
} = {}) {
  const meta = buildProductionLabelMeta({
    name, sku, printedAt, color, boxLine, boxUnitsPerCarton, boxRowKind, boxRowLabel, dimensionsLine, dimLength, dimWidth, dimHeight,
    photoFloor, catalogNumber, catalog_number,
  });
  const layout = computeProductionLabelLayout({
    heightMm: LABEL_HEIGHT_MM,
    marginMm: LABEL_MARGIN_MM,
    includeCatalogBadge: productionLabelIncludesCatalogRow(meta.catalog_number),
    includeColorRow: productionLabelIncludesColorRow(meta.color),
    includeBoxRow: productionLabelIncludesBoxRow(meta.box_line),
    includeDimensionsRow: productionLabelIncludesDimensionsRow(meta.dimensions_line),
    imageQrDataLength: buildProductPhotoQrUrl(meta.sku).length,
  });
  const nameLines = wrapProductionLabelNameLines(meta.name, layout.nameValueMaxLines, 26);
  assertProductionLabelFits(layout);

  const marginPx = mmToPx(layout.marginMm);
  const mainWidthPx = mmToPx(layout.mainWidthMm);
  const centerXPx = mmToPx(layout.centerXMm);
  const labelXpx = mmToPx(LABEL_COL_MM);
  const valueXpx = mmToPx(layout.nameValueLeftMm);

  const textBaseline = (rowMm, rowHeightMm) => mmToPx(rowTextBaselineMm(rowMm, rowHeightMm));

  const companyY = textBaseline(layout.companyTextTopMm, COMPANY_TEXT_HEIGHT_MM);
  const barcodeTop = mmToPx(layout.barcodeTopMm);
  const barcodeLeft = mmToPx(layout.barcodeLeftMm);

  const barcodeResized = await makeCode128Png(meta.sku);
  const qrFootprintPx = mmToPx(layout.qrFootprintMm);
  const imageQrPng = await makeQrPng(meta.image_qr_url, qrFootprintPx);
  const imageQrLeft = mmToPx(layout.imageQrLeftMm);
  const qrTop = mmToPx(layout.qrBlockYMm);

  const textSvg = `
<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#ffffff"/>
  <rect x="${marginPx}" y="${marginPx}" width="${mainWidthPx}" height="${H - marginPx * 2}" fill="none" stroke="${BORDER}" stroke-width="3"/>
  <text x="${centerXPx}" y="${companyY}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="${COMPANY_FONT_PX}" font-weight="700" fill="#1e3a5f">${escapeXml(COMPANY_NAME)}</text>
  ${rowSvg({ labelXpx, valueXpx, rowYpx: textBaseline(layout.skuRowMm, ROW_TEXT_MM), label: FIELD_LABELS.sku, value: meta.sku })}
  <text x="${labelXpx}" y="${textBaseline(layout.nameBlockTopMm, NAME_LINE_HEIGHT_MM)}" text-anchor="start" font-family="DejaVu Sans, sans-serif" font-size="${ROW_FONT_PX}" font-weight="700" fill="#111">${escapeXml(FIELD_LABELS.name)}</text>
  ${nameLines.map((line, idx) => {
    const lineY = textBaseline(
      layout.nameBlockTopMm + idx * NAME_LINE_HEIGHT_MM,
      NAME_LINE_HEIGHT_MM,
    );
    return `<text x="${valueXpx}" y="${lineY}" text-anchor="start" font-family="DejaVu Sans, sans-serif" font-size="${ROW_FONT_PX}" font-weight="600" fill="#000">${escapeXml(line)}</text>`;
  }).join('')}
  ${meta.catalog_number && layout.includeCatalogBadge
    ? catalogBadgeSvg({
      leftPx: mmToPx(layout.catalogBadgeLeftMm),
      topPx: mmToPx(layout.catalogBadgeTopMm),
      sizePx: mmToPx(layout.catalogBadgeSizeMm),
      value: meta.catalog_number,
    })
    : ''}
  ${meta.color && layout.colorRowMm != null
    ? rowSvg({
      labelXpx,
      valueXpx,
      rowYpx: textBaseline(layout.colorRowMm, ROW_TEXT_MM),
      label: FIELD_LABELS.color,
      value: meta.color,
    })
    : ''}
  ${meta.box_line && layout.boxRowMm != null
    ? rowSvg({
      labelXpx,
      valueXpx,
      rowYpx: textBaseline(layout.boxRowMm, ROW_TEXT_MM),
      label: meta.box_row_label || FIELD_LABELS.pack,
      value: meta.box_line,
    })
    : ''}
  ${meta.dimensions_line && layout.dimensionsRowMm != null
    ? rowSvg({
      labelXpx,
      valueXpx,
      rowYpx: textBaseline(layout.dimensionsRowMm, ROW_TEXT_MM),
      label: FIELD_LABELS.dims,
      value: meta.dimensions_line,
    })
    : ''}
  ${rowSvg({ labelXpx, valueXpx, rowYpx: textBaseline(layout.dateRowMm, ROW_TEXT_MM), label: FIELD_LABELS.date, value: meta.print_date })}
  ${rowSvg({ labelXpx, valueXpx, rowYpx: textBaseline(layout.timeRowMm, ROW_TEXT_MM), label: FIELD_LABELS.time, value: meta.print_time })}
</svg>`;

  const base = rasterizeLabelSvg(textSvg);

  return sharp(base)
    .composite([
      { input: barcodeResized, left: barcodeLeft, top: barcodeTop },
      { input: imageQrPng, left: imageQrLeft, top: qrTop },
    ])
    .png()
    .toBuffer();
}

export async function buildWarehouseProductionLabelPngBase64(opts) {
  const buf = await buildWarehouseProductionLabelPngBuffer(opts);
  return buf.toString('base64');
}
