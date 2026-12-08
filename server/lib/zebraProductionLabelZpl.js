/** Zebra ZPL — warehouse production labels (80×68 mm). */

import { buildProductPhotoQrUrl } from './productPhotoBySku.js';
import {
  COMPANY_NAME,
  computeProductionLabelLayout,
  FIELD_LABELS,
  LABEL_GAP_MM,
  LABEL_HEIGHT_MM,
  LABEL_MARGIN_MM,
  LABEL_WIDTH_MM,
  labelPitchMm,
  mmToDots,
  zebraCode128ModuleDots,
  zebraQrMagnification,
} from './warehouseProductionLabelLayout.js';
import {
  formatProductionLabelBlockDate,
  formatProductionLabelBlockTime,
} from './warehouseProductionLabelCatTime.js';
import { normalizeProductionLabelColor, productionLabelIncludesColorRow } from './warehouseProductionLabelColor.js';
import {
  productionLabelIncludesBoxRow,
  resolveProductionLabelBoxLine,
  resolveProductionLabelBoxRowLabel,
} from './warehouseProductionLabelBox.js';
import {
  formatProductionLabelDimensionsLine,
  productionLabelIncludesDimensionsRow,
} from './warehouseProductionLabelDimensions.js';
import { productionLabelIncludesCatalogRow } from '../../src/utils/farmBoardCatalogNumber.js';

function zplEscape(value) {
  return String(value || '')
    .trim()
    .replace(/\\/g, ' ')
    .replace(/\^/g, ' ')
    .replace(/~/g, ' ');
}

function qrEscape(data) {
  return String(data || '')
    .replace(/\\/g, '\\\\')
    .replace(/,/g, '\\,')
    .replace(/\^/g, '\\^');
}

