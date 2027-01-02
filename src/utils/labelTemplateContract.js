/** Infinity Home portable label template contract. Shared by import, preview, activation, export, print. */

export const LABEL_FORMAT = 'infinityhome.label';
export const LABEL_SCHEMA_VERSION = 1;
export const LABEL_SCHEMA_VERSION_MAX = 2;
export const CLASSIC_TEMPLATE_ID = 'storeroom-classic-80x68';
export const CLASSIC_TEMPLATE_NAME = 'Storeroom Classic — 80 × 68 mm';
export const TEST_OFFSET_TEMPLATE_ID = 'storeroom-test-offset-80x68';
export const TEST_OFFSET_TEMPLATE_NAME = 'TEST ONLY — Offset layout (do not activate)';
export const ALLOWED_FONTS = Object.freeze(['DejaVu Sans']);
export const ALLOWED_BINDINGS = Object.freeze([
  'company.name',
  'room.name',
  'product.name',
  'product.variant',
  'product.size',
  'product.uom',
  'product.packaging',
  'product.sku',
  'product.photoQr',
  'print.timestamp',
  'product.color',
  'product.catalogNumber',
  'product.dimensions',
  'product.price',
  'order.quoteNumber',
  'customer.name',
  'customer.phone',
  'sale.receipt',
  'sale.set',
]);
export const ALLOWED_ELEMENT_TYPES = Object.freeze([
  'text',
  'line',
  'rect',
  'barcode_code128',
  'qr',
  'group',
  'branding',
  'ellipse',
  'triangle',
  'roundrect',
]);
export const MAX_IMPORT_BYTES = 120_000;
export const MAX_ELEMENTS = 40;
export const MAX_STRING = 200;
export const MAX_DEPTH = 8;

const FORBIDDEN_KEY = /^(constructor|__proto__|prototype)$/;

export function mmToNativeDots(mm, dpmm) {
  return Math.round(Number(mm) * Number(dpmm));
}

export function packageBasedLabelCopies(qty, unitsPerPackage) {
  const q = Number(qty);
  const per = Number(unitsPerPackage);
  if (!Number.isFinite(q) || q <= 0) return 0;
  if (!Number.isFinite(per) || per <= 0) return 1;
  return Math.ceil(q / per);
}

export function printerIdentity() {
  return String(process.env.ZEBRA_PRINTER_SERIAL || 'default-zebra').trim() || 'default-zebra';
}

export function printerDpiReadonly() {
  const n = Number(process.env.ZEBRA_PRINTER_DPI || 203);
  return Number.isFinite(n) && n > 0 ? n : 203;
}

function fail(path, reason) {
  const err = new Error(`${path}: ${reason}`);
  err.code = 'label-template-invalid';
  err.path = path;
  err.reason = reason;
  throw err;
}

function assertPlainObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'must be an object');
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEY.test(key)) fail(path, `unsafe key "${key}"`);
  }
}

function finiteMm(value, path, { min = 0.1, max = 400 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) fail(path, 'must be a finite millimetre value');
  if (n < min || n > max) fail(path, `must be between ${min} and ${max} mm`);
  return n;
}

function boundedString(value, path, max = MAX_STRING) {
  if (value == null) return '';
  if (typeof value !== 'string') fail(path, 'must be a string');
  if (value.length > max) fail(path, `exceeds ${max} characters`);
  if (/[<>]|javascript:|data:text\/html/i.test(value)) fail(path, 'contains disallowed markup or protocol');
  return value;
}

function walkDepth(node, depth, path) {
  if (depth > MAX_DEPTH) fail(path, 'nesting too deep');
  if (!node || typeof node !== 'object') return;
  const kids = Array.isArray(node) ? node : Object.values(node);
  kids.forEach((child, i) => walkDepth(child, depth + 1, `${path}/${i}`));
}

