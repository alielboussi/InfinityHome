import { newUuid } from './uuid.js';
import { attachWarehouseStockTotals } from '../../src/utils/warehouseCatalogStock.js';
import {
  analyzeAssemblyPacketBom,
  normalizeWarehouseColorKey,
  normalizeWarehouseSku,
  normalizeWarehouseSkuKey,
  WAREHOUSE_INVENTORY_MODE,
} from '../../src/utils/warehouseAssemblyMath.js';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehousePacketScan,
  normalizeWarehouseProductSku,
} from '../../src/utils/warehouseScanResolver.js';
import { buildPacketsByAssembly } from '../../src/utils/warehouseAssemblyPacketPool.js';
import {
  WAREHOUSE_FACTORY_LOCATION_ID,
  isWarehouseSetRecipeLocation,
  warehouseCatalogAllowsSetCreate,
} from '../../src/constants/warehouseShowroomLocations.js';
import {
  resolveFarmGroupStockLocation,
  resolveFarmWarehouse1Location,
} from '../../src/constants/farmWarehouseLocations.js';
import {
  copyFloor2IdentityForFarmProduct,
  farmCatalogMetadata,
  findAssemblyBySkuInScope,
  isFarmCatalogAssembly,
  messageForSharedSkuInsertError,
} from '../../src/utils/farmWarehouseCatalogView.js';
import {
  assembliesWithMatchingSkuFromList,
  pickSkuFamilyIdentitySource,
} from '../../src/utils/warehouseSkuFamilyIdentity.js';
import {
  warehouseAssemblyDimensionKey,
  warehouseSkuDimensionClash,
} from '../../src/utils/warehouseSkuDimensionVariants.js';
import { resolveWarehouseFloor2Location } from '../../src/constants/warehouseFloorLocations.js';
import {
  applyCountryOfOriginToMetadata,
  assertAllSubmittedCountriesValid,
  assertNewCreationCountriesRequired,
  countryOfOriginFromPayload,
} from '../../src/utils/countryOfOrigin.js';
import { farmProductHasFloor1Route } from '../../src/utils/farmDeliveryRoutes.js';
import {
  validateSetComponentAssembly,
  isWarehouseSetAssembly,
} from '../../src/utils/warehouseCatalogHierarchy.js';
import {
  assertWarehouseProductQtyIncrementOnly,
  currentAssemblyWarehouseUnits,
  packetUpdatesForAssemblyTargetUnits,
} from '../../src/utils/warehouseAssemblyProductQuantity.js';
import { assemblyDerivesWarehouseStockFromPackets } from '../../src/utils/warehouseAssemblyMath.js';
import { setWarehousePacketQuantityServer } from './warehouseLocationStockRecompute.js';
import { listProductionPresetsGrouped } from './warehouseProductionPresets.js';
import { listCarpentryFloorRuns } from './carpentryCatalog.js';
import {
  buildWarehouseCategoryIndex,
  resolveWarehouseCategoryName,
} from '../../src/utils/warehouseCategoryLookup.js';
import { resolveSeaterSetCoverImageUrl } from '../../src/utils/warehouseSeaterSetCoverImage.js';
import { applyWarehouseSetQuantityFromRecipe } from '../../src/utils/warehouseSetAssemblyQty.js';
import { readWarehouseFootprintCapacityM3 } from '../../src/utils/farmWarehouseFootprint.js';
import {
  flattenPacketDimensions,
  packetDimPatchFromBody,
} from '../../src/utils/warehousePacketDimensions.js';

function locationWithFootprint(location) {
  if (!location || typeof location !== 'object') return location;
  const meta = location.metadata && typeof location.metadata === 'object' ? location.metadata : {};
  const warehouse_footprint = meta.warehouse_footprint || location.warehouse_footprint || null;
  return {
    ...location,
    warehouse_footprint,
    capacity_m3: readWarehouseFootprintCapacityM3({ ...location, warehouse_footprint, metadata: meta }),
  };
}

const ASSEMBLIES = 'warehouse_assemblies';
const ASSEMBLY_QTY_SELECT = 'id, packet_count, inventory_mode, item_kind, units_per_carton';
const PACKET_INVENTORY_IN_CHUNK = 30;
const PACKETS = 'warehouse_packets';
const ASSEMBLY_LOCATIONS = 'warehouse_assembly_locations';
const COLORS = 'warehouse_colors';
const ASSEMBLY_COLORS = 'warehouse_assembly_colors';
const ASSEMBLY_PACKETS = 'warehouse_assembly_packets';
const PACKET_INVENTORY = 'warehouse_packet_inventory';
const ASSEMBLY_INVENTORY = 'warehouse_assembly_inventory';

const WAREHOUSE_ITEM_KIND = Object.freeze({ PRODUCT: 'product', PACKET: 'packet', SET: 'set' });
const SET_ITEMS = 'warehouse_set_items';

function throwIfDatastoreError(err, fallback) {
  if (!err) return;
  let msg = '';
  if (typeof err === 'string') msg = err;
  else if (typeof err?.message === 'string') msg = err.message;
  else if (err?.message != null && typeof err.message !== 'object') msg = String(err.message);
  else if (typeof err?.code === 'string') msg = err.code;
  msg = String(msg || '').trim();
  throw new Error(msg || fallback);
}

const MOBILE_ASSEMBLY_FIELDS = [
  'id',
  'name',
  'family_sku',
  'packet_count',
  'image_url',
  'thumbnail_url',
  'cover_image_url',
  'photo_url',
  'metadata',
  'dim_length',
  'dim_width',
  'dim_height',
  'category_id',
  'inventory_mode',
  'item_kind',
  'units_per_carton',
  'turkish_name',
  'has_color_variants',
].join(', ');

const MOBILE_PACKET_FIELDS = [
  'id',
  'sku',
  'name',
  'packet_number',
  'assembly_id',
  'qty_per_unit',
  'metadata',
].join(', ');

const MOBILE_INVENTORY_FIELDS = 'id, packet_id, location_id, quantity';
const MOBILE_ASSEMBLY_INVENTORY_FIELDS = 'id, assembly_id, location_id, quantity';

function normalizeCategoryRows(rows) {
  return (rows || [])
    .map((row) => ({
      id: String(row?.id ?? '').trim(),
      name: String(row?.name ?? '').trim(),
    }))
    .filter((row) => row.id && row.name);
}

async function loadCategoriesForMobileCatalog(sb, assemblies) {
  const { data: allRows, error } = await sb.from('categories').select('id, name').order('name', { ascending: true });
  throwIfDatastoreError(error, 'Failed to load categories');
  const categories = normalizeCategoryRows(allRows);
  const byId = new Map(categories.map((c) => [c.id, c]));

  const missingIds = new Set();
  const categoryIndex = buildWarehouseCategoryIndex(categories);
  (assemblies || []).forEach((a) => {
    const cid = a?.category_id;
    if (cid == null || cid === '') return;
    const key = String(cid).trim();
    if (!key) return;
    if (resolveWarehouseCategoryName(key, categoryIndex)) return;
    if (!byId.has(key)) missingIds.add(key);
  });

  await Promise.all([...missingIds].map(async (id) => {
    const { data: row, error: rowErr } = await sb.from('categories').select('id, name').eq('id', id).maybeSingle();
    if (rowErr || !row?.id) return;
    const normalized = { id: String(row.id).trim(), name: String(row.name || '').trim() };
    if (!normalized.name) return;
    if (!byId.has(normalized.id)) {
      categories.push(normalized);
      byId.set(normalized.id, normalized);
    }
  }));

  categories.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return categories;
}

