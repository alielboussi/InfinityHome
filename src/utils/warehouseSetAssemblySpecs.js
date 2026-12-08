import { farmDimensionVolumeQty } from './farmBoxStock.js';
import {
  assemblyUnitVolumeCm3,
  assemblyVolumeM3,
  formatAssemblyDimensions,
  formatAssemblyVolumeAmount,
} from './warehouseAssemblySpecs.js';
import { expandWarehouseSetItemsRows } from './warehouseSetItems.js';

function perSetQty(line) {
  return Math.max(1, Math.floor(Number(line?.quantity) || 1));
}

/**
 * One set row: summed L/W/H (cm) = Σ (component dim × per-set qty). Display only.
 */
export function summedSetDimensionsCm(setLines, resolveAssembly) {
  if (!setLines?.length || typeof resolveAssembly !== 'function') return null;
  let l = 0;
  let w = 0;
  let h = 0;
  let any = false;
  (setLines || []).forEach((line) => {
    const comp = resolveAssembly(line.component_assembly_id);
    if (!comp) return;
    const mul = perSetQty(line);
    const dl = Number(comp.dim_length);
    const dw = Number(comp.dim_width);
    const dh = Number(comp.dim_height);
    if (!Number.isFinite(dl) || !Number.isFinite(dw) || !Number.isFinite(dh)) return;
    if (dl <= 0 || dw <= 0 || dh <= 0) return;
    l += dl * mul;
    w += dw * mul;
    h += dh * mul;
    any = true;
  });
  if (!any) return null;
  return { dim_length: l, dim_width: w, dim_height: h };
}

/** m³ for one complete set from component unit volumes × per-set qty. */
export function warehouseSetUnitVolumeM3(setLines, resolveAssembly, peers = []) {
  if (!setLines?.length || typeof resolveAssembly !== 'function') return null;
  let total = 0;
  let missing = false;
  (setLines || []).forEach((line) => {
    const comp = resolveAssembly(line.component_assembly_id);
    if (!comp) {
      missing = true;
      return;
    }
    const volQty = farmDimensionVolumeQty(comp, perSetQty(line), peers);
    const m3 = assemblyVolumeM3(comp, volQty);
    if (m3 == null) {
      missing = true;
      return;
    }
    total += m3;
  });
  if (missing && total === 0) return null;
  return total;
}

export function formatWarehouseSetDimensionsLabel(setLines, resolveAssembly) {
  const summed = summedSetDimensionsCm(setLines, resolveAssembly);
  if (!summed) return '';
  return formatAssemblyDimensions(summed);
}

export function formatWarehouseSetTotalVolumeAmount(setLines, resolveAssembly, stockQty, peers = []) {
  const perSet = warehouseSetUnitVolumeM3(setLines, resolveAssembly, peers);
  if (perSet == null) return null;
  const sets = Math.max(0, Math.floor(Number(stockQty) || 0));
  if (sets <= 0) return '0';
  const total = perSet * sets;
  return total.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Total m³ for set on-hand (components only). */
export function warehouseSetStockVolumeM3(setLines, resolveAssembly, stockQty, peers = []) {
  const perSet = warehouseSetUnitVolumeM3(setLines, resolveAssembly, peers);
  if (perSet == null) return null;
  const sets = Math.max(0, Math.floor(Number(stockQty) || 0));
  return perSet * sets;
}

export function factorySetRecipeLinesForSet(setItems, setAssemblyId, locationId) {
  const setId = String(setAssemblyId || '');
  const loc = String(locationId || '');
  return expandWarehouseSetItemsRows(setItems || []).filter(
    (row) => String(row.set_assembly_id) === setId
      && String(row.location_id) === loc,
  );
}

/** True if any component in the factory recipe has a usable unit volume. */
export function setRecipeHasComponentVolumes(setLines, resolveAssembly) {
  return (setLines || []).some((line) => {
    const comp = resolveAssembly?.(line.component_assembly_id);
    return assemblyUnitVolumeCm3(comp) != null;
  });
}