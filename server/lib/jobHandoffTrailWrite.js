import { HANDOFF_EVENT, appendHandoffTrail } from '../../src/utils/jobHandoffTrail.js';
import { getLoginAccessRecord } from './loginAccess.js';
import { resolveWarehouseMobileDisplayName } from '../../src/utils/warehouseMobileDisplayName.js';

export { HANDOFF_EVENT, appendHandoffTrail };

export async function resolveHandoffAlias(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return '';
  try {
    const record = await getLoginAccessRecord(uid);
    return String(resolveWarehouseMobileDisplayName({ id: uid }, record) || '').trim();
  } catch {
    return '';
  }
}

export function stampHandoffMeta(meta, key, alias, at = new Date().toISOString()) {
  const prev = meta && typeof meta === 'object' ? { ...meta } : {};
  const name = String(alias || '').trim();
  if (!name) return prev;
  prev.handoff_trail = appendHandoffTrail(prev.handoff_trail, key, name, at);
  return prev;
}

export async function stampHandoffForUser(meta, key, userId, at = new Date().toISOString()) {
  const alias = await resolveHandoffAlias(userId);
  return stampHandoffMeta(meta, key, alias, at);
}
