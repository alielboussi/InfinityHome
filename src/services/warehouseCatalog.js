import defaultDb from '../dataClient';
import {
  applyOpeningInventoryIfSafe as defaultApplyOpeningInventoryIfSafe,
  createDocIfAbsent as defaultCreateDocIfAbsent,
} from '../db/firestoreAdapter';
import {
  getApplyOpeningInventoryIfSafe,
  getCreateDocIfAbsent,
  getWarehouseCatalogDb,
  setWarehouseCatalogPersistence as setCatalogPersistenceImpl,
} from '../utils/warehouseCatalogPersistence';
import {
  analyzeAssemblyPacketBom,
  normalizeWarehouseColorKey,
  normalizeWarehouseSkuKey,
  WAREHOUSE_INVENTORY_MODE,
} from '../utils/warehouseAssemblyMath';
import {
  isWarehouseSetRecipeLocation,
  warehouseCatalogAllowsSetCreate,
  WAREHOUSE_FACTORY_LOCATION_ID,
} from '../constants/warehouseShowroomLocations';
import { validateSetComponentAssembly } from '../utils/warehouseCatalogHierarchy';
import { expandWarehouseSetItemsRows } from '../utils/warehouseSetItems';
import {
  normalizeWarehousePacketScan,
  normalizeWarehouseProductSku,
  resolvePacketFromScan,
} from '../utils/warehouseScanResolver';
import { titleCaseWords } from '../utils/titleCaseWords';
import { resolveWarehouseLocation } from '../utils/resolveWarehouseLocation.js';
import {
  assertWarehouseProductQtyIncrementOnly,
  currentAssemblyWarehouseUnits,
  packetUpdatesForAssemblyTargetUnits,
} from '../utils/warehouseAssemblyProductQuantity.js';
import { assemblyDerivesWarehouseStockFromPackets } from '../utils/warehouseAssemblyMath';
import { generateNumericWarehouseSku16, generateRandomWarehouseSku16 } from '../utils/warehouseRandomSku';
import {
  generateSkuReservationOwner,
  hasExplicitStockField,
  omitUndefinedStockKeys,
  existingVariantBelongsToGroup,
  reservationIsConsumable,
  shouldWriteFarmQtyOnAssemblySave,
} from '../utils/warehouseSkuReservation';
import {
  WAREHOUSE_PRODUCT_GROUPS_TABLE,
  WAREHOUSE_SKU_RESERVATIONS_TABLE,
  mergeProductGroupMetadata,
  productGroupUpdatePatch,
  reservationsSafeToRelease,
  shouldDeleteNewParentGroup,
  variantDefinitionKey,
  readProductGroupId,
  WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE,
  canonicalVariantAssemblyId,
  childCreateRecordId,
  isAlreadyExistsError,
  findProductGroupPeer,
  authorizedCreateChildMatches,
  openingInventoryAlreadyApplied,
  isVariantCreationComplete,
  stripExternalTestHooks,
  warehouseProductGroupImageFolder,
  warehouseVariantImageFolder,
} from '../utils/warehouseProductGroups';
import { normalizeWarehousePacketNameKey } from '../utils/productionItemName';
import {
  mergeWarehouseFloor2WipFamilyImageMetadata,
  mergeWarehouseFloor2WipImageMetadata,
} from '../utils/warehouseFloor2WipImage.js';
import { cacheClear, cachePeek, cacheSet, PORTAL_SWR_TTL_MS } from '../utils/staleCache';
import { invalidateProductionPortalSnapshotCache } from '../utils/loadProductionPortalCatalogInputs.js';
import { buildWarehouseCategoryIndex } from '../utils/warehouseCategoryLookup.js';
import { resolveSeaterSetCoverImageUrl } from '../utils/warehouseSeaterSetCoverImage.js';
import { applyWarehouseSetQuantityFromRecipe } from '../utils/warehouseSetAssemblyQty.js';
import { WAREHOUSE_CATALOG_ROLE } from '../utils/warehouseAccessoryCatalog.js';
import { resolveWarehouseFloor2Location } from '../constants/warehouseFloorLocations.js';
import { resolveFarmGroupStockLocation } from '../constants/farmWarehouseLocations.js';
import {
  copyFloor2IdentityForFarmProduct,
  farmCatalogMetadata,
  findAssemblyBySkuInScope,
  isFarmCatalogAssembly,
  warehouseSkuInsertErrorMessage,
} from '../utils/farmWarehouseCatalogView.js';
import { normalizeFarmCatalogNumber } from '../utils/farmBoardCatalogNumber.js';
import {
  assembliesWithMatchingSkuFromList,
  pickSkuFamilyIdentitySource,
} from '../utils/warehouseSkuFamilyIdentity.js';
import {
  warehouseAssemblyDimensionKey,
  warehouseSkuDimensionClash,
} from '../utils/warehouseSkuDimensionVariants.js';
import { mergeAssemblyMetadataPreservingStoreroomPackaging } from '../utils/storeroomPackaging.js';
import { docIdForTable } from '../db/docIds.js';
import {
  applyCountryOfOriginToMetadata,
  assertAllSubmittedCountriesValid,
  assertNewCreationCountriesRequired,
  countryOfOriginFromPayload,
} from '../utils/countryOfOrigin.js';

let db = defaultDb;

function createAbsent(table, id, data) {
  return getCreateDocIfAbsent(defaultCreateDocIfAbsent)(table, id, data);
}

export function setWarehouseCatalogPersistence(opts = {}) {
  setCatalogPersistenceImpl(opts);
  db = getWarehouseCatalogDb(defaultDb);
}

const WAREHOUSE_CATALOG_CACHE_KEY = 'warehouse:catalog:v3';

export function invalidateWarehouseCatalogCache() {
  cacheClear(WAREHOUSE_CATALOG_CACHE_KEY);
  fetchWarehouseCatalog._inFlight = null;
  invalidateProductionPortalSnapshotCache();
  cacheClear('farm:catalog-list:v2');
  import('./carpentryCatalogApi.js')
    .then((mod) => mod.invalidateFarmCatalogList?.())
    .catch(() => {});
}

const ASSEMBLIES = 'warehouse_assemblies';
const PACKETS = 'warehouse_packets';
const INVENTORY = 'warehouse_packet_inventory';
const ASSEMBLY_LOCATIONS = 'warehouse_assembly_locations';
const COLORS = 'warehouse_colors';
const ASSEMBLY_COLORS = 'warehouse_assembly_colors';
const ASSEMBLY_INVENTORY = 'warehouse_assembly_inventory';
const ASSEMBLY_PACKETS = 'warehouse_assembly_packets';
const SET_ITEMS = 'warehouse_set_items';

export { WAREHOUSE_INVENTORY_MODE };

export const WAREHOUSE_ITEM_KIND = Object.freeze({
  PRODUCT: 'product',
  PACKET: 'packet',
  SET: 'set',
});

/** Floor 1 + Floor 2 inventory rows at qty 0 when missing (does not reduce existing stock). */
export async function ensureWarehouseFloorInventoryZeros(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) return;
  const { data: locRows } = await db.from('locations').select('id, name');
  const floor2Id = resolveWarehouseFloor2Location(locRows || [])?.id;
  const locIds = [WAREHOUSE_FACTORY_LOCATION_ID, floor2Id].map((v) => String(v || '').trim()).filter(Boolean);
  const unique = [...new Set(locIds)];
  const now = new Date().toISOString();
  for (const locationId of unique) {
    const docId = docIdForTable(ASSEMBLY_INVENTORY, {
      assembly_id: id,
      location_id: locationId,
    });
    const created = await createAbsent(ASSEMBLY_INVENTORY, docId, {
      assembly_id: id,
      location_id: locationId,
      quantity: 0,
      updated_at: now,
      opening_placeholder: true,
    });
    if (created.error && !isAlreadyExistsError(created.error)) {
      throw new Error(created.error.message || 'Failed to seed floor inventory');
    }
  }
}

async function markAssemblyListedOnFloorsWhenZero(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) return;
  const { data: row } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
  const prev = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  if (prev.list_on_floors_when_zero === true) return;
  await db.from(ASSEMBLIES).update({
    metadata: { ...prev, list_on_floors_when_zero: true },
    updated_at: new Date().toISOString(),
  }).eq('id', id);
}

export { resolveWarehouseLocation };

export function showroomLocations(locations, warehouseLocationId) {
  return (locations || []).filter(
    (loc) => warehouseLocationId == null || String(loc.id) !== String(warehouseLocationId),
  );
}

export async function fetchWarehouseCatalog(options = {}) {
  const { onCachedSnapshot } = options || {};
  const peek = cachePeek(WAREHOUSE_CATALOG_CACHE_KEY);
  if (peek && onCachedSnapshot) {
    try {
      onCachedSnapshot(peek);
    } catch {
      /* ignore snapshot handler errors */
    }
  }
  if (peek && !options?.forceFresh) {
    if (!fetchWarehouseCatalog._inFlight) {
      fetchWarehouseCatalog._inFlight = fetchWarehouseCatalogFresh()
        .then((data) => {
          cacheSet(WAREHOUSE_CATALOG_CACHE_KEY, data, PORTAL_SWR_TTL_MS);
          return data;
        })
        .finally(() => {
          fetchWarehouseCatalog._inFlight = null;
        });
    }
    return peek;
  }

  if (fetchWarehouseCatalog._inFlight) {
    return fetchWarehouseCatalog._inFlight;
  }

  fetchWarehouseCatalog._inFlight = fetchWarehouseCatalogFresh()
    .then((data) => {
      cacheSet(WAREHOUSE_CATALOG_CACHE_KEY, data, PORTAL_SWR_TTL_MS);
      return data;
    })
    .finally(() => {
      fetchWarehouseCatalog._inFlight = null;
    });

  return fetchWarehouseCatalog._inFlight;
}

async function fetchWarehouseCatalogFresh() {
  const [
    { data: assemblies, error: assembliesErr },
    { data: packets, error: packetsErr },
    { data: inventory, error: inventoryErr },
    { data: assemblyLocations, error: assemblyLocErr },
    { data: assemblyInventory, error: assemblyInvErr },
    { data: assemblyColors, error: assemblyColorsErr },
    { data: assemblyPackets, error: assemblyPacketsErr },
    { data: setItems, error: setItemsErr },
    { data: colors, error: colorsErr },
    { data: categories, error: categoriesErr },
    { data: locations, error: locationsErr },
  ] = await Promise.all([
    db.from(ASSEMBLIES).select('*').order('name', { ascending: true }),
    db.from(PACKETS).select('*').order('packet_number', { ascending: true }),
    db.from(INVENTORY).select('*'),
    db.from(ASSEMBLY_LOCATIONS).select('*'),
    db.from(ASSEMBLY_INVENTORY).select('*'),
    db.from(ASSEMBLY_COLORS).select('*'),
    db.from(ASSEMBLY_PACKETS).select('*'),
    db.from(SET_ITEMS).select('*'),
    db.from(COLORS).select('*').order('name', { ascending: true }),
    db.from('categories').select('id, name').order('name', { ascending: true }),
    db.from('locations').select('id, name, metadata').order('name', { ascending: true }),
  ]);

  if (assembliesErr) throw new Error(assembliesErr.message || 'Failed to load warehouse products');
  if (packetsErr) throw new Error(packetsErr.message || 'Failed to load warehouse packets');
  if (inventoryErr) throw new Error(inventoryErr.message || 'Failed to load warehouse inventory');
  if (assemblyLocErr) throw new Error(assemblyLocErr.message || 'Failed to load product locations');
  if (assemblyColorsErr) throw new Error(assemblyColorsErr.message || 'Failed to load product colors');
  if (assemblyPacketsErr) throw new Error(assemblyPacketsErr.message || 'Failed to load product packet links');
  if (setItemsErr) throw new Error(setItemsErr.message || 'Failed to load warehouse set lines');
  if (colorsErr) throw new Error(colorsErr.message || 'Failed to load variant colors');
  if (assemblyInvErr) throw new Error(assemblyInvErr.message || 'Failed to load finished stock');
  if (categoriesErr) throw new Error(categoriesErr.message || 'Failed to load categories');
  if (locationsErr) throw new Error(locationsErr.message || 'Failed to load locations');

  const warehouseLocation = resolveWarehouseLocation(locations, { packets });

  return {
    assemblies: assemblies || [],
    packets: packets || [],
    inventory: inventory || [],
    assemblyLocations: assemblyLocations || [],
    assemblyColors: assemblyColors || [],
    assemblyPackets: assemblyPackets || [],
    setItems: expandWarehouseSetItemsRows(setItems || []),
    assemblyInventory: assemblyInventory || [],
    colors: colors || [],
    categories: categories || [],
    locations: locations || [],
    warehouseLocationId: warehouseLocation?.id ?? null,
    warehouseLocationName: warehouseLocation?.name ?? 'Warehouse',
  };
}

/**
 * One SKU namespace: warehouse products, warehouse packets, and legacy products.
 */
