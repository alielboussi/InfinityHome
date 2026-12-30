/** Normalize warehouse / packet SKU for comparison (trim + strip Code128 / GS1 control chars). */
export function sanitizeWarehouseScannerInput(value) {
  let s = String(value ?? '');
  // eslint-disable-next-line no-control-regex -- strip GS1 FNC1 / Code128 prefix control bytes from scans
  s = s.replace(/[\x00-\x1F\x7F-\x9F]/g, '');
  s = s.replace(/^\][A-Z]\d/i, '');
  return s.trim();
}

export function normalizeWarehouseSku(value) {
  return sanitizeWarehouseScannerInput(value);
}

export function normalizeWarehouseSkuKey(value) {
  return normalizeWarehouseSku(value).toLowerCase();
}

/**
 * Warehouse label / scan types (Istikbal-style; keep web + mobile in sync).
 *
 * 1. **Finished product (family SKU)** — assembled unit you sell/stock as one product.
 *    Printed code e.g. `22VSK2600LCBO` (no packet #). Scans may add a 14-digit factory lot
 *    before the family code. Use `normalizeWarehouseProductSku` on product SKU fields.
 *
 * 2. **Packet carton (BOM line)** — one box that builds part of a product; SKU includes packet
 *    index e.g. `12VSK2600P03LCBO` (PK-3 / P03). Carton barcodes often look like
 *    `X112VSK2600P03LCBO-252307009503` (X + wedge digit, echoed digit, carton SKU, `-` + lot).
 *    Use `normalizeWarehousePacketScan` on packet fields and when adding packets to a BOM.
 *
 * 3. **Lookup (unknown scan)** — global search / scan screen: `normalizeWarehouseCatalogSearchQuery`
 *    or wedge mode `auto` (X-prefixed → packet rules; long numeric prefix → product lot strip).
 *
 * Packet SKUs and family SKUs are different rows in the catalog; the same product line can use
 * a `22…` family code on the unit label and `12…P03…` on carton labels.
 */

function canonicalWarehouseSku(code) {
  return normalizeWarehouseSku(code).toUpperCase();
}

/** Factory lot suffix on label barcodes, e.g. …-242813004516 */
function stripFactoryLotSuffix(code) {
  const raw = normalizeWarehouseSku(code);
  if (!raw) return '';
  const dash = raw.indexOf('-');
  if (dash < 0) return raw;
  const suffix = raw.slice(dash + 1);
  if (/^\d{6,}$/.test(suffix)) return raw.slice(0, dash);
  return raw;
}

/**
 * Finished-product label scan: 14-digit factory lot + family SKU body (e.g. …AYS2300…).
 * Only strip long label-shaped scans — not manual SKUs (including 15+ digit codes).
 */
const PRODUCT_LABEL_LOT_SCAN = /^\d{14}[A-Z][A-Z0-9]{5,}$/i;

function stripProductLotPrefix(code) {
  const raw = normalizeWarehouseSku(code);
  if (!raw) return '';
  if (raw.length >= 20 && PRODUCT_LABEL_LOT_SCAN.test(raw)) {
    return raw.slice(14);
  }
  return raw;
}

/**
 * Packet carton: X + optional duplicated leading digit + SKU body.
 * e.g. X112VEM… → 12VEM…, X213TAI… → 13TAI…
 * Packing-list SKUs like 23A9… stay as X23A9… → 23A9… (two digits + letter).
 * XX + digit → strip both X and the following single digit.
 */
function stripIstikbalXDigitScanPrefix(code) {
  const raw = normalizeWarehouseSku(code);
  if (!raw || raw.length < 3 || !/^X\d/i.test(raw)) return raw;
  const wedgeDigit = raw[1];
  let body = raw.slice(1);
  if (body.length && body[0] === wedgeDigit) {
    const withoutLeadingWedge = body.slice(1);
    if (/^\d{2}[A-Z]/i.test(withoutLeadingWedge)) {
      body = withoutLeadingWedge;
    } else if (body[1] === wedgeDigit) {
      body = body.slice(1);
    }
  }
  return body;
}

/** BOM packet carton (`…P01…`). Not TU… labels (Type 2 finished multi-unit boxes). */
export function isWarehousePacketCartonSku(sku) {
  const s = canonicalWarehouseSku(String(sku || '').trim());
  if (!s) return false;
  return /P\d{2}/i.test(s);
}