function validateElement(el, index, seenIds) {
  const path = `elements[${index}]`;
  assertPlainObject(el, path);
  const id = boundedString(el.id, `${path}.id`, 64);
  if (!id) fail(`${path}.id`, 'required');
  if (seenIds.has(id)) fail(`${path}.id`, 'duplicate identifier');
  seenIds.add(id);
  if (!ALLOWED_ELEMENT_TYPES.includes(el.type)) fail(`${path}.type`, `unsupported type "${el.type}"`);
  if (el.binding && !ALLOWED_BINDINGS.includes(el.binding)) {
    fail(`${path}.binding`, `unsupported binding "${el.binding}"`);
  }
  if (el.font && !ALLOWED_FONTS.includes(el.font)) fail(`${path}.font`, 'font is not an approved bundled face');
  if (el.href || el.url || el.src || el.zpl || el.svg || el.html || el.script) {
    fail(path, 'remote assets, SVG, HTML, ZPL and scripts are not allowed');
  }
  const box = el.box || {};
  assertPlainObject(box, `${path}.box`);
  finiteMm(box.xMm, `${path}.box.xMm`, { min: 0, max: 400 });
  finiteMm(box.yMm, `${path}.box.yMm`, { min: 0, max: 400 });
  finiteMm(box.widthMm, `${path}.box.widthMm`);
  finiteMm(box.heightMm, `${path}.box.heightMm`);
  if (el.minFontMm != null) finiteMm(el.minFontMm, `${path}.minFontMm`, { min: 1, max: 20 });
  if (el.maxLines != null) {
    const n = Number(el.maxLines);
    if (!Number.isInteger(n) || n < 1 || n > 8) fail(`${path}.maxLines`, 'must be 1–8');
  }
}

export function validateLabelTemplate(raw, { allowSystem = true } = {}) {
  if (raw == null) fail('$', 'missing template');
  if (typeof raw === 'string') {
    if (raw.length > MAX_IMPORT_BYTES) fail('$', 'file too large');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      fail('$', 'JSON is not parseable');
    }
    return validateLabelTemplate(parsed, { allowSystem });
  }
  assertPlainObject(raw, '$');
  walkDepth(raw, 0, '$');
  const extra = Object.keys(raw).filter((k) => ![
    'format', 'schemaVersion', 'id', 'name', 'labelKind', 'system', 'testOnly',
    'face', 'recommendedGapMm', 'safeInsetMm', 'elements', 'notes', 'nativeRenderer',
  ].includes(k));
  if (extra.length) fail(extra[0], 'unknown field');
  if (raw.format !== LABEL_FORMAT) fail('format', `must be "${LABEL_FORMAT}"`);
  const schemaVersion = Number(raw.schemaVersion);
  if (schemaVersion !== 1 && schemaVersion !== 2) fail('schemaVersion', 'unsupported version');
  const name = boundedString(raw.name, 'name', 80);
  if (!name) fail('name', 'required');
  const allowedKinds = schemaVersion === 1
    ? ['storeroom']
    : ['storeroom', 'warehouse_production', 'customer_order', 'storage_sale', 'price_tag'];
  if (!allowedKinds.includes(raw.labelKind)) fail('labelKind', 'unsupported label family');
  if (raw.system === true && !allowSystem && raw.id !== CLASSIC_TEMPLATE_ID) {
    fail('system', 'cannot import a new system template');
  }
  assertPlainObject(raw.face, 'face');
  const widthMm = finiteMm(raw.face.widthMm, 'face.widthMm', { min: 20, max: 220 });
  const heightMm = finiteMm(raw.face.heightMm, 'face.heightMm', { min: 20, max: 220 });
  const recommendedGapMm = finiteMm(raw.recommendedGapMm, 'recommendedGapMm', { min: 0, max: 20 });
  const safeInsetMm = finiteMm(raw.safeInsetMm, 'safeInsetMm', { min: 0.5, max: 8 });
  if (!Array.isArray(raw.elements) || !raw.elements.length) fail('elements', 'required');
  if (raw.elements.length > MAX_ELEMENTS) fail('elements', `more than ${MAX_ELEMENTS} elements`);
  const seenIds = new Set();
  raw.elements.forEach((el, i) => validateElement(el, i, seenIds));
  return {
    format: LABEL_FORMAT,
    schemaVersion,
    id: boundedString(raw.id, 'id', 80) || undefined,
    name,
    labelKind: raw.labelKind,
    system: raw.system === true,
    testOnly: raw.testOnly === true,
    face: { widthMm, heightMm },
    recommendedGapMm,
    safeInsetMm,
    elements: raw.elements,
    notes: boundedString(raw.notes, 'notes', 500),
    nativeRenderer: boundedString(raw.nativeRenderer, 'nativeRenderer', 64) || undefined,
  };
}