export async function assertUniqueWarehouseSku(sku, {
  excludeAssemblyId,
  excludePacketId,
  linkedAssemblyId,
  linkedPacketIds,
  farmCatalog = false,
  uniqueSkuOnly = false,
  reservationOwner = '',
  crossCatalogSku = false,
  dim_length,
  dim_width,
  dim_height,
} = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) throw new Error('SKU is required');

  const familySku = normalizeWarehouseProductSku(sku);
  const packetSku = normalizeWarehousePacketScan(sku);
  const dimKey = warehouseAssemblyDimensionKey({ dim_length, dim_width, dim_height });
  const [
    { data: assemblies, error: aErr },
    { data: packets, error: pErr },
    { data: legacyProducts, error: lErr },
  ] = await Promise.all([
    familySku
      ? db.from(ASSEMBLIES).select('id, name, family_sku, metadata, dim_length, dim_width, dim_height').eq('family_sku', familySku)
      : Promise.resolve({ data: [], error: null }),
    packetSku
      ? db.from(PACKETS).select('id, name, sku').eq('sku', packetSku)
      : Promise.resolve({ data: [], error: null }),
    familySku
      ? db.from('products').select('id, name, sku').eq('sku', familySku)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to validate SKU');
  if (pErr) throw new Error(pErr.message || 'Failed to validate SKU');
  if (lErr) throw new Error(lErr.message || 'Failed to validate SKU');

  const isFarmMeta = (row) => {
    const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    return meta.farm_catalog === true || meta.farm_warehouse_product === true;
  };
  const productClash = (assemblies || []).find((row) => {
    if (!crossCatalogSku && (farmCatalog ? !isFarmMeta(row) : isFarmMeta(row))) return false;
    if (uniqueSkuOnly) {
      return normalizeWarehouseSkuKey(row.family_sku) === key
        && String(row.id) !== String(excludeAssemblyId || '');
    }
    return warehouseSkuDimensionClash(row, {
      skuKey: key,
      dimKey,
      excludeAssemblyId,
    });
  });
  if (productClash) {
    const linkedOk = linkedAssemblyId
      && String(productClash.id) === String(linkedAssemblyId)
      && normalizeWarehouseSkuKey(productClash.family_sku) === key;
    if (!linkedOk) {
      throw new Error(
        uniqueSkuOnly
          ? (farmCatalog
            ? `SKU already used by farm product "${productClash.name || productClash.family_sku}".`
            : `SKU already used by warehouse product "${productClash.name || productClash.family_sku}".`)
          : (farmCatalog
            ? `SKU already used by farm product "${productClash.name || productClash.family_sku}" with the same dimensions.`
            : `SKU already used by warehouse product "${productClash.name || productClash.family_sku}" with the same dimensions.`),
      );
    }
  }

  const excludedPacketIds = new Set(
    [excludePacketId, ...(linkedPacketIds || [])]
      .filter(Boolean)
      .map(String),
  );
  const packetClash = (packets || []).find(
    (row) => normalizeWarehouseSkuKey(row.sku) === key
      && !excludedPacketIds.has(String(row.id)),
  );
  if (!farmCatalog && packetClash) {
    throw new Error(`SKU already used by warehouse packet "${packetClash.name || packetClash.sku}".`);
  }

  if (!farmCatalog) {
    const legacyClash = (legacyProducts || []).find(
      (row) => normalizeWarehouseSkuKey(row.sku) === key,
    );
    if (legacyClash) {
      throw new Error(`SKU already used by catalog product "${legacyClash.name || legacyClash.sku}".`);
    }
  }

  const { data: reserved, error: rErr } = await db
    .from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
    .select('id, committed_assembly_id, owner_id, reservation_owner')
    .eq('id', familySku)
    .maybeSingle();
  if (rErr) throw new Error(rErr.message || 'Failed to validate SKU reservation');
  if (reserved?.id && !reservationIsConsumable(reserved, {
    owner: reservationOwner,
    excludeAssemblyId,
  })) {
    throw new Error(`SKU already reserved ("${familySku}").`);
  }
}

const farmDuplicateInFlight = new Map();

/** Copy a farm catalog product onto a new SKU (same details, stock starts at 0). */
export async function duplicateFarmCatalogAssembly(sourceId) {
  const sid = String(sourceId || '').trim();
  if (!sid) throw new Error('Product is required.');
  const pending = farmDuplicateInFlight.get(sid);
  if (pending) return pending;
  const run = duplicateFarmCatalogAssemblyOnce(sid).finally(() => {
    farmDuplicateInFlight.delete(sid);
  });
  farmDuplicateInFlight.set(sid, run);
  return run;
}

async function duplicateFarmCatalogAssemblyOnce(sid) {
  const { data: source, error } = await db.from(ASSEMBLIES).select('*').eq('id', sid).maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product');
  if (!source || !isFarmCatalogAssembly(source)) {
    throw new Error('Farm product not found.');
  }
  const familySku = await generateUniqueWarehouseSku();
  const now = new Date().toISOString();
  const row = {
    name: source.name,
    turkish_name: source.turkish_name || null,
    family_sku: familySku,
    category_id: source.category_id || null,
    item_kind: source.item_kind || WAREHOUSE_ITEM_KIND.PRODUCT,
    inventory_mode: source.inventory_mode || WAREHOUSE_INVENTORY_MODE.FINISHED,
    packet_count: source.packet_count ?? null,
    has_color_variants: source.has_color_variants === true,
    units_per_carton: source.units_per_carton ?? 1,
    image_url: source.image_url || null,
    thumbnail_url: source.thumbnail_url || null,
    dim_length: source.dim_length ?? null,
    dim_width: source.dim_width ?? null,
    dim_height: source.dim_height ?? null,
    metadata: farmCatalogMetadata(
      source.metadata && typeof source.metadata === 'object' ? source.metadata : {},
    ),
    created_at: now,
    updated_at: now,
  };
  let { data: created, error: insErr } = await db.from(ASSEMBLIES).insert(row).select('*').single();
  if (insErr && /turkish_name|thumbnail_url|has_color_variants/i.test(String(insErr.message || ''))) {
    const slim = { ...row };
    delete slim.turkish_name;
    delete slim.thumbnail_url;
    delete slim.has_color_variants;
    ({ data: created, error: insErr } = await db.from(ASSEMBLIES).insert(slim).select('*').single());
  }
  if (insErr) {
    throw new Error(warehouseSkuInsertErrorMessage(insErr, { farmCatalog: true }));
  }
  const { data: colorRows } = await db
    .from(ASSEMBLY_COLORS)
    .select('color_id')
    .eq('assembly_id', sid);
  const colorIds = [...new Set((colorRows || []).map((c) => String(c.color_id || '').trim()).filter(Boolean))];
  if (colorIds.length) {
    await syncAssemblyColors(created.id, colorIds);
  }
  invalidateWarehouseCatalogCache();
  return created;
}

const catalogDuplicateInFlight = new Map();

/** Copy a Floor 1 / Floor 2 catalog product onto a new SKU (stock starts at 0). */
export async function duplicateWarehouseCatalogAssembly(sourceId) {
  const sid = String(sourceId || '').trim();
  if (!sid) throw new Error('Product is required.');
  const pending = catalogDuplicateInFlight.get(sid);
  if (pending) return pending;
  const run = duplicateWarehouseCatalogAssemblyOnce(sid).finally(() => {
    catalogDuplicateInFlight.delete(sid);
  });
  catalogDuplicateInFlight.set(sid, run);
  return run;
}

async function duplicateWarehouseCatalogAssemblyOnce(sid) {
  const { data: source, error } = await db.from(ASSEMBLIES).select('*').eq('id', sid).maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product');
  if (!source) throw new Error('Product not found.');
  if (isFarmCatalogAssembly(source)) {
    return duplicateFarmCatalogAssemblyOnce(sid);
  }
  const familySku = await generateUniqueWarehouseSku();
  const now = new Date().toISOString();
  const meta = source.metadata && typeof source.metadata === 'object' ? { ...source.metadata } : {};
  const row = {
    name: source.name,
    turkish_name: source.turkish_name || null,
    family_sku: familySku,
    category_id: source.category_id || null,
    item_kind: source.item_kind || WAREHOUSE_ITEM_KIND.PRODUCT,
    inventory_mode: source.inventory_mode || WAREHOUSE_INVENTORY_MODE.FINISHED,
    packet_count: source.packet_count ?? null,
    has_color_variants: source.has_color_variants === true,
    units_per_carton: source.units_per_carton ?? 1,
    image_url: source.image_url || null,
    thumbnail_url: source.thumbnail_url || null,
    dim_length: source.dim_length ?? null,
    dim_width: source.dim_width ?? null,
    dim_height: source.dim_height ?? null,
    metadata: meta,
    created_at: now,
    updated_at: now,
  };
  let { data: created, error: insErr } = await db.from(ASSEMBLIES).insert(row).select('*').single();
  if (insErr && /turkish_name|thumbnail_url|has_color_variants/i.test(String(insErr.message || ''))) {
    const slim = { ...row };
    delete slim.turkish_name;
    delete slim.thumbnail_url;
    delete slim.has_color_variants;
    ({ data: created, error: insErr } = await db.from(ASSEMBLIES).insert(slim).select('*').single());
  }
  if (insErr) {
    throw new Error(warehouseSkuInsertErrorMessage(insErr, { farmCatalog: false }));
  }
  const { data: colorRows } = await db
    .from(ASSEMBLY_COLORS)
    .select('color_id')
    .eq('assembly_id', sid);
  const colorIds = [...new Set((colorRows || []).map((c) => String(c.color_id || '').trim()).filter(Boolean))];
  if (colorIds.length) {
    await syncAssemblyColors(created.id, colorIds);
  }
  invalidateWarehouseCatalogCache();
  return created;
}

/** 16-char random SKU unique across warehouse products, packets, and legacy products. */
export async function generateUniqueWarehouseSku(options = {}) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const sku = generateRandomWarehouseSku16();
    try {
      await assertUniqueWarehouseSku(sku, { ...options, uniqueSkuOnly: true });
      return sku;
    } catch (err) {
      const msg = String(err?.message || '');
      if (!msg.toLowerCase().includes('already used')) {
        throw err;
      }
    }
  }
  throw new Error('Could not generate a unique SKU. Try again.');
}

async function releaseSkuReservation(sku, owner) {
  const id = String(sku || '');
  if (!id) return;
  const { data, error } = await db.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
    .select('committed_assembly_id, owner_id, reservation_owner')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to read SKU reservation');
  if (!data) return;
  if (data.committed_assembly_id) return;
  if (!reservationIsConsumable(data, { owner })) return;
  const { error: delErr } = await db.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).delete().eq('id', id);
  if (delErr) throw new Error(delErr.message || 'Failed to release SKU reservation');
}

async function commitSkuReservation(sku, assemblyId, owner) {
  const id = String(sku || '');
  if (!id || !assemblyId) return;
  const { data, error } = await db.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
    .select('committed_assembly_id, owner_id, reservation_owner')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to read SKU reservation');
  if (data && !reservationIsConsumable(data, { owner, excludeAssemblyId: assemblyId })) {
    throw new Error(`SKU already reserved ("${id}").`);
  }
  const { error: updErr } = await db.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).update({
    committed_assembly_id: String(assemblyId),
    committed_at: new Date().toISOString(),
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to commit SKU reservation');
}

/** 16-digit numeric SKU reserved atomically for new product variants. */
export async function generateUniqueNumericWarehouseSku(options = {}) {
  const reservationOwner = String(options.reservationOwner || '').trim();
  if (!reservationOwner) throw new Error('SKU reservation owner is required');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const sku = generateNumericWarehouseSku16();
    const reserved = await createAbsent(WAREHOUSE_SKU_RESERVATIONS_TABLE, sku, {
      sku,
      owner_id: reservationOwner,
      created_at: new Date().toISOString(),
    });
    if (reserved.error) {
      if (String(reserved.error.message || '').includes('ALREADY_EXISTS')
        || reserved.error.code === 'already-exists') {
        continue;
      }
      throw new Error(reserved.error.message || 'Failed to reserve SKU');
    }
    try {
      await assertUniqueWarehouseSku(sku, {
        ...options,
        uniqueSkuOnly: true,
        crossCatalogSku: true,
        reservationOwner,
      });
      return sku;
    } catch (err) {
      await releaseSkuReservation(sku, reservationOwner);
      const msg = String(err?.message || '');
      if (!msg.toLowerCase().includes('already used') && !msg.toLowerCase().includes('already reserved')) {
        throw err;
      }
    }
  }
  throw new Error('Could not generate a unique variant SKU. Try again.');
}

export async function saveWarehouseProductGroup(payload, { id } = {}) {
  const name = String(payload?.name || '').trim();
  if (!name) throw new Error('Product name is required');
  const now = new Date().toISOString();
  if (id) {
    const { data: existing, error: readErr } = await db
      .from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message || 'Failed to load product');
    if (!existing?.id) throw new Error('Product group not found');
    const patch = productGroupUpdatePatch(existing, payload);
    const { error } = await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).update(patch).eq('id', id);
    if (error) throw new Error(error.message || 'Failed to update product');
    const { data: saved, error: savedErr } = await db
      .from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (savedErr) throw new Error(savedErr.message || 'Failed to reload product');
    return saved || { ...existing, ...patch, id };
  }
  const row = {
    name,
    category_id: payload?.category_id || null,
    image_url: payload?.image_url || null,
    description: String(payload?.description || '').trim() || null,
    catalog_scope: String(payload?.catalog_scope || payload?.create_portal || '').trim() || null,
    active: payload?.active !== false,
    updated_at: now,
    created_at: now,
  };
  const operationId = String(payload?.create_operation_id || '').trim();
  if (operationId) {
    const { data: byId } = await db
      .from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
      .select('*')
      .eq('id', operationId)
      .maybeSingle();
    if (byId?.id) return byId;
    const { data: allGroups, error: listErr } = await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).select('*');
    if (listErr) throw new Error(listErr.message || 'Failed to load products');
    const byOp = (allGroups || []).find((g) => String(g.create_operation_id || '') === operationId);
    if (byOp?.id) return byOp;
    const reservationOwner = String(payload?.reservation_owner || '').trim();
    const created = await createAbsent(WAREHOUSE_PRODUCT_GROUPS_TABLE, operationId, {
      ...row,
      id: operationId,
      create_operation_id: operationId,
      reservation_owner: reservationOwner || undefined,
    });
    if (created.error) {
      if (String(created.error.message || '').includes('ALREADY_EXISTS')
        || created.error.code === 'already-exists') {
        const { data: raced } = await db
          .from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
          .select('*')
          .eq('id', operationId)
          .maybeSingle();
        if (raced?.id) return raced;
      }
      throw new Error(created.error.message || 'Failed to create product');
    }
    return created.data;
  }
  const { data, error } = await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).insert(row).select('*').single();
  if (error) throw new Error(error.message || 'Failed to create product');
  return data;
}