function enrichAssembliesWithCategoryNames(assemblies, categories) {
  const index = buildWarehouseCategoryIndex(categories);
  return (assemblies || []).map((assembly) => {
    const category_name = resolveWarehouseCategoryName(assembly?.category_id, index);
    return category_name ? { ...assembly, category_name } : assembly;
  });
}

const MOBILE_PACKET_FIELDS_FALLBACK = [
  'id',
  'sku',
  'name',
  'packet_number',
  'assembly_id',
  'qty_per_unit',
].join(', ');

async function selectPacketsOrdered(sb) {
  const withMeta = await sb.from(PACKETS).select(MOBILE_PACKET_FIELDS).order('packet_number', { ascending: true });
  if (!withMeta.error) return withMeta;
  return sb.from(PACKETS).select(MOBILE_PACKET_FIELDS_FALLBACK).order('packet_number', { ascending: true });
}

async function selectPacketsByIds(sb, ids) {
  const withMeta = await sb.from(PACKETS).select(MOBILE_PACKET_FIELDS).in('id', ids);
  if (!withMeta.error) return withMeta;
  return sb.from(PACKETS).select(MOBILE_PACKET_FIELDS_FALLBACK).in('id', ids);
}

async function loadMobileCatalogPackets(sb, assemblyPacketRows, packetLoad) {
  if (packetLoad === 'all') {
    const { data: packets, error } = await selectPacketsOrdered(sb);
    throwIfDatastoreError(error, 'Failed to load packets');
    return (packets || []).map(flattenPacketDimensions);
  }

  const ids = new Set(
    (assemblyPacketRows || []).map((row) => String(row.packet_id)).filter(Boolean),
  );
  const { data: legacyAssigned, error: legacyErr } = await sb
    .from(PACKETS)
    .select('id')
    .not('assembly_id', 'is', null);
  throwIfDatastoreError(legacyErr, 'Failed to load packet assignments');
  (legacyAssigned || []).forEach((row) => {
    if (row?.id) ids.add(String(row.id));
  });
  const idList = [...ids];
  if (!idList.length) return [];

  const merged = [];
  for (let i = 0; i < idList.length; i += PACKET_INVENTORY_IN_CHUNK) {
    const chunk = idList.slice(i, i + PACKET_INVENTORY_IN_CHUNK);
    const { data, error } = await selectPacketsByIds(sb, chunk);
    throwIfDatastoreError(error, 'Failed to load packets');
    merged.push(...(data || []));
  }
  merged.sort((a, b) => (Number(a.packet_number) || 0) - (Number(b.packet_number) || 0));
  return merged.map(flattenPacketDimensions);
}

/**
 * @param {{ packetLoad?: 'linked' | 'all', includeColors?: boolean }} [options]
 *   packetLoad `linked` (default) — only BOM-linked packets (fast product list).
 *   includeColors — default false for linked load.
 */
export async function fetchCatalogForMobile(sb, options = {}) {
  const packetLoad = options.packetLoad === 'all' ? 'all' : 'linked';
  const includeColors = options.includeColors === true || packetLoad === 'all';

  const { data: locations, error: locationsErr } = await sb
    .from('locations')
    .select('id, name, metadata')
    .order('name', { ascending: true });
  throwIfDatastoreError(locationsErr, 'Failed to load locations');

  const floor2Location = resolveWarehouseFloor2Location(locations || []);
  const floor2LocationId = floor2Location?.id ? String(floor2Location.id) : '';
  // Floor 1 finished-goods only. Do not fuzzy-match "Warehouse Floor 2" or
  // "Carpentry Warehouse *" — those names also contain "warehouse".
  const factoryRow = (locations || []).find(
    (l) => String(l.id) === String(WAREHOUSE_FACTORY_LOCATION_ID),
  );
  const warehouseLocationId = String(WAREHOUSE_FACTORY_LOCATION_ID);
  const warehouseLocation = factoryRow || {
    id: warehouseLocationId,
    name: 'Factory Warehouse',
  };

  let inventoryQuery = sb.from(PACKET_INVENTORY).select(MOBILE_INVENTORY_FIELDS);
  let assemblyInvQuery = sb.from(ASSEMBLY_INVENTORY).select(MOBILE_ASSEMBLY_INVENTORY_FIELDS);
  inventoryQuery = inventoryQuery.eq('location_id', warehouseLocationId);
  assemblyInvQuery = assemblyInvQuery.eq('location_id', warehouseLocationId);

  let floor2AssemblyInvQuery = null;
  if (floor2LocationId) {
    floor2AssemblyInvQuery = sb
      .from(ASSEMBLY_INVENTORY)
      .select(MOBILE_ASSEMBLY_INVENTORY_FIELDS)
      .eq('location_id', floor2LocationId);
  }

  const catalogQueries = [
    sb.from(ASSEMBLIES).select(MOBILE_ASSEMBLY_FIELDS).order('name', { ascending: true }),
    sb.from(ASSEMBLY_PACKETS).select('assembly_id, packet_id, qty_per_unit'),
    inventoryQuery,
    assemblyInvQuery,
  ];
  if (floor2AssemblyInvQuery) catalogQueries.push(floor2AssemblyInvQuery);
  if (includeColors) {
    catalogQueries.push(
      sb.from(ASSEMBLY_COLORS).select('assembly_id, color_id'),
      sb.from(COLORS).select('id, name, name_key').order('name', { ascending: true }),
    );
  }

  const catalogResults = await Promise.all(catalogQueries);
  const assembliesResult = catalogResults[0];
  const assemblyPacketsResult = catalogResults[1];
  const inventoryResult = catalogResults[2];
  const assemblyInvResult = catalogResults[3];
  const floor2AssemblyInvResult = floor2AssemblyInvQuery ? catalogResults[4] : { data: [], error: null };
  const colorBase = floor2AssemblyInvQuery ? 5 : 4;
  const assemblyColorsResult = includeColors ? catalogResults[colorBase] : { data: [], error: null };
  const colorsResult = includeColors ? catalogResults[colorBase + 1] : { data: [], error: null };

  throwIfDatastoreError(assembliesResult.error, 'Failed to load products');
  throwIfDatastoreError(assemblyPacketsResult.error, 'Failed to load packet links');
  throwIfDatastoreError(inventoryResult.error, 'Failed to load packet stock');
  throwIfDatastoreError(assemblyInvResult.error, 'Failed to load finished stock');
  if (floor2AssemblyInvQuery) {
    throwIfDatastoreError(floor2AssemblyInvResult.error, 'Failed to load Floor 2 finished stock');
  }
  if (includeColors) {
    throwIfDatastoreError(assemblyColorsResult.error, 'Failed to load colors');
    throwIfDatastoreError(colorsResult.error, 'Failed to load variant colors');
  }

  const assemblies = (assembliesResult.data || []).filter((row) => {
    const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const isFarm = meta.farm_catalog === true || meta.farm_warehouse_product === true;
    if (!isFarm) return true;
    return farmProductHasFloor1Route(row);
  });
  const assemblyPackets = assemblyPacketsResult.data;
  const packets = await loadMobileCatalogPackets(sb, assemblyPackets, packetLoad);

  const categories = await loadCategoriesForMobileCatalog(sb, assemblies);
  const assembliesWithCategories = enrichAssembliesWithCategoryNames(assemblies, categories);
  const presetGroups = await listProductionPresetsGrouped(sb);

  const { data: setItems, error: setItemsErr } = await sb.from(SET_ITEMS).select('*');
  throwIfDatastoreError(setItemsErr, 'Failed to load set items');

  const assemblyInventoryMerged = [
    ...(assemblyInvResult.data || []),
    ...(floor2AssemblyInvResult.data || []),
  ];

  return attachWarehouseStockTotals({
    assemblies: assembliesWithCategories || [],
    packets,
    inventory: inventoryResult.data || [],
    assemblyInventory: assemblyInventoryMerged,
    assemblyColors: assemblyColorsResult.data || [],
    assemblyPackets: assemblyPackets || [],
    colors: colorsResult.data || [],
    categories: categories || [],
    locations: (locations || []).map(locationWithFootprint),
    warehouseLocationId,
    warehouseLocationName: warehouseLocation?.name ?? 'Factory Warehouse',
    floor1Location: locationWithFootprint(factoryRow || warehouseLocation),
    floor2Location: floor2Location ? locationWithFootprint(floor2Location) : null,
    floor2LocationId: floor2LocationId || null,
    catalog_meta: { packet_load: packetLoad },
    production_presets: presetGroups.production_presets,
    seater_presets: presetGroups.seater,
    carpentry_presets: presetGroups.carpentry,
    setItems: setItems || [],
  });
}