/** Type 2 label: small bottom Code 128, human-readable `TU20…` (e.g. 2 chairs in one sellable box). */
export function isTuFinishedMultiUnitLabelSku(sku) {
  const s = canonicalWarehouseSku(String(sku || '').trim());
  if (!s) return false;
  return /^TU\d{2}[A-Z0-9]{8,}$/i.test(s);
}

/** Extra keys so TU20… packet matches 20… scan body and vice versa. */
export function compactWarehouseSkuAlphanumeric(value) {
  return normalizeWarehouseSku(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function expandWarehouseSkuMatchKeys(sku) {
  const keys = new Set();
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return keys;
  keys.add(key);
  const compact = compactWarehouseSkuAlphanumeric(sku);
  if (compact) keys.add(compact);
  if (key.startsWith('tu') && key.length > 2) {
    keys.add(key.slice(2));
  } else if (/^\d{2}[a-z0-9]/.test(key)) {
    keys.add(`tu${key}`);
  }
  return keys;
}

/** Code 128 / typed SKU match: ignore spaces and allow the stored family SKU inside the scan. */
export function warehouseSkuScanMatchesStored(scan, stored) {
  const a = compactWarehouseSkuAlphanumeric(scan);
  const b = compactWarehouseSkuAlphanumeric(stored);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 10 && b.includes(a)) return true;
  if (b.length >= 10 && a.includes(b)) return true;
  const scanKeys = expandWarehouseSkuMatchKeys(scan);
  const storedKeys = expandWarehouseSkuMatchKeys(stored);
  for (const k of scanKeys) {
    if (k && storedKeys.has(k)) return true;
  }
  return false;
}

/**
 * Normalize a raw scanner string for **warehouse products** (family SKU).
 * Strips 14-digit lot prefix; does not apply packet X-prefix rules.
 */
export function normalizeWarehouseProductSku(raw) {
  let code = stripFactoryLotSuffix(normalizeWarehouseSku(raw));
  if (!code) return '';
  code = stripProductLotPrefix(code);

  const yyFamily = code.match(/^YY\d+(\d{2}[A-Z0-9]+)$/i);
  if (yyFamily) {
    return canonicalWarehouseSku(yyFamily[1]);
  }

  return canonicalWarehouseSku(code);
}

/**
 * Normalize a raw scanner string for **warehouse packets** (carton SKU).
 * Uses X / XX carton rules only — never strips a 14-digit product lot prefix.
 */
/**
 * Catalog search bar: strip lot / X-prefix like the portal, for display + matching.
 */
export function normalizeWarehouseCatalogSearchQuery(raw) {
  const trimmed = normalizeWarehouseSku(raw);
  if (!trimmed) return '';
  if (trimmed.length > 14 && /^\d{14}/.test(trimmed)) {
    return normalizeWarehouseProductSku(trimmed);
  }
  if (/^X/i.test(trimmed)) {
    return normalizeWarehousePacketScan(trimmed);
  }
  const upper = canonicalWarehouseSku(trimmed);
  const product = normalizeWarehouseProductSku(trimmed);
  const packet = normalizeWarehousePacketScan(trimmed);
  if (product !== upper) return product;
  if (packet !== upper) return packet;
  return product;
}

/** Wedge / scanner field — `mode`: 'packet' | 'product' | 'auto' (catalog search rules). */
export function normalizeWarehouseWedgeScanInput(raw, mode = 'auto') {
  if (mode === 'packet') return normalizeWarehousePacketScan(raw);
  if (mode === 'product') return normalizeWarehouseProductSku(raw);
  return normalizeWarehouseCatalogSearchQuery(raw);
}

export function normalizeWarehousePacketScan(raw) {
  let code = stripFactoryLotSuffix(normalizeWarehouseSku(raw));
  if (!code) return '';

  if (/^X\d/i.test(code)) {
    code = stripIstikbalXDigitScanPrefix(code);
  } else if (/^X{2,}/i.test(code)) {
    code = normalizeWarehouseSku(code.replace(/^X+/i, ''));
  }

  const yyFamily = code.match(/^YY\d+(\d{2}[A-Z0-9]+)$/i);
  if (yyFamily) {
    return canonicalWarehouseSku(yyFamily[1]);
  }

  return canonicalWarehouseSku(code);
}

/** @deprecated use normalizeWarehousePacketScan */
export function normalizeWarehouseScan(raw) {
  return normalizeWarehousePacketScan(raw);
}

/** @deprecated use normalizeWarehouseProductSku or normalizeWarehousePacketScan */
export function normalizeWarehouseCatalogSku(raw) {
  return normalizeWarehousePacketScan(raw);
}

function collectPacketScanCandidateKeys(scan) {
  const keys = new Set();
  const raw = normalizeWarehouseSku(scan);
  const normalized = normalizeWarehousePacketScan(scan);
  [raw, normalized].forEach((value) => {
    expandWarehouseSkuMatchKeys(value).forEach((k) => keys.add(k));
  });
  return keys;
}

/**
 * @param {string} scan
 * @param {Array<{ id: string, sku: string, sku_aliases?: string[] }>} packets
 */
export function resolvePacketFromScan(scan, packets) {
  const candidates = collectPacketScanCandidateKeys(scan);

  for (const packet of packets || []) {
    const keys = new Set();
    expandWarehouseSkuMatchKeys(packet.sku).forEach((k) => keys.add(k));
    (packet.sku_aliases || []).forEach((alias) => {
      expandWarehouseSkuMatchKeys(alias).forEach((k) => keys.add(k));
    });
    for (const key of candidates) {
      if (key && keys.has(key)) return packet;
    }
  }
  return null;
}

function addWarehouseScanSkuKeys(keys, sku) {
  const s = sanitizeWarehouseScannerInput(sku);
  if (!s) return;
  keys.add(s.toLowerCase());
  expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(s)).forEach((k) => keys.add(k));
  expandWarehouseSkuMatchKeys(normalizeWarehousePacketScan(s)).forEach((k) => keys.add(k));
  expandWarehouseSkuMatchKeys(normalizeWarehouseCatalogSearchQuery(s)).forEach((k) => keys.add(k));
}

