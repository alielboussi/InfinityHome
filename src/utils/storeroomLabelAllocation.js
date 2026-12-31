import { packagingFromAssembly, packagingTypeLabel, unitsPerContainer } from './storeroomPackaging.js';

export function labelAllocation(row, qty) {
  let pkg;
  try {
    pkg = packagingFromAssembly(row);
  } catch {
    return { copies: 0, description: 'Check packaging before printing.' };
  }
  const outer = pkg.enabled && pkg.levels[0];
  if (!outer || outer.type === 'unit' || qty == null) {
    return { copies: Math.floor(qty ?? 0), description: '' };
  }
  const per = unitsPerContainer(pkg.levels, 0);
  if (!Number.isSafeInteger(per) || per < 1) {
    return { copies: 0, description: 'Check package quantity before printing.' };
  }
  const custom = outer.type === 'custom';
  const label = packagingTypeLabel(outer.type, outer.custom_name);
  const name = custom ? label : label.toLowerCase();
  const full = Math.floor(qty / per);
  const loose = qty % per;
  const uom = row.default_uom || 'units';
  const plural = name === 'box' ? 'boxes' : name + 's';
  const summary = custom ? name + ' × ' + full : full + ' full ' + (full === 1 ? name : plural);
  return {
    copies: full + (loose > 0 ? 1 : 0),
    description: summary + ' · ' + per.toLocaleString() + ' ' + uom + ' per ' + name +
      (loose ? ' + 1 label for ' + loose.toLocaleString() + ' loose ' + uom : ''),
  };
}
