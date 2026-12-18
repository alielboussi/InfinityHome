import { isWarehouseProductAssembly, isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { isStoreroomMaterialAssembly } from './warehouseCatalogProductCompleteness.js';
import { parseStoreroomMaterialMeta, resolveProductionPortalLocations } from './productionPortalCatalog.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../constants/warehouseShowroomLocations.js';

export function parseAluminumMeta(assembly) {
  const meta = assembly?.metadata || {};
  const aluminum = meta.aluminum && typeof meta.aluminum === 'object' ? meta.aluminum : {};
  return {
    selected: aluminum.selected === true,
  };
}

export function isAluminumCatalogSelected(assembly) {
  return parseAluminumMeta(assembly).selected === true;
}

export function aluminumCatalogSourceKind(assembly) {
  if (isStoreroomMaterialAssembly(assembly)) return 'storeroom';
  return 'warehouse';
}

export function aluminumCatalogUom(assembly) {
  if (isStoreroomMaterialAssembly(assembly)) {
    return parseStoreroomMaterialMeta(assembly).default_uom || 'unit';
  }
  return assembly?.units_per_carton ? 'carton' : 'unit';
}

export function aluminumCatalogImageUrl(assembly) {
  return String(
    assembly?.image_url
    || assembly?.thumbnail_url
    || assembly?.cover_image_url
    || assembly?.photo_url
    || '',
  ).trim();
}

export function listAluminumWarehouseCandidates(assemblies) {
  return (assemblies || [])
    .filter((a) => isWarehouseProductAssembly(a) && !isWarehouseSetAssembly(a) && !isStoreroomMaterialAssembly(a))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export function listAluminumStoreroomCandidates(assemblies) {
  return (assemblies || [])
    .filter((a) => isStoreroomMaterialAssembly(a))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export function listAluminumCatalogProducts(assemblies) {
  return (assemblies || [])
    .filter((a) => isAluminumCatalogSelected(a))
    .map((a) => ({
      id: a.id,
      name: a.name,
      family_sku: a.family_sku,
      category_id: a.category_id ? String(a.category_id) : null,
      image_url: aluminumCatalogImageUrl(a),
      source_kind: aluminumCatalogSourceKind(a),
      uom: aluminumCatalogUom(a),
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export function qtyForAluminumAssembly(assembly, inventory, locations) {
  const locs = resolveProductionPortalLocations(locations || []);
  const allowed = new Set([
    WAREHOUSE_FACTORY_LOCATION_ID,
    locs.floor1LocationId,
    locs.floor2LocationId,
    ...(locs.storeroomLocationIds || []),
  ].filter(Boolean).map(String));
  const aid = String(assembly?.id || '');
  let sum = 0;
  for (const row of inventory || []) {
    if (String(row.assembly_id) !== aid) continue;
    if (!allowed.has(String(row.location_id))) continue;
    const q = Number(row.quantity) || 0;
    if (q > 0) sum += q;
  }
  return sum;
}

export function buildAluminumCatalogPayload(assemblies, portalInputs = {}) {
  const rows = assemblies || [];
  const selected = listAluminumCatalogProducts(rows);
  const selectedIds = new Set(selected.map((p) => String(p.id)));
  const warehouseCandidates = listAluminumWarehouseCandidates(rows)
    .filter((a) => !selectedIds.has(String(a.id)))
    .map((a) => ({
      id: a.id,
      name: a.name,
      family_sku: a.family_sku,
      category_id: a.category_id ? String(a.category_id) : null,
      image_url: aluminumCatalogImageUrl(a),
      source_kind: 'warehouse',
    }));
  const storeroomCandidates = listAluminumStoreroomCandidates(rows)
    .filter((a) => !selectedIds.has(String(a.id)))
    .map((a) => ({
      id: a.id,
      name: a.name,
      family_sku: a.family_sku,
      category_id: a.category_id ? String(a.category_id) : null,
      image_url: aluminumCatalogImageUrl(a),
      source_kind: 'storeroom',
      default_uom: aluminumCatalogUom(a),
    }));
  return {
    ok: true,
    categories: (portalInputs.categories || []).map((c) => ({
      id: String(c.id),
      name: String(c.name || '').trim(),
    })),
    warehouseCandidates,
    storeroomCandidates,
    candidates: warehouseCandidates,
    aluminumProducts: selected,
  };
}