export async function createCategoryForMobile(sb, rawName) {
  const name = String(rawName || '').trim();
  if (!name) throw new Error('Category name is required.');
  const { data: existingRows, error: fetchErr } = await sb.from('categories').select('id, name');
  if (fetchErr) throw new Error(fetchErr.message || 'Failed to load categories');
  const match = (existingRows || []).find(
    (c) => String(c.name || '').trim().toLowerCase() === name.toLowerCase(),
  );
  if (match) return match;
  const id = newUuid();
  const now = new Date().toISOString();
  const row = { id, name, created_at: now, updated_at: now };
  const { error } = await sb.from('categories').insert(row);
  if (error) throw new Error(error.message || 'Failed to create category');
  return row;
}

export async function findOrCreateWarehouseColorServer(sb, displayName) {
  const name = String(displayName || '').trim();
  if (!name) throw new Error('Color name is required');
  const nameKey = normalizeWarehouseColorKey(name);
  const { data, error } = await sb.from(COLORS).select('*');
  if (error) throw new Error(error.message || 'Failed to load colors');
  const match = (data || []).find((row) => {
    const key = row.name_key || normalizeWarehouseColorKey(row.name);
    return key === nameKey;
  });
  if (match) return match;

  const now = new Date().toISOString();
  const id = newUuid();
  const created = {
    id,
    name,
    name_key: nameKey,
    created_at: now,
    updated_at: now,
  };
  const { error: insErr } = await sb.from(COLORS).insert(created);
  if (insErr) throw new Error(insErr.message || 'Failed to create color');
  return created;
}

