/** Shared cubic-metre engine for packaging occupancy. Never double-count nested volumes. */

import {
  breakdownFromBaseUnits,
  normalizeStoreroomPackaging,
  packagingFromAssembly,
  packagingIsEnabled,
  unitsPerContainer,
} from './storeroomPackaging.js';

const MM3_PER_M3 = 1_000_000_000;
const CM3_PER_M3 = 1_000_000;

export function lengthToMetres(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  const u = String(unit || 'cm').toLowerCase();
  if (u === 'mm') return n / 1000;
  if (u === 'm') return n;
  if (u === 'cm') return n / 100;
  return null;
}

export function rectangularVolumeM3({ length, width, height, unit } = {}) {
  const l = lengthToMetres(length, unit);
  const w = lengthToMetres(width, unit);
  const h = lengthToMetres(height, unit);
  if (l == null || w == null || h == null) return null;
  if (l === 0 || w === 0 || h === 0) return null;
  return l * w * h;
}

export function cylinderGeometricVolumeM3({ diameter, height, unit } = {}) {
  const d = lengthToMetres(diameter, unit);
  const h = lengthToMetres(height, unit);
  if (d == null || h == null || d === 0 || h === 0) return null;
  const r = d / 2;
  return Math.PI * r * r * h;
}

export function storageEnvelopeVolumeM3(dims = {}) {
  const unit = dims.dim_unit || dims.unit || 'cm';
  if (dims.shape === 'cylinder' && dims.diameter) {
    if (dims.storage_method === 'cylinder_geometric') {
      return cylinderGeometricVolumeM3({
        diameter: dims.diameter,
        height: dims.height || dims.length,
        unit,
      });
    }
    return rectangularVolumeM3({
      length: dims.diameter,
      width: dims.diameter,
      height: dims.height || dims.length,
      unit,
    });
  }
  return rectangularVolumeM3({
    length: dims.length ?? dims.dim_length,
    width: dims.width ?? dims.dim_width,
    height: dims.height ?? dims.dim_height,
    unit,
  });
}

export function formatVolumeM3(value, { maxFractionDigits = 6 } = {}) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n === 0) return '0';
  const abs = Math.abs(n);
  let digits = maxFractionDigits;
  if (abs < 0.000001) digits = 12;
  else if (abs < 0.001) digits = 9;
  else if (abs < 0.01) digits = 6;
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function productUnitDims(row) {
  if (!row) return null;
  return {
    length: row.dim_length ?? row.length,
    width: row.dim_width ?? row.width,
    height: row.dim_height ?? row.height,
    dim_unit: row.dim_unit || row.unit || 'cm',
  };
}

export function occupiedVolumeFromEntry(pkg, entry = {}, unitDims = null) {
  const conf = normalizeStoreroomPackaging(pkg);
  const missing = [];
  let occupied = 0;
  let estimated = false;

  const add = (vol, label) => {
    if (vol == null) {
      missing.push(label);
      return;
    }
    occupied += vol;
  };

  if (!packagingIsEnabled(conf) || !conf.levels.length) {
    const qty = Number(entry.loose ?? entry.quantity ?? 0) || 0;
    const unitVol = storageEnvelopeVolumeM3(unitDims || {});
    if (qty > 0) {
      if (unitVol == null) missing.push('individual unit');
      else occupied += unitVol * qty;
    }
    return { occupiedM3: occupied, missing, estimated: false, complete: missing.length === 0 };
  }

  conf.levels.forEach((lvl, index) => {
    const raw = entry.qty_by_level?.[lvl.id];
    const count = Number(raw != null ? raw : (
      index === 0 ? (entry.boxes ?? 0) : (
        lvl.type === 'packet' || lvl.type === 'bag' ? (entry.packets ?? 0) : 0
      )
    )) || 0;
    if (count <= 0) return;
    const vol = storageEnvelopeVolumeM3(lvl);
    add(vol == null ? null : vol * count, packagingLabel(lvl));
  });

  const loose = Number(entry.loose ?? 0) || 0;
  if (loose > 0) {
    const unitVol = storageEnvelopeVolumeM3(unitDims || {});
    add(unitVol == null ? null : unitVol * loose, 'loose units');
  }

  const variable = Array.isArray(entry.variable_containers) ? entry.variable_containers : [];
  variable.forEach((row, i) => {
    const vol = storageEnvelopeVolumeM3(row);
    if (vol != null) occupied += vol;
    else {
      const unitVol = storageEnvelopeVolumeM3(unitDims || {});
      const q = Number(row.base_qty ?? row.qty ?? 0) || 0;
      if (unitVol != null) {
        occupied += unitVol * q;
        estimated = true;
      } else missing.push(`variable container ${i + 1}`);
    }
  });

  return { occupiedM3: occupied, missing, estimated, complete: missing.length === 0 };
}