async function applyDeferredOpeningStock({ assemblyId, variant, payload, operationId }) {
  const { data: invRows, error: invErr } = await db
    .from(ASSEMBLY_INVENTORY)
    .select('assembly_id, location_id, quantity, opening_create_operation_id')
    .eq('assembly_id', assemblyId);
  if (invErr) throw new Error(invErr.message || 'Failed to load opening stock');
  if (openingInventoryAlreadyApplied(invRows, operationId)) return;
  const createPortal = String(payload?.create_portal || payload?.portal || '');
  const opts = { openingCreateOperationId: operationId };
  if (createPortal === 'warehouse-farm-1') {
    const { data: locRows } = await db.from('locations').select('id, name, metadata');
    const farmStockLoc = resolveFarmGroupStockLocation(locRows || [], payload?.warehouse_location_id);
    const stockLocId = String(payload?.farm_stock_location_id || farmStockLoc?.id || '').trim();
    if (!stockLocId) {
      throw new Error('Farm group warehouse location is missing — stock was not stored. Run node scripts/ensureFarmWarehouseLocation.js');
    }
    const qty = Math.max(0, Number(variant?.farm_qty ?? variant?.stock_qty ?? variant?.quantity) || 0);
    await setWarehouseAssemblyQuantity(assemblyId, stockLocId, qty, opts);
    return;
  }
  if (createPortal === 'warehouse-floor-2') {
    const { data: locRows } = await db.from('locations').select('id, name');
    const floor2LocationId = resolveWarehouseFloor2Location(locRows || [])?.id
      || payload?.warehouse_location_id;
    if (!floor2LocationId) {
      throw new Error('Floor 2 location is missing — stock was not stored.');
    }
    const qty = Math.max(0, Math.floor(Number(variant?.floor2_wip_qty ?? variant?.floor2_product_qty) || 0));
    await setWarehouseAssemblyQuantity(assemblyId, floor2LocationId, qty, opts);
    return;
  }
  const qty = Math.max(0, Math.floor(Number(variant?.floor1_qty ?? variant?.floor1_product_qty) || 0));
  await setWarehouseAssemblyQuantity(assemblyId, WAREHOUSE_FACTORY_LOCATION_ID, qty, opts);
}

async function finishPersistedVariant({
  assembly,
  sku,
  reservationOwner,
  variant,
  payload,
  operationId,
  clientKey,
  group,
}) {
  await applyDeferredOpeningStock({
    assemblyId: assembly.id,
    variant,
    payload,
    operationId,
  });
  await commitSkuReservation(sku, assembly.id, reservationOwner);
  const { error } = await db.from(ASSEMBLIES).update({
    metadata: mergeProductGroupMetadata(assembly.metadata, {
      productGroupId: group.id,
      variantName: variant.variant_name || variant.name,
      parentName: group.name,
      parentImageUrl: group.image_url,
      createOperationId: operationId,
      clientKey,
      openingStockApplied: true,
      reservationCommitted: true,
      creationComplete: true,
    }),
    updated_at: new Date().toISOString(),
  }).eq('id', assembly.id);
  if (error) throw new Error(error.message || 'Failed to mark variant complete');
}

function findPeerForVariant(peers, { clientKey, operationId, defKey, groupId }) {
  return findProductGroupPeer(peers, {
    clientKey,
    operationId,
    defKey,
    groupId,
  });
}

export async function saveWarehouseProductWithVariants(rawPayload) {
  const payload = stripExternalTestHooks(rawPayload);
  const variants = Array.isArray(payload?.variants) ? payload.variants : [];
  if (!variants.length) throw new Error('Add at least one variant.');
  assertAllSubmittedCountriesValid(payload);
  assertNewCreationCountriesRequired(payload);
  const keys = new Set();
  variants.forEach((v) => {
    const key = variantDefinitionKey(v);
    if (keys.has(key)) throw new Error('Duplicate variant in this product.');
    keys.add(key);
  });
  const operationId = String(payload?.create_operation_id || '').trim();
  let groupIdHint = String(payload?.product_group_id || '').trim();
  if (!groupIdHint && operationId) {
    const { data: byOp } = await db
      .from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
      .select('*')
      .eq('id', operationId)
      .maybeSingle();
    if (byOp?.id) groupIdHint = String(byOp.id);
  }
  const { data: allAssembliesRaw } = await db.from(ASSEMBLIES)
    .select('id, name, family_sku, metadata, dim_length, dim_width, dim_height, image_url');
  const allAssemblies = [...(allAssembliesRaw || [])];
  const existingKeys = new Set();
  const existingByDef = new Map();
  const groupPeers = [];
  allAssemblies.forEach((row) => {
    const gid = readProductGroupId(row);
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    if (groupIdHint && gid === groupIdHint) groupPeers.push(row);
    else if (operationId && String(meta.create_operation_id || '') === operationId) groupPeers.push(row);
    if (groupIdHint && gid !== groupIdHint) return;
    if (!groupIdHint && String(meta.create_operation_id || '') !== operationId) return;
    const defKey = variantDefinitionKey({
      ...row,
      variant_name: meta.variant_name,
    });
    existingKeys.add(defKey);
    existingByDef.set(defKey, row);
  });
  const groupPayload = {
    ...payload,
    reservation_owner: payload.reservation_owner,
  };
  if (!groupPayload.reservation_owner && operationId) {
    groupPayload.reservation_owner = `resown_${operationId}`;
  }
  const group = await saveWarehouseProductGroup(groupPayload, { id: groupIdHint || undefined });
  if (group.id && !String(group.reservation_owner || '').trim() && groupPayload.reservation_owner) {
    await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).update({
      reservation_owner: groupPayload.reservation_owner,
      updated_at: new Date().toISOString(),
    }).eq('id', group.id);
    group.reservation_owner = groupPayload.reservation_owner;
  }
  if (group.id) {
    await Promise.all(groupPeers.filter((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      return String(meta.product_group_id || '') === String(group.id);
    }).map((row) => db.from(ASSEMBLIES).update({
      metadata: mergeProductGroupMetadata(row.metadata, {
        productGroupId: group.id,
        parentName: group.name,
        ...(String(group.image_url || payload.image_url || '').trim()
          ? { parentImageUrl: group.image_url || payload.image_url }
          : {}),
      }),
      updated_at: new Date().toISOString(),
    }).eq('id', row.id)));
  }
  const created = [];
  const reservedSkus = [];
  const persistedChildren = [];
  const reservationOwner = String(group.reservation_owner || groupPayload.reservation_owner || generateSkuReservationOwner());
  const createdGroupThisCall = !groupIdHint;
  const isFarm = String(payload?.create_portal) === 'warehouse-farm-1';
  const isStoreroom = String(payload?.create_portal || payload?.catalog_scope || '').includes('storeroom');
  try {
    for (const variant of variants) {
      const defKey = variantDefinitionKey(variant);
      const clientKey = String(variant.client_key || variant.key || '').trim();
      const childDocId = operationId && clientKey ? childCreateRecordId(operationId, clientKey) : '';
      let childOp = null;
      if (childDocId) {
        const { data: childRow } = await db
          .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
          .select('*')
          .eq('id', childDocId)
          .maybeSingle();
        childOp = childRow;
      }
      const persisted = (childOp?.assembly_id
        ? (allAssemblies || []).find((row) => String(row.id) === String(childOp.assembly_id))
        : null)
        || findPeerForVariant(allAssemblies, {
          clientKey,
          operationId,
          defKey,
          groupId: group.id,
        });
      if (persisted?.id && !variant.id) {
        persistedChildren.push({ id: persisted.id, sku: persisted.family_sku });
        if (!isVariantCreationComplete(persisted)) {
          await finishPersistedVariant({
            assembly: persisted,
            sku: persisted.family_sku,
            reservationOwner,
            variant,
            payload,
            operationId,
            clientKey,
            group,
          });
        }
        created.push({ ...persisted, client_key: clientKey, family_sku: persisted.family_sku });
        existingKeys.add(defKey);
        continue;
      }
      const storeroomMeta = isStoreroom ? {
        storeroom: {
          is_storeroom_material: true,
          default_uom: variant.uom || payload.uom || '',
          image_url: variant.image_url || '',
        },
      } : {};
      const mergedMeta = applyCountryOfOriginToMetadata(mergeProductGroupMetadata({
        ...(variant.metadata && typeof variant.metadata === 'object' ? variant.metadata : {}),
        ...storeroomMeta,
      }, {
        productGroupId: group.id,
        variantName: variant.variant_name || variant.name,
        parentName: group.name,
        parentImageUrl: group.image_url,
        createOperationId: operationId,
        clientKey,
      }), variant);
      if (variant.id) {
        const { data: existing, error: readErr } = await db.from(ASSEMBLIES)
          .select('id, family_sku, metadata, name, dim_length, dim_width, dim_height, image_url')
          .eq('id', variant.id)
          .maybeSingle();
        if (readErr) throw new Error(readErr.message || 'Failed to load variant');
        if (!existing?.id) throw new Error('Variant not found');
        if (!existingVariantBelongsToGroup(existing, group.id)) {
          throw new Error('Variant does not belong to this product.');
        }
        const patch = {
          name: String(variant.variant_name || variant.name || payload.name || existing.name || '').trim(),
          metadata: applyCountryOfOriginToMetadata(mergeProductGroupMetadata(existing.metadata, {
            productGroupId: group.id,
            variantName: variant.variant_name || variant.name,
            parentName: group.name,
            parentImageUrl: group.image_url,
          }), variant),
          updated_at: new Date().toISOString(),
        };
        if (variant.dim_length != null) patch.dim_length = variant.dim_length;
        if (variant.dim_width != null) patch.dim_width = variant.dim_width;
        if (variant.dim_height != null) patch.dim_height = variant.dim_height;
        if (variant.image_url) patch.image_url = variant.image_url;
        const { error: updErr } = await db.from(ASSEMBLIES).update(patch).eq('id', existing.id);
        if (updErr) throw new Error(updErr.message || 'Failed to update variant');
        created.push({
          ...existing,
          ...patch,
          family_sku: existing.family_sku,
          client_key: clientKey,
        });
        existingKeys.add(defKey);
        continue;
      }
      const canonicalId = canonicalVariantAssemblyId(operationId, clientKey);
      if (childDocId) {
        const claimed = await createAbsent(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE, childDocId, {
          product_group_id: group.id,
          create_operation_id: operationId,
          client_key: clientKey,
          reservation_owner: reservationOwner,
          assembly_id: canonicalId,
        });
        if (claimed.error) {
          if (!isAlreadyExistsError(claimed.error)) {
            throw new Error(claimed.error.message || 'Failed to claim variant create');
          }
          const { data: existingClaim, error: claimReadErr } = await db
            .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
            .select('*')
            .eq('id', childDocId)
            .maybeSingle();
          if (claimReadErr) throw new Error(claimReadErr.message || 'Failed to load variant create claim');
          if (!existingClaim) throw new Error('Variant create claim exists but could not be loaded');
          childOp = existingClaim;
        } else {
          childOp = claimed.data;
        }
      }
      const claimedAssemblyId = String(childOp?.assembly_id || canonicalId || '').trim();
      const existingById = claimedAssemblyId
        ? (allAssemblies || []).find((row) => String(row.id) === claimedAssemblyId)
        : null;
      if (existingById?.id) {
        persistedChildren.push({ id: existingById.id, sku: existingById.family_sku });
        if (!isVariantCreationComplete(existingById)) {
          await finishPersistedVariant({
            assembly: existingById,
            sku: existingById.family_sku || childOp?.sku,
            reservationOwner,
            variant,
            payload,
            operationId,
            clientKey,
            group,
          });
        }
        created.push({ ...existingById, client_key: clientKey, family_sku: existingById.family_sku });
        existingKeys.add(defKey);
        continue;
      }
      let sku = String(childOp?.sku || '').trim();
      if (!sku) {
        const candidate = await generateUniqueNumericWarehouseSku({
          farmCatalog: isFarm,
          reservationOwner,
        });
        const skuLockId = childDocId ? `${childDocId}:sku` : '';
        if (skuLockId) {
          const skuLock = await createAbsent(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE, skuLockId, {
            sku: candidate,
            create_operation_id: operationId,
            client_key: clientKey,
            kind: 'sku_lock',
            assembly_id: claimedAssemblyId || canonicalId,
          });
          if (skuLock.error) {
            if (!isAlreadyExistsError(skuLock.error)) {
              throw new Error(skuLock.error.message || 'Failed to claim variant SKU');
            }
            await releaseSkuReservation(candidate, reservationOwner);
            const { data: lockRow } = await db
              .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
              .select('*')
              .eq('id', skuLockId)
              .maybeSingle();
            sku = String(lockRow?.sku || '').trim();
            if (!sku) {
              const { data: refreshed } = await db
                .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
                .select('*')
                .eq('id', childDocId)
                .maybeSingle();
              sku = String(refreshed?.sku || '').trim();
            }
          } else {
            sku = candidate;
            reservedSkus.push(sku);
            await db.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).update({
              sku,
              assembly_id: claimedAssemblyId || canonicalId,
              updated_at: new Date().toISOString(),
            }).eq('id', childDocId);
          }
        } else {
          sku = candidate;
          reservedSkus.push(sku);
        }
        if (!sku) {
          throw new Error('Variant creation is already in progress for this operation. Retry shortly.');
        }
      } else {
        reservedSkus.push(sku);
        const { data: reservedRow } = await db
          .from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
          .select('id, committed_assembly_id, owner_id, reservation_owner')
          .eq('id', sku)
          .maybeSingle();
        if (!reservedRow) {
          await createAbsent(WAREHOUSE_SKU_RESERVATIONS_TABLE, sku, {
            sku,
            owner_id: reservationOwner,
            created_at: new Date().toISOString(),
          });
        }
      }
      const parentPayload = omitUndefinedStockKeys({
        ...payload,
        variants: undefined,
        product_group_id: undefined,
        image_url: undefined,
        family_sku: undefined,
      });
      const saved = await saveWarehouseAssembly({
        ...parentPayload,
        ...omitUndefinedStockKeys(variant),
        canonical_assembly_id: claimedAssemblyId || undefined,
        family_sku: sku,
        unique_sku_only: true,
        sku_reservation_owner: reservationOwner,
        name: String(variant.variant_name || variant.name || payload.name || '').trim(),
        image_url: variant.image_url || undefined,
        metadata: mergedMeta,
      }, { deferOpeningStock: true });
      persistedChildren.push({
        id: saved?.id,
        sku,
        family_sku: sku,
      });
      if (childDocId) {
        await db.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).update({
          assembly_id: saved.id,
          sku,
          updated_at: new Date().toISOString(),
        }).eq('id', childDocId);
      }
      await finishPersistedVariant({
        assembly: { ...saved, metadata: mergedMeta },
        sku,
        reservationOwner,
        variant,
        payload,
        operationId,
        clientKey,
        group,
      });
      created.push({ ...saved, client_key: clientKey, family_sku: sku });
      existingKeys.add(defKey);
      allAssemblies.push({ ...saved, metadata: mergedMeta, family_sku: sku });
    }
  } catch (err) {
    const { data: kids } = await db.from(ASSEMBLIES).select('id, family_sku, metadata');
    (kids || []).forEach((row) => {
      if (String(readProductGroupId(row)) === String(group?.id || '')) {
        persistedChildren.push({ id: row.id, sku: row.family_sku });
      }
    });
    const { data: childOps } = await db.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).select('*');
    const childSkus = (childOps || [])
      .filter((row) => !operationId || String(row.create_operation_id || '') === operationId)
      .map((row) => ({ sku: row.sku }));
    const toRelease = reservationsSafeToRelease(reservedSkus, [...persistedChildren, ...childSkus]);
    await Promise.all(toRelease.map((sku) => releaseSkuReservation(sku, reservationOwner)));
    const queriedChildIds = (kids || [])
      .filter((row) => String(readProductGroupId(row)) === String(group?.id || ''))
      .map((row) => row.id);
    if (!operationId && shouldDeleteNewParentGroup({
      createdThisCall: createdGroupThisCall,
      persistedChildIds: persistedChildren.map((row) => row.id),
      queriedChildIds,
    }) && group?.id) {
      await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).delete().eq('id', group.id);
    }
    throw err;
  }
  invalidateWarehouseCatalogCache();
  return { group, variants: created };
}