export function templateCompatibleWithRoll(template, roll) {
  const t = validateLabelTemplate(template);
  const w = Number(roll?.widthMm);
  const h = Number(roll?.heightMm);
  if (!Number.isFinite(w) || !Number.isFinite(h)) {
    return { ok: false, reason: 'Roll width and height in millimetres are required.' };
  }
  const dw = Math.abs(w - t.face.widthMm);
  const dh = Math.abs(h - t.face.heightMm);
  if (dw > 0.15 || dh > 0.15) {
    return {
      ok: false,
      reason: `Template face ${t.face.widthMm}×${t.face.heightMm} mm does not match roll ${w}×${h} mm. Use Fit to roll as a draft, then activate.`,
    };
  }
  return { ok: true, template: t };
}

export function fitTemplateToRoll(template, roll) {
  const t = validateLabelTemplate(template);
  const w = Number(roll.widthMm);
  const h = Number(roll.heightMm);
  if (!Number.isFinite(w) || !Number.isFinite(h)) throw new Error('Roll millimetres are required.');
  const sx = w / t.face.widthMm;
  const sy = h / t.face.heightMm;
  const s = Math.min(sx, sy);
  if (s <= 0) throw new Error('Cannot fit to this roll.');
  const scaleBox = (box) => ({
    xMm: Number((box.xMm * s).toFixed(3)),
    yMm: Number((box.yMm * s).toFixed(3)),
    widthMm: Number((box.widthMm * s).toFixed(3)),
    heightMm: Number((box.heightMm * s).toFixed(3)),
  });
  return validateLabelTemplate({
    ...t,
    id: undefined,
    system: false,
    name: `${t.name} (fit ${w}×${h} mm)`,
    face: { widthMm: w, heightMm: h },
    elements: t.elements.map((el) => ({
      ...el,
      box: scaleBox(el.box),
      fontMm: el.fontMm != null ? Number((el.fontMm * s).toFixed(3)) : el.fontMm,
      minFontMm: el.minFontMm != null ? Math.max(1.6, Number((el.minFontMm * s).toFixed(3))) : el.minFontMm,
    })),
  });
}

function el(id, type, box, extra = {}) {
  return { id, type, box, ...extra };
}