function packagingLabel(lvl) {
  return String(lvl.custom_name || lvl.type || 'package');
}

/**
 * Estimated occupancy from base quantity only (no live container tracking).
 * Rigid outer packages use ceil(qty / capacity) × outer volume.
 */
export function estimatedOccupiedVolumeFromBaseQty(pkg, baseQty, unitDims = null) {
  const conf = normalizeStoreroomPackaging(pkg);
  const qty = Number(baseQty);
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
  const missing = [];
  if (safeQty === 0) {
    return { occupiedM3: 0, missing, estimated: true, complete: true, occupancyKind: 'empty' };
  }

  if (!packagingIsEnabled(conf) || !conf.levels.length) {
    const unitVol = storageEnvelopeVolumeM3(unitDims || {});
    if (unitVol == null) {
      return {
        occupiedM3: 0,
        missing: ['individual unit'],
        estimated: true,
        complete: false,
        occupancyKind: 'incomplete',
      };
    }
    return {
      occupiedM3: unitVol * safeQty,
      missing: [],
      estimated: true,
      complete: true,
      occupancyKind: 'loose',
    };
  }

  const outer = conf.levels[0];
  const perOuter = unitsPerContainer(conf.levels, 0);
  const outerVol = storageEnvelopeVolumeM3(outer);
  const broken = breakdownFromBaseUnits(safeQty, conf);

  if (outer.occupancy === 'rigid' && perOuter > 0) {
    if (outerVol == null) {
      return {
        occupiedM3: 0,
        openRigidM3: null,
        missing: [packagingLabel(outer)],
        estimated: true,
        complete: false,
        occupancyKind: 'incomplete',
        presentation: 'estimated',
      };
    }
    const containers = Math.ceil(safeQty / perOuter);
    return {
      occupiedM3: containers * outerVol,
      openRigidM3: containers * outerVol,
      missing: [],
      estimated: true,
      complete: true,
      occupancyKind: 'estimated_rigid_retained',
      presentation: 'estimated',
      containers,
    };
  }

  let occupied = 0;
  conf.levels.forEach((lvl) => {
    const count = Number(broken.counts?.[lvl.id] || 0);
    if (count <= 0) return;
    const vol = storageEnvelopeVolumeM3(lvl);
    if (vol == null) missing.push(packagingLabel(lvl));
    else occupied += vol * count;
  });
  const loose = Number(broken.loose || 0);
  if (loose > 0) {
    const unitVol = storageEnvelopeVolumeM3(unitDims || {});
    if (unitVol == null) missing.push('loose units');
    else occupied += unitVol * loose;
  }
  if (outerVol == null && occupied === 0) missing.push(packagingLabel(outer));
  return {
    occupiedM3: occupied,
    openRigidM3: null,
    missing,
    estimated: true,
    complete: missing.length === 0,
    occupancyKind: outer.occupancy === 'flexible' ? 'estimated_flexible' : 'estimated_nested',
    presentation: missing.length ? 'incomplete' : 'estimated',
  };
}