async function assertUniqueWarehouseSku(sb, sku, {
  excludeAssemblyId,
  linkedPacketIds,
  farmCatalog = false,
  uniqueSkuOnly = false,
  dim_length,
  dim_width,
  dim_height,
} = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) throw new Error('SKU is required');
  const dimKey = warehouseAssemblyDimensionKey({ dim_length, dim_width, dim_height });
  const [{ data: assemblies }, { data: packets }, { data: legacyProducts }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, dim_length, dim_width, dim_height'),
    sb.from(PACKETS).select('id, name, sku'),
    sb.from('products').select('id, name, sku'),
  ]);

  const isFarmMeta = (row) => {
    const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    return meta.farm_catalog === true || meta.farm_warehouse_product === true;
  };
  const productClash = (assemblies || []).find((row) => {
    if (farmCatalog ? !isFarmMeta(row) : isFarmMeta(row)) return false;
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

  if (!farmCatalog) {
    const packetClash = (packets || []).find(
      (row) => normalizeWarehouseSkuKey(row.sku) === key
        && !(linkedPacketIds || []).some((pid) => String(pid) === String(row.id)),
    );
    if (packetClash) {
      throw new Error(`SKU already used by warehouse packet "${packetClash.name || packetClash.sku}".`);
    }

    const legacyClash = (legacyProducts || []).find(
      (row) => normalizeWarehouseSkuKey(row.sku) === key,
    );
    if (legacyClash) {
      throw new Error(`SKU already used by catalog product "${legacyClash.name || legacyClash.sku}".`);
    }
  }
}

function normalizePacketLinks(packetLinks) {
  return (packetLinks || [])
    .map((link) => ({
      packet_id: String(link.packet_id || link.id || ''),
      qty_per_unit: Math.max(1, Math.floor(Number(link.qty_per_unit) || 1)),
    }))
    .filter((link) => link.packet_id);
}

async function syncAssemblyColors(sb, assemblyId, colorIds) {
  const id = String(assemblyId || '');
  if (!id) return;
  await sb.from(ASSEMBLY_COLORS).delete().eq('assembly_id', id);
  const rows = (colorIds || [])
    .filter(Boolean)
    .map((colorId) => ({ assembly_id: id, color_id: colorId }));
  if (!rows.length) return;
  const { error } = await sb.from(ASSEMBLY_COLORS).upsert(rows, {
    onConflict: 'assembly_id,color_id',
  });
  if (error) throw new Error(error.message || 'Failed to save product colors');
}

async function syncAssemblyLocations(sb, assemblyId, locationIds) {
  const id = String(assemblyId || '');
  if (!id) return;
  await sb.from(ASSEMBLY_LOCATIONS).delete().eq('assembly_id', id);
  const rows = (locationIds || [])
    .filter(Boolean)
    .map((locationId) => ({ assembly_id: id, location_id: locationId }));
  if (!rows.length) return;
  const { error } = await sb.from(ASSEMBLY_LOCATIONS).upsert(rows, {
    onConflict: 'assembly_id,location_id',
  });
  if (error) throw new Error(error.message || 'Failed to save product locations');
}

async function refreshPacketPrimaryAssemblyId(sb, packetId) {
  const pid = String(packetId || '');
  if (!pid) return;
  const { data: rows, error } = await sb
    .from(ASSEMBLY_PACKETS)
    .select('assembly_id')
    .eq('packet_id', pid);
  if (error) throw new Error(error.message || 'Failed to read packet assignments');
  const primary = rows?.[0]?.assembly_id ?? null;
  const { error: updErr } = await sb.from(PACKETS).update({
    assembly_id: primary,
    updated_at: new Date().toISOString(),
  }).eq('id', pid);
  if (updErr) throw new Error(updErr.message || 'Failed to update packet assignment');
}

async function syncAssemblyPackets(sb, assemblyId, packetLinks, warehouseLocationId) {
  const id = String(assemblyId || '');
  if (!id) throw new Error('Product id is required to link packets');
  const links = normalizePacketLinks(packetLinks);
  const now = new Date().toISOString();

  const { data: prevLinks, error: prevErr } = await sb
    .from(ASSEMBLY_PACKETS)
    .select('packet_id')
    .eq('assembly_id', id);
  if (prevErr) throw new Error(prevErr.message || 'Failed to read packet links');

  const { error: delErr } = await sb.from(ASSEMBLY_PACKETS).delete().eq('assembly_id', id);
  if (delErr) throw new Error(delErr.message || 'Failed to update packet links');

  for (const link of links) {
    const { error } = await sb.from(ASSEMBLY_PACKETS).upsert({
      assembly_id: id,
      packet_id: link.packet_id,
      qty_per_unit: link.qty_per_unit,
      max_cartons: null,
      updated_at: now,
    }, { onConflict: 'assembly_id,packet_id' });
    if (error) throw new Error(error.message || 'Failed to link packet');
    const { error: pktErr } = await sb.from(PACKETS).update({
      location_id: warehouseLocationId,
      qty_per_unit: link.qty_per_unit,
      updated_at: now,
    }).eq('id', link.packet_id);
    if (pktErr) throw new Error(pktErr.message || 'Failed to update packet');
    await refreshPacketPrimaryAssemblyId(sb, link.packet_id);
  }

  const touched = new Set([
    ...links.map((l) => String(l.packet_id)),
    ...(prevLinks || []).map((r) => String(r.packet_id)),
  ]);
  for (const pid of touched) {
    if (!links.some((l) => String(l.packet_id) === pid)) {
      await refreshPacketPrimaryAssemblyId(sb, pid);
    }
  }
}

async function validateAssemblyPacketNumbers(sb, assemblyId, packetCount) {
  const required = Number(packetCount);
  if (!Number.isFinite(required) || required < 1) {
    throw new Error('Set total packets on the product first.');
  }
  const { data: links, error: linkErr } = await sb
    .from(ASSEMBLY_PACKETS)
    .select('packet_id, qty_per_unit')
    .eq('assembly_id', assemblyId);
  if (linkErr) {
    throw new Error(linkErr.message || 'Failed to load packet links for validation');
  }
  const packetIds = (links || []).map((l) => l.packet_id).filter(Boolean);
  if (!packetIds.length) return analyzeAssemblyPacketBom(required, []);
  const { data: packets, error } = await sb
    .from(PACKETS)
    .select('id, packet_number, qty_per_unit')
    .in('id', packetIds);
  if (error) {
    throw new Error(error.message || 'Failed to load packets for validation');
  }
  const qtyByPacket = new Map(
    (links || []).map((l) => [
      String(l.packet_id),
      Math.max(1, Number(l.qty_per_unit) || 1),
    ]),
  );
  const rows = (packets || []).map((p) => ({
    ...p,
    qty_per_unit: qtyByPacket.get(String(p.id)) ?? 1,
  }));
  return analyzeAssemblyPacketBom(required, rows);
}

async function updateAssemblyPacketBomForMobile(sb, payload) {
  const assemblyId = String(payload?.id || payload?.assembly_id || '').trim();
  const warehouseLocationId = String(payload?.warehouse_location_id || '').trim();
  if (!assemblyId) throw new Error('Product id is required.');
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured');

  const { data: assembly, error: aErr } = await sb
    .from(ASSEMBLIES)
    .select('*')
    .eq('id', assemblyId)
    .maybeSingle();
  if (aErr) throw new Error(aErr.message || 'Failed to load product');
  if (!assembly) throw new Error('Product not found.');
  if (String(assembly.inventory_mode || WAREHOUSE_INVENTORY_MODE.PACKETS) !== WAREHOUSE_INVENTORY_MODE.PACKETS) {
    throw new Error('Only packet-BOM products can be edited here.');
  }

  const packetCountRaw = payload?.packet_count ?? assembly.packet_count;
  const packetCount = packetCountRaw === '' || packetCountRaw == null
    ? null
    : Number(packetCountRaw);
  if (!Number.isFinite(packetCount) || packetCount < 1) {
    throw new Error('Total packets is required when tracking stock by cartons.');
  }

  const packetLinkRows = normalizePacketLinks(payload?.packet_links);
  const linkedPacketIds = packetLinkRows.map((link) => link.packet_id);
  await assertUniqueWarehouseSku(sb, assembly.family_sku, {
    excludeAssemblyId: assemblyId,
    linkedPacketIds,
    dim_length: assembly.dim_length,
    dim_width: assembly.dim_width,
    dim_height: assembly.dim_height,
  });

  const now = new Date().toISOString();
  const { error: updErr } = await sb.from(ASSEMBLIES).update({
    packet_count: packetCount,
    updated_at: now,
  }).eq('id', assemblyId);
  if (updErr) throw new Error(updErr.message || 'Failed to update product');

  await syncAssemblyPackets(sb, assemblyId, packetLinkRows, warehouseLocationId);
  await validateAssemblyPacketNumbers(sb, assemblyId, packetCount);

  try {
    const { recomputeWarehouseLocationStockServer } = await import('./warehouseLocationStockRecompute.js');
    await recomputeWarehouseLocationStockServer(sb, warehouseLocationId);
  } catch (recomputeErr) {
    console.error('[warehouse] stock recompute after BOM save failed:', recomputeErr?.message || recomputeErr);
  }

  const { data: refreshed, error: refErr } = await sb
    .from(ASSEMBLIES)
    .select('*')
    .eq('id', assemblyId)
    .maybeSingle();
  if (refErr) throw new Error(refErr.message || 'Failed to reload product');
  return refreshed || { ...assembly, id: assemblyId, packet_count: packetCount };
}

async function syncAssemblySetItemsMobile(
  sb,
  setAssemblyId,
  setLocationId,
  setComponents,
  assembliesById,
  portal = '',
) {
  const setId = String(setAssemblyId || '');
  const locationId = String(setLocationId || '');
  if (!setId) return;
  if (!isWarehouseSetRecipeLocation(locationId, { portal })) {
    throw new Error('Set recipe location must be Warehouse (factory), Kitwe, or Lusaka.');
  }
  await sb.from(SET_ITEMS).delete().eq('set_assembly_id', setId).eq('location_id', locationId);
  const now = new Date().toISOString();
  const rows = [];
  const seen = new Set();
  (setComponents || []).forEach((line) => {
    const componentId = String(line?.component_assembly_id || line?.assembly_id || '').trim();
    if (!componentId || componentId === setId || seen.has(componentId)) return;
    const component = assembliesById?.get(componentId);
    validateSetComponentAssembly(component, { setAssemblyId: setId });
    seen.add(componentId);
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
  const { error } = await sb.from(SET_ITEMS).upsert(rows, {
    onConflict: 'location_id,set_assembly_id,component_assembly_id',
  });
  if (error) throw new Error(error.message || 'Failed to save set components');
}

async function applySeaterSetCoverImageFromComponents(sb, setAssemblyId, componentIds) {
  const ids = [...new Set((componentIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return;
  const { data: components, error: compErr } = await sb
    .from(ASSEMBLIES)
    .select('id, name, category_id, image_url, thumbnail_url, cover_image_url, photo_url')
    .in('id', ids);
  if (compErr) throw new Error(compErr.message || 'Failed to load set products for cover image');
  const { data: categories, error: catErr } = await sb.from('categories').select('id, name');
  if (catErr) throw new Error(catErr.message || 'Failed to load categories');
  const categoryIndex = buildWarehouseCategoryIndex(categories || []);
  const coverUrl = resolveSeaterSetCoverImageUrl(components || [], categoryIndex);
  if (coverUrl === undefined) return;
  const now = new Date().toISOString();
  const { error: updErr } = await sb
    .from(ASSEMBLIES)
    .update({ image_url: coverUrl, updated_at: now })
    .eq('id', setAssemblyId);
  if (updErr) throw new Error(updErr.message || 'Failed to set cover image on set');
}

async function saveSetAssemblyForMobile(sb, payload, createPortal) {
  const name = String(payload?.name || '').trim();
  const familySku = normalizeWarehouseProductSku(payload?.family_sku);
  const categoryId = payload?.category_id || null;
  const locationIds = payload?.location_ids || [];
  const warehouseLocationId = payload?.warehouse_location_id;
  const setComponents = payload?.set_components || [];
  const setLocationId = payload?.set_location_id || WAREHOUSE_FACTORY_LOCATION_ID;

  if (!name) throw new Error('Name is required');
  if (!familySku) throw new Error('Set SKU is required');
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured');
  if (!warehouseCatalogAllowsSetCreate(createPortal)) {
    throw new Error('You do not have permission to create sets in this catalog.');
  }
  if (!isWarehouseSetRecipeLocation(setLocationId, { portal: createPortal })) {
    throw new Error('Set recipe location must be Warehouse (factory), Kitwe, or Lusaka.');
  }

  await assertUniqueWarehouseSku(sb, familySku, { uniqueSkuOnly: true });

  const now = new Date().toISOString();
  const id = newUuid();
  const row = {
    id,
    name,
    family_sku: familySku,
    category_id: categoryId,
    retail_product_id: null,
    packet_count: null,
    inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
    has_color_variants: false,
    item_kind: WAREHOUSE_ITEM_KIND.SET,
    units_per_carton: 1,
    turkish_name: null,
    dim_length: null,
    dim_width: null,
    dim_height: null,
    created_at: now,
    updated_at: now,
  };
  const { error } = await sb.from(ASSEMBLIES).insert(row);
  if (error) throw new Error(error.message || 'Failed to create set');

  await syncAssemblyLocations(sb, id, locationIds);

  const { data: allAssemblies } = await sb.from(ASSEMBLIES).select('id, item_kind, name');
  const assembliesById = new Map((allAssemblies || []).map((a) => [String(a.id), a]));
  await syncAssemblySetItemsMobile(sb, id, setLocationId, setComponents, assembliesById, createPortal);

  const componentIds = (setComponents || []).map(
    (line) => String(line?.component_assembly_id || line?.assembly_id || '').trim(),
  ).filter(Boolean);
  await applySeaterSetCoverImageFromComponents(sb, id, componentIds);

  const { data: refreshedSet } = await sb.from(ASSEMBLIES).select('*').eq('id', id).maybeSingle();
  return refreshedSet || row;
}

export async function saveSetRecipeQuantitiesForMobile(sb, payload, user) {
  const setId = String(payload?.set_assembly_id || payload?.id || payload?.assembly_id || '').trim();
  const locationId = String(
    payload?.location_id || payload?.set_location_id || WAREHOUSE_FACTORY_LOCATION_ID,
  ).trim();
  const lines = payload?.set_components || payload?.lines || [];
  const portal = String(payload?.portal || payload?.create_portal || 'warehouse-products').trim();
  if (!setId) throw new Error('Set id is required.');

  const { data: assembly, error: aErr } = await sb.from(ASSEMBLIES).select('id, item_kind, name').eq('id', setId).maybeSingle();
  if (aErr) throw new Error(aErr.message || 'Failed to load set.');
  if (!assembly) throw new Error('Set not found.');
  if (String(assembly.item_kind || '').toLowerCase() !== WAREHOUSE_ITEM_KIND.SET) {
    throw new Error('Product is not a set.');
  }

  const { data: allAssemblies, error: listErr } = await sb.from(ASSEMBLIES).select('id, item_kind, name');
  if (listErr) throw new Error(listErr.message || 'Failed to load catalog.');
  const assembliesById = new Map((allAssemblies || []).map((a) => [String(a.id), a]));
  await syncAssemblySetItemsMobile(sb, setId, locationId, lines, assembliesById, portal);
  const componentIds = (lines || []).map(
    (line) => String(line?.component_assembly_id || line?.assembly_id || '').trim(),
  ).filter(Boolean);
  await applySeaterSetCoverImageFromComponents(sb, setId, componentIds);
  return { saved: true, set_assembly_id: setId, saved_by: user?.email || null };
}

export async function saveAssemblyForMobile(sb, payload) {
  const { denyWarehouseCatalogStoreroomMutation } = await import('../../src/utils/storeroomAccessPolicy.js');
  if (payload?.metadata?.storeroom?.is_storeroom_material === true) {
    denyWarehouseCatalogStoreroomMutation();
  }
  const updateId = String(payload?.id || payload?.assembly_id || '').trim();
  if (updateId) {
    const { data: existingHint } = await sb
      .from(ASSEMBLIES)
      .select('id, metadata')
      .eq('id', updateId)
      .maybeSingle();
    if (existingHint?.metadata?.storeroom?.is_storeroom_material === true) {
      denyWarehouseCatalogStoreroomMutation();
    }
  }
  if (updateId && payload?.country_only === true) {
    assertAllSubmittedCountriesValid(payload);
    const { data: existing, error: readErr } = await sb
      .from(ASSEMBLIES)
      .select('*')
      .eq('id', updateId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message || 'Failed to load product');
    if (!existing?.id) throw new Error('Product not found.');
    const metadata = applyCountryOfOriginToMetadata(
      existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {},
      payload,
    );
    const now = new Date().toISOString();
    const { error: updErr } = await sb.from(ASSEMBLIES).update({
      metadata,
      updated_at: now,
    }).eq('id', updateId);
    if (updErr) throw new Error(updErr.message || 'Failed to update country of origin');
    return { ...existing, metadata, updated_at: now };
  }
  if (updateId) {
    return updateAssemblyPacketBomForMobile(sb, { ...payload, id: updateId });
  }
  assertAllSubmittedCountriesValid(payload);
  assertNewCreationCountriesRequired(payload);

  const createPortal = String(payload?.create_portal || payload?.portal || '').trim();
  const isSet = payload?.catalog_kind === 'set'
    || String(payload?.item_kind || '').toLowerCase() === WAREHOUSE_ITEM_KIND.SET;
  if (isSet) {
    return saveSetAssemblyForMobile(sb, payload, createPortal);
  }

  const name = String(payload?.name || '').trim();
  const familySku = normalizeWarehouseProductSku(payload?.family_sku);
  const categoryId = payload?.category_id || null;
  const locationIds = payload?.location_ids || [];
  const packetLinks = payload?.packet_links;
  const isFarmPortal = createPortal === 'warehouse-farm-1';
  let warehouseLocationId = payload?.warehouse_location_id;
  if (isFarmPortal && !String(warehouseLocationId || '').trim()) {
    const { data: locRows } = await sb.from('locations').select('id, name');
    warehouseLocationId = resolveFarmWarehouse1Location(locRows || [])?.id || '';
  }
  const inventoryMode = payload?.inventory_mode === WAREHOUSE_INVENTORY_MODE.FINISHED
    ? WAREHOUSE_INVENTORY_MODE.FINISHED
    : WAREHOUSE_INVENTORY_MODE.PACKETS;
  const packetCountRaw = payload?.packet_count;
  const packetCount = packetCountRaw === '' || packetCountRaw == null
    ? null
    : Number(packetCountRaw);
  const hasColorVariants = Boolean(payload?.has_color_variants);
  const colorIds = hasColorVariants ? (payload?.color_ids || []) : [];
  const turkishName = String(payload?.turkish_name || '').trim();
  const parseDim = (value) => {
    const s = String(value ?? '').trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const dimLength = parseDim(payload?.dim_length ?? payload?.dimLength);
  const dimWidth = parseDim(payload?.dim_width ?? payload?.dimWidth);
  const dimHeight = parseDim(payload?.dim_height ?? payload?.dimHeight);
  const unitsPerCartonRaw = payload?.units_per_carton;
  let unitsPerCarton = unitsPerCartonRaw === '' || unitsPerCartonRaw == null
    ? 1
    : Math.max(1, Math.floor(Number(unitsPerCartonRaw) || 1));
  if (inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS) {
    unitsPerCarton = 1;
  }

  if (!name) throw new Error('Name is required');
  if (!familySku) throw new Error('Product SKU is required');
  if (!warehouseLocationId) throw new Error('Warehouse location is not configured');
  if (inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS) {
    if (!Number.isFinite(packetCount) || packetCount < 1) {
      throw new Error('Total packets is required when tracking stock by cartons.');
    }
  } else if (packetCount != null && (!Number.isFinite(packetCount) || packetCount < 1)) {
    throw new Error('Total packets must be at least 1 when set.');
  }

  const packetLinkRows = normalizePacketLinks(packetLinks);
  const linkedPacketIds = packetLinkRows.map((link) => link.packet_id);
  await assertUniqueWarehouseSku(sb, familySku, {
    linkedPacketIds,
    farmCatalog: isFarmPortal,
    dim_length: dimLength,
    dim_width: dimWidth,
    dim_height: dimHeight,
  });

  const now = new Date().toISOString();
  const id = newUuid();
  const row = {
    id,
    name,
    family_sku: familySku,
    category_id: categoryId,
    retail_product_id: null,
    packet_count: packetCount == null ? null : packetCount,
    inventory_mode: inventoryMode,
    has_color_variants: hasColorVariants,
    item_kind: WAREHOUSE_ITEM_KIND.PRODUCT,
    units_per_carton: unitsPerCarton,
    turkish_name: turkishName || null,
    dim_length: dimLength,
    dim_width: dimWidth,
    dim_height: dimHeight,
    created_at: now,
    updated_at: now,
    ...(isFarmPortal ? {
      metadata: farmCatalogMetadata({}, {
        farmHomeWarehouseId: warehouseLocationId,
        farmHomeWarehouseKey: 'farm',
      }),
    } : {}),
  };
  if (isFarmPortal) {
    const { data: locRows } = await sb.from('locations').select('id, name, metadata');
    const farmStockLoc = resolveFarmGroupStockLocation(locRows || [], warehouseLocationId);
    row.metadata = farmCatalogMetadata(row.metadata || {}, {
      farmHomeWarehouseId: farmStockLoc?.id || warehouseLocationId,
      farmHomeWarehouseKey: farmStockLoc?.key || 'farm',
    });
    const { data: skuRows } = await sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, image_url, thumbnail_url, category_id, dim_length, dim_width, dim_height');
    const identitySource = pickSkuFamilyIdentitySource(
      assembliesWithMatchingSkuFromList(skuRows || [], familySku),
    );
    const floor2 = identitySource && !isFarmCatalogAssembly(identitySource)
      ? identitySource
      : findAssemblyBySkuInScope(skuRows || [], familySku, { farmCatalog: false });
    const copied = copyFloor2IdentityForFarmProduct(floor2, {
      name: row.name,
      category_id: row.category_id,
      image_url: row.image_url,
      dim_length: row.dim_length,
      dim_width: row.dim_width,
      dim_height: row.dim_height,
    });
    row.name = copied.name;
    row.category_id = copied.category_id;
    if (copied.image_url) row.image_url = copied.image_url;
    row.dim_length = copied.dim_length ?? row.dim_length;
    row.dim_width = copied.dim_width ?? row.dim_width;
    row.dim_height = copied.dim_height ?? row.dim_height;
  }
  if (countryOfOriginFromPayload(payload).present) {
    row.metadata = applyCountryOfOriginToMetadata(
      row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
      payload,
    );
  }
  const { error } = await sb.from(ASSEMBLIES).insert(row);
  if (error) {
    const floor2 = isFarmPortal
      ? findAssemblyBySkuInScope(
        (await sb.from(ASSEMBLIES).select('id, name, family_sku, metadata').eq('family_sku', familySku)).data || [],
        familySku,
        { farmCatalog: false },
      )
      : null;
    throw new Error(messageForSharedSkuInsertError(error, {
      farmCatalog: isFarmPortal,
      floor2Match: Boolean(floor2),
    }));
  }

  await syncAssemblyLocations(sb, id, locationIds);
  await syncAssemblyColors(sb, id, colorIds);
  await syncAssemblyPackets(sb, id, packetLinkRows, warehouseLocationId);
  if (inventoryMode === WAREHOUSE_INVENTORY_MODE.PACKETS && packetCount != null) {
    await validateAssemblyPacketNumbers(sb, id, packetCount);
  }

  if (isFarmPortal) {
    const { data: existingMeta } = await sb.from(ASSEMBLIES).select('metadata').eq('id', id).maybeSingle();
    const farmStockLoc = resolveFarmGroupStockLocation(
      (await sb.from('locations').select('id, name, metadata')).data || [],
      warehouseLocationId,
    );
    await sb.from(ASSEMBLIES).update({
      metadata: farmCatalogMetadata(
        existingMeta?.metadata && typeof existingMeta.metadata === 'object' ? existingMeta.metadata : {},
        {
          farmHomeWarehouseId: farmStockLoc?.id || warehouseLocationId,
          farmHomeWarehouseKey: farmStockLoc?.key || 'farm',
        },
      ),
      updated_at: now,
    }).eq('id', id);
    const farmId = String(farmStockLoc?.id || warehouseLocationId || '').trim();
    const farmQty = Math.max(0, Math.floor(Number(payload?.farm_qty ?? payload?.quantity ?? 0) || 0));
    if (farmId) {
      await sb.from('warehouse_assembly_inventory').upsert({
        assembly_id: id,
        location_id: farmId,
        quantity: farmQty,
        updated_at: now,
      }, { onConflict: 'assembly_id,location_id' });
    }
    const { ensureWarehouseFloor2FromFarmCatalogCreate } = await import('../../src/utils/carpentryCatalogMutations.js');
    await ensureWarehouseFloor2FromFarmCatalogCreate(sb, {
      farmAssemblyId: id,
      familySku,
    });
  }

  return row;
}

export async function savePacketForMobile(sb, body) {
  const packetId = String(body.packet_id || body.id || '');
  if (!packetId) throw new Error('packet_id is required.');

  const { data: existing, error: loadErr } = await sb
    .from(PACKETS)
    .select('*')
    .eq('id', packetId)
    .maybeSingle();
  if (loadErr) throw new Error(loadErr.message || 'Failed to load packet');
  if (!existing) throw new Error('Packet not found.');

  const sku = normalizeWarehousePacketScan(body.sku);
  const name = String(body.name || '').trim();
  const packetNumber = Number(body.packet_number);
  const qtyPerUnit = Math.max(1, Math.floor(Number(body.qty_per_unit) || 1));
  const warehouseLocationId = String(
    body.warehouse_location_id || existing.location_id || '',
  );
  if (!sku || !name) throw new Error('SKU and name are required.');
  if (!warehouseLocationId) throw new Error('warehouse_location_id is required.');
  if (!Number.isFinite(packetNumber) || packetNumber < 1) {
    throw new Error('packet_number must be at least 1.');
  }

  const assemblyId = existing.assembly_id || null;
  await assertUniqueWarehouseSku(sb, sku, {
    excludeAssemblyId: assemblyId,
    linkedPacketIds: [packetId],
    uniqueSkuOnly: true,
  });

  if (assemblyId) {
    const { data: assembly, error: aErr } = await sb
      .from(ASSEMBLIES)
      .select('packet_count')
      .eq('id', assemblyId)
      .maybeSingle();
    if (aErr) throw new Error(aErr.message || 'Failed to load product');
    const required = Number(assembly?.packet_count);
    if (Number.isFinite(required) && required >= 1 && packetNumber > required) {
      throw new Error(`Packet # must be between 1 and ${required} for this product.`);
    }
    const { data: linkRows } = await sb
      .from(ASSEMBLY_PACKETS)
      .select('packet_id')
      .eq('assembly_id', assemblyId);
    const siblingIds = (linkRows || []).map((r) => r.packet_id).filter(Boolean);
    if (siblingIds.length) {
      const { data: siblings } = await sb
        .from(PACKETS)
        .select('id, packet_number')
        .in('id', siblingIds);
      const clash = (siblings || []).find(
        (p) => String(p.id) !== packetId && Number(p.packet_number) === packetNumber,
      );
      if (clash) throw new Error(`Packet #${packetNumber} is already used on this product.`);
    }
  }

  const now = new Date().toISOString();
  const dimPatch = packetDimPatchFromBody(body, existing);
  const row = {
    sku,
    name,
    location_id: warehouseLocationId,
    packet_number: packetNumber,
    qty_per_unit: qtyPerUnit,
    updated_at: now,
    ...dimPatch.patch,
  };
  let { error: updErr } = await sb.from(PACKETS).update(row).eq('id', packetId);
  if (updErr && /metadata|dim_length|dim_width|dim_height/i.test(String(updErr.message || ''))) {
    const { metadata, dim_length, dim_width, dim_height, ...withoutDims } = row;
    const retry = await sb.from(PACKETS).update(withoutDims).eq('id', packetId);
    updErr = retry.error;
  }
  if (updErr) throw new Error(updErr.message || 'Failed to update packet');

  if (assemblyId) {
    const { error: linkErr } = await sb.from(ASSEMBLY_PACKETS).upsert({
      assembly_id: assemblyId,
      packet_id: packetId,
      qty_per_unit: qtyPerUnit,
      max_cartons: null,
      updated_at: now,
    }, { onConflict: 'assembly_id,packet_id' });
    if (linkErr) throw new Error(linkErr.message || 'Failed to update packet link');
  }

  return {
    packet: flattenPacketDimensions({
      ...existing,
      ...row,
      id: packetId,
      dim_length: dimPatch.dim_length,
      dim_width: dimPatch.dim_width,
      dim_height: dimPatch.dim_height,
    }),
  };
}

/** Workshop / warehouse-catalog apps — finished qty increments only (decreases: web portal catalog). */
export async function setAssemblyProductQuantityForMobile(sb, body) {
  const assemblyId = String(body.assembly_id || '');
  const locationId = String(body.warehouse_location_id || body.location_id || '');
  const target = Math.max(0, Math.floor(Number(body.quantity) || 0));
  if (!assemblyId) throw new Error('assembly_id is required.');
  if (!locationId) throw new Error('warehouse_location_id is required.');

  const [
    { data: assembly, error: aErr },
    { data: assemblyPacketRows, error: apErr },
    { data: assemblyInvRow, error: aiErr },
  ] = await Promise.all([
    sb.from(ASSEMBLIES).select(ASSEMBLY_QTY_SELECT).eq('id', assemblyId).maybeSingle(),
    sb.from(ASSEMBLY_PACKETS).select('assembly_id, packet_id, qty_per_unit, max_cartons').eq('assembly_id', assemblyId),
    sb.from(ASSEMBLY_INVENTORY).select('assembly_id, location_id, quantity')
      .eq('assembly_id', assemblyId)
      .eq('location_id', locationId)
      .maybeSingle(),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load product');
  if (apErr) throw new Error(apErr.message || 'Failed to load packet links');
  if (aiErr) throw new Error(aiErr.message || 'Failed to load product stock');
  if (!assembly) throw new Error('Product not found.');

  if (isWarehouseSetAssembly(assembly)) {
    const built = await applyWarehouseSetQuantityFromRecipe(sb, {
      setAssemblyId: assemblyId,
      locationId,
      targetUnits: target,
      incrementOnly: true,
    });
    return {
      assembly_id: assemblyId,
      quantity: built.quantity,
      previous: built.previous,
      warehouseLocationId: locationId,
      assemblyWarehouseQty: { [assemblyId]: built.quantity },
      packetWarehouseQty: {},
    };
  }

  const linkRows = assemblyPacketRows || [];
  const packetIds = [...new Set(linkRows.map((row) => String(row.packet_id)).filter(Boolean))];
  let allPackets = [];
  if (packetIds.length) {
    const { data: packets, error: pErr } = await sb.from(PACKETS)
      .select('id, sku, name, packet_number, qty_per_unit, assembly_id')
      .in('id', packetIds);
    if (pErr) throw new Error(pErr.message || 'Failed to load packets');
    allPackets = packets || [];
  }

  const packetsByAssembly = buildPacketsByAssembly(linkRows, allPackets);
  const pktList = packetsByAssembly.get(assemblyId) || [];

  const inventoryByPacketId = new Map();
  if (packetIds.length) {
    let inventoryRows = [];
    for (let i = 0; i < packetIds.length; i += PACKET_INVENTORY_IN_CHUNK) {
      const chunk = packetIds.slice(i, i + PACKET_INVENTORY_IN_CHUNK);
      const { data: rows, error: iErr } = await sb
        .from(PACKET_INVENTORY)
        .select('packet_id, quantity')
        .eq('location_id', locationId)
        .in('packet_id', chunk);
      if (iErr) throw new Error(iErr.message || 'Failed to load packet stock');
      inventoryRows = inventoryRows.concat(rows || []);
    }
    const idSet = new Set(packetIds);
    inventoryRows.forEach((row) => {
      if (!idSet.has(String(row.packet_id))) return;
      inventoryByPacketId.set(String(row.packet_id), Number(row.quantity) || 0);
    });
  }
  pktList.forEach((p) => {
    if (!inventoryByPacketId.has(String(p.id))) inventoryByPacketId.set(String(p.id), 0);
  });

  const assemblyInventoryByLoc = new Map();
  const locMap = new Map();
  if (assemblyInvRow) {
    locMap.set(String(assemblyInvRow.location_id), Number(assemblyInvRow.quantity) || 0);
  }
  assemblyInventoryByLoc.set(assemblyId, locMap);

  const poolOpts = {
    assemblyId,
    assemblyPacketRows: linkRows,
    catalogPackets: allPackets,
  };

  const current = currentAssemblyWarehouseUnits(assembly, pktList, locationId, {
    inventoryByPacketId,
    assemblyInventoryByLoc,
    poolOpts,
  });
  assertWarehouseProductQtyIncrementOnly(current, target);

  const packetUpdates = packetUpdatesForAssemblyTargetUnits(assembly, pktList, target);
  const now = new Date().toISOString();
  if (packetUpdates?.length) {
    const packetWarehouseQty = {};
    await Promise.all(packetUpdates.map(async (row) => {
      const { error } = await sb.from(PACKET_INVENTORY).upsert({
        packet_id: row.packetId,
        location_id: locationId,
        quantity: row.quantity,
        updated_at: now,
      }, { onConflict: 'packet_id,location_id' });
      if (error) throw new Error(error.message || 'Failed to update packet quantity');
      packetWarehouseQty[String(row.packetId)] = row.quantity;
    }));
    const { error: asmInvErr } = await sb.from(ASSEMBLY_INVENTORY).upsert({
      assembly_id: assemblyId,
      location_id: locationId,
      quantity: target,
      updated_at: now,
    }, { onConflict: 'assembly_id,location_id' });
    if (asmInvErr) throw new Error(asmInvErr.message || 'Failed to update finished quantity');

    return {
      assembly_id: assemblyId,
      quantity: target,
      previous: current,
      warehouseLocationId: locationId,
      assemblyWarehouseQty: { [assemblyId]: target },
      packetWarehouseQty,
    };
  } else if (assemblyDerivesWarehouseStockFromPackets(assembly, pktList)) {
    throw new Error('Complete the packet BOM before setting product quantity.');
  } else {
    const { error } = await sb.from(ASSEMBLY_INVENTORY).upsert({
      assembly_id: assemblyId,
      location_id: locationId,
      quantity: target,
      updated_at: now,
    }, { onConflict: 'assembly_id,location_id' });
    if (error) throw new Error(error.message || 'Failed to update finished quantity');
  }

  return {
    assembly_id: assemblyId,
    quantity: target,
    previous: current,
    warehouseLocationId: locationId,
    assemblyWarehouseQty: { [assemblyId]: target },
    packetWarehouseQty: {},
  };
}

/**
 * Finished-product inventory only (no full-catalog load). Used by production stock increase.
 */
export async function upsertFinishedAssemblyInventoryQuantity(sb, { assemblyId, locationId, quantity }) {
  const assembly_id = String(assemblyId || '').trim();
  const location_id = String(locationId || '').trim();
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!assembly_id) throw new Error('assembly_id is required.');
  if (!location_id) throw new Error('warehouse_location_id is required.');
  const { error } = await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id,
    location_id,
    quantity: qty,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'assembly_id,location_id' });
  if (error) throw new Error(error.message || 'Failed to update finished quantity');
  return { assembly_id, location_id, quantity: qty };
}

export async function setPacketQuantityForMobile(sb, body) {
  const packetId = String(body.packet_id || '');
  const locationId = String(body.warehouse_location_id || body.location_id || '');
  const quantity = body.quantity;
  if (!packetId) throw new Error('packet_id is required.');
  if (!locationId) throw new Error('warehouse_location_id is required.');

  const { data: packet, error: pErr } = await sb.from(PACKETS).select('id, sku, name').eq('id', packetId).maybeSingle();
  if (pErr) throw new Error(pErr.message || 'Failed to load packet');
  if (!packet) throw new Error('Packet not found.');

  const { quantity: nextQty, assemblyWarehouseQty } = await setWarehousePacketQuantityServer(
    sb,
    packetId,
    locationId,
    quantity,
    { mobileFast: true },
  );
  return {
    packet_id: packetId,
    quantity: nextQty,
    packet,
    warehouseLocationId: locationId,
    assemblyWarehouseQty: assemblyWarehouseQty || {},
    packetWarehouseQty: { [String(packetId)]: nextQty },
  };
}

const TURKISH_SYNC_UPDATE_CHUNK = 25;
const TURKISH_SYNC_MAX_ENTRIES = 200;

/**
 * Apply device-local Turkish names to warehouse_assemblies.turkish_name by SKU match.
 */
export async function bulkSyncProductTurkishNames(sb, entries, options = {}) {
  const fillEmptyOnly = options.fillEmptyOnly === true;
  const list = Array.isArray(entries) ? entries : [];
  if (list.length > TURKISH_SYNC_MAX_ENTRIES) {
    throw new Error(`At most ${TURKISH_SYNC_MAX_ENTRIES} names per request — send multiple batches.`);
  }

  const [{ data: assemblies, error: loadErr }, { data: packets, error: pktErr }, { data: links, error: linkErr }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, family_sku, turkish_name'),
    sb.from(PACKETS).select('id, sku, assembly_id'),
    sb.from(ASSEMBLY_PACKETS).select('assembly_id, packet_id'),
  ]);
  if (loadErr) throw new Error(loadErr.message || 'Failed to load products');
  if (pktErr) throw new Error(pktErr.message || 'Failed to load packets');
  if (linkErr) throw new Error(linkErr.message || 'Failed to load packet links');

  const assemblyById = new Map();
  const assemblyBySkuKey = new Map();
  (assemblies || []).forEach((row) => {
    assemblyById.set(String(row.id), row);
    expandWarehouseSkuMatchKeys(row.family_sku).forEach((key) => {
      if (key && !assemblyBySkuKey.has(key)) {
        assemblyBySkuKey.set(key, row);
      }
    });
  });

  const packetBySkuKey = new Map();
  const packetAssemblyId = new Map();
  (packets || []).forEach((row) => {
    const pid = String(row.id);
    if (row.assembly_id) packetAssemblyId.set(pid, String(row.assembly_id));
    expandWarehouseSkuMatchKeys(row.sku).forEach((key) => {
      if (key && !packetBySkuKey.has(key)) packetBySkuKey.set(key, row);
    });
  });
  (links || []).forEach((row) => {
    if (row?.packet_id && row?.assembly_id) {
      packetAssemblyId.set(String(row.packet_id), String(row.assembly_id));
    }
  });

  const resolveAssemblyForSku = (skuRaw) => {
    let assembly = null;
    expandWarehouseSkuMatchKeys(skuRaw).forEach((key) => {
      if (!assembly && assemblyBySkuKey.has(key)) {
        assembly = assemblyBySkuKey.get(key);
      }
    });
    if (assembly) return assembly;
    let packet = null;
    expandWarehouseSkuMatchKeys(skuRaw).forEach((key) => {
      if (!packet && packetBySkuKey.has(key)) {
        packet = packetBySkuKey.get(key);
      }
    });
    if (!packet) return null;
    const assemblyId = packetAssemblyId.get(String(packet.id));
    if (!assemblyId) return null;
    return assemblyById.get(assemblyId) || null;
  };

  const now = new Date().toISOString();
  const pendingById = new Map();
  let skipped = 0;
  let unmatched = 0;
  const unmatchedSample = [];

  list.forEach((entry) => {
    const turkish = String(entry?.turkish_name || entry?.name || '').trim();
    const skuRaw = entry?.sku || entry?.sku_key || '';
    if (!turkish || !skuRaw) return;

    const assembly = resolveAssemblyForSku(skuRaw);
    if (!assembly) {
      unmatched += 1;
      if (unmatchedSample.length < 25) {
        unmatchedSample.push(String(skuRaw));
      }
      return;
    }
    if (fillEmptyOnly && String(assembly.turkish_name || '').trim()) {
      skipped += 1;
      return;
    }
    pendingById.set(String(assembly.id), { id: assembly.id, turkish_name: turkish });
    assembly.turkish_name = turkish;
  });

  const pending = [...pendingById.values()];
  let updated = 0;
  for (let i = 0; i < pending.length; i += TURKISH_SYNC_UPDATE_CHUNK) {
    const slice = pending.slice(i, i + TURKISH_SYNC_UPDATE_CHUNK);
    await Promise.all(slice.map((row) => sb.from(ASSEMBLIES).update({
      turkish_name: row.turkish_name,
      updated_at: now,
    }).eq('id', row.id)));
    updated += slice.length;
  }

  return {
    received: list.length,
    updated,
    skipped,
    unmatched,
    unmatched_sample: unmatchedSample,
  };
}