export function classicStoreroomTemplate() {
  return validateLabelTemplate({
    format: LABEL_FORMAT,
    schemaVersion: LABEL_SCHEMA_VERSION,
    id: CLASSIC_TEMPLATE_ID,
    name: CLASSIC_TEMPLATE_NAME,
    labelKind: 'storeroom',
    system: true,
    face: { widthMm: 80, heightMm: 68 },
    recommendedGapMm: 3,
    safeInsetMm: 2,
    notes: 'Authoritative Storeroom V2 layout. Geometry matches 640×544 dots at 8 dots/mm. Gap is outside the face.',
    elements: [
      el('company', 'branding', { xMm: 2.125, yMm: 2.5, widthMm: 46.25, heightMm: 6.5 }, {
        binding: 'company.name', font: 'DejaVu Sans', fontMm: 3, weight: 700, align: 'left',
      }),
      el('room-badge', 'rect', { xMm: 52.25, yMm: 2.5, widthMm: 24.375, heightMm: 4.75 }, {
        fill: 'black', binding: 'room.name', font: 'DejaVu Sans', fontMm: 2, weight: 700, align: 'center', invert: true,
      }),
      el('header-rule', 'line', { xMm: 3.375, yMm: 8.75, widthMm: 73.25, heightMm: 0.375 }),
      el('details', 'group', { xMm: 3.25, yMm: 10.5, widthMm: 46.75, heightMm: 27.375 }, {
        binding: 'product.name',
        childrenBindings: ['product.variant', 'product.size', 'product.uom', 'product.packaging'],
        font: 'DejaVu Sans',
        maxLines: 3,
        minFontMm: 2.75,
      }),
      el('qr', 'qr', { xMm: 51.75, yMm: 9.875, widthMm: 25.625, heightMm: 28.25 }, {
        binding: 'product.photoQr',
      }),
      el('mid-rule', 'line', { xMm: 3.375, yMm: 39.5, widthMm: 73.25, heightMm: 0.25 }),
      el('barcode', 'barcode_code128', { xMm: 3.375, yMm: 42.125, widthMm: 73.25, heightMm: 11 }, {
        binding: 'product.sku',
      }),
      el('sku-text', 'text', { xMm: 3.375, yMm: 53.875, widthMm: 73.25, heightMm: 5 }, {
        binding: 'product.sku', font: 'DejaVu Sans', fontMm: 4, weight: 700, align: 'center',
      }),
      el('foot-rule', 'line', { xMm: 3.375, yMm: 60.375, widthMm: 73.25, heightMm: 0.25 }),
      el('printed-label', 'text', { xMm: 3.375, yMm: 61.75, widthMm: 16, heightMm: 3.875 }, {
        font: 'DejaVu Sans', fontMm: 2.5, weight: 700, staticText: 'PRINTED',
      }),
      el('printed-at', 'text', { xMm: 20, yMm: 61.75, widthMm: 56.625, heightMm: 3.875 }, {
        binding: 'print.timestamp', font: 'DejaVu Sans', fontMm: 2.625, weight: 700, align: 'right',
      }),
    ],
  });
}

export const NATIVE_PRODUCTION_TEMPLATE_ID = 'builtin-warehouse-production-80x68';
export const NATIVE_CUSTOMER_TEMPLATE_ID = 'builtin-customer-order-80x68';
export const NATIVE_STORAGE_TEMPLATE_ID = 'builtin-sales-storage-80x68';

function nativeShell({ id, name, labelKind, nativeRenderer, notes }) {
  return validateLabelTemplate({
    format: LABEL_FORMAT,
    schemaVersion: 2,
    id,
    name,
    labelKind,
    system: true,
    nativeRenderer,
    face: { widthMm: 80, heightMm: 68 },
    recommendedGapMm: 3,
    safeInsetMm: 2,
    notes,
    elements: [
      el('native-face', 'rect', { xMm: 2, yMm: 2, widthMm: 76, heightMm: 64 }),
    ],
  });
}

export function nativeWarehouseProductionTemplate() {
  return nativeShell({
    id: NATIVE_PRODUCTION_TEMPLATE_ID,
    name: 'Warehouse production — 80 × 68 mm (original)',
    labelKind: 'warehouse_production',
    nativeRenderer: 'warehouse_production',
    notes: 'Protected original zebraProductionLabelZpl / warehouseProductionLabelImage layout. Not Storeroom Classic.',
  });
}

export function nativeCustomerOrderTemplate() {
  return nativeShell({
    id: NATIVE_CUSTOMER_TEMPLATE_ID,
    name: 'Customer order / returns — 80 × 68 mm (original)',
    labelKind: 'customer_order',
    nativeRenderer: 'customer_order',
    notes: 'Protected original zebraReturnCustomerLabelZpl layout (SKU, name, QT#, customer, phone, date, time).',
  });
}

