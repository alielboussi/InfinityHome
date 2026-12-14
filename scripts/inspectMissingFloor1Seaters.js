#!/usr/bin/env node
/**
 * Report Floor 1 Seater products hidden from /warehouse-products Floor 1
 * and the delivery app, plus the specific SKU GQJ05AEV17CUDGJ9.
 */
import { writeFileSync } from 'fs';
import { createFirestoreServerClient } from '../server/lib/firestoreServerClient.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { isFarmCatalogAssembly } from '../src/utils/farmWarehouseCatalogView.js';
import { isWarehouseSetAssembly } from '../src/utils/warehouseSetMath.js';
import {
  collectFactorySetComponentAssemblyIds,
  collectSetComponentAssemblyIds,
  expandWarehouseSetItemsRows,
} from '../src/utils/warehouseSetItems.js';
import {
  isCompleteCatalogProduct,
  isStoreroomMaterialAssembly,
} from '../src/utils/warehouseCatalogProductCompleteness.js';
import { assemblyListsOnFloorsWhenZero } from '../src/utils/warehouseFloorListFilter.js';
import { readWarehouseFloor1DisplayImageUrl } from '../src/utils/warehouseFloor1CatalogImage.js';
import { KITWE_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';

const TARGET_SKU = String(process.argv[2] || 'GQJ05AEV17CUDGJ9').trim().toUpperCase();
const FLOOR1 = WAREHOUSE_FACTORY_LOCATION_ID;

const sb = createFirestoreServerClient();
if (!sb) {
  console.error('Firebase admin not configured.');
  process.exit(1);
}

const [
  { data: assemblies, error: aErr },
  { data: setItems, error: sErr },
  { data: inv, error: iErr },
  { data: categories, error: cErr },
  { data: locations, error: lErr },
] = await Promise.all([
  sb.from('warehouse_assemblies').select('*'),
  sb.from('warehouse_set_items').select('*'),
  sb.from('warehouse_assembly_inventory').select('assembly_id, location_id, quantity'),
  sb.from('categories').select('id, name, parent_id'),
  sb.from('locations').select('id, name'),
]);
if (aErr || sErr || iErr || cErr || lErr) {
  console.error(aErr || sErr || iErr || cErr || lErr);
  process.exit(1);
}

const floor2 = (locations || []).find((l) => String(l.name || '').trim() === 'Warehouse Floor 2');
const FLOOR2 = floor2?.id || '';

const catById = new Map((categories || []).map((c) => [String(c.id), c]));
function categoryPath(id) {
  const names = [];
  let cur = catById.get(String(id || ''));
  const seen = new Set();
  while (cur && !seen.has(String(cur.id))) {
    seen.add(String(cur.id));
    names.unshift(String(cur.name || '').trim());
    cur = cur.parent_id ? catById.get(String(cur.parent_id)) : null;
  }
  return names.filter(Boolean).join(' / ');
}
function isSeaterCategory(path, name) {
  const blob = `${path} ${name}`.toLowerCase();
  return /\bseater/.test(blob) || /\brecliner/.test(blob) || /\blounge chair/.test(blob);
}

function qtyAt(id, loc) {
  if (!loc) return 0;
  const row = (inv || []).find(
    (r) => String(r.assembly_id) === String(id) && String(r.location_id) === String(loc),
  );
  return Math.max(0, Math.floor(Number(row?.quantity) || 0));
}

const factoryCompIds = collectFactorySetComponentAssemblyIds(setItems, FLOOR1);
const anyCompIds = collectSetComponentAssemblyIds(setItems);
const recipes = expandWarehouseSetItemsRows(setItems || []);

function parentSets(componentId, locId = null) {
  return recipes
    .filter((r) => String(r.component_assembly_id) === String(componentId)
      && (!locId || String(r.location_id) === String(locId)))
    .map((r) => {
      const setAsm = (assemblies || []).find((a) => String(a.id) === String(r.set_assembly_id));
      return {
        set_id: r.set_assembly_id,
        set_name: setAsm?.name || '',
        set_sku: setAsm?.family_sku || '',
        per_set: Number(r.quantity) || 1,
        location_id: r.location_id,
      };
    });
}

function reasonsFor(a) {
  const id = String(a.id);
  const reasons = [];
  const f1 = qtyAt(id, FLOOR1);
  const f2 = qtyAt(id, FLOOR2);
  const kitwe = qtyAt(id, KITWE_LOCATION_ID);
  if (isFarmCatalogAssembly(a)) reasons.push('farm_catalog_excluded_from_floors_hub');
  if (isStoreroomMaterialAssembly(a)) reasons.push('storeroom_material');
  if (isWarehouseSetAssembly(a)) reasons.push('is_set_row');
  if (factoryCompIds.has(id)) {
    reasons.push('hidden_on_floor1_portal_as_factory_set_component');
  }
  if (anyCompIds.has(id) && !factoryCompIds.has(id)) {
    reasons.push('kitwe_or_other_set_component_delivery_may_hide_if_leftover_zero');
  }
  if (f1 <= 0 && !assemblyListsOnFloorsWhenZero(a) && !factoryCompIds.has(id)) {
    reasons.push('floor1_qty_zero_not_listed');
  }
  const pktList = [];
  if (!isWarehouseSetAssembly(a) && !isCompleteCatalogProduct(a, pktList)) {
    reasons.push('incomplete_catalog_product');
  }
  return { reasons, f1, f2, kitwe };
}

function summarize(a) {
  const id = String(a.id);
  const path = categoryPath(a.category_id);
  const { reasons, f1, f2, kitwe } = reasonsFor(a);
  return {
    id,
    sku: a.family_sku || '',
    name: a.name || '',
    item_kind: a.item_kind || 'product',
    inventory_mode: a.inventory_mode || '',
    category_id: a.category_id || '',
    category: path || '(uncategorized)',
    image_url: readWarehouseFloor1DisplayImageUrl(a) || a.image_url || a.thumbnail_url || '',
    floor1_qty: f1,
    floor2_qty: f2,
    kitwe_qty: kitwe,
    list_on_floors_when_zero: assemblyListsOnFloorsWhenZero(a),
    farm_catalog: isFarmCatalogAssembly(a),
    factory_set_component: factoryCompIds.has(id),
    any_set_component: anyCompIds.has(id),
    factory_parent_sets: parentSets(id, FLOOR1),
    other_parent_sets: parentSets(id).filter((p) => String(p.location_id) !== String(FLOOR1)),
    reasons,
    metadata_flags: {
      kitwe_portal_listed: a.metadata?.kitwe_portal_listed === true,
      kitwe_portal_set: a.metadata?.kitwe_portal_set === true,
      list_on_floors_when_zero: a.metadata?.list_on_floors_when_zero === true,
      farm_catalog: a.metadata?.farm_catalog === true,
    },
  };
}

const skuKey = TARGET_SKU.toLowerCase();
const targetHits = (assemblies || []).filter((a) => String(a.family_sku || '').toUpperCase() === TARGET_SKU
  || String(a.family_sku || '').toLowerCase().includes(skuKey.toLowerCase())
  || String(a.id) === TARGET_SKU);

const seaterProducts = (assemblies || []).filter((a) => {
  if (isWarehouseSetAssembly(a)) return false;
  const path = categoryPath(a.category_id);
  return isSeaterCategory(path, a.name);
});

const missingFloor1Portal = seaterProducts.filter((a) => {
  const { reasons, f1 } = reasonsFor(a);
  const hidden = reasons.includes('hidden_on_floor1_portal_as_factory_set_component')
    || reasons.includes('farm_catalog_excluded_from_floors_hub')
    || reasons.includes('floor1_qty_zero_not_listed')
    || reasons.includes('incomplete_catalog_product')
    || reasons.includes('storeroom_material');
  return hidden && (f1 > 0 || factoryCompIds.has(String(a.id)) || anyCompIds.has(String(a.id)));
});

const hiddenDespiteFloor1Stock = seaterProducts.filter((a) => {
  const { reasons, f1 } = reasonsFor(a);
  return f1 > 0 && (
    reasons.includes('hidden_on_floor1_portal_as_factory_set_component')
    || reasons.includes('farm_catalog_excluded_from_floors_hub')
  );
});

const visibleFloor1 = seaterProducts.filter((a) => {
  const { reasons, f1 } = reasonsFor(a);
  if (reasons.includes('hidden_on_floor1_portal_as_factory_set_component')) return false;
  if (reasons.includes('farm_catalog_excluded_from_floors_hub')) return false;
  if (reasons.includes('storeroom_material')) return false;
  return f1 > 0 || assemblyListsOnFloorsWhenZero(a);
});

const report = {
  target_sku: TARGET_SKU,
  floor1_location_id: FLOOR1,
  floor2_location_id: FLOOR2,
  counts: {
    seater_products: seaterProducts.length,
    visible_on_floor1_portal: visibleFloor1.length,
    hidden_despite_floor1_stock: hiddenDespiteFloor1Stock.length,
    missing_or_hidden_seaters: missingFloor1Portal.length,
  },
  target: targetHits.map(summarize),
  hidden_despite_floor1_stock: hiddenDespiteFloor1Stock.map(summarize)
    .sort((a, b) => a.name.localeCompare(b.name)),
  all_hidden_seater_products: missingFloor1Portal.map(summarize)
    .sort((a, b) => a.name.localeCompare(b.name)),
};

const outPath = 'scripts/.inspect-missing-floor1-seaters.json';
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  target_sku: TARGET_SKU,
  target_hits: report.target.length,
  counts: report.counts,
  outPath,
  target: report.target.map((t) => ({
    sku: t.sku,
    name: t.name,
    category: t.category,
    floor1_qty: t.floor1_qty,
    floor2_qty: t.floor2_qty,
    kitwe_qty: t.kitwe_qty,
    factory_set_component: t.factory_set_component,
    reasons: t.reasons,
    factory_parent_sets: t.factory_parent_sets,
    image_url: t.image_url,
  })),
}, null, 2));