async function assertUniqueWarehousePacketName(name, { excludePacketId } = {}) {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Name is required');
  const key = normalizeWarehousePacketNameKey(trimmed);
  const { data, error } = await db.from(PACKETS).select('id, name');
  if (error) throw new Error(error.message || 'Failed to validate packet name');
  const clash = (data || []).find(
    (row) => normalizeWarehousePacketNameKey(row.name) === key
      && String(row.id) !== String(excludePacketId || ''),
  );
  if (clash) {
    throw new Error(`A packet named "${clash.name}" already exists.`);
  }
}

/** Case-insensitive packet name check (warehouse_packets). */
export async function isWarehousePacketNameTaken(name, { excludePacketId } = {}) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return false;
  const key = normalizeWarehousePacketNameKey(trimmed);
  const { data, error } = await db.from(PACKETS).select('id, name');
  if (error) throw new Error(error.message || 'Failed to validate packet name');
  return (data || []).some(
    (row) => normalizeWarehousePacketNameKey(row.name) === key
      && String(row.id) !== String(excludePacketId || ''),
  );
}

export async function findOrCreateWarehouseCategory(rawName) {
  const name = String(rawName || '').trim();
  if (!name) throw new Error('Category name is required.');
  const { data, error } = await db.from('categories').select('id, name');
  if (error) throw new Error(error.message || 'Failed to load categories');
  const match = (data || []).find(
    (c) => String(c.name || '').trim().toLowerCase() === name.toLowerCase(),
  );
  if (match) return match;

  const now = new Date().toISOString();
  const { data: created, error: insErr } = await db.from('categories').insert({
    name,
    created_at: now,
    updated_at: now,
  }).select('id, name').single();
  if (insErr) throw new Error(insErr.message || 'Failed to create category');
  invalidateWarehouseCatalogCache();
  return created;
}

export async function findOrCreateWarehouseColor(displayName) {
  const name = String(displayName || '').trim();
  if (!name) throw new Error('Color name is required');
  const nameKey = normalizeWarehouseColorKey(name);
  const { data, error } = await db.from(COLORS).select('*');
  if (error) throw new Error(error.message || 'Failed to load colors');
  const match = (data || []).find((row) => {
    const key = row.name_key || normalizeWarehouseColorKey(row.name);
    return key === nameKey;
  });
  if (match) return match;

  const now = new Date().toISOString();
  const { data: created, error: insErr } = await db.from(COLORS).insert({
    name,
    name_key: nameKey,
    created_at: now,
    updated_at: now,
  }).select('*').single();
  if (insErr) throw new Error(insErr.message || 'Failed to create color');
  return created;
}

async function syncAssemblyColors(assemblyId, colorIds) {
  const id = String(assemblyId || '');
  if (!id) return;
  await db.from(ASSEMBLY_COLORS).delete().eq('assembly_id', id);
  const rows = (colorIds || [])
    .filter(Boolean)
    .map((colorId) => ({ assembly_id: id, color_id: colorId }));
  if (!rows.length) return;
  const { error } = await db.from(ASSEMBLY_COLORS).upsert(rows, {
    onConflict: 'assembly_id,color_id',
  });
  if (error) throw new Error(error.message || 'Failed to save product colors');
}

async function syncAssemblyLocations(assemblyId, locationIds) {
  const id = String(assemblyId || '');
  if (!id) return;
  await db.from(ASSEMBLY_LOCATIONS).delete().eq('assembly_id', id);
  const rows = (locationIds || [])
    .filter(Boolean)
    .map((locationId) => ({ assembly_id: id, location_id: locationId }));
  if (rows.length) {
    const { error } = await db.from(ASSEMBLY_LOCATIONS).upsert(rows, {
      onConflict: 'assembly_id,location_id',
    });
    if (error) throw new Error(error.message || 'Failed to save product locations');
  }
}

async function validateAssemblyPacketNumbers(assemblyId, packetCount) {
  const required = Number(packetCount);
  if (!Number.isFinite(required) || required < 1) {
    throw new Error('Set total packets on the product first.');
  }
  const { data: links, error: linkErr } = await db
    .from(ASSEMBLY_PACKETS)
    .select('packet_id, qty_per_unit')
    .eq('assembly_id', assemblyId);
  if (linkErr) throw linkErr;
  const packetIds = (links || []).map((l) => l.packet_id).filter(Boolean);
  if (!packetIds.length) {
    return analyzeAssemblyPacketBom(required, []);
  }
  const { data: packets, error } = await db
    .from(PACKETS)
    .select('id, packet_number, qty_per_unit')
    .in('id', packetIds);
  if (error) throw error;
  const qtyByPacket = new Map(
    (links || []).map((l) => [String(l.packet_id), Math.max(1, Number(l.qty_per_unit) || 1)]),
  );
  const rows = (packets || []).map((p) => ({
    ...p,
    qty_per_unit: qtyByPacket.get(String(p.id)) ?? p.qty_per_unit,
  }));
  return analyzeAssemblyPacketBom(required, rows);
}

function normalizePacketLinks(packetLinks, legacyPacketIds) {
  if (Array.isArray(packetLinks) && packetLinks.length) {
    return packetLinks
      .map((link) => ({
        packet_id: String(link.packet_id || link.id || ''),
        qty_per_unit: Math.max(1, Number(link.qty_per_unit) || 1),
      }))
      .filter((link) => link.packet_id);
  }
  return (legacyPacketIds || []).map((pid) => ({
    packet_id: String(pid),
    qty_per_unit: 1,
  })).filter((link) => link.packet_id);
}

/** Remove a duplicate packet (same SKU + name) when saving a finished product; returns its inventory rows. */
async function detachPacketInventoryForFinishedProduct({ familySku, name, assemblyId }) {
  const key = normalizeWarehouseSkuKey(familySku);
  if (!key) return [];
  const { data: packets, error: pErr } = await db.from(PACKETS).select('id, name, sku');
  if (pErr) throw new Error(pErr.message || 'Failed to load packets');
  const nameNorm = String(name || '').trim().toLowerCase();
  const match = (packets || []).find(
    (p) => normalizeWarehouseSkuKey(p.sku) === key
      && String(p.name || '').trim().toLowerCase() === nameNorm,
  );
  if (!match) return [];
  const { data: links, error: lErr } = await db
    .from(ASSEMBLY_PACKETS)
    .select('assembly_id')
    .eq('packet_id', match.id);
  if (lErr) throw new Error(lErr.message || 'Failed to read packet links');
  const foreign = (links || []).filter(
    (row) => assemblyId && String(row.assembly_id) !== String(assemblyId),
  );
  if (foreign.length > 0) return [];
  if (!assemblyId && (links || []).length > 0) return [];
  const { data: invRows, error: invErr } = await db.from(INVENTORY).select('*').eq('packet_id', match.id);
  if (invErr) throw new Error(invErr.message || 'Failed to read packet stock');
  await deleteWarehousePacket(match.id);
  return invRows || [];
}

async function mergePacketInventoryIntoAssembly(assemblyId, inventoryRows) {
  const aid = String(assemblyId || '');
  if (!aid) return;
  for (const row of inventoryRows || []) {
    const locId = row?.location_id;
    if (!locId) continue;
    const add = Math.max(0, Number(row.quantity) || 0);
    if (add <= 0) continue;
    const { data: existing } = await db.from(ASSEMBLY_INVENTORY)
      .select('quantity')
      .eq('assembly_id', aid)
      .eq('location_id', locId)
      .maybeSingle();
    const prev = Math.max(0, Number(existing?.quantity) || 0);
    await setWarehouseAssemblyQuantity(aid, locId, prev + add);
  }
}

async function refreshPacketPrimaryAssemblyId(packetId) {
  const pid = String(packetId || '');
  if (!pid) return;
  const { data: rows, error } = await db
    .from(ASSEMBLY_PACKETS)
    .select('assembly_id')
    .eq('packet_id', pid);
  if (error) throw new Error(error.message || 'Failed to read packet assignments');
  const primary = rows?.[0]?.assembly_id ?? null;
  const { error: updErr } = await db.from(PACKETS).update({
    assembly_id: primary,
    updated_at: new Date().toISOString(),
  }).eq('id', pid);
  if (updErr) throw new Error(updErr.message || 'Failed to update packet assignment');
}

async function syncAssemblyPackets(assemblyId, packetLinks, warehouseLocationId, legacyPacketIds) {
  const id = String(assemblyId || '');
  if (!id) throw new Error('Product id is required to link packets');
  const links = normalizePacketLinks(packetLinks, legacyPacketIds);
  const now = new Date().toISOString();

  const { data: prevLinks, error: prevErr } = await db
    .from(ASSEMBLY_PACKETS)
    .select('packet_id')
    .eq('assembly_id', id);
  if (prevErr) throw new Error(prevErr.message || 'Failed to read packet links');

  const { error: delErr } = await db.from(ASSEMBLY_PACKETS).delete().eq('assembly_id', id);
  if (delErr) throw new Error(delErr.message || 'Failed to update packet links');

  for (const link of links) {
    const { error } = await db.from(ASSEMBLY_PACKETS).upsert({
      assembly_id: id,
      packet_id: link.packet_id,
      qty_per_unit: link.qty_per_unit,
      max_cartons: null,
      updated_at: now,
    }, { onConflict: 'assembly_id,packet_id' });
    if (error) throw new Error(error.message || 'Failed to link packet');
    const { error: pktErr } = await db.from(PACKETS).update({
      location_id: warehouseLocationId,
      qty_per_unit: link.qty_per_unit,
      updated_at: now,
    }).eq('id', link.packet_id);
    if (pktErr) throw new Error(pktErr.message || 'Failed to update packet');
    await refreshPacketPrimaryAssemblyId(link.packet_id);
  }

  const touched = new Set([
    ...links.map((l) => String(l.packet_id)),
    ...(prevLinks || []).map((r) => String(r.packet_id)),
  ]);
  for (const pid of touched) {
    if (!links.some((l) => String(l.packet_id) === pid)) {
      await refreshPacketPrimaryAssemblyId(pid);
    }
  }
}

async function syncAssemblySetItems(setAssemblyId, setLocationId, setComponents, assembliesById, portal = '') {
  const setId = String(setAssemblyId || '');
  const locationId = String(setLocationId || '');
  if (!setId) return;
  if (!isWarehouseSetRecipeLocation(locationId, { portal })) {
    throw new Error('Set recipe location must be Warehouse (factory), a farm-group warehouse, Kitwe, or Lusaka.');
  }
  await db.from(SET_ITEMS).delete().eq('set_assembly_id', setId).eq('location_id', locationId);
  const now = new Date().toISOString();
  const rows = [];
  const seen = new Set();
  (setComponents || []).forEach((line) => {
    const componentId = String(line?.component_assembly_id || '').trim();
    const lineKey = `${componentId}`;
    if (!componentId || componentId === setId || seen.has(lineKey)) return;
    const component = assembliesById?.get(componentId);
    validateSetComponentAssembly(component, { setAssemblyId: setId });
    seen.add(lineKey);
    rows.push({
      location_id: locationId,
      set_assembly_id: setId,
      component_assembly_id: componentId,
      quantity: Math.max(1, Number(line?.quantity) || 1),
      updated_at: now,
    });
  });
  if (!rows.length) {
    throw new Error('Add at least one product to this set.');
  }
  const { error } = await db.from(SET_ITEMS).upsert(rows, {
    onConflict: 'location_id,set_assembly_id,component_assembly_id',
  });
  if (error) throw new Error(error.message || 'Failed to save set components');
}

