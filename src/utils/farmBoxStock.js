import {
  assemblyUnitsPerCarton,
  boxCountFromFinishedUnits,
  finishedUnitsFromBoxCount,
  formatWarehouseBoxAndUnitStock,
} from './warehouseUnitsPerCarton.js';

function skuKey(row) {
  return String(row?.family_sku || row?.sku || '').trim().toUpperCase();
}

function skuDigits(sku) {
  return String(sku || '').replace(/\D/g, '');
}

/** Known farm SKUs: pieces per box (Solar Panels 6973081440031 = 36). */
export const FARM_SKU_UNITS_PER_CARTON = Object.freeze({
  '6973081440031': 36,
});

export function farmSkuUnitsPerCartonOverride(sku, name) {
  const digits = skuDigits(sku);
  if (digits && FARM_SKU_UNITS_PER_CARTON[digits]) return FARM_SKU_UNITS_PER_CARTON[digits];
  const full = skuKey({ family_sku: sku });
  if (full && FARM_SKU_UNITS_PER_CARTON[full]) return FARM_SKU_UNITS_PER_CARTON[full];
  if (/solar\s*panels?/i.test(String(name || ''))) return 36;
  return 0;
}

/** Pieces in one box — farm row, else same SKU on Floor 1 / Floor 2. */
export function resolveFarmUnitsPerCarton(assembly, peers = []) {
  const override = farmSkuUnitsPerCartonOverride(
    assembly?.family_sku || assembly?.sku,
    assembly?.name,
  );
  if (override > 1) return override;
  const own = assemblyUnitsPerCarton(assembly);
  if (own > 1) return own;
  const sku = skuKey(assembly);
  if (!sku) return 1;
  const list = Array.isArray(peers) ? peers : [...(peers || [])];
  for (const row of list) {
    if (!row) continue;
    if (String(row.id || row.assembly_id || '') === String(assembly?.id || assembly?.assembly_id || '')) continue;
    if (skuKey(row) !== sku) continue;
    const per = assemblyUnitsPerCarton(row);
    if (per > 1) return per;
  }
  return 1;
}

/**
 * Farm on-hand as finished pieces.
 * If stored qty is not a multiple of pieces/box (legacy box-count entry, e.g. 48 boxes), treat qty as boxes.
 */
export function farmInventoryFinishedUnits(storedQty, unitsPerCarton) {
  const qty = Math.max(0, Math.floor(Number(storedQty) || 0));
  const per = assemblyUnitsPerCarton({ units_per_carton: unitsPerCarton });
  if (per <= 1 || qty === 0) return qty;
  if (qty % per === 0) return qty;
  return finishedUnitsFromBoxCount(qty, per);
}

export function farmInventoryBoxCount(storedQty, unitsPerCarton) {
  const per = assemblyUnitsPerCarton({ units_per_carton: unitsPerCarton });
  return boxCountFromFinishedUnits(farmInventoryFinishedUnits(storedQty, per), per);
}

/**
 * Qty multiplier for farm L×W×H volume: box count when pcs/box > 1, else on-hand pieces.
 * Dimensions are treated as the carton for boxed products.
 */
export function farmDimensionVolumeQty(assembly, storedQty, peers = []) {
  const per = resolveFarmUnitsPerCarton(assembly, peers);
  const qty = Math.max(0, Number(storedQty) || 0);
  if (per > 1) return farmInventoryBoxCount(qty, per);
  return qty;
}

export function farmBoxStockLabel(storedQty, unitsPerCarton) {
  const per = assemblyUnitsPerCarton({ units_per_carton: unitsPerCarton });
  const units = farmInventoryFinishedUnits(storedQty, per);
  return formatWarehouseBoxAndUnitStock(units, per);
}

/**
 * Operator qty = boxes when boxed.
 * Debit source that many boxes (as stored boxes, or as finished units).
 * Credit dest Total Qty = Box Qty × Unit / Box.
 */
export function farmSourceDebitDestinationCredit(assembly, cartQty, peers, storedQty) {
  const split = farmDeliveryBoxesAndPieces(assembly, cartQty, peers);
  const boxed = split.unitsPerCarton > 1;
  const creditUnits = boxed ? split.pieces : split.pieces;
  const have = Math.max(0, Math.floor(Number(storedQty) || 0));
  const storedAsBoxes = boxed && have > 0 && have % split.unitsPerCarton !== 0;
  const debitQty = boxed
    ? (storedAsBoxes ? split.boxes : creditUnits)
    : Math.max(0, Math.floor(Number(cartQty) || 0));
  return {
    split,
    boxed,
    boxes: split.boxes,
    unitsPerCarton: split.unitsPerCarton,
    debitQty,
    creditUnits,
  };
}

export function farmBoxesToFinishedUnits(boxCount, unitsPerCarton) {
  return finishedUnitsFromBoxCount(boxCount, unitsPerCarton);
}

/**
 * Operator qty is always Box Qty when units/box > 1.
 * 2 boxes × 2 units/box → { boxes: 2, pieces: 4 }.
 */
export function farmDeliveryBoxesAndPieces(assembly, cartQty, peers = []) {
  const per = resolveFarmUnitsPerCarton(assembly, peers);
  const q = Math.max(0, Math.floor(Number(cartQty) || 0));
  if (per <= 1 || q < 1) {
    return { unitsPerCarton: Math.max(1, per), boxes: q, pieces: q };
  }
  return {
    unitsPerCarton: per,
    boxes: q,
    pieces: farmBoxesToFinishedUnits(q, per),
  };
}