function skuFromProductPhotoQr(raw) {
  const trimmed = String(raw || '').trim();
  const m = trimmed.match(/[?&]sku=([^&\s#]+)/i);
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return String(m[1] || '').trim();
  }
}

/** Keys to match a warehouse / storeroom barcode or QR against catalog SKUs. */
export function collectWarehouseScanMatchKeys(raw) {
  const keys = new Set();
  addWarehouseScanSkuKeys(keys, raw);
  const photoSku = skuFromProductPhotoQr(raw);
  if (photoSku) addWarehouseScanSkuKeys(keys, photoSku);
  return keys;
}

export function warehouseCatalogRowScanKeys(row) {
  const keys = new Set();
  addWarehouseScanSkuKeys(keys, row?.family_sku);
  addWarehouseScanSkuKeys(keys, row?.sku);
  (row?.packet_skus || []).forEach((sku) => addWarehouseScanSkuKeys(keys, sku));
  (row?.sku_aliases || []).forEach((sku) => addWarehouseScanSkuKeys(keys, sku));
  return keys;
}

export function matchWarehouseCatalogRowByScan(rows, raw) {
  const scanKeys = [...collectWarehouseScanMatchKeys(raw)].filter((k) => k && k.length >= 3);
  if (!scanKeys.length) return null;
  const q = sanitizeWarehouseScannerInput(raw).toLowerCase();
  let nameHit = null;
  let containsHit = null;
  for (const row of rows || []) {
    const stored = warehouseCatalogRowScanKeys(row);
    for (const k of scanKeys) {
      if (stored.has(k)) return row;
    }
    if (!containsHit) {
      const storedList = [...stored].filter((s) => s && s.length >= 6);
      outer: for (const k of scanKeys) {
        for (const s of storedList) {
          if (k.includes(s) || (k.length >= 6 && s.includes(k))) {
            containsHit = row;
            break outer;
          }
        }
      }
    }
    const name = String(row?.name || row?.raw_name || '').toLowerCase();
    if (!nameHit && q.length >= 2 && name.includes(q)) nameHit = row;
  }
  return containsHit || nameHit;
}
