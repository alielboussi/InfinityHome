/**
 * Production naming — block duplicates against warehouse products/packets only.
 * Shop/POS Products List is a separate catalog and must not block or receive warehouse creates.
 */
import {
  existingNameUsesProductionGirlBase,
  extractProductionBaseName,
  matchProductionGirlNameFromPool,
  normalizeProductionNameInput,
  normalizeWarehousePacketNameKey,
  readProductionGirlBaseKey,
} from '../../src/utils/productionItemName.js';

function productionNameHasSeatPreset(name) {
  const normalized = normalizeProductionNameInput(name);
  if (!normalized) return false;
  const fullKey = normalizeWarehousePacketNameKey(normalized);
  const baseKey = normalizeWarehousePacketNameKey(extractProductionBaseName(normalized));
  return Boolean(fullKey && baseKey && fullKey !== baseKey);
}

/** Pool first names only — warehouse "Olivia" blocks "Olivia Single Seater"; brand lines like "High Class" do not. */
function shopBareNameBlocksProductionPreset(proposedName) {
  if (!productionNameHasSeatPreset(proposedName)) return true;
  const base = extractProductionBaseName(proposedName);
  return Boolean(matchProductionGirlNameFromPool(base));
}

function stripCatalogVariantSuffix(name) {
  const normalized = normalizeProductionNameInput(name);
  const at = normalized.lastIndexOf(' - ');
  return at > 0 ? normalized.slice(0, at).trim() : normalized;
}

export function productionNamesConflict(proposedName, existingName) {
  const proposed = String(proposedName || '').trim();
  const existing = String(existingName || '').trim();
  if (!proposed || !existing) return false;

  const fullA = normalizeWarehousePacketNameKey(proposed);
  const fullB = normalizeWarehousePacketNameKey(existing);
  if (fullA && fullA === fullB) return true;

  const strippedA = normalizeWarehousePacketNameKey(stripCatalogVariantSuffix(proposed));
  const strippedB = normalizeWarehousePacketNameKey(stripCatalogVariantSuffix(existing));
  if (strippedA && strippedA === strippedB) return true;

  const girlProposed = readProductionGirlBaseKey(proposed);
  const proposedIsBareGirl = Boolean(matchProductionGirlNameFromPool(proposed));
  if (proposedIsBareGirl && girlProposed && existingNameUsesProductionGirlBase(existing, girlProposed)) {
    return true;
  }

  const baseA = normalizeWarehousePacketNameKey(extractProductionBaseName(proposed));
  const baseB = normalizeWarehousePacketNameKey(extractProductionBaseName(existing));
  const presetA = productionNameHasSeatPreset(proposed);
  const presetB = productionNameHasSeatPreset(existing);

  // Same brand line, different product types (3 Seater vs Single Seater, etc.).
  if (baseA && baseB && baseA === baseB && fullA !== fullB) {
    if (presetA && presetB) return false;
    if (presetA && !presetB) {
      return shopBareNameBlocksProductionPreset(proposed);
    }
    if (!presetA && presetB) return false;
    return true;
  }

  if (baseA && baseB && baseA === baseB) return true;

  if (baseA && baseA === fullB) {
    return shopBareNameBlocksProductionPreset(proposed);
  }
  if (baseB && baseB === fullA) {
    return shopBareNameBlocksProductionPreset(existing);
  }

  return false;
}

function isFarmCatalogAssemblyRow(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return meta.farm_catalog === true || meta.farm_warehouse_product === true;
}

export function assemblyRowInProductionNameCatalogScope(row, { farmCatalog = false } = {}) {
  const isFarm = isFarmCatalogAssemblyRow(row);
  return farmCatalog ? isFarm : !isFarm;
}

export async function findProductionNameClash(sb, proposedName, {
  excludePacketId,
  excludeAssemblyId,
  farmCatalog = false,
} = {}) {
  const name = String(proposedName || '').trim();
  if (!name) return null;

  const [{ data: packets, error: pErr }, { data: assemblies, error: aErr }] = await Promise.all([
    sb.from('warehouse_packets').select('id, name, assembly_id'),
    sb.from('warehouse_assemblies').select('id, name, metadata'),
  ]);
  if (pErr) throw new Error(pErr.message || 'Failed to validate packet names');
  if (aErr) throw new Error(aErr.message || 'Failed to validate product names');

  const assemblyRows = (assemblies || []).filter((row) => assemblyRowInProductionNameCatalogScope(row, { farmCatalog }))
    .map((row) => ({ ...row, kind: 'assembly' }));
  const packetRows = farmCatalog
    ? []
    : (packets || []).map((row) => ({ ...row, kind: 'packet' }));

  const rows = [...packetRows, ...assemblyRows];

  return rows.find((row) => {
    if (row.kind === 'packet' && String(row.id) === String(excludePacketId || '')) return false;
    if (row.kind === 'assembly' && String(row.id) === String(excludeAssemblyId || '')) return false;
    return productionNamesConflict(name, row.name);
  }) || null;
}
