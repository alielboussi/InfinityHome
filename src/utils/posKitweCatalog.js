import db from '../dataClient';
import { KITWE_LOCATION_ID } from '../constants/warehouseShowroomLocations';
import { isKitweCatalogLooseAssembly } from './kitweCatalogComponentVisibility';
import { isWarehouseSetAssembly } from './warehouseSetMath';
import {
  computeKitweSetBuildableQty,
  filterKitweCatalogProducts,
  isKitweProductsPortalAssembly,
  kitweQtyByAssembly,
  listKitweWarehouseSets,
} from './kitweSetStock';
import { expandWarehouseSetItemsRows } from './warehouseSetItems';
import {
  applyKitweAssemblyPosPricing,
  loadRetailProductsForAssemblies,
  resolveRetailProductForAssembly,
} from './kitweAssemblyRetailPricing';
import { buildProductLocationPriceMap } from './locationPricing';
import { normalizeCatalogNameForLabel } from './priceLabelFormatters';
import { normalizeWarehouseProductSku } from './warehouseScanResolver';

/**
 * Warehouse assemblies with Kitwe assembly_inventory — same eligibility as /kitwe-products (not Floor 1/2 catalog).
 */
export async function fetchKitweWarehousePosCatalog(locationId, options = {}) {
  const locId = String(locationId || KITWE_LOCATION_ID);
  const productLocationPriceMap = options.productLocationPriceMap
    || buildProductLocationPriceMap(options.productLocationPrices || []);

  const [
    { data: assemblies, error: aErr },
    { data: inv, error: iErr },
    { data: setItems, error: sErr },
    { data: categories, error: cErr },
  ] = await Promise.all([
    db.from('warehouse_assemblies').select(
      'id, name, family_sku, image_url, item_kind, category_id, retail_product_id, metadata',
    ),
    db.from('warehouse_assembly_inventory').select('assembly_id, quantity, location_id'),
    db.from('warehouse_set_items').select('*'),
    db.from('categories').select('id, name'),
  ]);
  if (aErr) throw aErr;
  if (iErr) throw iErr;
  if (sErr) throw sErr;
  if (cErr) throw cErr;

  const categoriesById = new Map((categories || []).map((c) => [String(c.id), c.name]));
  const retailIndex = await loadRetailProductsForAssemblies(assemblies, options.retailProducts || []);
  const qtyByAssembly = kitweQtyByAssembly(inv || []);
  const products = [];
  const sets = [];

  const assemblyById = new Map((assemblies || []).map((a) => [String(a.id), a]));

  const eligibleProducts = filterKitweCatalogProducts(assemblies, inv, setItems);
  const kitweSetAssemblies = listKitweWarehouseSets(assemblies, setItems, inv);
  const setAssemblyIds = new Set(kitweSetAssemblies.map((a) => String(a.id)));
  const setSkus = new Set(
    kitweSetAssemblies.map((a) => posCatalogSkuKey({ sku: a.family_sku })).filter(Boolean),
  );
  eligibleProducts.forEach((a) => {
    if (setAssemblyIds.has(String(a.id))) return;
    if (setSkus.has(posCatalogSkuKey({ sku: a.family_sku }))) return;
    const stock = qtyByAssembly.get(String(a.id)) || 0;
    if (stock <= 0) return;
    products.push(applyKitweAssemblyPosPricing({
      assembly: a,
      stock,
      locationId: locId,
      productLocationPriceMap,
      retailIndex,
      categoriesById,
      isSet: false,
    }));
  });

  kitweSetAssemblies.forEach((setAsm) => {
    const buildable = computeKitweSetBuildableQty(setAsm.id, setItems, qtyByAssembly);
    if (buildable <= 0) return;
    const kitweComponents = expandWarehouseSetItemsRows(setItems || [])
      .filter(
        (row) => String(row.set_assembly_id) === String(setAsm.id)
          && String(row.location_id) === KITWE_LOCATION_ID,
      )
      .map((row) => {
        const comp = assemblyById.get(String(row.component_assembly_id));
        const retail = comp ? resolveRetailProductForAssembly(comp, retailIndex) : null;
        return {
          component_assembly_id: row.component_assembly_id,
          per_set: Math.max(1, Number(row.quantity) || 1),
          name: comp?.name || '',
          sku: comp?.family_sku || '',
          retail_product_id: retail?.id || comp?.retail_product_id || null,
          stock: qtyByAssembly.get(String(row.component_assembly_id)) ?? 0,
        };
      });
    sets.push(applyKitweAssemblyPosPricing({
      assembly: setAsm,
      stock: buildable,
      locationId: locId,
      productLocationPriceMap,
      retailIndex,
      categoriesById,
      isSet: true,
      kitweComponents,
    }));
  });

  return { products, sets };
}