async function applySeaterSetCoverImageForAssembly(setAssemblyId, componentIds) {
  const ids = [...new Set((componentIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return;
  const { data: components, error: compErr } = await db
    .from(ASSEMBLIES)
    .select('id, name, category_id, image_url, thumbnail_url, cover_image_url, photo_url')
    .in('id', ids);
  if (compErr) throw new Error(compErr.message || 'Failed to load set products for cover image');
  const { data: categories, error: catErr } = await db.from('categories').select('id, name');
  if (catErr) throw new Error(catErr.message || 'Failed to load categories');
  const categoryIndex = buildWarehouseCategoryIndex(categories || []);
  const coverUrl = resolveSeaterSetCoverImageUrl(components || [], categoryIndex);
  if (coverUrl === undefined) return;
  const { error: updErr } = await db
    .from(ASSEMBLIES)
    .update({ image_url: coverUrl, updated_at: new Date().toISOString() })
    .eq('id', setAssemblyId);
  if (updErr) throw new Error(updErr.message || 'Failed to set cover image on set');
}

export function parseFarmStockQtyFromPayload(payload) {
  const raw = payload?.farm_qty ?? payload?.stock_qty ?? payload?.quantity;
  const parsed = Math.floor(Number(raw));
  if (String(raw ?? '').trim() === '' || !Number.isFinite(parsed)) return 0;
  return Math.max(0, parsed);
}

export async function saveWarehouseAssembly(rawPayload, { id, excludePacketId, deferOpeningStock = false } = {}) {
  const payload = stripExternalTestHooks(rawPayload);
  assertAllSubmittedCountriesValid(id ? { ...payload, id } : payload);
  assertNewCreationCountriesRequired(id ? { ...payload, id } : payload);
  const name = titleCaseWords(String(payload?.name || '').trim());
  const familySku = normalizeWarehouseProductSku(payload?.family_sku);
  const categoryId = payload?.category_id || null;
  const retailProductId = payload?.retail_product_id || null;
  const locationIds = payload?.location_ids || [];
  const packetLinks = payload?.packet_links;
  const packetIds = payload?.packet_ids || [];
  const warehouseLocationId = payload?.warehouse_location_id;
  const isSet = payload?.catalog_kind === 'set'
    || String(payload?.item_kind || '').toLowerCase() === WAREHOUSE_ITEM_KIND.SET;
  const setComponents = payload?.set_components || [];
  const setLocationId = payload?.set_location_id || null;
  const inventoryMode = isSet
    ? WAREHOUSE_INVENTORY_MODE.FINISHED
    : (payload?.inventory_mode === WAREHOUSE_INVENTORY_MODE.FINISHED
      ? WAREHOUSE_INVENTORY_MODE.FINISHED
      : WAREHOUSE_INVENTORY_MODE.PACKETS);
  const packetCountRaw = payload?.packet_count;
  const packetCount = packetCountRaw === '' || packetCountRaw == null
    ? null
    : Number(packetCountRaw);
  const hasColorVariants = Boolean(payload?.has_color_variants);
  const colorIds = hasColorVariants ? (payload?.color_ids || []) : [];
  const unitsPerCartonRaw = payload?.units_per_carton;
  let unitsPerCarton = unitsPerCartonRaw === '' || unitsPerCartonRaw == null
    ? 1
    : Math.max(1, Math.floor(Number(unitsPerCartonRaw) || 1));
  if (!isSet && inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS) {
    unitsPerCarton = 1;
  }

  if (!name) throw new Error('Name is required');
  if (!familySku) throw new Error('Product SKU is required');
  const createPortal = payload?.create_portal || payload?.portal || '';
  if (isSet && !isWarehouseSetRecipeLocation(setLocationId, { portal: createPortal })) {
    throw new Error('Set recipe location must be Warehouse (factory), a farm-group warehouse, Kitwe, or Lusaka.');
  }
  if (isSet && createPortal === 'warehouse-products') {
    const factoryId = warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID;
    if (String(setLocationId) !== String(factoryId)) {
      throw new Error('Warehouse sets must use Warehouse (factory) as kitting location.');
    }
  }
  if (isSet && !id && !warehouseCatalogAllowsSetCreate(createPortal)) {
    throw new Error('You do not have permission to create sets in this catalog.');
  }
  if (isSet) {
    const strayPackets = normalizePacketLinks(packetLinks, packetIds);
    if (strayPackets.length > 0 || (packetCount != null && Number(packetCount) > 0)) {
      throw new Error('Sets are built from products only — packets belong on products.');
    }
  }
  if (!isSet && (setComponents || []).some((line) => String(line?.component_assembly_id || '').trim())) {
    throw new Error('Only sets combine products — add packets to build a product.');
  }

  const packetLinkRows = isSet ? [] : normalizePacketLinks(packetLinks, packetIds);
  const linkedPacketIds = packetLinkRows.map((link) => link.packet_id);

  let absorbedPacketInventory = [];
  if (!isSet && inventoryMode === WAREHOUSE_INVENTORY_MODE.FINISHED && packetLinkRows.length === 0) {
    absorbedPacketInventory = await detachPacketInventoryForFinishedProduct({
      familySku,
      name,
      assemblyId: id,
    });
  }

  let existingLinkedPacketIds = [];
  if (id) {
    const { data: existingLinks, error: linkErr } = await db
      .from(ASSEMBLY_PACKETS)
      .select('packet_id')
      .eq('assembly_id', id);
    if (linkErr) throw new Error(linkErr.message || 'Failed to read packet links');
    existingLinkedPacketIds = (existingLinks || []).map((row) => row.packet_id);
  }

  const isFarmPortal = String(createPortal) === 'warehouse-farm-1';
  const canonicalId = String(payload?.canonical_assembly_id || '').trim();
  await assertUniqueWarehouseSku(familySku, {
    excludeAssemblyId: id || canonicalId || undefined,
    linkedPacketIds: [...linkedPacketIds, ...existingLinkedPacketIds],
    excludePacketId,
    farmCatalog: isFarmPortal,
    uniqueSkuOnly: payload?.unique_sku_only === true,
    reservationOwner: String(payload?.sku_reservation_owner || '').trim(),
    dim_length: payload?.dim_length ?? payload?.dimLength,
    dim_width: payload?.dim_width ?? payload?.dimWidth,
    dim_height: payload?.dim_height ?? payload?.dimHeight,
  });

  let farmFloor2Match = null;
  let farmHomeWarehouseKey = '';
  if (isFarmPortal && !id) {
    const { data: skuPeers, error: skuPeerErr } = await db
      .from(ASSEMBLIES)
      .select('id, name, family_sku, metadata, image_url, thumbnail_url, category_id, dim_length, dim_width, dim_height, units_per_carton');
    if (skuPeerErr) throw new Error(skuPeerErr.message || 'Failed to match Floor 2 SKU');
    const skuFamilyPeers = assembliesWithMatchingSkuFromList(skuPeers || [], familySku);
    const identitySource = pickSkuFamilyIdentitySource(skuFamilyPeers);
    farmFloor2Match = identitySource && !isFarmCatalogAssembly(identitySource)
      ? identitySource
      : findAssemblyBySkuInScope(skuPeers || [], familySku, { farmCatalog: false });
    const { data: homeLocRows } = await db.from('locations').select('id, name, metadata');
    const farmStockLoc = resolveFarmGroupStockLocation(homeLocRows || [], warehouseLocationId);
    farmHomeWarehouseKey = String(farmStockLoc?.key || 'farm').toLowerCase();
  }

  if (!isSet) {
    if (inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS) {
      if (!Number.isFinite(packetCount) || packetCount < 1) {
        throw new Error('Total packets is required when tracking stock by cartons.');
      }
    } else if (packetCount != null && (!Number.isFinite(packetCount) || packetCount < 1)) {
      throw new Error('Total packets must be at least 1 when set.');
    }
  }

  const turkishName = String(payload?.turkish_name || '').trim();
  const farmCatalogNumber = isFarmPortal
    ? normalizeFarmCatalogNumber(payload?.farm_catalog_number ?? payload?.catalog_number)
    : '';

  const parseDim = (value) => {
    const s = String(value ?? '').trim();
    if (!s) return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) throw new Error('Dimensions must be numbers in cm.');
    return n;
  };
  const dimLength = parseDim(payload?.dim_length ?? payload?.dimLength);
  const dimWidth = parseDim(payload?.dim_width ?? payload?.dimWidth);
  const dimHeight = parseDim(payload?.dim_height ?? payload?.dimHeight);

  const row = {
    name,
    family_sku: familySku,
    category_id: categoryId,
    retail_product_id: retailProductId,
    packet_count: isSet ? null : (packetCount == null ? null : packetCount),
    inventory_mode: inventoryMode,
    has_color_variants: hasColorVariants,
    item_kind: isSet ? WAREHOUSE_ITEM_KIND.SET : WAREHOUSE_ITEM_KIND.PRODUCT,
    units_per_carton: isSet ? null : unitsPerCarton,
    turkish_name: turkishName || null,
    updated_at: new Date().toISOString(),
    ...(isFarmPortal && !id ? {
      metadata: farmCatalogMetadata(
        farmCatalogNumber ? { farm_catalog_number: farmCatalogNumber } : {},
        {
          farmHomeWarehouseId: warehouseLocationId,
          farmHomeWarehouseKey: farmHomeWarehouseKey || 'farm',
        },
      ),
    } : {}),
  };
  if (!isSet) {
    row.dim_length = dimLength;
    row.dim_width = dimWidth;
    row.dim_height = dimHeight;
  }
  const copyImageUrl = String(payload?.image_url || '').trim();
  if (copyImageUrl) row.image_url = copyImageUrl;
  const copyThumbUrl = String(payload?.thumbnail_url || '').trim();
  if (copyThumbUrl) row.thumbnail_url = copyThumbUrl;
  if (payload?.metadata && typeof payload.metadata === 'object') {
    row.metadata = {
      ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      ...payload.metadata,
    };
  }
  if (countryOfOriginFromPayload(payload).present) {
    if (id) {
      const { data: existingMetaRow } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
      const existingMeta = existingMetaRow?.metadata && typeof existingMetaRow.metadata === 'object'
        ? existingMetaRow.metadata
        : {};
      row.metadata = applyCountryOfOriginToMetadata({
        ...existingMeta,
        ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      }, payload);
    } else {
      row.metadata = applyCountryOfOriginToMetadata(
        row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
        payload,
      );
    }
  }
  const farmDimFieldProvided = (field) => (
    String(payload?.[field] ?? '').trim() !== ''
  );
  if (isFarmPortal && !id && farmFloor2Match) {
    const copied = copyFloor2IdentityForFarmProduct(farmFloor2Match, {
      name: row.name,
      category_id: row.category_id,
      dim_length: dimLength,
      dim_width: dimWidth,
      dim_height: dimHeight,
      units_per_carton: row.units_per_carton,
    });
    row.name = copied.name || row.name;
    row.category_id = copied.category_id || row.category_id;
    if (copied.image_url) row.image_url = copied.image_url;
    row.dim_length = farmDimFieldProvided('dim_length') ? dimLength : (copied.dim_length ?? dimLength);
    row.dim_width = farmDimFieldProvided('dim_width') ? dimWidth : (copied.dim_width ?? dimWidth);
    row.dim_height = farmDimFieldProvided('dim_height') ? dimHeight : (copied.dim_height ?? dimHeight);
    if (copied.units_per_carton != null) row.units_per_carton = copied.units_per_carton;
  }
  if (isFarmPortal && id && !isSet) {
    const { data: existingMetaRow } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
    const existingMeta = existingMetaRow?.metadata && typeof existingMetaRow.metadata === 'object'
      ? existingMetaRow.metadata
      : {};
    row.metadata = farmCatalogMetadata({
      ...existingMeta,
      farm_catalog_number: farmCatalogNumber || null,
    });
  }

  let assemblyId = id;
  if (id) {
    if (row.metadata) {
      const { data: existingMetaRow } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
      row.metadata = mergeAssemblyMetadataPreservingStoreroomPackaging(
        existingMetaRow?.metadata,
        row.metadata,
      );
    }
    const { error } = await db.from(ASSEMBLIES).update(row).eq('id', id);
    if (error) throw new Error(error.message || 'Failed to update product');
  } else if (canonicalId) {
    const ownership = {
      operationId: String(payload?.metadata?.create_operation_id || payload?.create_operation_id || '').trim(),
      clientKey: String(payload?.metadata?.client_key || payload?.client_key || '').trim(),
      groupId: String(payload?.metadata?.product_group_id || payload?.product_group_id || '').trim(),
      canonicalId,
    };
    const { data: existingCanonical, error: existingErr } = await db
      .from(ASSEMBLIES)
      .select('*')
      .eq('id', canonicalId)
      .maybeSingle();
    if (existingErr) throw new Error(existingErr.message || 'Failed to load product');
    if (existingCanonical?.id) {
      if (!authorizedCreateChildMatches(existingCanonical, ownership)) {
        throw new Error('A product already exists for this identity and does not belong to this create operation.');
      }
      assemblyId = existingCanonical.id;
    } else {
      const insertRow = {
        ...row,
        id: canonicalId,
        created_at: row.updated_at,
      };
      const claimed = await createAbsent(ASSEMBLIES, canonicalId, insertRow);
      if (claimed.error) {
        if (!isAlreadyExistsError(claimed.error)) {
          throw new Error(warehouseSkuInsertErrorMessage(claimed.error, {
            farmCatalog: isFarmPortal,
            floor2Match: Boolean(farmFloor2Match),
          }));
        }
        const { data: raced, error: raceErr } = await db
          .from(ASSEMBLIES)
          .select('*')
          .eq('id', canonicalId)
          .maybeSingle();
        if (raceErr) throw new Error(raceErr.message || 'Failed to load product');
        if (!raced?.id || !authorizedCreateChildMatches(raced, ownership)) {
          throw new Error('A product already exists for this identity and does not belong to this create operation.');
        }
        assemblyId = raced.id;
      } else {
        assemblyId = claimed.data.id;
      }
    }
  } else {
    const { data, error } = await db.from(ASSEMBLIES).insert({
      ...row,
      created_at: row.updated_at,
    }).select('*').single();
    if (error) {
      throw new Error(warehouseSkuInsertErrorMessage(error, {
        farmCatalog: isFarmPortal,
        floor2Match: Boolean(farmFloor2Match),
      }));
    }
    assemblyId = data.id;
  }

  const wantsPallet = Object.prototype.hasOwnProperty.call(payload || {}, 'pallet_location_number');
  const wantsAccessories = Object.prototype.hasOwnProperty.call(payload || {}, 'accessory_subcategory_ids');
  if (wantsPallet || wantsAccessories) {
    const { withPalletLocationMetadata } = await import('../utils/warehousePalletLocation.js');
    const { data: existingMeta } = await db.from(ASSEMBLIES).select('metadata').eq('id', assemblyId).maybeSingle();
    let nextMeta = existingMeta?.metadata && typeof existingMeta.metadata === 'object'
      ? { ...existingMeta.metadata }
      : {};
    if (wantsAccessories) {
      const ids = [...new Set((payload.accessory_subcategory_ids || []).map((v) => String(v || '').trim()).filter(Boolean))];
      nextMeta.accessory_subcategory_ids = ids;
    }
    if (wantsPallet) {
      nextMeta = withPalletLocationMetadata(nextMeta, payload.pallet_location_number);
    }
    const { error: metaErr } = await db.from(ASSEMBLIES).update({
      metadata: nextMeta,
      updated_at: new Date().toISOString(),
    }).eq('id', assemblyId);
    if (metaErr) throw new Error(metaErr.message || 'Failed to save product location details');
  }

  await syncAssemblyLocations(assemblyId, locationIds);
  await syncAssemblyColors(assemblyId, colorIds);

  if (isSet) {
    const { data: allAssemblies } = await db.from(ASSEMBLIES).select('id, item_kind');
    const assembliesById = new Map((allAssemblies || []).map((a) => [String(a.id), a]));
    await db.from(ASSEMBLY_PACKETS).delete().eq('assembly_id', assemblyId);
    await syncAssemblySetItems(assemblyId, setLocationId, setComponents, assembliesById, createPortal);
    const componentIds = (setComponents || []).map(
      (line) => String(line?.component_assembly_id || line?.assembly_id || '').trim(),
    ).filter(Boolean);
    await applySeaterSetCoverImageForAssembly(assemblyId, componentIds);
  } else if (warehouseLocationId) {
    await syncAssemblyPackets(assemblyId, packetLinks, warehouseLocationId, packetIds);
    if (inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS && packetCount != null) {
      await validateAssemblyPacketNumbers(assemblyId, packetCount);
    }
  }

  if (absorbedPacketInventory.length) {
    await mergePacketInventoryIntoAssembly(assemblyId, absorbedPacketInventory);
  }

  if (warehouseLocationId && !isSet) {
    const needsStockSync = inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS
      || packetLinkRows.length > 0
      || absorbedPacketInventory.length > 0;
    if (needsStockSync) {
      const { recomputeWarehouseAssemblyStockAtLocation } = await import('./warehouseTransfer');
      await recomputeWarehouseAssemblyStockAtLocation(assemblyId, warehouseLocationId);
    }
  }

  if (!id && !isSet && (
    createPortal === 'warehouse-products'
    || createPortal === 'kitwe-products'
    || createPortal === 'warehouse-floor-1'
  )) {
    try {
      await ensureWarehouseFloorInventoryZeros(assemblyId);
      await markAssemblyListedOnFloorsWhenZero(assemblyId);
      const floor1Qty = deferOpeningStock
        ? 0
        : Math.max(0, Math.floor(Number(payload?.floor1_qty ?? payload?.floor1_product_qty) || 0));
      if (floor1Qty > 0) {
        await setWarehouseAssemblyQuantity(assemblyId, WAREHOUSE_FACTORY_LOCATION_ID, floor1Qty);
      }
    } catch (floorSeedErr) {
      if (payload?.unique_sku_only === true || deferOpeningStock) throw floorSeedErr;
      console.warn('[saveWarehouseAssembly] Floor inventory seed failed:', floorSeedErr?.message || floorSeedErr);
    }
  }

  let warehouseFloor2AssemblyId = null;
  if (!isSet && isFarmPortal) {
    const { data: locRows } = await db.from('locations').select('id, name');
    const farmStockLoc = resolveFarmGroupStockLocation(locRows || [], warehouseLocationId);
    const farmLocationId = farmStockLoc?.id ? String(farmStockLoc.id) : '';
    if (!id) {
      const { data: existingMeta } = await db.from(ASSEMBLIES).select('metadata').eq('id', assemblyId).maybeSingle();
      const prevMeta = existingMeta?.metadata && typeof existingMeta.metadata === 'object'
        ? existingMeta.metadata
        : {};
      const { error: farmMetaErr } = await db.from(ASSEMBLIES).update({
        metadata: farmCatalogMetadata(prevMeta, {
          farmHomeWarehouseId: farmLocationId || warehouseLocationId,
          farmHomeWarehouseKey: farmStockLoc?.key || farmHomeWarehouseKey || 'farm',
        }),
        updated_at: new Date().toISOString(),
      }).eq('id', assemblyId);
      if (farmMetaErr) throw new Error(farmMetaErr.message || 'Failed to tag farm catalog product');
    }
    const shouldWriteFarmQty = !deferOpeningStock && shouldWriteFarmQtyOnAssemblySave(payload, !id);
    if (shouldWriteFarmQty) {
      const farmQtyWritten = parseFarmStockQtyFromPayload(payload);
      const stockLocId = String(
        payload?.farm_stock_location_id
        || farmLocationId
        || '',
      ).trim();
      if (!stockLocId) {
        throw new Error('Farm group warehouse location is missing — stock was not stored. Run node scripts/ensureFarmWarehouseLocation.js');
      }
      await setWarehouseAssemblyQuantity(assemblyId, stockLocId, farmQtyWritten);
    }
    if (!id) {
      try {
        const { ensureWarehouseFloor2FromFarmCatalogCreate } = await import('../utils/carpentryCatalogMutations');
        const mirror = await ensureWarehouseFloor2FromFarmCatalogCreate(db, {
          farmAssemblyId: assemblyId,
          familySku,
        });
        if (mirror?.skipped !== 'factory_set_component') {
          warehouseFloor2AssemblyId = mirror?.warehouse_assembly_id
            ? String(mirror.warehouse_assembly_id)
            : null;
        }
      } catch (floor2MirrorErr) {
        console.warn(
          '[saveWarehouseAssembly] Floor 2 mirror after farm create failed:',
          floor2MirrorErr?.message || floor2MirrorErr,
        );
      }
    }
  }

  if (!id && !isSet && createPortal === 'warehouse-floor-2' && !deferOpeningStock) {
    try {
      const { addFloor2ProductToFloor1Local, saveCarpentryProductSelection } = await import('../utils/carpentryCatalogMutations');
      await saveCarpentryProductSelection(db, assemblyId, true);
      const floor2Qty = Math.max(
        0,
        Math.floor(Number(payload?.floor2_wip_qty ?? payload?.floor2_product_qty) || 0),
      );
      const { data: locRows } = await db.from('locations').select('id, name');
      const floor2LocationId = resolveWarehouseFloor2Location(locRows || [])?.id
        || warehouseLocationId;
      if (floor2LocationId) {
        await setWarehouseAssemblyQuantity(assemblyId, floor2LocationId, floor2Qty);
      }
      const explicitFloor1 = hasExplicitStockField(payload, 'floor1_qty')
        || hasExplicitStockField(payload, 'floor1_product_qty');
      const floor1Qty = explicitFloor1
        ? Math.max(0, Math.floor(Number(payload?.floor1_qty ?? payload?.floor1_product_qty) || 0))
        : 0;
      if (explicitFloor1 || floor1Qty > 0) {
        await addFloor2ProductToFloor1Local(db, {
          assemblyId,
          productQty: floor1Qty,
          userId: null,
          ensureInventoryRow: true,
        });
      }
    } catch (floor1Err) {
      if (payload?.unique_sku_only === true) throw floor1Err;
      console.warn('[saveWarehouseAssembly] Floor 2 qty / Floor 1 catalog mirror failed:', floor1Err?.message || floor1Err);
    }
  }

  invalidateWarehouseCatalogCache();
  return {
    ...row,
    id: assemblyId,
    ...(warehouseFloor2AssemblyId ? { warehouse_floor2_assembly_id: warehouseFloor2AssemblyId } : {}),
  };
}

/** Sets on Floor 1: target qty consumes component stock per factory recipe. */
export async function setWarehouseSetQuantityFromRecipe(setAssemblyId, locationId, targetUnits, options = {}) {
  const result = await applyWarehouseSetQuantityFromRecipe(db, {
    setAssemblyId,
    locationId,
    targetUnits,
    ...options,
  });
  invalidateWarehouseCatalogCache();
  return result;
}

/** Per-set component qty on the factory floor recipe (warehouse_set_items). */
export async function saveWarehouseFactorySetRecipeQuantities(
  setAssemblyId,
  lines = [],
  { locationId, assemblies } = {},
) {
  const setId = String(setAssemblyId || '').trim();
  if (!setId) throw new Error('Set not found.');
  const loc = String(locationId || WAREHOUSE_FACTORY_LOCATION_ID);
  const assembliesById = new Map((assemblies || []).map((a) => [String(a.id), a]));
  await syncAssemblySetItems(
    setId,
    loc,
    lines,
    assembliesById,
    'warehouse-products',
  );
  invalidateWarehouseCatalogCache();
}

export async function setWarehouseAssemblyQuantity(assemblyId, locationId, quantity, options = {}) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (!assemblyId || !locationId) throw new Error('Product and location are required');
  const openingOp = String(options.openingCreateOperationId || '').trim();
  if (openingOp) {
    const apply = getApplyOpeningInventoryIfSafe(defaultApplyOpeningInventoryIfSafe);
    const result = await apply({
      assemblyId,
      locationId,
      quantity: qty,
      operationId: openingOp,
    });
    if (result?.error) {
      const err = new Error(result.error.message || 'Failed to apply opening stock');
      err.code = result.error.code;
      throw err;
    }
    invalidateWarehouseCatalogCache();
    return;
  }
  const { data: existing, error: readErr } = await db
    .from(ASSEMBLY_INVENTORY)
    .select('assembly_id, location_id, quantity, opening_create_operation_id, opening_placeholder')
    .eq('assembly_id', assemblyId)
    .eq('location_id', locationId)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read finished quantity');
  const existingOp = String(existing?.opening_create_operation_id || '').trim();
  const row = {
    assembly_id: assemblyId,
    location_id: locationId,
    quantity: qty,
    updated_at: new Date().toISOString(),
    opening_placeholder: false,
    ...(existingOp ? { opening_create_operation_id: existingOp } : {}),
  };
  const { error } = await db.from(ASSEMBLY_INVENTORY).upsert(row, { onConflict: 'assembly_id,location_id' });
  if (error) throw new Error(error.message || 'Failed to update finished quantity');
  invalidateWarehouseCatalogCache();
}

/**
 * Set warehouse finished product qty (increments only by default).
 * Decreases are allowed only from the web Warehouse catalog after confirm
 * (`portalStockCorrection: true` — not exposed on warehouse-mobile or workshop apps).
 * For packet-BOM products, sets each linked packet to qty_per_product × target units.
 */
export async function setWarehouseAssemblyProductQuantity(
  assemblyId,
  locationId,
  targetUnits,
  { portalStockCorrection = false } = {},
) {
  const aid = String(assemblyId || '');
  const locId = String(locationId || '');
  const target = Math.max(0, Math.floor(Number(targetUnits) || 0));
  if (!aid || !locId) throw new Error('Product and location are required');

  const [
    { data: assembly, error: aErr },
    { data: allPackets, error: pErr },
    { data: assemblyPacketRows, error: apErr },
    { data: inventoryRows, error: iErr },
    { data: assemblyInvRows, error: aiErr },
  ] = await Promise.all([
    db.from(ASSEMBLIES).select('*').eq('id', aid).maybeSingle(),
    db.from(PACKETS).select('id, sku, name, packet_number, qty_per_unit, assembly_id'),
    db.from(ASSEMBLY_PACKETS).select('*'),
    db.from(INVENTORY).select('packet_id, quantity').eq('location_id', locId),
    db.from(ASSEMBLY_INVENTORY).select('assembly_id, location_id, quantity').eq('location_id', locId),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load product');
  if (pErr) throw new Error(pErr.message || 'Failed to load packets');
  if (apErr) throw new Error(apErr.message || 'Failed to load packet links');
  if (iErr) throw new Error(iErr.message || 'Failed to load packet stock');
  if (aiErr) throw new Error(aiErr.message || 'Failed to load product stock');
  if (!assembly) throw new Error('Product not found');

  const { buildPacketsByAssembly } = await import('../utils/warehouseAssemblyPacketPool');
  const packetsByAssembly = buildPacketsByAssembly(assemblyPacketRows || [], allPackets || []);
  const pktList = packetsByAssembly.get(aid) || [];

  const inventoryByPacketId = new Map();
  (inventoryRows || []).forEach((row) => {
    inventoryByPacketId.set(String(row.packet_id), Number(row.quantity) || 0);
  });
  pktList.forEach((p) => {
    if (!inventoryByPacketId.has(String(p.id))) inventoryByPacketId.set(String(p.id), 0);
  });

  const assemblyInventoryByLoc = new Map();
  const locMap = new Map();
  (assemblyInvRows || []).forEach((row) => {
    if (String(row.assembly_id) !== aid) return;
    locMap.set(String(row.location_id), Number(row.quantity) || 0);
  });
  assemblyInventoryByLoc.set(aid, locMap);

  const poolOpts = {
    assemblyId: aid,
    assemblyPacketRows: assemblyPacketRows || [],
    catalogPackets: allPackets || [],
  };

  const current = currentAssemblyWarehouseUnits(assembly, pktList, locId, {
    inventoryByPacketId,
    assemblyInventoryByLoc,
    poolOpts,
  });
  if (!portalStockCorrection) assertWarehouseProductQtyIncrementOnly(current, target);

  const packetUpdates = packetUpdatesForAssemblyTargetUnits(assembly, pktList, target);
  if (packetUpdates?.length) {
    for (const row of packetUpdates) {
      await setWarehousePacketQuantity(row.packetId, locId, row.quantity);
    }
    return { assembly_id: aid, quantity: target, previous: current, scaled_packets: packetUpdates.length };
  }

  if (assemblyDerivesWarehouseStockFromPackets(assembly, pktList)) {
    throw new Error('Complete the packet BOM before setting product quantity.');
  }

  await setWarehouseAssemblyQuantity(aid, locId, target);
  const { recomputeWarehouseLocationStock } = await import('./warehouseTransfer');
  await recomputeWarehouseLocationStock(locId);
  invalidateWarehouseCatalogCache();
  return { assembly_id: aid, quantity: target, previous: current };
}

export async function deleteWarehouseAssembly(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) return;

  try {
    const { firebaseGetAccessToken } = await import('../utils/firebaseAuthApi');
    const { apiUrl, withApiHeaders } = await import('../utils/apiUrl');
    const token = await firebaseGetAccessToken();
    if (token) {
      const response = await fetch(apiUrl('/api/warehouse-mobile'), {
        method: 'POST',
        headers: withApiHeaders({
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ op: 'assembly-delete', id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload?.deleted) {
        invalidateWarehouseCatalogCache();
        const { invalidateProductionPortalSnapshotCache } = await import('../utils/loadProductionPortalCatalogInputs.js');
        invalidateProductionPortalSnapshotCache();
        return;
      }
      if (response.status === 403) {
        throw new Error(payload?.error || 'You do not have permission to delete products.');
      }
    }
  } catch (err) {
    if (String(err?.message || '').toLowerCase().includes('permission')) {
      throw err;
    }
    /* fall through to direct client deletion */
  }

  const { purgeWarehouseAssemblyInventoryAndFloorRuns } = await import('../utils/warehouseAssemblyDelete.js');
  const now = new Date().toISOString();
  const [, , , { data: links }, , , , , { error }] = await Promise.all([
    purgeWarehouseAssemblyInventoryAndFloorRuns(db, id, { skipRecompute: true }),
    db.from(SET_ITEMS).delete().eq('set_assembly_id', id),
    db.from(SET_ITEMS).delete().eq('component_assembly_id', id),
    db.from(ASSEMBLY_PACKETS).select('packet_id').eq('assembly_id', id),
    db.from(ASSEMBLY_PACKETS).delete().eq('assembly_id', id),
    db.from(PACKETS).update({ assembly_id: null, updated_at: now }).eq('assembly_id', id),
    db.from(ASSEMBLY_LOCATIONS).delete().eq('assembly_id', id),
    db.from(ASSEMBLY_COLORS).delete().eq('assembly_id', id),
    db.from(ASSEMBLIES).delete().eq('id', id),
  ]);
  if (error) throw new Error(error.message || 'Failed to delete product');
  invalidateWarehouseCatalogCache();
  const { invalidateProductionPortalSnapshotCache } = await import('../utils/loadProductionPortalCatalogInputs.js');
  invalidateProductionPortalSnapshotCache();
  Promise.allSettled([
    ...(links || []).map((row) => refreshPacketPrimaryAssemblyId(row.packet_id)),
    purgeWarehouseAssemblyImages(id),
    purgeWarehouseFloor2WipImages(id),
  ]).catch(() => {});
}

export async function saveWarehousePacket(payload, { id } = {}) {
  const assemblyId = payload?.assembly_id || null;
  const sku = normalizeWarehousePacketScan(payload?.sku);
  const name = titleCaseWords(String(payload?.name || '').trim());
  const warehouseLocationId = payload?.warehouse_location_id;
  const packetNumber = Number(payload?.packet_number);
  const qtyPerUnit = Math.max(1, Number(payload?.qty_per_unit) || 1);

  if (!sku) throw new Error('Packet SKU is required');
  if (!name) throw new Error('Name is required');
  await assertUniqueWarehousePacketName(name, { excludePacketId: id });
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured');
  if (!Number.isFinite(packetNumber) || packetNumber < 1) throw new Error('Packet number must be at least 1');
  await assertUniqueWarehouseSku(sku, {
    excludePacketId: id,
    linkedAssemblyId: assemblyId,
  });

  if (assemblyId) {
    const { data: assembly, error: aErr } = await db
      .from(ASSEMBLIES)
      .select('packet_count')
      .eq('id', assemblyId)
      .maybeSingle();
    if (aErr) throw new Error(aErr.message || 'Failed to load product');
    const required = Number(assembly?.packet_count);
    if (!Number.isFinite(required) || required < 1) {
      throw new Error('Set total packets on the product before linking packets.');
    }
    if (packetNumber > required) {
      throw new Error(`Packet # must be between 1 and ${required} for this product.`);
    }
    const { data: linkRows } = await db
      .from(ASSEMBLY_PACKETS)
      .select('packet_id')
      .eq('assembly_id', assemblyId);
    const siblingIds = (linkRows || []).map((r) => r.packet_id).filter(Boolean);
    if (siblingIds.length) {
      const { data: siblings } = await db
        .from(PACKETS)
        .select('id, packet_number')
        .in('id', siblingIds);
      const clash = (siblings || []).find(
        (p) => String(p.id) !== String(id || '')
          && Number(p.packet_number) === packetNumber,
      );
      if (clash) throw new Error(`Packet #${packetNumber} is already used on this product.`);
    }
  }

  const categoryId = payload?.category_id || null;

  const row = {
    assembly_id: assemblyId,
    sku,
    name,
    category_id: categoryId,
    location_id: warehouseLocationId,
    packet_number: packetNumber,
    qty_per_unit: qtyPerUnit,
    item_kind: WAREHOUSE_ITEM_KIND.PACKET,
    updated_at: new Date().toISOString(),
  };

  const syncPacketAssemblyLink = async (packetId) => {
    if (!assemblyId) return;
    const now = row.updated_at;
    await db.from(ASSEMBLY_PACKETS).upsert({
      assembly_id: assemblyId,
      packet_id: packetId,
      qty_per_unit: qtyPerUnit,
      max_cartons: null,
      updated_at: now,
    }, { onConflict: 'assembly_id,packet_id' });
    await refreshPacketPrimaryAssemblyId(packetId);
  };

  if (id) {
    const { error } = await db.from(PACKETS).update(row).eq('id', id);
    if (error) throw new Error(error.message || 'Failed to update packet');
    await syncPacketAssemblyLink(id);
    invalidateWarehouseCatalogCache();
    return { ...row, id };
  }

  const { data, error } = await db.from(PACKETS).insert({
    ...row,
    created_at: row.updated_at,
  }).select('*').single();
  if (error) throw new Error(error.message || 'Failed to create packet');

  const startingQty = Math.max(0, Number(payload?.initial_quantity) || 0);
  await db.from(INVENTORY).upsert({
    packet_id: data.id,
    location_id: warehouseLocationId,
    quantity: startingQty,
  }, { onConflict: 'packet_id,location_id' });

  await syncPacketAssemblyLink(data.id);
  invalidateWarehouseCatalogCache();
  return data;
}

/** Replace a packet with a finished warehouse product (same SKU/name); packet row is removed. */
export async function convertWarehousePacketToProduct(packetId, {
  warehouseLocationId,
  locationIds = [],
} = {}) {
  const pid = String(packetId || '');
  if (!pid) throw new Error('Packet is required');
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured');

  const { data: packet, error: pErr } = await db.from(PACKETS).select('*').eq('id', pid).maybeSingle();
  if (pErr) throw new Error(pErr.message || 'Failed to load packet');
  if (!packet) throw new Error('Packet not found');

  const { data: inventoryRows, error: invErr } = await db.from(INVENTORY).select('*').eq('packet_id', pid);
  if (invErr) throw new Error(invErr.message || 'Failed to read packet stock');

  await deleteWarehousePacket(pid);

  const result = await saveWarehouseAssembly({
    name: packet.name,
    family_sku: packet.sku,
    category_id: packet.category_id || null,
    inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
    catalog_kind: 'product',
    packet_links: [],
    location_ids: locationIds,
    warehouse_location_id: warehouseLocationId,
  }, { id: null });

  await mergePacketInventoryIntoAssembly(result.id, inventoryRows);

  invalidateWarehouseCatalogCache();
  return { assemblyId: result.id };
}

export async function deleteWarehousePacket(packetId) {
  const id = String(packetId || '');
  if (!id) return;
  await db.from(ASSEMBLY_PACKETS).delete().eq('packet_id', id);
  await db.from(INVENTORY).delete().eq('packet_id', id);
  const { error } = await db.from(PACKETS).delete().eq('id', id);
  if (error) throw new Error(error.message || 'Failed to delete packet');
  invalidateWarehouseCatalogCache();
}

export async function incrementWarehousePacketByScan(scan, warehouseLocationId, delta = 1) {
  const { data: packets, error } = await db.from(PACKETS).select('*');
  if (error) throw new Error(error.message || 'Failed to load packets');
  const packet = resolvePacketFromScan(scan, packets || []);
  if (!packet) throw new Error(`No packet matches scan: ${String(scan || '').slice(0, 40)}`);

  const { data: packetInventory } = await db.from(INVENTORY)
    .select('quantity')
    .eq('packet_id', packet.id)
    .eq('location_id', warehouseLocationId)
    .maybeSingle();
  const prevQty = Math.max(0, Number(packetInventory?.quantity) || 0);
  const next = Math.max(0, prevQty + Number(delta || 0));
  await setWarehousePacketQuantity(packet.id, warehouseLocationId, next);
  return { packet, quantity: next };
}

export async function setWarehousePacketQuantity(packetId, locationId, quantity) {
  const qty = Math.max(0, Number(quantity) || 0);
  if (!packetId || !locationId) throw new Error('Packet and location are required');
  const { error } = await db.from(INVENTORY).upsert({
    packet_id: packetId,
    location_id: locationId,
    quantity: qty,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'packet_id,location_id' });
  if (error) throw new Error(error.message || 'Failed to update quantity');
  const { recomputeWarehouseLocationStock } = await import('./warehouseTransfer');
  await recomputeWarehouseLocationStock(locationId);
  invalidateWarehouseCatalogCache();
}

const WAREHOUSE_IMAGE_BUCKET = 'productimages';

function warehouseAssemblyImageFolder(assemblyId) {
  return warehouseVariantImageFolder(assemblyId);
}

async function purgeWarehouseAssemblyImages(assemblyId, keepPath = '') {
  const folderPath = warehouseAssemblyImageFolder(assemblyId);
  try {
    const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
    const { data: entries, error } = await bucket.list(folderPath, { limit: 100 });
    if (error || !Array.isArray(entries) || !entries.length) return;
    const keep = String(keepPath || '').trim();
    const targets = entries
      .map((entry) => `${folderPath}/${entry.name}`)
      .filter((path) => path !== keep);
    if (targets.length) await bucket.remove(targets);
  } catch (err) {
    console.warn('Failed to purge warehouse assembly images', err);
  }
}

/** Parent card photo only — never writes warehouse_assemblies.image_url. */
export async function uploadWarehouseProductGroupImage(groupId, file) {
  const id = String(groupId || '').trim();
  if (!id) throw new Error('Product group is required');
  if (!file) throw new Error('No image file selected');
  const folderPath = warehouseProductGroupImageFolder(id);
  const fallbackExt = 'jpg';
  const rawExt = (file.name || '').split('.').pop();
  const ext = (rawExt || fallbackExt).replace(/[^0-9a-z]/gi, '').toLowerCase() || fallbackExt;
  const filePath = `${folderPath}/main-${Date.now()}.${ext}`;
  const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
  const { error: uploadError } = await bucket.upload(filePath, file, { upsert: true });
  if (uploadError) throw new Error(uploadError.message || 'Image upload failed');
  const { data: publicUrlData } = bucket.getPublicUrl(filePath);
  const publicUrl = publicUrlData?.publicUrl;
  if (!publicUrl) throw new Error('Failed to get public URL for image.');
  const now = new Date().toISOString();
  const { error: updErr } = await db.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).update({
    image_url: publicUrl,
    updated_at: now,
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to save parent photo');
  const { data: peers } = await db.from(ASSEMBLIES).select('id, metadata');
  await Promise.all((peers || []).filter((row) => {
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    return String(meta.product_group_id || '') === id;
  }).map((row) => db.from(ASSEMBLIES).update({
    metadata: mergeProductGroupMetadata(row.metadata, {
      productGroupId: id,
      parentImageUrl: publicUrl,
    }),
    updated_at: now,
  }).eq('id', row.id)));
  invalidateWarehouseCatalogCache();
  return publicUrl;
}

async function fileToDataUrlBase64(file) {
  if (typeof FileReader === 'undefined') {
    const buf = Buffer.from(await file.arrayBuffer());
    return buf.toString('base64');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      resolve(raw.includes(',') ? raw.split(',').pop() : raw);
    };
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });
}

/** Upload product photo; stored on warehouse_assemblies.image_url (syncs to mobile catalog). */
export async function uploadWarehouseAssemblyImage(assemblyId, file) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('Product id is required');
  if (!file) throw new Error('No image file selected');

  const { data: existingMetaRow } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
  const existingMeta = existingMetaRow?.metadata && typeof existingMetaRow.metadata === 'object'
    ? existingMetaRow.metadata
    : {};
  const store = existingMeta.storeroom && typeof existingMeta.storeroom === 'object'
    ? { ...existingMeta.storeroom }
    : {};

  if (store.is_storeroom_material === true) {
    const { postCarpentryCatalog } = await import('./carpentryCatalogApi');
    const imageBase64 = await fileToDataUrlBase64(file);
    const result = await postCarpentryCatalog({
      op: 'upload-storeroom-photo',
      assembly_id: id,
      image_base64: imageBase64,
    });
    const publicUrl = String(result?.image_url || '').trim();
    if (!publicUrl) throw new Error('Failed to save storeroom photo');
    try {
      const { syncWarehouseSkuFamilyFloor1CatalogImage } = await import('../utils/warehouseFloor1CatalogImage.js');
      await syncWarehouseSkuFamilyFloor1CatalogImage(db, id, publicUrl);
    } catch (syncErr) {
      console.warn('[uploadWarehouseAssemblyImage] SKU family image sync failed:', syncErr?.message || syncErr);
    }
    invalidateWarehouseCatalogCache();
    return publicUrl;
  }

  const fallbackExt = 'jpg';
  const rawExt = (file.name || '').split('.').pop();
  const ext = (rawExt || fallbackExt).replace(/[^0-9a-z]/gi, '').toLowerCase() || fallbackExt;
  const filePath = `${warehouseAssemblyImageFolder(id)}/main-${Date.now()}.${ext}`;

  const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
  const { error: uploadError } = await bucket.upload(filePath, file, { upsert: true });
  if (uploadError) throw new Error(uploadError.message || 'Image upload failed');

  const { data: publicUrlData } = bucket.getPublicUrl(filePath);
  const publicUrl = publicUrlData?.publicUrl;
  if (!publicUrl) throw new Error('Failed to get public URL for image.');

  const now = new Date().toISOString();
  const { error: updErr } = await db.from(ASSEMBLIES).update({
    image_url: publicUrl,
    ...(store.is_storeroom_material === true ? { metadata: { ...existingMeta, storeroom: store } } : {}),
    updated_at: now,
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to save image on product');
  await purgeWarehouseAssemblyImages(id, filePath);

  try {
    const { syncWarehouseSkuFamilyFloor1CatalogImage } = await import('../utils/warehouseFloor1CatalogImage.js');
    await syncWarehouseSkuFamilyFloor1CatalogImage(db, id, publicUrl);
  } catch (syncErr) {
    console.warn('[uploadWarehouseAssemblyImage] SKU family image sync failed:', syncErr?.message || syncErr);
  }

  invalidateWarehouseCatalogCache();
  return publicUrl;
}

/** Clear product photo from storage and warehouse_assemblies.image_url. */
export async function removeWarehouseAssemblyImage(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('Product id is required');

  await purgeWarehouseAssemblyImages(id);
  const { error: updErr } = await db.from(ASSEMBLIES).update({
    image_url: null,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to remove image from product');
  invalidateWarehouseCatalogCache();
}

function warehouseFloor2WipImageFolder(assemblyId) {
  return `${warehouseAssemblyImageFolder(assemblyId)}/floor2-wip`;
}

async function purgeWarehouseFloor2WipImages(assemblyId) {
  const folderPath = warehouseFloor2WipImageFolder(assemblyId);
  try {
    const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
    const { data: entries, error } = await bucket.list(folderPath, { limit: 100 });
    if (error || !Array.isArray(entries) || !entries.length) return;
    const targets = entries.map((entry) => `${folderPath}/${entry.name}`);
    await bucket.remove(targets);
  } catch (err) {
    console.warn('Failed to purge Floor 2 WIP images', err);
  }
}

/** Upload WIP photo for Floor 2 / production apps (metadata.floor2_wip_image_url — not Floor 1 image_url). */
export async function uploadWarehouseFloor2WipImage(assemblyId, file) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('Product id is required');
  if (!file) throw new Error('No image file selected');

  const { data: existing, error: loadErr } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
  if (loadErr) throw new Error(loadErr.message || 'Failed to load product');

  await purgeWarehouseFloor2WipImages(id);
  const fallbackExt = 'jpg';
  const rawExt = (file.name || '').split('.').pop();
  const ext = (rawExt || fallbackExt).replace(/[^0-9a-z]/gi, '').toLowerCase() || fallbackExt;
  const filePath = `${warehouseFloor2WipImageFolder(id)}/main-${Date.now()}.${ext}`;

  const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
  const { error: uploadError } = await bucket.upload(filePath, file, { upsert: true });
  if (uploadError) throw new Error(uploadError.message || 'Image upload failed');

  const { data: publicUrlData } = bucket.getPublicUrl(filePath);
  const publicUrl = publicUrlData?.publicUrl;
  if (!publicUrl) throw new Error('Failed to get public URL for image.');

  const now = new Date().toISOString();
  const metadata = mergeWarehouseFloor2WipImageMetadata(existing?.metadata, publicUrl);
  const { error: updErr } = await db.from(ASSEMBLIES).update({
    metadata,
    updated_at: now,
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to save Floor 2 WIP image');

  const { syncWarehouseSkuFamilyFloor2WipImage } = await import('../utils/warehouseSkuFamilyIdentity.js');
  await syncWarehouseSkuFamilyFloor2WipImage(db, id, publicUrl);

  invalidateWarehouseCatalogCache();
  return publicUrl;
}

/** Remove Floor 2 WIP photo only (does not change Floor 1 catalog image_url). */
export async function removeWarehouseFloor2WipImage(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('Product id is required');

  const { data: existing, error: loadErr } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
  if (loadErr) throw new Error(loadErr.message || 'Failed to load product');

  await purgeWarehouseFloor2WipImages(id);
  const metadata = mergeWarehouseFloor2WipImageMetadata(existing?.metadata, '');
  const { error: updErr } = await db.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to remove Floor 2 WIP image');
  const { syncWarehouseSkuFamilyFloor2WipImage } = await import('../utils/warehouseSkuFamilyIdentity.js');
  await syncWarehouseSkuFamilyFloor2WipImage(db, id, '');
  invalidateWarehouseCatalogCache();
}

async function applyFloor2WipFamilyImageToAssemblies(assemblyIds, publicUrl) {
  const ids = [...new Set((assemblyIds || []).map((id) => String(id).trim()).filter(Boolean))];
  if (!ids.length) throw new Error('assembly_ids required');
  const now = new Date().toISOString();
  for (const id of ids) {
    const { data: existing, error: loadErr } = await db.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
    if (loadErr) throw new Error(loadErr.message || 'Failed to load product');
    const metadata = mergeWarehouseFloor2WipFamilyImageMetadata(existing?.metadata, publicUrl);
    const { error: updErr } = await db.from(ASSEMBLIES).update({ metadata, updated_at: now }).eq('id', id);
    if (updErr) throw new Error(updErr.message || 'Failed to save family WIP image');
  }
}

/** Family-level WIP photo (shared across variants) — stored on each variant assembly metadata. */
export async function uploadWarehouseFloor2WipFamilyImage(assemblyIds, file) {
  const ids = [...new Set((assemblyIds || []).map((id) => String(id).trim()).filter(Boolean))];
  if (!ids.length) throw new Error('assembly_ids required');
  if (!file) throw new Error('No image file selected');

  const primaryId = ids[0];
  await purgeWarehouseFloor2WipFamilyImages(primaryId);

  const fallbackExt = 'jpg';
  const rawExt = (file.name || '').split('.').pop();
  const ext = (rawExt || fallbackExt).replace(/[^0-9a-z]/gi, '').toLowerCase() || fallbackExt;
  const filePath = `${warehouseFloor2WipImageFolder(primaryId)}/family-${Date.now()}.${ext}`;

  const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
  const { error: uploadError } = await bucket.upload(filePath, file, { upsert: true });
  if (uploadError) throw new Error(uploadError.message || 'Image upload failed');

  const { data: publicUrlData } = bucket.getPublicUrl(filePath);
  const publicUrl = publicUrlData?.publicUrl;
  if (!publicUrl) throw new Error('Failed to get public URL for image.');

  await applyFloor2WipFamilyImageToAssemblies(ids, publicUrl);
  invalidateWarehouseCatalogCache();
  return publicUrl;
}

export async function removeWarehouseFloor2WipFamilyImage(assemblyIds) {
  const ids = [...new Set((assemblyIds || []).map((id) => String(id).trim()).filter(Boolean))];
  if (!ids.length) throw new Error('assembly_ids required');
  await purgeWarehouseFloor2WipFamilyImages(ids[0]);
  await applyFloor2WipFamilyImageToAssemblies(ids, '');
}

async function purgeWarehouseFloor2WipFamilyImages(assemblyId) {
  const folderPath = warehouseFloor2WipImageFolder(assemblyId);
  try {
    const bucket = db.storage.from(WAREHOUSE_IMAGE_BUCKET);
    const { data: entries, error } = await bucket.list(folderPath, { limit: 100 });
    if (error || !Array.isArray(entries) || !entries.length) return;
    const targets = entries
      .filter((entry) => String(entry.name || '').startsWith('family-'))
      .map((entry) => `${folderPath}/${entry.name}`);
    if (targets.length) await bucket.remove(targets);
  } catch (err) {
    console.warn('Failed to purge Floor 2 family WIP images', err);
  }
}

const INLINE_ASSEMBLY_NUMERIC_FIELDS = new Set([
  'dim_length',
  'dim_width',
  'dim_height',
]);

/** Partial update for inline edits on the warehouse products list. */
export async function patchWarehouseAssemblyFields(assemblyId, fields) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('Product id is required');
  const patch = { updated_at: new Date().toISOString() };

  if (Object.prototype.hasOwnProperty.call(fields || {}, 'family_sku')) {
    const familySku = normalizeWarehouseProductSku(fields.family_sku);
    if (!familySku) throw new Error('SKU is required');
    const { data: current } = await db
      .from(ASSEMBLIES)
      .select('dim_length, dim_width, dim_height')
      .eq('id', id)
      .maybeSingle();
    await assertUniqueWarehouseSku(familySku, {
      excludeAssemblyId: id,
      dim_length: current?.dim_length,
      dim_width: current?.dim_width,
      dim_height: current?.dim_height,
    });
    patch.family_sku = familySku;
  }

  if (Object.prototype.hasOwnProperty.call(fields || {}, 'name')) {
    const name = String(fields.name || '').trim();
    if (!name) throw new Error('Product name is required');
    patch.name = name;
  }

  if (Object.prototype.hasOwnProperty.call(fields || {}, 'category_id')) {
    const cid = fields.category_id;
    patch.category_id = cid == null || cid === '' ? null : String(cid);
  }

  if (Object.prototype.hasOwnProperty.call(fields || {}, 'accessory_subcategory_ids')) {
    const { data: existingMeta, error: metaErr } = await db
      .from(ASSEMBLIES)
      .select('metadata')
      .eq('id', id)
      .maybeSingle();
    if (metaErr) throw new Error(metaErr.message || 'Failed to load product metadata');
    const ids = [...new Set((fields.accessory_subcategory_ids || []).map((v) => String(v || '').trim()).filter(Boolean))];
    patch.metadata = {
      ...(existingMeta?.metadata && typeof existingMeta.metadata === 'object' ? existingMeta.metadata : {}),
      accessory_subcategory_ids: ids,
    };
  }

  if (countryOfOriginFromPayload(fields).present) {
    const { data: existingMeta, error: metaErr } = await db
      .from(ASSEMBLIES)
      .select('metadata')
      .eq('id', id)
      .maybeSingle();
    if (metaErr) throw new Error(metaErr.message || 'Failed to load product metadata');
    patch.metadata = applyCountryOfOriginToMetadata({
      ...(existingMeta?.metadata && typeof existingMeta.metadata === 'object' ? existingMeta.metadata : {}),
      ...(patch.metadata && typeof patch.metadata === 'object' ? patch.metadata : {}),
    }, fields);
  }

  Object.entries(fields || {}).forEach(([key, raw]) => {
    if (!INLINE_ASSEMBLY_NUMERIC_FIELDS.has(key)) return;
    if (raw === '' || raw == null) {
      patch[key] = null;
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      throw new Error(`Invalid value for ${key}`);
    }
    patch[key] = n;
  });
  if (
    INLINE_ASSEMBLY_NUMERIC_FIELDS.has('dim_length')
    && ['dim_length', 'dim_width', 'dim_height'].some((k) => Object.prototype.hasOwnProperty.call(patch, k))
  ) {
    const { data: current } = await db
      .from(ASSEMBLIES)
      .select('family_sku, dim_length, dim_width, dim_height, metadata')
      .eq('id', id)
      .maybeSingle();
    const meta = current?.metadata && typeof current.metadata === 'object' ? current.metadata : {};
    await assertUniqueWarehouseSku(current?.family_sku || patch.family_sku, {
      excludeAssemblyId: id,
      farmCatalog: meta.farm_catalog === true || meta.farm_warehouse_product === true,
      dim_length: patch.dim_length !== undefined ? patch.dim_length : current?.dim_length,
      dim_width: patch.dim_width !== undefined ? patch.dim_width : current?.dim_width,
      dim_height: patch.dim_height !== undefined ? patch.dim_height : current?.dim_height,
    });
  }
  if (Object.keys(patch).length <= 1) return { id };
  const { error } = await db.from(ASSEMBLIES).update(patch).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to update product');
  const { syncWarehouseSkuFamilyIdentityRows } = await import('../utils/warehouseSkuFamilyIdentity.js');
  await syncWarehouseSkuFamilyIdentityRows(db, id, patch);
  invalidateWarehouseCatalogCache();
  return { id, ...patch };
}

export async function saveWarehouseAccessorySubcategory(rawName) {
  const name = titleCaseWords(String(rawName || '').trim());
  if (!name) throw new Error('Subcategory name is required.');
  const { data: existing, error: loadErr } = await db
    .from(ASSEMBLIES)
    .select('id, name, metadata')
    .contains('metadata', { catalog_role: WAREHOUSE_CATALOG_ROLE.ACCESSORY_SUBCATEGORY });
  if (loadErr) {
    const { data: all, error: allErr } = await db.from(ASSEMBLIES).select('id, name, metadata');
    if (allErr) throw new Error(allErr.message || 'Failed to load accessory subcategories');
    const match = (all || []).find((row) => {
      const role = String(row?.metadata?.catalog_role || '').toLowerCase();
      return role === WAREHOUSE_CATALOG_ROLE.ACCESSORY_SUBCATEGORY
        && String(row.name || '').trim().toLowerCase() === name.toLowerCase();
    });
    if (match) return match;
  } else {
    const match = (existing || []).find(
      (row) => String(row.name || '').trim().toLowerCase() === name.toLowerCase(),
    );
    if (match) return match;
  }

  const sku = await generateUniqueWarehouseSku();
  const now = new Date().toISOString();
  const { data, error } = await db.from(ASSEMBLIES).insert({
    name,
    family_sku: sku,
    item_kind: WAREHOUSE_ITEM_KIND.PRODUCT,
    inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
    packet_count: null,
    units_per_carton: 1,
    metadata: { catalog_role: WAREHOUSE_CATALOG_ROLE.ACCESSORY_SUBCATEGORY },
    created_at: now,
    updated_at: now,
  }).select('*').single();
  if (error) throw new Error(error.message || 'Failed to create accessory subcategory');
  invalidateWarehouseCatalogCache();
  return data;
}

export async function saveWarehouseAccessory({
  name,
  qty = 0,
  subcategoryId,
  subcategoryName,
  imageFile = null,
  floor = '1',
} = {}) {
  const title = titleCaseWords(String(name || '').trim());
  if (!title) throw new Error('Accessory name is required.');
  const sid = String(subcategoryId || '').trim();
  if (!sid) throw new Error('Choose an accessory subcategory.');
  const sku = await generateUniqueWarehouseSku();
  const now = new Date().toISOString();
  const quantity = Math.max(0, Math.floor(Number(qty) || 0));
  const { data, error } = await db.from(ASSEMBLIES).insert({
    name: title,
    family_sku: sku,
    item_kind: WAREHOUSE_ITEM_KIND.PRODUCT,
    inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
    packet_count: null,
    units_per_carton: 1,
    metadata: {
      catalog_role: WAREHOUSE_CATALOG_ROLE.ACCESSORY,
      accessory_subcategory_id: sid,
      accessory_subcategory_name: String(subcategoryName || '').trim(),
    },
    created_at: now,
    updated_at: now,
  }).select('*').single();
  if (error) throw new Error(error.message || 'Failed to create accessory');
  const assemblyId = data.id;

  const { data: locRows } = await db.from('locations').select('id, name');
  const floorKey = String(floor || '1');
  let locationId = WAREHOUSE_FACTORY_LOCATION_ID;
  if (floorKey === '2') {
    locationId = resolveWarehouseFloor2Location(locRows || [])?.id || locationId;
  }
  if (locationId) {
    await setWarehouseAssemblyQuantity(assemblyId, locationId, quantity);
  }

  let imageUrl = '';
  if (imageFile) {
    imageUrl = await uploadWarehouseAssemblyImage(assemblyId, imageFile);
    if (floorKey === '2') {
      const { data: existing } = await db.from(ASSEMBLIES).select('metadata').eq('id', assemblyId).maybeSingle();
      const metadata = mergeWarehouseFloor2WipImageMetadata(existing?.metadata, imageUrl);
      await db.from(ASSEMBLIES).update({ metadata, updated_at: new Date().toISOString() }).eq('id', assemblyId);
    }
  }

  invalidateWarehouseCatalogCache();
  return { ...data, image_url: imageUrl || data.image_url };
}
