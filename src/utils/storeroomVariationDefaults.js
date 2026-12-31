import { emptyStoreroomPackaging, packagingIsEnabled } from './storeroomPackaging.js';

// Keep unit dimensions together so a change of unit never reinterprets a custom length.
const dimensions = ['dim_length', 'dim_width', 'dim_height', 'dim_unit'];
const groups = [['country_of_origin'], ['default_uom'], dimensions, ['packaging']];
const entered = value => value != null && String(value).trim() !== '';
const clonePack = pkg => JSON.parse(JSON.stringify(pkg || emptyStoreroomPackaging()));

export function variationDefaults(row = {}) {
  return {
    country_of_origin: row.country_of_origin || '',
    default_uom: row.default_uom || '',
    dim_length: row.dim_length ?? '',
    dim_width: row.dim_width ?? '',
    dim_height: row.dim_height ?? '',
    dim_unit: row.dim_unit || 'mm',
    packaging: clonePack(row.packaging),
  };
}

export function hasDraftStock(row) {
  return [row.quantity, row.boxes, row.packets, row.loose,
    ...Object.values(row.qty_by_level || {})].some(entered) || Boolean(row.variable_containers?.length);
}

// An intentional override stays local even if the shared value later matches it.
export function editVariation(row, changes) {
  const overrides = { ...row.localSettings };
  for (const group of groups) {
    if (group.some(key => Object.prototype.hasOwnProperty.call(changes, key))) {
      overrides[group[0]] = true;
    }
  }
  return { ...row, ...changes, localSettings: overrides };
}

export function prefillVariation(row, defaults, changes = defaults) {
  if (!defaults) return row;
  const next = { ...row };
  const stock = hasDraftStock(row);
  for (const group of groups) {
    const key = group[0];
    if (row.localSettings?.[key] || !group.some(k => k in changes)) continue;
    if (stock && (key === 'default_uom' || key === 'packaging')) continue;
    if (key === 'packaging') {
      next.packaging = clonePack(defaults.packaging);
      next.quantityEntry = packagingIsEnabled(next.packaging) ? 'packaging' : 'direct';
    } else {
      for (const field of group) next[field] = defaults[field];
    }
  }
  return next;
}