export function occupiedVolumeForAssembly(row, qty) {
  const pkg = packagingFromAssembly(row);
  const unitDims = productUnitDims(row);
  const locId = row?.location_id;
  const occ = row?.physical_occupancy
    || (locId && row?.occupancy_by_location ? row.occupancy_by_location[String(locId)] : null)
    || row?.metadata?.storeroom?.physical_occupancy;
  const q = Number(qty);
  const revOk = occ
    && Number(occ.inventory_revision) === Number(row?.metadata?.storeroom?.inventory_revision);
  const fpOk = !occ?.packaging_fingerprint
    || occ.packaging_fingerprint === JSON.stringify({
      levels: (pkg.levels || []).map((lvl) => ({
        id: lvl.id,
        type: lvl.type,
        child_count: lvl.child_count,
        length: lvl.length ?? null,
        width: lvl.width ?? null,
        height: lvl.height ?? null,
        dim_unit: lvl.dim_unit || 'cm',
      })),
      unit: unitDims,
    });
  if (
    occ
    && typeof occ === 'object'
    && Number.isFinite(Number(occ.base_qty))
    && Number(occ.base_qty) === q
    && revOk
    && fpOk
  ) {
    const measured = occupiedVolumeFromEntry(pkg, occ, unitDims);
    return {
      ...measured,
      occupancyKind: measured.estimated ? 'recorded_mixed_partial' : 'recorded_mixed',
      presentation: measured.estimated ? 'estimated' : 'measured',
    };
  }
  return estimatedOccupiedVolumeFromBaseQty(pkg, qty, unitDims);
}

export function sumStoreroomOccupiedVolume(rows) {
  const missingProducts = [];
  let occupiedM3 = 0;
  let estimated = false;
  let linesWithVolume = 0;
  rows.forEach((row) => {
    const qty = Math.max(0, Number(row.quantity) || 0);
    if (qty <= 0) return;
    const result = occupiedVolumeForAssembly(row, qty);
    if (!result.complete) {
      missingProducts.push({
        id: row.assembly_id || row.id,
        name: row.name || row.sku,
        sku: row.sku,
      });
    }
    if (result.occupiedM3 > 0) {
      occupiedM3 += result.occupiedM3;
      linesWithVolume += 1;
    }
    if (result.estimated) estimated = true;
  });
  return {
    occupiedM3,
    estimated,
    linesWithVolume,
    linesMissingDims: missingProducts.length,
    missingProducts,
  };
}

export function locationCapacitySummary({
  lengthM,
  widthM,
  heightM,
  excludedM3 = 0,
  usableM3,
  occupiedM3 = 0,
  missingCount = 0,
  estimated = false,
} = {}) {
  const l = Number(lengthM);
  const w = Number(widthM);
  const h = Number(heightM);
  const total = (Number.isFinite(l) && Number.isFinite(w) && Number.isFinite(h) && l > 0 && w > 0 && h > 0)
    ? l * w * h
    : null;
  const excluded = Math.max(0, Number(excludedM3) || 0);
  let usable = usableM3 != null && Number.isFinite(Number(usableM3)) ? Number(usableM3) : null;
  if (usable == null && total != null) usable = Math.max(0, total - excluded);
  const occupied = Number(occupiedM3) || 0;
  const remaining = usable != null ? usable - occupied : null;
  const utilization = usable != null && usable > 0 ? (occupied / usable) * 100 : null;
  return {
    totalM3: total,
    usableM3: usable,
    occupiedM3: occupied,
    remainingM3: remaining,
    utilizationPct: utilization,
    overCapacity: utilization != null && utilization > 100,
    estimated,
    incomplete: missingCount > 0,
    missingCount,
  };
}

export const VOLUME_UNITS = Object.freeze({ MM3_PER_M3, CM3_PER_M3 });