export function nativeSalesStorageTemplate() {
  return nativeShell({
    id: NATIVE_STORAGE_TEMPLATE_ID,
    name: 'Sales storage — 80 × 68 mm (original)',
    labelKind: 'storage_sale',
    nativeRenderer: 'storage_sale',
    notes: 'Protected original zebraWarehouseStorageSaleLabelZpl layout (SKU, name, customer, phone, sale date, receipt, set).',
  });
}

export const PRICE_TEMPLATE_ID = 'retail-price-tag-50x30';

export function portablePriceTagTemplate() {
  return validateLabelTemplate({
    format: LABEL_FORMAT,
    schemaVersion: 2,
    id: PRICE_TEMPLATE_ID,
    name: 'Retail price tag — 50 × 30 mm',
    labelKind: 'price_tag',
    system: true,
    face: { widthMm: 50, heightMm: 30 },
    recommendedGapMm: 3,
    safeInsetMm: 1.5,
    notes: 'Portable price-tag layout for assignment routing. Thermal A4/PDF remains available until a destination is assigned.',
    elements: [
      el('name', 'text', { xMm: 2, yMm: 2, widthMm: 46, heightMm: 8 }, {
        binding: 'product.name', font: 'DejaVu Sans', fontMm: 3.6, weight: 700,
      }),
      el('sku', 'barcode_code128', { xMm: 2, yMm: 11, widthMm: 32, heightMm: 10 }, {
        binding: 'product.sku',
      }),
      el('price', 'text', { xMm: 35, yMm: 12, widthMm: 13, heightMm: 8 }, {
        binding: 'product.price', font: 'DejaVu Sans', fontMm: 4, weight: 700, align: 'right',
      }),
      el('sku-text', 'text', { xMm: 2, yMm: 22, widthMm: 46, heightMm: 6 }, {
        binding: 'product.sku', font: 'DejaVu Sans', fontMm: 2.8, weight: 700,
      }),
    ],
  });
}

export function testOffsetTemplate() {
  const classic = classicStoreroomTemplate();
  return validateLabelTemplate({
    ...classic,
    id: TEST_OFFSET_TEMPLATE_ID,
    name: TEST_OFFSET_TEMPLATE_NAME,
    system: false,
    testOnly: true,
    notes: 'TEST ONLY. Moves the Code 128 to the header and the company name to the footer so renderer movement is obvious. Never the live default.',
    elements: classic.elements.map((item) => {
      if (item.id === 'barcode') {
        return { ...item, box: { xMm: 3.375, yMm: 3.0, widthMm: 73.25, heightMm: 10 } };
      }
      if (item.id === 'company') {
        return { ...item, box: { xMm: 2.125, yMm: 58.5, widthMm: 75, heightMm: 6.5 } };
      }
      if (item.id === 'sku-text') {
        return { ...item, box: { ...item.box, yMm: 14 } };
      }
      return item;
    }),
  });
}

export function exportTemplateJson(template) {
  const t = validateLabelTemplate(template);
  const out = {
    format: t.format,
    schemaVersion: t.schemaVersion,
    id: t.id,
    name: t.name,
    labelKind: t.labelKind,
    system: t.system || undefined,
    testOnly: t.testOnly || undefined,
    face: t.face,
    recommendedGapMm: t.recommendedGapMm,
    safeInsetMm: t.safeInsetMm,
    elements: t.elements,
    notes: t.notes || undefined,
  };
  Object.keys(out).forEach((k) => { if (out[k] === undefined) delete out[k]; });
  return `${JSON.stringify(out, null, 2)}\n`;
}

export function validateRollProfile(raw) {
  assertPlainObject(raw, 'roll');
  const name = boundedString(raw.name, 'roll.name', 80);
  if (!name) fail('roll.name', 'required');
  return {
    name,
    widthMm: finiteMm(raw.widthMm, 'roll.widthMm', { min: 20, max: 220 }),
    heightMm: finiteMm(raw.heightMm, 'roll.heightMm', { min: 20, max: 220 }),
    gapMm: finiteMm(raw.gapMm ?? 0, 'roll.gapMm', { min: 0, max: 20 }),
  };
}