/** Kitwe POS product row — hide set recipe components unless marked loose (same as /kitwe-products). */
export function shouldShowKitweCatalogProductRow(assembly, qtyByAssembly, hiddenComponentIds) {
  if (!assembly?.id || isWarehouseSetAssembly(assembly)) return false;
  const id = String(assembly.id);
  if (hiddenComponentIds?.has(id) && !isKitweCatalogLooseAssembly(assembly)) return false;
  if (!isKitweProductsPortalAssembly(assembly, qtyByAssembly)) return false;
  const stock = qtyByAssembly.get(id) || 0;
  return stock > 0 || isKitweCatalogLooseAssembly(assembly);
}

/** @deprecated use fetchKitweWarehousePosCatalog */
export async function fetchKitweWarehousePosProducts(locationId, options) {
  const { products } = await fetchKitweWarehousePosCatalog(locationId, options);
  return products;
}

/**
 * Kitwe POS: Products List (legacy migration) + warehouse catalog rows.
 * SKUs are intentionally different between the two during migration; Kitwe warehouse becomes the sole source of truth later.
 */
export function mergePosCatalogProducts(legacyProducts, kitweWarehouseProducts) {
  const kitweRetailIds = new Set(
    (kitweWarehouseProducts || [])
      .map((p) => String(p.retail_product_id || '').trim())
      .filter(Boolean),
  );
  const kitweSkus = new Set(
    (kitweWarehouseProducts || []).map(posCatalogSkuKey).filter(Boolean),
  );
  const kitweNames = new Set(
    (kitweWarehouseProducts || []).map(posCatalogNameKey).filter(Boolean),
  );
  const legacy = (legacyProducts || [])
    .filter((p) => !kitweRetailIds.has(String(p.id)))
    .filter((p) => {
      const sku = posCatalogSkuKey(p);
      const name = posCatalogNameKey(p);
      if (sku && kitweSkus.has(sku)) return false;
      if (name && kitweNames.has(name)) return false;
      return true;
    })
    .map((p) => ({
      ...p,
      posCatalogSource: p.posCatalogSource || 'products_list',
    }));
  const kitwe = (kitweWarehouseProducts || []).map((p) => ({
    ...p,
    posCatalogSource: p.posCatalogSource || 'kitwe_warehouse',
  }));
  return [...legacy, ...kitwe];
}

function posCatalogSkuKey(item) {
  return String(
    normalizeWarehouseProductSku(item?.sku || item?.family_sku || '') || '',
  ).trim().toLowerCase();
}

function posCatalogNameKey(item) {
  return normalizeCatalogNameForLabel(item?.combo_name || item?.name || '');
}

/**
 * One POS card per SKU / set name: warehouse set wins over a product or Products List combo.
 */
export function dedupeKitwePosGrid(products, sets) {
  const list = Array.isArray(sets) ? sets : [];
  const kitweSets = list.filter(
    (s) => s?.kitweWarehouseSet === true || s?.posCatalogSource === 'kitwe_warehouse',
  );
  const comboSets = list.filter((s) => !kitweSets.includes(s));

  const occupiedSku = new Set(kitweSets.map(posCatalogSkuKey).filter(Boolean));
  const occupiedName = new Set(kitweSets.map(posCatalogNameKey).filter(Boolean));

  const productsOut = [];
  const kitweFirst = [
    ...(products || []).filter((p) => p?.posCatalogSource === 'kitwe_warehouse'),
    ...(products || []).filter((p) => p?.posCatalogSource !== 'kitwe_warehouse'),
  ];
  for (const p of kitweFirst) {
    const sku = posCatalogSkuKey(p);
    const name = posCatalogNameKey(p);
    if (sku && occupiedSku.has(sku)) continue;
    if (name && occupiedName.has(name)) continue;
    if (sku) occupiedSku.add(sku);
    if (name) occupiedName.add(name);
    productsOut.push(p);
  }

  const setsOut = [...kitweSets];
  for (const s of comboSets) {
    const sku = posCatalogSkuKey(s);
    const name = posCatalogNameKey(s);
    if (sku && occupiedSku.has(sku)) continue;
    if (name && occupiedName.has(name)) continue;
    if (sku) occupiedSku.add(sku);
    if (name) occupiedName.add(name);
    setsOut.push(s);
  }
  return { products: productsOut, sets: setsOut };
}

export async function fetchKitweSetComponentLines(setAssemblyId) {
  const { data: setItems } = await db.from('warehouse_set_items').select('*');
  return expandWarehouseSetItemsRows(setItems || []).filter(
    (row) => String(row.set_assembly_id) === String(setAssemblyId)
      && String(row.location_id) === KITWE_LOCATION_ID,
  );
}

export function isKitwePosCatalogRow(item) {
  return item?.posCatalogSource === 'kitwe_warehouse'
    || String(item?.id || '').startsWith('kitwe-wh-')
    || String(item?.id || '').startsWith('kitwe-set-');
}