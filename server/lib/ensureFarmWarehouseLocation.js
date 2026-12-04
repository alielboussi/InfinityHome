import {
  FARM_GROUP_WAREHOUSE_DEFS,
  FARM_WAREHOUSE_1_LOCATION_NAME,
  farmGroupWarehouseDefForLocation,
} from '../../src/constants/farmWarehouseLocations.js';
import { newUuid } from './uuid.js';

async function insertLocation(sb, def) {
  const id = newUuid();
  const now = new Date().toISOString();
  const { error: insErr } = await sb.from('locations').insert({
    id,
    name: def.name,
    metadata: { ...(def.metadata || {}) },
    created_at: now,
    updated_at: now,
  });
  if (insErr) throw new Error(insErr.message || `Failed to create ${def.name} location`);
  return { id, name: def.name, label: def.label, key: def.key };
}

/**
 * Idempotent: ensure locations row "Farm Warehouse 1" exists.
 * @returns {{ id: string, name: string }}
 */
export async function ensureFarmWarehouseLocation(sb) {
  const group = await ensureFarmGroupWarehouses(sb);
  const farm = group.find((l) => l.key === 'farm') || group[0];
  if (!farm?.id) throw new Error('Farm Warehouse 1 location is missing.');
  return { id: farm.id, name: farm.name || FARM_WAREHOUSE_1_LOCATION_NAME };
}

/** Idempotent: Farm + PEP + Lubambe + Factory + Exterior Room. */
export async function ensureFarmGroupWarehouses(sb) {
  if (!sb) throw new Error('Database client is required.');
  const { data: rows, error } = await sb.from('locations').select('id, name, metadata');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const existing = [...(rows || [])];
  const out = [];
  for (const def of FARM_GROUP_WAREHOUSE_DEFS) {
    const hit = existing.find((r) => {
      const mapped = farmGroupWarehouseDefForLocation(r);
      return mapped?.key === def.key;
    }) || (def.key === 'factory'
      ? null
      : existing.find((r) => String(r.name || '').trim().toLowerCase() === def.name.toLowerCase()));
    if (hit?.id) {
      const currentName = String(hit.name || '').trim();
      if (currentName !== def.name) {
        const now = new Date().toISOString();
        const { error: renameErr } = await sb
          .from('locations')
          .update({ name: def.name, updated_at: now })
          .eq('id', hit.id);
        if (renameErr) throw new Error(renameErr.message || `Failed to rename ${currentName}`);
        hit.name = def.name;
      }
      out.push({
        id: String(hit.id),
        name: def.name,
        label: def.label,
        key: def.key,
        metadata: hit.metadata && typeof hit.metadata === 'object' ? hit.metadata : {},
      });
      continue;
    }
    const created = await insertLocation(sb, def);
    existing.push({ id: created.id, name: created.name, metadata: def.metadata });
    out.push(created);
  }
  return out;
}