export function buildWarehouseProductionLabelZpl(opts = {}) {
  const widthMm = Number(process.env.ZEBRA_LABEL_WIDTH_MM || LABEL_WIDTH_MM);
  const heightMm = Number(process.env.ZEBRA_LABEL_HEIGHT_MM || LABEL_HEIGHT_MM);
  const gapMm = Number(process.env.ZEBRA_LABEL_GAP_MM || LABEL_GAP_MM);
  const marginMm = Number(process.env.ZEBRA_LABEL_SIDE_MARGIN_MM || LABEL_MARGIN_MM);
  const dpi = Number(process.env.ZEBRA_PRINTER_DPI || 203);
  const pitchMm = labelPitchMm(heightMm, gapMm);
  const copies = Math.max(1, Math.floor(Number(opts.copies) || 1));

  const printedAt = opts.printedAt ? new Date(opts.printedAt) : new Date();
  if (Number.isNaN(printedAt.getTime())) {
    throw new Error('Invalid printedAt');
  }

  const skuText = zplEscape(opts.sku).toUpperCase();
  const nameRaw = String(opts.name || '').trim();
  const nameText = zplEscape(nameRaw);
  const dateText = zplEscape(formatProductionLabelBlockDate(printedAt));
  const timeText = zplEscape(formatProductionLabelBlockTime(printedAt));
  const colorRaw = normalizeProductionLabelColor(opts.color);
  const colorText = zplEscape(colorRaw);
  const boxRaw = resolveProductionLabelBoxLine({
    boxLine: opts.boxLine,
    boxUnitsPerCarton: opts.boxUnitsPerCarton ?? opts.box_units_per_carton,
  });
  const boxText = zplEscape(boxRaw);
  const boxRowLabel = resolveProductionLabelBoxRowLabel({
    boxRowKind: opts.boxRowKind ?? opts.box_row_kind,
    boxRowLabel: opts.boxRowLabel ?? opts.box_row_label,
  });
  const dimensionsRaw = formatProductionLabelDimensionsLine({
    dimensionsLine: opts.dimensionsLine,
    dimLength: opts.dimLength ?? opts.dim_length,
    dimWidth: opts.dimWidth ?? opts.dim_width,
    dimHeight: opts.dimHeight ?? opts.dim_height,
  });
  const dimensionsText = zplEscape(dimensionsRaw);
  const catalogRaw = String(opts.catalogNumber || opts.catalog_number || '').trim().toUpperCase();
  const catalogText = zplEscape(catalogRaw);
  const photoQrUrl = String(opts.imageQrUrl || '').trim()
    || buildProductPhotoQrUrl(String(opts.sku || '').trim(), {
      photoFloor: opts.photoFloor ?? opts.photo_floor,
    });
  const imageQr = qrEscape(photoQrUrl || buildProductPhotoQrUrl(String(opts.sku || '').trim(), {
    photoFloor: opts.photoFloor ?? opts.photo_floor,
  }));
  const bannerRaw = String(opts.destinationBanner || opts.destination_banner || '').trim();
  const reserveRaw = String(opts.reserveLine || opts.reserve_line || '').trim();
  const companyLine = bannerRaw
    ? zplEscape(`${COMPANY_NAME} — ${bannerRaw}`)
    : (reserveRaw ? zplEscape(`${COMPANY_NAME} — ${reserveRaw}`) : zplEscape(COMPANY_NAME));

  const widthDots = mmToDots(widthMm, dpi);
  const layout = computeProductionLabelLayout({
    heightMm,
    marginMm,
    dpi,
    includeCatalogBadge: productionLabelIncludesCatalogRow(catalogRaw),
    includeColorRow: productionLabelIncludesColorRow(colorRaw),
    includeBoxRow: productionLabelIncludesBoxRow(boxRaw),
    includeDimensionsRow: productionLabelIncludesDimensionsRow(dimensionsRaw),
    imageQrDataLength: imageQr.length,
  });
  const nameMaxLines = layout.nameValueMaxLines;
  const d = layout.dots;
  const mainX = d.margin;
  const mainW = d.mainWidth;
  const hf = d.headerFont;
  const vf = d.valueFont;
  const cf = d.companyFont;

  const labelField = (y, text) => (
    `^FO${d.labelX},${y}^A0N,${hf},${hf}^FD${text}^FS`
  );
  const valueField = (y, text, maxLines = 1) => (
    `^FO${d.nameValueX},${y}^A0N,${vf},${vf}^FB${d.nameValueWidth},${maxLines},0,L,0^FD${text}^FS`
  );
  const catalogBadgeLines = () => {
    if (!catalogText || d.catalogBadgeX == null) return [];
    const s = d.catalogBadgeSize;
    const x = d.catalogBadgeX;
    const y = d.catalogBadgeY;
    const thick = Math.max(3, Math.floor(s * 0.08));
    const numFont = catalogText.length <= 2
      ? Math.floor(s * 0.52)
      : catalogText.length <= 4
        ? Math.floor(s * 0.38)
        : Math.floor(s * 0.28);
    const numY = y + Math.max(0, Math.floor((s - numFont) / 2));
    const round = Math.floor(s / 2);
    return [
      `^FO${x},${y}^GB${s},${s},${thick},B,${round}^FS`,
      `^FO${x},${numY}^A0N,${numFont},${numFont}^FB${s},1,0,C,0^FD${catalogText}^FS`,
    ];
  };

  const barcodeH = d.barcodeHeight;
  const barcodeModule = zebraCode128ModuleDots(skuText, d.barcodeWidth);
  const imageMag = zebraQrMagnification(d.qrSize, imageQr.length);

  const lines = [
    '^XA',
    '^CI28',
    `^PW${widthDots}`,
    `^LL${mmToDots(pitchMm, dpi)}`,
    '^LH0,0',
    `^FO${mainX},${d.margin}^GB${d.boxW},${d.boxH},2^FS`,
    `^FO${mainX},${d.companyTextTop}^A0N,${cf},${cf}^FB${mainW},1,0,C,0^FD${companyLine}^FS`,
    `^FO${d.barcodeLeft},${d.barcodeTop}^BY${barcodeModule},3,${barcodeH}^BCN,${barcodeH},N,N,N^FD${skuText}^FS`,
    labelField(d.skuRowY, FIELD_LABELS.sku),
    valueField(d.skuRowY, skuText),
    labelField(d.nameBlockTop, FIELD_LABELS.name),
    `^FO${d.nameValueX},${d.nameBlockTop}^A0N,${vf},${vf}^FB${d.nameValueWidth},${nameMaxLines},0,L,0^FD${nameText}^FS`,
    `^FO${d.imageQrX},${d.qrBlockY}^BQN,2,${imageMag}^FDMA,${imageQr}^FS`,
    ...catalogBadgeLines(),
    ...(colorRaw && d.colorRowY != null
      ? [
        labelField(d.colorRowY, FIELD_LABELS.color),
        valueField(d.colorRowY, colorText),
      ]
      : []),
    ...(boxRaw && d.boxRowY != null
      ? [
        labelField(d.boxRowY, boxRowLabel),
        valueField(d.boxRowY, boxText),
      ]
      : []),
    ...(dimensionsRaw && d.dimensionsRowY != null
      ? [
        labelField(d.dimensionsRowY, FIELD_LABELS.dims),
        valueField(d.dimensionsRowY, dimensionsText),
      ]
      : []),
    labelField(d.dateRowY, FIELD_LABELS.date),
    valueField(d.dateRowY, dateText),
    labelField(d.timeRowY, FIELD_LABELS.time),
    valueField(d.timeRowY, timeText),
    `^PQ${copies}`,
    '^XZ',
  ];

  return `${lines.join('\n')}\n`;
}

export {
  COMPANY_NAME,
  formatProductionLabelBlockDate as formatBlockDate,
  formatProductionLabelBlockTime as formatBlockTime,
};
