import db from '../dataClient';
import { KITWE_LOCATION_ID } from '../constants/warehouseShowroomLocations';
import { normalizeWarehouseSkuKey } from '../utils/warehouseAssemblyMath';
import { normalizeWarehouseProductSku } from '../utils/warehouseScanResolver';
import { isWarehouseProductAssembly } from './warehouseCatalogHierarchy';
import { isWarehouseSetAssembly } from './warehouseSetMath';
import { kitweComponentQtyForSetQty, kitweQtyByAssembly } from './kitweSetStock';
import { expandWarehouseSetItemsRows } from './warehouseSetItems';
import {
  deleteWarehouseAssembly,
  ensureWarehouseFloorInventoryZeros,
  saveWarehouseAssembly,
  setWarehouseAssemblyQuantity,
  uploadWarehouseAssemblyImage,
  WAREHOUSE_INVENTORY_MODE,
} from '../services/warehouseCatalog';
import { isFarmCatalogAssembly } from './farmWarehouseCatalogView';
import {
  pickSkuFamilyFloor1CatalogImageSource,
  readWarehouseFloor1DisplayImageUrl,
} from './warehouseFloor1CatalogImage';
import { ensureRetailProductForKitweAssembly, saveKitweAssemblyLocationPrice } from './kitweAssemblyRetailPricing';
import { upsertInventoryQuantity } from './inventoryApi';

export function assemblyEnabledAtKitwe(assemblyId, assemblyLocations) {
  return (assemblyLocations || []).some(
    (row) => String(row.assembly_id) === String(assemblyId)
      && String(row.location_id) === KITWE_LOCATION_ID,
  );
}

