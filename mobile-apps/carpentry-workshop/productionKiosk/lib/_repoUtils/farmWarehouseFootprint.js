import { farmDimensionVolumeQty } from './farmBoxStock.js';
import { assemblyVolumeM3 } from './warehouseAssemblySpecs.js';

export const WAREHOUSE_FOOTPRINT_META_KEY = 'warehouse_footprint';

function parsePositiveM(value) {
  const s = String(value ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function coerceLocationMetadata(meta) {
  if (!meta) return {};
  if (typeof meta === 'string') {
    try {
      const parsed = JSON.parse(meta);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof meta === 'object' && !Array.isArray(meta)) return { ...meta };
  return {};
}

export function readWarehouseFootprintM(location) {
  const meta = coerceLocationMetadata(location?.metadata);
  const top = location?.warehouse_footprint;
  const fp = (top && typeof top === 'object' && !Array.isArray(top))
    ? top
    : meta[WAREHOUSE_FOOTPRINT_META_KEY];
  if (!fp || typeof fp !== 'object') {
    return { lengthM: '', widthM: '', heightM: '' };
  }
  const fmt = (v) => {
    if (v == null || v === '') return '';
    const n = Number(v);
    return Number.isFinite(n) ? String(n) : '';
  };
  return {
    lengthM: fmt(fp.length_m ?? fp.lengthM ?? fp.length),
    widthM: fmt(fp.width_m ?? fp.widthM ?? fp.width),
    heightM: fmt(fp.height_m ?? fp.heightM ?? fp.height),
  };
}

export function parseWarehouseFootprintMeters(lengthM, widthM, heightM) {
  const length_m = parsePositiveM(lengthM);
  const width_m = parsePositiveM(widthM);
  const height_m = parsePositiveM(heightM);
  if (length_m == null || width_m == null || height_m == null) return null;
  return { length_m, width_m, height_m };
}

export function warehouseFootprintCapacityM3(footprint) {
  if (!footprint) return null;
  const l = Number(footprint.length_m ?? footprint.lengthM ?? footprint.length);
  const w = Number(footprint.width_m ?? footprint.widthM ?? footprint.width);
  const h = Number(footprint.height_m ?? footprint.heightM ?? footprint.height);
  if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (l <= 0 || w <= 0 || h <= 0) return null;
  return l * w * h;
}

export function mergeWarehouseFootprintMetadata(existingMeta, footprintMeters) {
  const base = coerceLocationMetadata(existingMeta);
  if (!footprintMeters) {
    const next = { ...base };
    delete next[WAREHOUSE_FOOTPRINT_META_KEY];
    return next;
  }
  return {
    ...base,
    [WAREHOUSE_FOOTPRINT_META_KEY]: footprintMeters,
  };
}

/**
 * Sum m³ of listed stock at a warehouse (product dims in cm × qty; farm box rules).
 */
export function sumFarmWarehouseStockVolumeM3(stockFamilyGroups, {
  assemblyById,
  rowsByAssemblyId,
  locationQtyByAssembly,
  activeLocationId,
  isAllWarehouses,
}) {
  let stockM3 = 0;
  let linesWithVolume = 0;
  let linesMissingDims = 0;
  let linesWithQty = 0;
  const peers = [...(assemblyById?.values?.() || [])];

  (stockFamilyGroups || []).forEach((group) => {
    const row = (group.rows || [])[0];
    if (!row) return;
    const aid = String(row.assembly_id || '');
    if (!aid) return;
    const locQty = Math.max(0, Math.floor(Number(locationQtyByAssembly?.get?.(aid) ?? 0)));
    if (locQty <= 0 && !isAllWarehouses) return;
    if (isAllWarehouses && locQty <= 0) return;

    linesWithQty += 1;
    const asm = assemblyById?.get?.(aid);
    const source = rowsByAssemblyId?.get?.(aid) || row;
    const volumeQty = farmDimensionVolumeQty(asm || source, locQty, peers);
    const m3 = assemblyVolumeM3(asm || source, volumeQty);
    if (m3 == null) {
      linesMissingDims += 1;
      return;
    }
    stockM3 += m3;
    linesWithVolume += 1;
  });

  return {
    stockM3,
    linesWithVolume,
    linesMissingDims,
    linesWithQty,
  };
}

export function formatWarehouseVolumeM3(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function warehouseUtilizationPercent(stockM3, capacityM3) {
  if (!Number.isFinite(capacityM3) || capacityM3 <= 0) return null;
  if (!Number.isFinite(stockM3) || stockM3 < 0) return 0;
  return Math.min(999, (stockM3 / capacityM3) * 100);
}

/** Catalog app farm list — sum m³ at one warehouse from flat product rows. */
export function sumFarmProductsStockVolumeM3(products, { resolveLocQty, peers = [] }) {
  let stockM3 = 0;
  let linesWithVolume = 0;
  let linesMissingDims = 0;
  const peerList = peers.length ? peers : (products || []);

  (products || []).forEach((item) => {
    const locQty = Math.max(0, Math.floor(Number(resolveLocQty?.(item) ?? 0)));
    if (locQty <= 0) return;
    const volumeQty = farmDimensionVolumeQty(item, locQty, peerList);
    const m3 = assemblyVolumeM3(item, volumeQty);
    if (m3 == null) {
      linesMissingDims += 1;
      return;
    }
    stockM3 += m3;
    linesWithVolume += 1;
  });

  return { stockM3, linesWithVolume, linesMissingDims };
}

export function readWarehouseFootprintCapacityM3(location) {
  const direct = Number(location?.capacity_m3 ?? location?.capacityM3);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const { lengthM, widthM, heightM } = readWarehouseFootprintM(location);
  return warehouseFootprintCapacityM3(parseWarehouseFootprintMeters(lengthM, widthM, heightM));
}