/** @deprecated Portal-wide list — use filterKitweFactoryDeliveredProducts on /kitwe-products */
export function listKitwePortalProductAssemblies(assemblies, assemblyInventory, assemblyLocations) {
  const qtyByAssembly = kitweQtyByAssembly(assemblyInventory);
  return (assemblies || [])
    .filter((a) => isWarehouseProductAssembly(a) && !isWarehouseSetAssembly(a))
    .filter((a) => {
      const aid = String(a.id);
      if ((qtyByAssembly.get(aid) ?? 0) > 0) return true;
      return assemblyEnabledAtKitwe(aid, assemblyLocations);
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function findWarehouseAssemblyByFamilySku(familySku) {
  const key = normalizeWarehouseSkuKey(normalizeWarehouseProductSku(familySku));
  if (!key) return null;
  const { data, error } = await db.from('warehouse_assemblies').select('*');
  if (error) throw new Error(error.message || 'Failed to look up warehouse SKU');
  return (data || []).find(
    (row) => !isFarmCatalogAssembly(row)
      && !isWarehouseSetAssembly(row)
      && normalizeWarehouseSkuKey(row.family_sku) === key,
  ) || null;
}

function namesEqual(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

async function findWarehouseAssemblyByExactName(name) {
  const needle = String(name || '').trim();
  if (!needle) return null;
  const { data, error } = await db.from('warehouse_assemblies').select('*');
  if (error) throw new Error(error.message || 'Failed to look up warehouse name');
  return (data || []).find(
    (row) => !isFarmCatalogAssembly(row)
      && !isWarehouseSetAssembly(row)
      && namesEqual(row.name, needle),
  ) || null;
}

async function copyFloor1CatalogImageIfMissing(assembly) {
  if (!assembly?.id) return assembly;
  if (readWarehouseFloor1DisplayImageUrl(assembly)) return assembly;
  const { data: peers, error } = await db.from('warehouse_assemblies').select(
    'id, family_sku, image_url, thumbnail_url, metadata',
  );
  if (error) return assembly;
  const pick = pickSkuFamilyFloor1CatalogImageSource(
    (peers || []).filter(
      (row) => normalizeWarehouseSkuKey(row.family_sku) === normalizeWarehouseSkuKey(assembly.family_sku),
    ),
  );
  if (!pick?.url) return assembly;
  const now = new Date().toISOString();
  await db.from('warehouse_assemblies').update({
    image_url: pick.url,
    updated_at: now,
  }).eq('id', assembly.id);
  return { ...assembly, image_url: pick.url };
}

async function attachKitweWarehouseProduct(assembly) {
  await db.from('warehouse_assembly_locations').upsert({
    assembly_id: assembly.id,
    location_id: KITWE_LOCATION_ID,
  }, { onConflict: 'assembly_id,location_id' });
  await ensureWarehouseFloorInventoryZeros(assembly.id);
  const withImage = await copyFloor1CatalogImageIfMissing(assembly);
  return withImage;
}

/**
 * Mirror Kitwe portal product in central Warehouse catalog at 0 qty when SKU is new.
 */
export async function ensureFactoryWarehouseAssemblyForKitweSku({
  name,
  familySku,
  categoryId,
  warehouseLocationId,
}) {
  const sku = normalizeWarehouseProductSku(familySku);
  if (!sku) throw new Error('Product SKU is required.');
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured.');

  const existing = await findWarehouseAssemblyByFamilySku(sku)
    || await findWarehouseAssemblyByExactName(name);
  if (existing) {
    const attached = await attachKitweWarehouseProduct(existing);
    return { assembly: attached, createdInWarehouse: false };
  }

  const saved = await saveWarehouseAssembly({
    name,
    family_sku: sku,
    category_id: categoryId || null,
    inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
    location_ids: [KITWE_LOCATION_ID],
    warehouse_location_id: warehouseLocationId,
    create_portal: 'kitwe-products',
  });

  await setWarehouseAssemblyQuantity(saved.id, warehouseLocationId, 0);
  const attached = await attachKitweWarehouseProduct(saved);

  const { data: fresh } = await db.from('warehouse_assemblies').select('*').eq('id', saved.id).maybeSingle();
  return { assembly: fresh || attached || { ...saved, id: saved.id }, createdInWarehouse: true };
}

export async function setKitwePortalProductStock(assembly, quantity) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!assembly?.id) throw new Error('Product not found.');
  await setWarehouseAssemblyQuantity(assembly.id, KITWE_LOCATION_ID, qty);
  const retail = await ensureRetailProductForKitweAssembly(assembly);
  if (retail?.id) {
    await upsertInventoryQuantity({
      productId: retail.id,
      locationId: KITWE_LOCATION_ID,
      quantity: qty,
    }, db);
  }
  return qty;
}

/** Sets built on /kitwe-products — not auto-mirrored from factory deliveries. */
export async function markKitwePortalSet(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) return;
  const { data: row, error: readErr } = await db
    .from('warehouse_assemblies')
    .select('metadata')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read set metadata');
  const prevMeta = row?.metadata || {};
  const now = new Date().toISOString();
  const { error } = await db.from('warehouse_assemblies').update({
    metadata: {
      ...prevMeta,
      kitwe_portal_set: true,
      kitwe_portal_set_at: prevMeta.kitwe_portal_set_at || now,
    },
    updated_at: now,
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to mark Kitwe portal set');
}

async function markAssemblyKitwePortalListed(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) return;
  const { data: row, error: readErr } = await db
    .from('warehouse_assemblies')
    .select('metadata')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read product metadata');
  const prevMeta = row?.metadata || {};
  const now = new Date().toISOString();
  const { error } = await db.from('warehouse_assemblies').update({
    metadata: {
      ...prevMeta,
      kitwe_portal_listed: true,
      kitwe_portal_listed_at: prevMeta.kitwe_portal_listed_at || now,
    },
    updated_at: now,
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to mark Kitwe portal product');
}

/** Remove a row from /kitwe-products (zero Kitwe stock; factory warehouse catalog unchanged). */
export async function removeFromKitweProductsCatalog(assembly) {
  const id = String(assembly?.id || '').trim();
  if (!id) throw new Error('Product not found.');
  const meta = assembly?.metadata || {};

  if (isWarehouseSetAssembly(assembly) && meta.kitwe_portal_set === true) {
    await deleteWarehouseAssembly(id);
    return;
  }

  await setKitwePortalProductStock(assembly, 0);

  const now = new Date().toISOString();
  const {
    kitwe_portal_listed: _listed,
    kitwe_portal_listed_at: _listedAt,
    kitwe_from_factory_delivery: _fromDelivery,
    kitwe_factory_delivery_at: _deliveryAt,
    kitwe_factory_delivery_units: _deliveryUnits,
    ...rest
  } = meta;
  const { error } = await db.from('warehouse_assemblies').update({
    metadata: {
      ...rest,
      kitwe_portal_removed_at: now,
    },
    updated_at: now,
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to remove from Kitwe catalog');
}

export async function createKitwePortalProduct({
  name,
  familySku,
  categoryId,
  kitweQty,
  warehouseLocationId,
  price,
  promotionalPrice,
  imageFile,
}) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName) throw new Error('Product name is required.');

  const { assembly } = await ensureFactoryWarehouseAssemblyForKitweSku({
    name: trimmedName,
    familySku,
    categoryId,
    warehouseLocationId,
  });

  const qty = Math.max(0, Math.floor(Number(kitweQty) || 0));
  await setKitwePortalProductStock(assembly, qty);
  await markAssemblyKitwePortalListed(assembly.id);

  const hasPrice = !(price === '' || price == null)
    || !(promotionalPrice === '' || promotionalPrice == null);
  if (hasPrice) {
    await saveKitweAssemblyLocationPrice(assembly, {
      price,
      promotionalPrice,
    });
  }

  if (imageFile) {
    await uploadWarehouseAssemblyImage(assembly.id, imageFile);
  }

  const { data: fresh } = await db.from('warehouse_assemblies').select('*').eq('id', assembly.id).maybeSingle();
  return fresh || assembly;
}

/**
 * /kitwe-products set qty: write the set, then set each Kitwe component to
 * set qty × qty-per-set (increase and decrease).
 */
export async function saveKitwePortalSetStock(setAssembly, targetUnits) {
  const target = Math.max(0, Math.floor(Number(targetUnits) || 0));
  if (!setAssembly?.id) throw new Error('Set not found.');

  const { data: setItems, error: siErr } = await db
    .from('warehouse_set_items')
    .select('*')
    .eq('set_assembly_id', setAssembly.id)
    .eq('location_id', KITWE_LOCATION_ID);
  if (siErr) throw new Error(siErr.message || 'Failed to load set recipe');
  const recipe = expandWarehouseSetItemsRows(setItems || []);
  if (!recipe.length) {
    throw new Error('This set has no recipe at Kitwe — add products to the set first.');
  }

  const componentIds = [...new Set(
    recipe.map((line) => String(line.component_assembly_id || '').trim()).filter(Boolean),
  )];
  const { data: components, error: cErr } = await db
    .from('warehouse_assemblies')
    .select('*')
    .in('id', componentIds);
  if (cErr) throw new Error(cErr.message || 'Failed to load set components');
  const byId = new Map((components || []).map((row) => [String(row.id), row]));

  for (const line of recipe) {
    const componentId = String(line.component_assembly_id || '').trim();
    const assembly = byId.get(componentId);
    if (!assembly) throw new Error('Set recipe references a missing product.');
    const perSet = Math.max(1, Math.floor(Number(line.quantity) || 1));
    await setKitwePortalProductStock(assembly, kitweComponentQtyForSetQty(target, perSet));
  }

  await setKitwePortalProductStock(setAssembly, target);
  return target;
}

/** Update per-set component qty on Kitwe recipe (warehouse_set_items at Kitwe). */
export async function saveKitwePortalSetRecipeQuantities(setAssemblyId, lines = []) {
  const setId = String(setAssemblyId || '').trim();
  if (!setId) throw new Error('Set not found.');
  const now = new Date().toISOString();
  const rows = (lines || [])
    .map((line) => {
      const componentId = String(line?.component_assembly_id || '').trim();
      if (!componentId) return null;
      return {
        location_id: KITWE_LOCATION_ID,
        set_assembly_id: setId,
        component_assembly_id: componentId,
        quantity: Math.max(1, Math.floor(Number(line?.quantity) || 1)),
        updated_at: now,
      };
    })
    .filter(Boolean);
  if (!rows.length) throw new Error('Set has no components to save.');
  const { error } = await db.from('warehouse_set_items').upsert(rows, {
    onConflict: 'location_id,set_assembly_id,component_assembly_id',
  });
  if (error) throw new Error(error.message || 'Failed to save set recipe quantities');
}
