import { resolveWarehouseFloor2Location } from '../../src/constants/warehouseFloorLocations.js';
import {
  FARM_GROUP_WAREHOUSE_DEFS,
  farmGroupWarehouseDefForLocation,
  listFarmGroupWarehouseLocations,
  listFarmWarehouseLocations,
  resolveFarmGroupStockLocation,
  resolveFarmWarehouse1Location,
} from '../../src/constants/farmWarehouseLocations.js';
import {
  buildFarmReturnSendCatalogRows,
  buildFarmSendCatalogRows,
  copyFloor2IdentityForFarmProduct,
  farmCatalogMetadata,
  farmImageUrl,
  findAssemblyBySkuInScope,
  assembliesWithMatchingSku,
  isFarmCatalogAssembly,
  messageForSharedSkuInsertError,
} from '../../src/utils/farmWarehouseCatalogView.js';
import { isWarehouseSetAssembly } from '../../src/utils/warehouseCatalogHierarchy.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from '../../src/utils/warehouseScanResolver.js';
import { warehouseAssemblyFloor2WipImageUrl } from '../../src/utils/warehouseFloor2WipImage.js';
import { allocateFarmDeliveryNumber } from './warehouseFarmDeliveryNumber.js';
import { allocateFarmReturnNumber, parseFarmReturnSequence } from './warehouseFarmReturnNumber.js';
import { adjustAssemblyStock, getAssemblyStockQty } from './warehouseReturnStock.js';
import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';
import { newUuid } from './uuid.js';
import { generateRandomWarehouseSku16 } from '../../src/utils/warehouseRandomSku.js';
import {
  farmDeliveryBoxesAndPieces,
  farmInventoryFinishedUnits,
  farmSourceDebitDestinationCredit,
  resolveFarmUnitsPerCarton,
} from '../../src/utils/farmBoxStock.js';
import { ensureFarmGroupWarehouses, ensureFarmWarehouseLocation } from './ensureFarmWarehouseLocation.js';
import { KITWE_LOCATION_ID, WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { deliveryFinishedUnitsFromEntryMetadata } from '../../src/utils/warehouseDeliveryBoxUnits.js';
import {
  isFarmBoardCatalogCategory,
  normalizeFarmCatalogNumber,
  readFarmCatalogNumber,
} from '../../src/utils/farmBoardCatalogNumber.js';
import { readPalletLocationNumber } from '../../src/utils/warehousePalletLocation.js';
import { readMaterialRollCategoryIds } from '../../src/utils/warehouseMaterialRolls.js';
import {
  farmDeliveryRouteDisplayName,
  farmProductAllowsDeliveryRoute,
  normalizeFarmDeliveryRouteKey,
  normalizeFarmDeliveryRoutes,
  readFarmDeliveryRoutes,
} from '../../src/utils/farmDeliveryRoutes.js';
import {
  mergeWarehouseFootprintMetadata,
  parseExcludedCapacityM3,
  parseWarehouseFootprintMeters,
  readWarehouseFootprintCapacityM3,
  warehouseFootprintCapacityM3,
} from '../../src/utils/farmWarehouseFootprint.js';

export async function resolveFarmWarehouseIds(sb) {
  const { data: locRows, error } = await sb.from('locations').select('id, name, metadata');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  let farmLocations = listFarmWarehouseLocations(locRows || []);
  let farmLoc = resolveFarmWarehouse1Location(farmLocations.length ? farmLocations : locRows || []);
  if (!floor2Loc?.id) throw new Error('Warehouse Floor 2 location is not configured.');
  let farmGroupLocations = listFarmGroupWarehouseLocations(locRows || []);
  if (!farmLoc?.id || farmGroupLocations.length < FARM_GROUP_WAREHOUSE_DEFS.length) {
    farmGroupLocations = await ensureFarmGroupWarehouses(sb);
    if (!farmLoc?.id) {
      const created = farmGroupLocations.find((l) => l.key === 'farm') || await ensureFarmWarehouseLocation(sb);
      farmLoc = { id: created.id, name: created.name };
    }
    farmLocations = farmLocations.length
      ? farmLocations
      : [{ id: farmLoc.id, name: farmLoc.name }];
  }
  return {
    floor1Id: String(WAREHOUSE_FACTORY_LOCATION_ID),
    floor2Id: String(floor2Loc.id),
    farmId: String(farmLoc.id),
    farmName: String(farmLoc.name || '').trim() || 'Farm',
    farmLocations: farmLocations.map((l) => ({
      id: String(l.id),
      name: String(l.name || '').trim() || 'Farm',
    })),
    farmGroupLocations: farmGroupLocations.map((l) => {
      const loc = (locRows || []).find((r) => String(r.id) === String(l.id));
      const metaFromRow = loc?.metadata && typeof loc.metadata === 'object' ? loc.metadata : {};
      const metaFromList = l.metadata && typeof l.metadata === 'object' ? l.metadata : {};
      return {
        id: String(l.id),
        name: String(l.name || '').trim() || l.label || 'Warehouse',
        label: l.label || l.name || 'Warehouse',
        key: l.key || '',
        metadata: { ...metaFromRow, ...metaFromList },
      };
    }),
  };
}

async function loadAssembliesForFarmSku(sb) {
  const { data, error } = await sb
    .from('warehouse_assemblies')
    .select('id, name, family_sku, item_kind, metadata, image_url, category_id, thumbnail_url, dim_length, dim_width, dim_height, units_per_carton');
  if (error) throw new Error(error.message || 'Failed to load products');
  return data || [];
}

async function insertFinishedProduct(sb, {
  name,
  sku,
  imageUrl,
  thumbnailUrl,
  categoryId,
  farmCatalog,
  sourceMetadata,
  dimLength,
  dimWidth,
  dimHeight,
  unitsPerCarton,
  turkishName,
  farmHomeWarehouseId,
  farmHomeWarehouseKey,
}) {
  const familySku = normalizeWarehouseProductSku(sku);
  if (!familySku) throw new Error('SKU is required.');
  const title = String(name || familySku).trim();
  if (!title) throw new Error('Product name is required.');
  const now = new Date().toISOString();
  const id = newUuid();
  let metadata = farmCatalog
    ? farmCatalogMetadata(
      sourceMetadata && typeof sourceMetadata === 'object' ? sourceMetadata : {},
      { farmHomeWarehouseId, farmHomeWarehouseKey },
    )
    : warehouseProductMetadataFromFarm(sourceMetadata);
  if (!farmCatalog) {
    delete metadata.farm_catalog;
    delete metadata.farm_warehouse_product;
    delete metadata.farm_delivery_routes;
  }
  const row = {
    id,
    name: title,
    family_sku: familySku,
    item_kind: 'product',
    inventory_mode: 'finished',
    packet_count: null,
    category_id: categoryId || null,
    image_url: String(imageUrl || '').trim() || null,
    dim_length: dimLength ?? null,
    dim_width: dimWidth ?? null,
    dim_height: dimHeight ?? null,
    units_per_carton: Math.max(1, Math.floor(Number(unitsPerCarton) || 1)),
    metadata,
    created_at: now,
    updated_at: now,
  };
  const thumb = String(thumbnailUrl || '').trim();
  if (thumb) row.thumbnail_url = thumb;
  const turkish = String(turkishName || '').trim();
  if (turkish) row.turkish_name = turkish;
  const { error } = await sb.from('warehouse_assemblies').insert(row);
  if (error) {
    const floor2 = farmCatalog
      ? findAssemblyBySkuInScope(await loadAssembliesForFarmSku(sb), familySku, { farmCatalog: false })
      : null;
    throw new Error(messageForSharedSkuInsertError(error, {
      farmCatalog: Boolean(farmCatalog),
      floor2Match: Boolean(floor2),
    }));
  }
  return row;
}

async function sumSkuQtyAtLocation(sb, assemblies, sku, locationId) {
  let total = 0;
  for (const asm of assembliesWithMatchingSku(assemblies, sku)) {
    total += await getAssemblyStockQty(sb, asm.id, locationId);
  }
  return total;
}

/** Debit qty from every same-SKU product at a warehouse (farm catalog and Floor 2). */
async function debitMatchingSkuAtLocation(sb, {
  assemblies,
  sku,
  locationId,
  quantity,
  preferAssemblyId,
  label,
}) {
  const need = Math.max(0, Math.floor(Number(quantity) || 0));
  if (need < 1) return [];
  const have = await sumSkuQtyAtLocation(sb, assemblies, sku, locationId);
  if (have < 0) {
    throw new Error(
      `Cannot debit Floor 2 for ${label || sku}: stock is ${have}.`,
    );
  }
  if (have < need) {
    throw new Error(
      `Insufficient stock for ${label || sku} (need ${need}, have ${have} across matching SKUs).`,
    );
  }
  const matches = assembliesWithMatchingSku(assemblies, sku);
  const prefer = String(preferAssemblyId || '');
  const ordered = [
    ...matches.filter((row) => String(row.id) === prefer),
    ...matches.filter((row) => String(row.id) !== prefer),
  ];
  let remaining = need;
  const taken = [];
  for (const asm of ordered) {
    if (remaining < 1) break;
    const onHand = await getAssemblyStockQty(sb, asm.id, locationId);
    const take = Math.min(onHand, remaining);
    if (take < 1) continue;
    await adjustAssemblyStock(sb, asm.id, locationId, -take);
    remaining -= take;
    taken.push({ assembly_id: asm.id, quantity: take });
  }
  if (remaining > 0) {
    throw new Error(`Insufficient stock for ${label || sku} (need ${need}, short ${remaining}).`);
  }
  return taken;
}

async function creditMatchingSkuAtLocation(sb, {
  sourceAsm,
  line,
  locationId,
  quantity,
  farmCatalog,
  floor1Catalog = false,
}) {
  const sku = normalizeWarehouseProductSku(line?.sku || sourceAsm?.family_sku || '');
  const dest = farmCatalog && sourceAsm?.id && isFarmCatalogAssembly(sourceAsm)
    ? sourceAsm
    : farmCatalog
      ? await findOrCreateFarmAssemblyFromWarehouse(sb, sourceAsm, { ...line, sku })
      : floor1Catalog
        ? await findOrCreateFloor1AssemblyFromFarm(sb, sourceAsm, { ...line, sku })
        : await findOrCreateFloor2AssemblyFromFarm(sb, sourceAsm, { ...line, sku });
  await adjustAssemblyStock(sb, dest.id, locationId, quantity);
  return dest;
}

function warehouseProductMetadataFromFarm(sourceMetadata) {
  const meta = sourceMetadata && typeof sourceMetadata === 'object' && !Array.isArray(sourceMetadata)
    ? { ...sourceMetadata }
    : {};
  delete meta.farm_catalog;
  delete meta.farm_warehouse_product;
  delete meta.farm_delivery_routes;
  const portal = String(meta.create_portal || '').trim().toLowerCase();
  if (!portal || portal.includes('farm')) meta.create_portal = 'warehouse-products';
  return meta;
}

async function copyAssemblyColorLinks(sb, fromId, toId) {
  const src = String(fromId || '').trim();
  const dest = String(toId || '').trim();
  if (!src || !dest || src === dest) return;
  const { data } = await sb
    .from('warehouse_assembly_colors')
    .select('color_id')
    .eq('assembly_id', src);
  const rows = [...new Set((data || []).map((row) => String(row.color_id || '').trim()).filter(Boolean))]
    .map((color_id) => ({ assembly_id: dest, color_id }));
  if (!rows.length) return;
  await sb.from('warehouse_assembly_colors').upsert(rows, { onConflict: 'assembly_id,color_id' });
}

async function insertWarehouseCloneFromFarm(sb, farmAsm, line) {
  const sku = normalizeWarehouseProductSku(line?.sku || farmAsm?.family_sku || '');
  try {
    const row = await insertFinishedProduct(sb, {
      name: line?.name || farmAsm?.name,
      sku,
      imageUrl: warehouseAssemblyFloor2WipImageUrl(farmAsm || {}) || null,
      categoryId: farmAsm?.category_id,
      farmCatalog: false,
      sourceMetadata: farmAsm?.metadata,
      dimLength: farmAsm?.dim_length,
      dimWidth: farmAsm?.dim_width,
      dimHeight: farmAsm?.dim_height,
      unitsPerCarton: farmAsm?.units_per_carton,
    });
    try {
      await copyAssemblyColorLinks(sb, farmAsm?.id, row.id);
    } catch (err) {
      console.warn('[farmWarehouseDelivery] clone colors:', err?.message || err);
    }
    return row;
  } catch (err) {
    const hit = findAssemblyBySkuInScope(await loadAssembliesForFarmSku(sb), sku, { farmCatalog: false });
    if (hit) return hit;
    throw err;
  }
}

/** /kitwe-products row for this SKU (listed Kitwe product, else warehouse / Floor 2 match). */
async function findOrCreateKitweProductsAssemblyFromFarm(sb, farmAsm, line) {
  const sku = normalizeWarehouseProductSku(line?.sku || farmAsm?.family_sku || '');
  const key = normalizeWarehouseSkuKey(sku);
  const all = await loadAssembliesForFarmSku(sb);
  const listed = (all || []).find((row) => {
    if (normalizeWarehouseSkuKey(row.family_sku) !== key) return false;
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    return meta.kitwe_portal_listed === true
      || meta.kitwe_from_factory_delivery === true
      || meta.create_portal === 'kitwe-products';
  });
  if (listed) return listed;
  return findOrCreateFloor2AssemblyFromFarm(sb, farmAsm, line);
}

async function findOrCreateFloor2AssemblyFromFarm(sb, farmAsm, line) {
  if (farmAsm && !isFarmCatalogAssembly(farmAsm)) return farmAsm;
  const sku = normalizeWarehouseProductSku(line?.sku || farmAsm?.family_sku || '');
  const all = await loadAssembliesForFarmSku(sb);
  const hit = findAssemblyBySkuInScope(all, sku, { farmCatalog: false });
  if (hit) return hit;
  return insertWarehouseCloneFromFarm(sb, farmAsm, { ...line, sku });
}

/** Floor 1 catalog row for this farm SKU — clone name/SKU/photo/dims/colors when missing. */
async function findOrCreateFloor1AssemblyFromFarm(sb, farmAsm, line) {
  if (farmAsm && !isFarmCatalogAssembly(farmAsm)) return farmAsm;
  const sku = normalizeWarehouseProductSku(line?.sku || farmAsm?.family_sku || '');
  const all = await loadAssembliesForFarmSku(sb);
  const hit = findAssemblyBySkuInScope(all, sku, { farmCatalog: false });
  if (hit) return hit;
  return insertWarehouseCloneFromFarm(sb, farmAsm, { ...line, sku });
}

async function findOrCreateFarmAssemblyFromWarehouse(sb, warehouseAsm, line) {
  const sku = normalizeWarehouseProductSku(line?.sku || warehouseAsm?.family_sku || '');
  const all = await loadAssembliesForFarmSku(sb);
  const hit = findAssemblyBySkuInScope(all, sku, { farmCatalog: true });
  if (hit) return hit;
  return insertFinishedProduct(sb, {
    name: line?.name || warehouseAsm?.name,
    sku,
    imageUrl: warehouseAssemblyFloor2WipImageUrl(warehouseAsm || {}) || null,
    categoryId: warehouseAsm?.category_id,
    farmCatalog: true,
    sourceMetadata: warehouseAsm?.metadata,
    dimLength: warehouseAsm?.dim_length,
    dimWidth: warehouseAsm?.dim_width,
    dimHeight: warehouseAsm?.dim_height,
  });
}

export async function setFarmCatalogNumber(sb, { assemblyId, catalogNumber }) {
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const { data: asm, error } = await sb
    .from('warehouse_assemblies')
    .select('id, name, metadata, category_id')
    .eq('id', aid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load farm product');
  if (!asm) throw new Error('Farm product not found.');
  if (!isFarmCatalogAssembly(asm)) throw new Error('Catalog numbers are only for farm warehouse products.');
  const next = normalizeFarmCatalogNumber(catalogNumber);
  const metadata = {
    ...(asm.metadata && typeof asm.metadata === 'object' ? asm.metadata : {}),
    farm_catalog_number: next || null,
  };
  const { error: updErr } = await sb
    .from('warehouse_assemblies')
    .update({ metadata, updated_at: new Date().toISOString() })
    .eq('id', aid);
  if (updErr) throw new Error(updErr.message || 'Failed to save catalog number');
  return { assembly_id: aid, catalog_number: next };
}

export async function setFarmDeliveryRoutes(sb, { assemblyId, routes }) {
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const next = normalizeFarmDeliveryRoutes(routes);
  const { data: asm, error } = await sb
    .from('warehouse_assemblies')
    .select('id, metadata')
    .eq('id', aid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load farm product');
  if (!asm) throw new Error('Farm product not found.');
  const existingMeta = asm.metadata && typeof asm.metadata === 'object' && !Array.isArray(asm.metadata)
    ? asm.metadata
    : {};
  const metadata = farmCatalogMetadata({
    ...existingMeta,
    farm_delivery_routes: next,
  });
  const { error: updErr } = await sb
    .from('warehouse_assemblies')
    .update({ metadata, updated_at: new Date().toISOString() })
    .eq('id', aid);
  if (updErr) throw new Error(updErr.message || 'Failed to save delivery routes');
  return { assembly_id: aid, farm_delivery_routes: next, metadata };
}

function parseFarmDimField(raw, fieldName) {
  if (raw === '' || raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid value for ${fieldName}`);
  return n;
}

export async function setFarmProductName(sb, { assemblyId, name } = {}) {
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Product name cannot be empty.');
  const { data: asm, error } = await sb
    .from('warehouse_assemblies')
    .select('id, metadata, name')
    .eq('id', aid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load farm product');
  if (!asm) throw new Error('Farm product not found.');
  if (!isFarmCatalogAssembly(asm)) throw new Error('Name edits are only for farm warehouse products.');
  const { data, error: updErr } = await sb
    .from('warehouse_assemblies')
    .update({ name: trimmed, updated_at: new Date().toISOString() })
    .eq('id', aid)
    .select('id, name')
    .maybeSingle();
  if (updErr) throw new Error(updErr.message || 'Failed to save product name');
  const { syncWarehouseSkuFamilyIdentityRows } = await import('../../src/utils/warehouseSkuFamilyIdentity.js');
  await syncWarehouseSkuFamilyIdentityRows(sb, aid, { name: data?.name || trimmed });
  return { assembly_id: aid, name: data?.name || trimmed };
}

export async function setFarmProductDimensions(sb, { assemblyId, dimLength, dimWidth, dimHeight, body } = {}) {
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const src = body && typeof body === 'object' ? body : {
    dim_length: dimLength,
    dim_width: dimWidth,
    dim_height: dimHeight,
  };
  const { data: asm, error } = await sb
    .from('warehouse_assemblies')
    .select('id, metadata, dim_length, dim_width, dim_height')
    .eq('id', aid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load farm product');
  if (!asm) throw new Error('Farm product not found.');
  if (!isFarmCatalogAssembly(asm)) throw new Error('Dimensions are only for farm warehouse products.');
  const patch = { updated_at: new Date().toISOString() };
  if (Object.prototype.hasOwnProperty.call(src, 'dim_length') || Object.prototype.hasOwnProperty.call(src, 'dimLength')) {
    patch.dim_length = parseFarmDimField(src.dim_length ?? src.dimLength, 'dim_length');
  }
  if (Object.prototype.hasOwnProperty.call(src, 'dim_width') || Object.prototype.hasOwnProperty.call(src, 'dimWidth')) {
    patch.dim_width = parseFarmDimField(src.dim_width ?? src.dimWidth, 'dim_width');
  }
  if (Object.prototype.hasOwnProperty.call(src, 'dim_height') || Object.prototype.hasOwnProperty.call(src, 'dimHeight')) {
    patch.dim_height = parseFarmDimField(src.dim_height ?? src.dimHeight, 'dim_height');
  }
  if (Object.keys(patch).length <= 1) {
    throw new Error('At least one dimension (dim_length, dim_width, dim_height) is required.');
  }
  const { data, error: updErr } = await sb
    .from('warehouse_assemblies')
    .update(patch)
    .eq('id', aid)
    .select('id, dim_length, dim_width, dim_height')
    .maybeSingle();
  if (updErr) throw new Error(updErr.message || 'Failed to save dimensions');
  const { syncWarehouseSkuFamilyIdentityRows } = await import('../../src/utils/warehouseSkuFamilyIdentity.js');
  await syncWarehouseSkuFamilyIdentityRows(sb, aid, {
    dim_length: data.dim_length,
    dim_width: data.dim_width,
    dim_height: data.dim_height,
  });
  return {
    assembly_id: String(data.id),
    dim_length: data.dim_length,
    dim_width: data.dim_width,
    dim_height: data.dim_height,
  };
}

export async function setFarmWarehouseFootprint(sb, {
  locationId,
  lengthM,
  widthM,
  heightM,
  length_m,
  width_m,
  height_m,
  excludedM3,
  excluded_m3: excludedArg,
} = {}) {
  const id = String(locationId || '').trim();
  if (!id) throw new Error('location_id is required.');
  const { data: loc, error: loadErr } = await sb
    .from('locations')
    .select('id, name, metadata')
    .eq('id', id)
    .maybeSingle();
  if (loadErr) throw new Error(loadErr.message || 'Failed to load warehouse');
  if (!loc?.id) throw new Error('Warehouse location not found.');
  const { isPhysicalInventoryLocation } = await import('../../src/utils/physicalInventoryLocations.js');
  if (!isPhysicalInventoryLocation(loc)) {
    throw new Error('Size can only be set on physical inventory locations.');
  }
  const anyDim = [lengthM, widthM, heightM, length_m, width_m, height_m].some(
    (v) => String(v ?? '').trim() !== '',
  );
  const parsed = anyDim
    ? parseWarehouseFootprintMeters(
      lengthM ?? length_m,
      widthM ?? width_m,
      heightM ?? height_m,
    )
    : null;
  if (anyDim && !parsed) {
    throw new Error('Warehouse size must be three positive numbers in metres (length × width × height).');
  }
  const gross = warehouseFootprintCapacityM3(parsed);
  const excludedRaw = excludedM3 ?? excludedArg;
  const excluded_m3 = excludedRaw === undefined
    ? undefined
    : parseExcludedCapacityM3(excludedRaw, gross);
  const footprint = parsed
    ? { ...parsed, ...(excluded_m3 !== undefined ? { excluded_m3 } : {}) }
    : parsed;
  const metadata = mergeWarehouseFootprintMetadata(loc.metadata, footprint);
  const now = new Date().toISOString();
  const { error: updErr } = await sb
    .from('locations')
    .update({ metadata, updated_at: now })
    .eq('id', id);
  if (updErr) throw new Error(updErr.message || 'Failed to save warehouse size');
  return { location_id: id, metadata };
}

export async function lookupFarmCatalogNumberBySku(sb, sku) {
  const clean = normalizeWarehouseProductSku(sku);
  if (!clean) return '';
  const variants = Array.from(new Set([clean, String(sku || '').trim(), clean.toUpperCase(), clean.toLowerCase()]))
    .filter(Boolean);
  for (const candidate of variants) {
    const { data, error } = await sb
      .from('warehouse_assemblies')
      .select('id, family_sku, metadata, item_kind')
      .eq('family_sku', candidate)
      .limit(40);
    if (error || !Array.isArray(data) || !data.length) continue;
    for (const row of data) {
      const n = normalizeFarmCatalogNumber(readFarmCatalogNumber(row));
      if (n) return n;
    }
  }
  return '';
}

export async function createFarmCatalogProduct(sb, {
  name,
  sku,
  quantity,
  imageUrl,
  categoryId,
  dimLength,
  dimWidth,
  dimHeight,
  catalogNumber,
}) {
  const { farmId } = await resolveFarmWarehouseIds(sb);
  const title = String(name || '').trim();
  if (!title) throw new Error('Product name is required.');
  const parsedLength = parseFarmDimField(dimLength, 'dim_length');
  const parsedWidth = parseFarmDimField(dimWidth, 'dim_width');
  const parsedHeight = parseFarmDimField(dimHeight, 'dim_height');
  const all = await loadAssembliesForFarmSku(sb);
  let familySku = normalizeWarehouseProductSku(sku);
  if (!familySku) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = generateRandomWarehouseSku16();
      if (!findAssemblyBySkuInScope(all, candidate, { farmCatalog: true })) {
        familySku = candidate;
        break;
      }
    }
  }
  if (!familySku) throw new Error('SKU is required.');
  const farmClash = findAssemblyBySkuInScope(all, familySku, { farmCatalog: true });
  if (farmClash) {
    throw new Error(`SKU already used by farm product "${farmClash.name || farmClash.family_sku}".`);
  }
  const floor2 = findAssemblyBySkuInScope(all, familySku, { farmCatalog: false });
  const copied = copyFloor2IdentityForFarmProduct(floor2, {
    name: title,
    category_id: categoryId,
    image_url: imageUrl,
    dim_length: parsedLength,
    dim_width: parsedWidth,
    dim_height: parsedHeight,
  });
  const farmStockLoc = resolveFarmGroupStockLocation(
    (await sb.from('locations').select('id, name, metadata')).data || [],
    farmId,
  );
  const created = await insertFinishedProduct(sb, {
    name: copied.name,
    sku: familySku,
    imageUrl: copied.image_url,
    categoryId: copied.category_id,
    farmCatalog: true,
    farmHomeWarehouseId: farmStockLoc?.id || farmId,
    farmHomeWarehouseKey: farmStockLoc?.key || 'farm',
    dimLength: copied.dim_length,
    dimWidth: copied.dim_width,
    dimHeight: copied.dim_height,
    unitsPerCarton: copied.units_per_carton,
    sourceMetadata: {
      farm_catalog_number: normalizeFarmCatalogNumber(catalogNumber) || null,
    },
  });
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (qty > 0) {
    await adjustAssemblyStock(sb, created.id, farmId, qty);
    await recomputeWarehouseLocationStockServer(sb, farmId);
  }
  const { ensureWarehouseFloor2FromFarmCatalogCreate } = await import('../../src/utils/carpentryCatalogMutations.js');
  await ensureWarehouseFloor2FromFarmCatalogCreate(sb, {
    farmAssemblyId: created.id,
    familySku,
  });
  return {
    assembly: created,
    assembly_id: created.id,
    farm_qty: qty,
    farm_location_id: farmId,
  };
}

const farmDuplicateServerInFlight = new Map();

/** Copy a farm catalog product (photo, dims, category, Cat. #, routes) onto a new random SKU. Stock starts at 0. */
export async function duplicateFarmCatalogProduct(sb, { assemblyId }) {
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const pending = farmDuplicateServerInFlight.get(aid);
  if (pending) return pending;
  const run = duplicateFarmCatalogProductOnce(sb, aid).finally(() => {
    farmDuplicateServerInFlight.delete(aid);
  });
  farmDuplicateServerInFlight.set(aid, run);
  return run;
}

async function duplicateFarmCatalogProductOnce(sb, aid) {
  const { data: source, error } = await sb
    .from('warehouse_assemblies')
    .select('*')
    .eq('id', aid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product');
  if (!source || !isFarmCatalogAssembly(source)) {
    throw new Error('Farm product not found.');
  }
  const all = await loadAssembliesForFarmSku(sb);
  let familySku = '';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = generateRandomWarehouseSku16();
    if (!findAssemblyBySkuInScope(all, candidate, { farmCatalog: true })) {
      familySku = candidate;
      break;
    }
  }
  if (!familySku) throw new Error('Could not allocate a new SKU.');
  const created = await insertFinishedProduct(sb, {
    name: source.name,
    sku: familySku,
    imageUrl: source.image_url || farmImageUrl(source),
    thumbnailUrl: source.thumbnail_url,
    categoryId: source.category_id,
    farmCatalog: true,
    sourceMetadata: source.metadata,
    dimLength: source.dim_length,
    dimWidth: source.dim_width,
    dimHeight: source.dim_height,
    unitsPerCarton: source.units_per_carton,
    turkishName: source.turkish_name,
  });
  try {
    await copyAssemblyColorLinks(sb, source.id, created.id);
  } catch (err) {
    console.warn('[farmWarehouseDelivery] duplicate colors:', err?.message || err);
  }
  return {
    assembly: created,
    assembly_id: created.id,
    family_sku: familySku,
    source_assembly_id: source.id,
    farm_qty: 0,
  };
}

function pickFarmLocation(ids, requestedId) {
  const want = String(requestedId || '').trim();
  const hit = (ids.farmLocations || []).find((l) => l.id === want);
  if (hit) return hit;
  return { id: ids.farmId, name: ids.farmName };
}

function pickFarmGroupLocation(ids, requestedId) {
  const want = String(requestedId || '').trim();
  const group = ids.farmGroupLocations || [];
  const hit = group.find((l) => l.id === want);
  if (hit) return hit;
  return { id: ids.farmId, name: ids.farmName, label: 'Farm', key: 'farm' };
}

export async function creditFarmStockFromDeliveryEntries(sb, entries, farmId) {
  const credited = new Map();
  for (const line of entries || []) {
    const meta = line.metadata || {};
    const aid = String(meta.assembly_id || '').trim();
    const units = Math.max(
      0,
      deliveryFinishedUnitsFromEntryMetadata(line, [], null) || Number(meta.units ?? line.quantity) || 0,
    );
    if (!aid || units < 1) continue;
    credited.set(aid, Math.max(credited.get(aid) || 0, units));
  }
  for (const [aid, units] of credited) {
    await adjustAssemblyStock(sb, aid, farmId, units);
  }
  if (credited.size) {
    await recomputeWarehouseLocationStockServer(sb, farmId);
  }
}

export async function fetchCatalogForFarmDelivery(sb) {
  const { fetchCatalogForMobile } = await import('./warehouseCatalogMobile.js');
  const { attachWarehouseStockTotals } = await import('../../src/utils/warehouseCatalogStock.js');
  const { floor2Id } = await resolveFarmWarehouseIds(sb);
  const base = await fetchCatalogForMobile(sb, { packetLoad: 'all', includeColors: true });
  const [{ data: pktInv, error: pErr }, { data: asmInv, error: aErr }] = await Promise.all([
    sb.from('warehouse_packet_inventory').select('packet_id, quantity, location_id').eq('location_id', floor2Id),
    sb.from('warehouse_assembly_inventory').select('assembly_id, quantity, location_id').eq('location_id', floor2Id),
  ]);
  if (pErr) throw new Error(pErr.message || 'Failed to load Floor 2 packet stock');
  if (aErr) throw new Error(aErr.message || 'Failed to load Floor 2 assembly stock');

  const eligible = buildFarmSendCatalogRows(base.assemblies || [], asmInv || [], floor2Id);
  const eligibleById = new Map(eligible.map((r) => [String(r.assembly_id || r.id), r]));
  const eligibleIds = new Set(eligibleById.keys());

  const bound = attachWarehouseStockTotals({
    ...base,
    inventory: pktInv || [],
    assemblyInventory: asmInv || [],
    warehouseLocationId: floor2Id,
    warehouseLocationName: 'Warehouse Floor 2',
    floor2LocationId: floor2Id,
    catalog_meta: {
      ...(base.catalog_meta || {}),
      packet_load: 'all',
      farm_delivery_catalog: true,
    },
  });

  return {
    ...bound,
    assemblies: (bound.assemblies || []).filter((a) => eligibleIds.has(String(a.id))).map((a) => {
      const extra = eligibleById.get(String(a.id)) || {};
      return {
        ...a,
        floor2_qty: extra.floor2_qty,
        floor2_image_url: extra.floor2_image_url || '',
        dim_length: a.dim_length ?? extra.dim_length ?? null,
        dim_width: a.dim_width ?? extra.dim_width ?? null,
        dim_height: a.dim_height ?? extra.dim_height ?? null,
        debit_disabled: extra.debit_disabled === true,
      };
    }),
    farm_delivery_floor2_id: floor2Id,
  };
}

export async function farmSendCatalog(sb) {
  const { floor2Id } = await resolveFarmWarehouseIds(sb);
  const [{ data: assemblies, error: aErr }, { data: invRows, error: invErr }] = await Promise.all([
    sb.from('warehouse_assemblies').select('id, name, family_sku, item_kind, metadata, category_id, image_url, dim_length, dim_width, dim_height'),
    sb.from('warehouse_assembly_inventory').select('assembly_id, quantity, location_id').eq('location_id', floor2Id),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (invErr) throw new Error(invErr.message || 'Failed to load Floor 2 stock');
  const products = buildFarmSendCatalogRows(assemblies || [], invRows || [], floor2Id).map((row) => ({
    ...row,
    image_url: row.floor2_image_url,
  }));
  return { products, floor2_location_id: floor2Id };
}

export async function openFarmDeliverySession(sb, user, email) {
  const { floor2Id, farmId } = await resolveFarmWarehouseIds(sb);
  if (email) {
    const { data: existing } = await sb
      .from('warehouse_delivery_sessions')
      .select('id, delivery_number')
      .eq('status', 'draft')
      .eq('from_location', floor2Id)
      .eq('to_location', farmId)
      .eq('created_by_email', email)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing?.id) {
      const currentRef = String(existing.delivery_number || '').trim();
      if (!/^WHFRMD\d{10}$/i.test(currentRef)) {
        const deliveryNumber = await allocateFarmDeliveryNumber();
        const now = new Date().toISOString();
        await sb.from('warehouse_delivery_sessions').update({
          delivery_number: deliveryNumber,
          updated_at: now,
        }).eq('id', existing.id);
        return { session_id: existing.id, delivery_number: deliveryNumber, reused: true, migrated_ref: true };
      }
      return { session_id: existing.id, delivery_number: currentRef, reused: true };
    }
  }
  const deliveryNumber = await allocateFarmDeliveryNumber();
  const now = new Date().toISOString();
  const sessionId = newUuid();
  const row = {
    id: sessionId,
    delivery_number: deliveryNumber,
    from_location: floor2Id,
    to_location: farmId,
    status: 'draft',
    created_at: now,
    transfer_datetime: now,
    total_qty: 0,
    created_by_email: email || user?.email || null,
    created_by_name: user?.user_metadata?.full_name || user?.full_name || null,
    metadata: {
      document_kind: 'farm_delivery',
      delivery_flow: 'farm',
      hassan_alert_pending: false,
      skip_print: false,
    },
  };
  const { error } = await sb.from('warehouse_delivery_sessions').insert(row);
  if (error) throw new Error(error.message || 'Failed to open farm delivery session');
  return { session_id: sessionId, delivery_number: deliveryNumber, reused: false };
}

/**
 * Finished-product lines from Floor 2 → Farm (driver + signature; no customer fields).
 */
/**
 * Legacy simple-line submit (finished qty only). Prefer `groups` via warehouse-mobile delivery-submit parity.
 */
export async function submitFarmDeliverySimple(sb, body, user) {
  const sessionId = String(body.session_id || body.sessionId || '').trim();
  if (!sessionId) throw new Error('session_id is required.');
  const driverName = String(body.driver_name || body.driverName || '').trim();
  if (!driverName) throw new Error('Driver name is required.');
  const signatureUrl = String(body.signature_url || body.signatureUrl || '').trim();
  const signatureBase64 = String(body.signature_png_base64 || body.signaturePngBase64 || '').trim();
  if (!signatureUrl && !signatureBase64) throw new Error('Driver signature is required.');

  const { floor2Id, farmId } = await resolveFarmWarehouseIds(sb);
  const { data: session, error: sErr } = await sb
    .from('warehouse_delivery_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();
  if (sErr) throw new Error(sErr.message || 'Failed to load session');
  if (!session) throw new Error('Delivery session not found.');
  if (String(session.status) !== 'draft') throw new Error('This delivery was already submitted.');
  if (String(session.from_location) !== floor2Id || String(session.to_location) !== farmId) {
    throw new Error('Not a Farm Warehouse delivery session.');
  }

  const rawLines = Array.isArray(body.lines) ? body.lines : Array.isArray(body.cart) ? body.cart : [];
  const lines = rawLines
    .map((line) => ({
      assembly_id: String(line.assembly_id || line.assemblyId || '').trim(),
      quantity: Math.max(0, Math.floor(Number(line.quantity ?? line.qty) || 0)),
      name: String(line.name || '').trim(),
      sku: String(line.family_sku || line.sku || '').trim(),
    }))
    .filter((l) => l.assembly_id && l.quantity > 0);
  if (!lines.length) throw new Error('Add at least one product to the cart.');

  const skuAssemblies = await loadAssembliesForFarmSku(sb);
  for (const line of lines) {
    const src = skuAssemblies.find((row) => String(row.id) === String(line.assembly_id));
    const sku = line.sku || src?.family_sku || '';
    const split = farmDeliveryBoxesAndPieces(src, line.quantity, skuAssemblies);
    const need = split.pieces;
    const haveStored = await sumSkuQtyAtLocation(sb, skuAssemblies, sku, floor2Id);
    const have = farmInventoryFinishedUnits(haveStored, split.unitsPerCarton);
    if (have < need) {
      throw new Error(`Insufficient Floor 2 stock for ${line.name || line.assembly_id} (need ${need}, have ${have}).`);
    }
  }

  const now = new Date().toISOString();
  const entries = [];
  let totalQty = 0;
  const printGroups = [];

  for (const line of lines) {
    const { data: floor2Asm } = await sb
      .from('warehouse_assemblies')
      .select('id, name, family_sku, item_kind, metadata, image_url, category_id, units_per_carton')
      .eq('id', line.assembly_id)
      .maybeSingle();
    const haveStored = await sumSkuQtyAtLocation(
      sb,
      skuAssemblies,
      line.sku || floor2Asm?.family_sku,
      floor2Id,
    );
    const move = farmSourceDebitDestinationCredit(floor2Asm, line.quantity, skuAssemblies, haveStored);
    const split = move.split;
    const boxed = move.boxed;
    const moveQty = move.creditUnits;
    await debitMatchingSkuAtLocation(sb, {
      assemblies: skuAssemblies,
      sku: line.sku || floor2Asm?.family_sku,
      locationId: floor2Id,
      quantity: move.debitQty,
      preferAssemblyId: line.assembly_id,
      label: line.name || floor2Asm?.name,
    });
    const farmAsm = await creditMatchingSkuAtLocation(sb, {
      sourceAsm: floor2Asm,
      line,
      locationId: farmId,
      quantity: moveQty,
      farmCatalog: true,
    });
    totalQty += moveQty;
    const entryId = newUuid();
    entries.push({
      id: entryId,
      session_id: sessionId,
      kind: 'finished',
      name: line.name || farmAsm.name || line.assembly_id,
      sku: line.sku || farmAsm.family_sku || '',
      quantity: moveQty,
      metadata: farmFirestoreMetadata({
        assembly_id: farmAsm.id,
        source_assembly_id: line.assembly_id,
        finished_unit: true,
        units: moveQty,
        ...(boxed ? {
          truck_boxes: split.boxes,
          farm_boxes: split.boxes,
          units_per_carton: split.unitsPerCarton,
        } : {}),
        driver_checked: true,
        driver_checked_at: now,
        received_at: now,
        stock_deduct_location_id: floor2Id,
        stock_credit_location_id: farmId,
      }),
    });
    printGroups.push({
      assembly_name: line.name || line.assembly_id,
      units: line.quantity,
      lines: [],
    });
  }

  await Promise.all([
    recomputeWarehouseLocationStockServer(sb, floor2Id),
    recomputeWarehouseLocationStockServer(sb, farmId),
  ]);

  const { error: entErr } = await sb.from('warehouse_delivery_entries').insert(entries);
  if (entErr) throw new Error(entErr.message || 'Failed to save delivery lines');

  let resolvedSignatureUrl = signatureUrl;
  if (!resolvedSignatureUrl && signatureBase64) {
    const { uploadBufferToFirebaseStorage, firebaseStoragePublicUrl } = await import('./firebaseStorage.js');
    const buffer = Buffer.from(signatureBase64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const objectPath = `warehouse-delivery-signatures/farm-${sessionId}-${Date.now()}.png`;
    await uploadBufferToFirebaseStorage({
      bucketFolder: 'warehouse-delivery-signatures',
      objectPath,
      buffer,
      contentType: 'image/png',
    });
    resolvedSignatureUrl = firebaseStoragePublicUrl('warehouse-delivery-signatures', objectPath) || '';
  }

  const dispatchedBy = String(body.dispatched_by_name || body.dispatchedByName || user?.user_metadata?.full_name || user?.full_name || '').trim();
  const metadata = farmFirestoreMetadata({
    ...(session.metadata || {}),
    document_kind: 'farm_delivery',
    driver_name: driverName,
    driver_signature_url: resolvedSignatureUrl,
    dispatched_by_name: dispatchedBy,
    print_groups: printGroups,
    submitted_at: now,
    skip_print: false,
  });

  try {
    const { error: updErr } = await sb
      .from('warehouse_delivery_sessions')
      .update({
        status: 'submitted',
        submitted_at: now,
        transfer_datetime: now,
        total_qty: totalQty,
        metadata,
      })
      .eq('id', sessionId);
    if (updErr) throw new Error(updErr.message || 'Failed to submit farm delivery');
  } catch (err) {
    throw new Error(farmReturnSubmitUserMessage(err));
  }

  return {
    session_id: sessionId,
    delivery_number: session.delivery_number,
    total_qty: totalQty,
    print_groups: printGroups,
    driver_name: driverName,
    dispatched_by_name: dispatchedBy,
    driver_signature_url: resolvedSignatureUrl,
    submitted_at: now,
    document_kind: 'farm_delivery',
    skip_print: false,
  };
}

export async function catalogFarmList(sb) {
  const { floor2Id, farmId, farmGroupLocations } = await resolveFarmWarehouseIds(sb);
  const { data: locFresh } = await sb.from('locations').select('id, name, metadata');
  const warehouses = (Array.isArray(farmGroupLocations) && farmGroupLocations.length
    ? farmGroupLocations
    : [{ id: farmId, name: 'Farm Warehouse 1', label: 'Farm', key: 'farm' }]
  ).map((w) => {
    const loc = (locFresh || []).find((r) => String(r.id) === String(w.id));
    const fromLoc = loc?.metadata && typeof loc.metadata === 'object' ? loc.metadata : {};
    const fromWh = w.metadata && typeof w.metadata === 'object' ? w.metadata : {};
    const metadata = { ...fromLoc, ...fromWh };
    const locForFootprint = { ...w, metadata, warehouse_footprint: metadata.warehouse_footprint || null };
    return {
      ...locForFootprint,
      capacity_m3: readWarehouseFootprintCapacityM3(locForFootprint),
    };
  });
  const locIds = [...new Set([floor2Id, ...warehouses.map((w) => w.id)].filter(Boolean))];
  const [{ data: assemblies, error: aErr }, { data: invRows, error: invErr }, { data: catRows }, { data: setItems }] = await Promise.all([
    sb.from('warehouse_assemblies').select('id, name, family_sku, item_kind, metadata, category_id, image_url, thumbnail_url, dim_length, dim_width, dim_height, units_per_carton'),
    sb.from('warehouse_assembly_inventory').select('assembly_id, quantity, location_id')
      .in('location_id', locIds),
    sb.from('categories').select('id, name'),
    sb.from('warehouse_set_items').select('*'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (invErr) throw new Error(invErr.message || 'Failed to load stock');

  const { buildFarmWarehouseCandidates } = await import('../../src/utils/farmWarehouseCatalogView.js');
  const floor2Inv = (invRows || []).filter((r) => String(r.location_id) === floor2Id);
  const farmInv = (invRows || []).filter((r) => String(r.location_id) === farmId);
  const qtyAt = (assemblyId, locationId) => {
    const aid = String(assemblyId || '');
    const lid = String(locationId || '');
    let total = 0;
    for (const row of invRows || []) {
      if (String(row.assembly_id) !== aid || String(row.location_id) !== lid) continue;
      total += Math.max(0, Math.floor(Number(row.quantity) || 0));
    }
    return total;
  };
  const asmById = new Map((assemblies || []).map((row) => [String(row.id), row]));
  const categoryNameById = new Map((catRows || []).map((c) => [String(c.id), String(c.name || '').trim()]));
  const { buildFarmWarehouseSetStockMaps } = await import('../../src/utils/farmWarehouseSetDisplay.js');
  const { isWarehouseSetAssembly } = await import('../../src/utils/warehouseCatalogHierarchy.js');
  const { resolveSeaterSetCoverImageUrl } = await import('../../src/utils/warehouseSeaterSetCoverImage.js');
  const { buildWarehouseCategoryIndex } = await import('../../src/utils/warehouseCategoryLookup.js');
  const farmSetMaps = buildFarmWarehouseSetStockMaps({
    assemblies: (assemblies || []).filter((row) => isFarmCatalogAssembly(row)),
    setItems: setItems || [],
    recipeLocationId: farmId,
    qtyAt,
    locationIds: warehouses.map((w) => w.id),
  });
  const categoryIndex = buildWarehouseCategoryIndex(catRows || []);
  const candidates = buildFarmWarehouseCandidates(assemblies, floor2Inv, farmInv, floor2Id, farmId)
    .filter((row) => {
      const asm = asmById.get(String(row.assembly_id || row.id));
      return isFarmCatalogAssembly(asm || row) || row.farm_catalog === true;
    });
  const products = [];
  for (const row of candidates) {
    const aid = String(row.assembly_id || row.id);
    const asm = asmById.get(aid);
    const catalogImage = farmImageUrl(asm || row);
    const wipImage = warehouseAssemblyFloor2WipImageUrl(asm || row);
    const categoryId = asm?.category_id || row.category_id || null;
    const qty_by_location = {};
    for (const wh of warehouses) {
      qty_by_location[wh.id] = qtyAt(aid, wh.id);
    }
    const leftover_by_location = {};
    const set_qty_by_location = {};
    for (const wh of warehouses) {
      leftover_by_location[wh.id] = Math.max(
        0,
        Math.floor(Number(farmSetMaps.leftoverByLocation[wh.id]?.[aid]) || 0),
      );
      set_qty_by_location[wh.id] = Math.max(
        0,
        Math.floor(Number(farmSetMaps.setQtyByLocation[wh.id]?.[aid]) || 0),
      );
    }
    const isSet = isWarehouseSetAssembly(asm || row);
    let setCover = '';
    if (isSet) {
      const recipeLines = (setItems || []).filter(
        (line) => String(line.set_assembly_id) === aid && String(line.location_id) === String(farmId),
      );
      const comps = recipeLines.map((line) => asmById.get(String(line.component_assembly_id))).filter(Boolean);
      setCover = String(resolveSeaterSetCoverImageUrl(comps, categoryIndex) || '').trim();
    }
    const grandQty = isSet
      ? Object.values(set_qty_by_location).reduce((sum, n) => sum + n, 0)
      : Object.values(qty_by_location).reduce((sum, n) => sum + n, 0);
    const farmQty = isSet ? (set_qty_by_location[farmId] || 0) : (qty_by_location[farmId] || 0);
    const displayImage = setCover || wipImage || catalogImage;
    const product = {
      id: aid,
      assembly_id: aid,
      name: row.name,
      family_sku: row.family_sku,
      category_id: categoryId,
      category_name: categoryId ? (categoryNameById.get(String(categoryId)) || '') : '',
      catalog_number: readFarmCatalogNumber(asm || row),
      farm_delivery_routes: readFarmDeliveryRoutes(asm || row),
      quantity: grandQty,
      farm_qty: farmQty,
      grand_qty: grandQty,
      qty_by_location: isSet ? set_qty_by_location : qty_by_location,
      leftover_by_location,
      set_qty_by_location,
      item_kind: isSet ? 'set' : 'product',
      set_component: farmSetMaps.setComponentIds.has(aid),
      farm_catalog: true,
      floor2_qty: row.floor2_qty,
      floor2_image_url: displayImage,
      image_url: displayImage,
      dim_length: asm?.dim_length ?? row.dim_length,
      dim_width: asm?.dim_width ?? row.dim_width,
      dim_height: asm?.dim_height ?? row.dim_height,
      units_per_carton: resolveFarmUnitsPerCarton(asm || row, assemblies),
      pallet_location_number: readPalletLocationNumber(asm || row),
      metadata: asm?.metadata || row.metadata || {},
    };
    products.push(product);
  }
  const factoryLoc = (locFresh || []).find((r) => String(r.id) === WAREHOUSE_FACTORY_LOCATION_ID);
  const { data: productGroups } = await sb
    .from('warehouse_product_groups')
    .select('id, name, image_url, category_id, active, description');
  return {
    products,
    farm_location_id: farmId,
    floor2_location_id: floor2Id,
    warehouses,
    set_component_ids: [...farmSetMaps.setComponentIds],
    material_roll_category_ids: readMaterialRollCategoryIds(factoryLoc),
    product_groups: productGroups || [],
  };
}

export async function farmReturnCatalog(sb, { farmLocationId } = {}) {
  const ids = await resolveFarmWarehouseIds(sb);
  const farm = pickFarmLocation(ids, farmLocationId);
  const farmId = farm.id;
  const floor2Id = ids.floor2Id;
  const [{ data: assemblies, error: aErr }, { data: invRows, error: invErr }] = await Promise.all([
    sb.from('warehouse_assemblies').select('id, name, family_sku, item_kind, metadata, category_id, image_url, dim_length, dim_width, dim_height, units_per_carton'),
    sb.from('warehouse_assembly_inventory').select('assembly_id, quantity, location_id')
      .in('location_id', [floor2Id, farmId]),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (invErr) throw new Error(invErr.message || 'Failed to load stock');
  const floor2Inv = (invRows || []).filter((r) => String(r.location_id) === floor2Id);
  const farmInv = (invRows || []).filter((r) => String(r.location_id) === farmId);
  const asmById = new Map((assemblies || []).map((row) => [String(row.id), row]));
  const products = buildFarmReturnSendCatalogRows(
    assemblies || [],
    floor2Inv,
    farmInv,
    floor2Id,
    farmId,
  ).map((row) => ({
    assembly_id: row.assembly_id || row.id,
    name: row.name,
    family_sku: row.family_sku,
    farm_qty: row.farm_qty,
    catalog_number: row.catalog_number || '',
    floor2_qty: row.floor2_qty,
    floor2_image_url: row.floor2_image_url,
    image_url: row.floor2_image_url,
    farm_delivery_routes: readFarmDeliveryRoutes(row),
    dim_length: row.dim_length ?? null,
    dim_width: row.dim_width ?? null,
    dim_height: row.dim_height ?? null,
    units_per_carton: resolveFarmUnitsPerCarton(row, assemblies || []),
    item_kind: String(asmById.get(String(row.assembly_id || row.id))?.item_kind || 'product'),
  }));
  return {
    products,
    farm_location_id: farmId,
    farm_location_name: farm.name,
    farm_locations: ids.farmLocations,
    floor2_location_id: floor2Id,
  };
}

export async function openFarmReturnSession(sb, user, email, { farmLocationId } = {}) {
  const ids = await resolveFarmWarehouseIds(sb);
  const farm = pickFarmLocation(ids, farmLocationId);
  const farmId = farm.id;
  const floor2Id = ids.floor2Id;
  if (email) {
    const { data: existing } = await sb
      .from('warehouse_delivery_sessions')
      .select('id, delivery_number')
      .eq('status', 'draft')
      .eq('from_location', farmId)
      .eq('to_location', floor2Id)
      .eq('created_by_email', email)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing?.id) {
      const currentRef = String(existing.delivery_number || '').trim();
      if (!parseFarmReturnSequence(currentRef)) {
        const transferRef = await allocateFarmReturnNumber();
        const now = new Date().toISOString();
        await sb.from('warehouse_delivery_sessions').update({
          delivery_number: transferRef,
          updated_at: now,
        }).eq('id', existing.id);
        return {
          session_id: existing.id,
          transfer_ref: transferRef,
          reused: true,
          migrated_ref: true,
          farm_location_id: farmId,
          farm_location_name: farm.name,
        };
      }
      return {
        session_id: existing.id,
        transfer_ref: currentRef,
        reused: true,
        farm_location_id: farmId,
        farm_location_name: farm.name,
      };
    }
  }
  const transferRef = await allocateFarmReturnNumber();
  const now = new Date().toISOString();
  const sessionId = newUuid();
  const row = {
    id: sessionId,
    delivery_number: transferRef,
    from_location: farmId,
    to_location: floor2Id,
    status: 'draft',
    created_at: now,
    transfer_datetime: now,
    total_qty: 0,
    created_by_email: email || user?.email || null,
    created_by_name: user?.user_metadata?.full_name || user?.full_name || null,
    metadata: {
      document_kind: 'farm_return',
      delivery_flow: 'farm_return',
      skip_print: true,
    },
  };
  const { error } = await sb.from('warehouse_delivery_sessions').insert(row);
  if (error) throw new Error(error.message || 'Failed to open farm return session');
  return {
    session_id: sessionId,
    transfer_ref: transferRef,
    reused: false,
    farm_location_id: farmId,
    farm_location_name: farm.name,
  };
}

function farmGroupLocationId(ids, key) {
  const want = String(key || '').toLowerCase();
  const hit = (ids?.farmGroupLocations || []).find((l) => String(l.key || '').toLowerCase() === want);
  return hit?.id ? String(hit.id) : '';
}

function farmDeliveryCreditPortal(destKey) {
  if (destKey === 'kitwe') return 'kitwe-products';
  if (destKey === 'floor1') return 'warehouse-floors?floor=1';
  if (destKey === 'floor2') return 'warehouse-floors?floor=2';
  if (destKey === 'factory') return 'warehouse-floors?floor=factory';
  return '';
}

function isFarmWarehouseDest(destRaw) {
  return normalizeFarmDeliveryRouteKey(destRaw) === 'factory';
}

function isFarmFloor1Dest(destRaw) {
  return normalizeFarmDeliveryRouteKey(destRaw) === 'floor1';
}

function isFarmFloor2Dest(destRaw) {
  return normalizeFarmDeliveryRouteKey(destRaw) === 'floor2';
}

export function farmReturnSubmitUserMessage(err) {
  const msg = String(err?.message || err || '').trim();
  if (/not a valid Firestore document|Cannot use "undefined" as a Firestore value/i.test(msg)) {
    return 'Could not save the delivery note. Farm and destination qty were restored. Try Send again.';
  }
  return msg || 'Failed to submit farm return';
}

function stripUndefinedDeep(value) {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    return value.map(stripUndefinedDeep).filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out = {};
    Object.entries(value).forEach(([key, nested]) => {
      if (nested === undefined) return;
      const next = stripUndefinedDeep(nested);
      if (next !== undefined) out[key] = next;
    });
    return out;
  }
  return value;
}

async function enqueueFarmSendWarehouseLabels(sb, {
  destKey,
  lines,
  skuAssemblies,
  dispatchedBy,
  now,
}) {
  const { enqueueWarehouseProductionLabelJob } = await import('./productionLabelPrint.js');
  const banner = destKey === 'floor2' ? 'FLOOR 2' : destKey === 'floor1' ? 'FLOOR 1' : 'FACTORY';
  const source = destKey === 'floor2'
    ? 'farm_to_floor2'
    : destKey === 'floor1'
      ? 'farm_to_floor1'
      : 'farm_to_factory';
  const photoFloor = destKey === 'floor2' ? 'floor2' : 'floor1';
  const jobIds = [];
  for (const line of lines) {
    const asm = (skuAssemblies || []).find((row) => String(row.id) === String(line.assembly_id));
    const sku = String(line.sku || asm?.family_sku || '').trim();
    const name = String(line.name || asm?.name || sku).trim();
    if (!sku || !name) continue;
    const split = farmDeliveryBoxesAndPieces(asm || line, line.quantity, skuAssemblies);
    const copies = split.unitsPerCarton > 1
      ? Math.max(1, Math.floor(Number(split.boxes) || 0))
      : Math.max(1, Math.floor(Number(split.pieces) || 0));
    try {
      const id = await enqueueWarehouseProductionLabelJob(sb, {
        name,
        sku,
        qty: copies,
        printedBy: dispatchedBy || 'Farm delivery',
        source,
        printedAt: now,
        destinationBanner: banner,
        photoFloor,
        boxUnitsPerCarton: split.unitsPerCarton > 1 ? split.unitsPerCarton : undefined,
        dimLength: asm?.dim_length,
        dimWidth: asm?.dim_width,
        dimHeight: asm?.dim_height,
      });
      if (id) jobIds.push(id);
    } catch (labelErr) {
      console.warn('[farmWarehouseDelivery] warehouse label failed:', destKey, labelErr?.message || labelErr);
    }
  }
  return jobIds;
}

function farmFirestoreMetadata(meta, { kitweCredit = false } = {}) {
  const next = stripUndefinedDeep(meta && typeof meta === 'object' ? { ...meta } : {}) || {};
  delete next.kitwe_products_credit;
  if (kitweCredit === true) next.kitwe_products_credit = true;
  return next;
}

/**
 * Farm → Factory warehouse (same SKU, debit Farm / credit Factory) or Farm → Kitwe (credit on Hassan accept).
 * Driver + signature required. A4 PDF + WhatsApp share from the app.
 */
export async function submitFarmReturnDelivery(sb, body, user) {
  const sessionId = String(body.session_id || body.sessionId || '').trim();
  if (!sessionId) throw new Error('session_id is required.');
  const driverName = String(body.driver_name || body.driverName || '').trim();
  if (!driverName) throw new Error('Driver name is required.');
  const signatureUrl = String(body.signature_url || body.signatureUrl || '').trim();
  const signatureBase64 = String(body.signature_png_base64 || body.signaturePngBase64 || '').trim();
  if (!signatureUrl && !signatureBase64) throw new Error('Driver signature is required.');
  const destRaw = String(body.credit_destination || body.destination || '').trim().toLowerCase();
  const destKey = normalizeFarmDeliveryRouteKey(destRaw);
  const toKitwe = destKey === 'kitwe';
  const toWarehouse = destKey === 'factory';
  const toFloor1 = destKey === 'floor1';
  const toFloor2 = destKey === 'floor2';
  if (!toKitwe && !toWarehouse && !toFloor1 && !toFloor2) {
    throw new Error('Choose Factory, Floor 1, Floor 2, or Kitwe as the destination.');
  }

  const { data: session, error: sErr } = await sb
    .from('warehouse_delivery_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();
  if (sErr) throw new Error(sErr.message || 'Failed to load session');
  if (!session) throw new Error('Transfer session not found.');
  if (String(session.status) !== 'draft') throw new Error('This transfer was already submitted.');

  const ids = await resolveFarmWarehouseIds(sb);
  const farmIds = new Set((ids.farmLocations || []).map((l) => l.id));
  const fromLoc = String(session.from_location || '');
  const farmId = farmIds.has(fromLoc)
    ? fromLoc
    : pickFarmLocation(ids, body.farm_location_id || body.farmLocationId).id;
  const floor1Id = ids.floor1Id || String(WAREHOUSE_FACTORY_LOCATION_ID);
  const floor2Id = ids.floor2Id;
  const factoryId = farmGroupLocationId(ids, 'factory');
  if (toWarehouse && !factoryId) {
    throw new Error('Factory warehouse location is missing.');
  }
  if (toFloor1 && !floor1Id) {
    throw new Error('Warehouse Floor 1 location is not configured.');
  }
  if (toFloor2 && !floor2Id) {
    throw new Error('Warehouse Floor 2 location is not configured.');
  }
  const creditLocationId = toKitwe
    ? KITWE_LOCATION_ID
    : toFloor1
      ? floor1Id
      : toFloor2
        ? floor2Id
        : factoryId;
  if (!farmIds.has(String(session.from_location || '')) && String(session.from_location) !== farmId) {
    throw new Error('Not a Farm Warehouse transfer session.');
  }
  const sessionTo = String(session.to_location || '');
  if (
    sessionTo
    && sessionTo !== floor1Id
    && sessionTo !== floor2Id
    && sessionTo !== KITWE_LOCATION_ID
    && sessionTo !== factoryId
  ) {
    throw new Error('Not a Farm → Warehouse transfer session.');
  }

  const rawLines = Array.isArray(body.lines) ? body.lines : Array.isArray(body.cart) ? body.cart : [];
  const lines = rawLines
    .map((line) => ({
      assembly_id: String(line.assembly_id || line.assemblyId || '').trim(),
      quantity: Math.max(0, Math.floor(Number(line.quantity ?? line.qty) || 0)),
      name: String(line.name || '').trim(),
      sku: String(line.family_sku || line.sku || '').trim(),
    }))
    .filter((l) => l.assembly_id && l.quantity > 0);
  if (!lines.length) throw new Error('Add at least one product to the cart.');

  const skuAssemblies = await loadAssembliesForFarmSku(sb);
  for (const line of lines) {
    const { data: routeAsm } = await sb
      .from('warehouse_assemblies')
      .select('id, name, family_sku, metadata, units_per_carton, item_kind')
      .eq('id', line.assembly_id)
      .maybeSingle();
    if (isWarehouseSetAssembly(routeAsm)) {
      throw new Error(
        `${line.name || routeAsm?.name || 'This set'} cannot be sent from Farm — send the individual products.`,
      );
    }
    const sku = line.sku || routeAsm?.family_sku || '';
    const split = farmDeliveryBoxesAndPieces(routeAsm, line.quantity, skuAssemblies);
    const need = split.pieces;
    const haveStored = await sumSkuQtyAtLocation(sb, skuAssemblies, sku, farmId);
    const have = farmInventoryFinishedUnits(haveStored, split.unitsPerCarton);
    if (have < need) {
      throw new Error(`Insufficient farm stock for ${line.name || line.assembly_id} (need ${need}, have ${have}).`);
    }
    if (!farmProductAllowsDeliveryRoute(routeAsm || line, destKey)) {
      const allowed = readFarmDeliveryRoutes(routeAsm || line);
      const names = allowed.length ? allowed.join(', ') : 'any';
      throw new Error(
        `${line.name || line.assembly_id} cannot be sent to ${farmDeliveryRouteDisplayName(destKey)}. Allowed route(s): ${names}.`,
      );
    }
  }

  const now = new Date().toISOString();
  const entries = [];
  let totalQty = 0;
  const shareGroups = [];
  const stockReversals = [];
  const recomputeIds = [farmId];
  if (toWarehouse && factoryId) recomputeIds.push(factoryId);
  if (toFloor1 && floor1Id) recomputeIds.push(floor1Id);
  if (toFloor2 && floor2Id) recomputeIds.push(floor2Id);

  const rollbackFarmReturnStock = async () => {
    for (const undo of stockReversals.slice().reverse()) {
      try {
        await undo();
      } catch (undoErr) {
        console.warn('[farmWarehouseDelivery] rollback failed:', undoErr?.message || undoErr);
      }
    }
    await Promise.all(recomputeIds.map((loc) => recomputeWarehouseLocationStockServer(sb, loc)));
  };

  const dispatchedBy = String(body.dispatched_by_name || body.dispatchedByName || user?.user_metadata?.full_name || user?.full_name || '').trim();
  let resolvedSignatureUrl = signatureUrl;

  try {
  for (const line of lines) {
    const { data: farmAsm } = await sb
      .from('warehouse_assemblies')
      .select('id, name, family_sku, item_kind, metadata, image_url, thumbnail_url, category_id, units_per_carton, dim_length, dim_width, dim_height')
      .eq('id', line.assembly_id)
      .maybeSingle();
    const haveStored = await sumSkuQtyAtLocation(
      sb,
      skuAssemblies,
      line.sku || farmAsm?.family_sku,
      farmId,
    );
    const move = farmSourceDebitDestinationCredit(farmAsm, line.quantity, skuAssemblies, haveStored);
    const split = move.split;
    const boxed = move.boxed;
    const moveQty = move.creditUnits;
    const debitQty = move.debitQty;
    const taken = await debitMatchingSkuAtLocation(sb, {
      assemblies: skuAssemblies,
      sku: line.sku || farmAsm?.family_sku,
      locationId: farmId,
      quantity: debitQty,
      preferAssemblyId: line.assembly_id,
      label: line.name || farmAsm?.name,
    });
    stockReversals.push(async () => {
      for (const row of taken) {
        await adjustAssemblyStock(sb, row.assembly_id, farmId, row.quantity);
      }
    });
    let creditAssemblyId = line.assembly_id;
    if (toWarehouse) {
      const credited = await creditMatchingSkuAtLocation(sb, {
        sourceAsm: farmAsm,
        line,
        locationId: factoryId,
        quantity: moveQty,
        farmCatalog: true,
      });
      creditAssemblyId = String(credited.id);
      stockReversals.push(async () => {
        await adjustAssemblyStock(sb, creditAssemblyId, factoryId, -moveQty);
      });
    } else if (toFloor1) {
      const credited = await creditMatchingSkuAtLocation(sb, {
        sourceAsm: farmAsm,
        line,
        locationId: floor1Id,
        quantity: moveQty,
        farmCatalog: false,
        floor1Catalog: true,
      });
      creditAssemblyId = String(credited.id);
      stockReversals.push(async () => {
        await adjustAssemblyStock(sb, creditAssemblyId, floor1Id, -moveQty);
      });
    } else if (toFloor2) {
      const credited = await creditMatchingSkuAtLocation(sb, {
        sourceAsm: farmAsm,
        line,
        locationId: floor2Id,
        quantity: moveQty,
        farmCatalog: false,
      });
      creditAssemblyId = String(credited.id);
      stockReversals.push(async () => {
        await adjustAssemblyStock(sb, creditAssemblyId, floor2Id, -moveQty);
      });
    } else if (toKitwe) {
      const kitweAsm = await findOrCreateKitweProductsAssemblyFromFarm(sb, farmAsm, line);
      creditAssemblyId = String(kitweAsm.id);
    }
    totalQty += moveQty;
    const entryId = newUuid();
    const kitweBoxMeta = boxed
      ? {
        truck_boxes: split.boxes,
        farm_boxes: split.boxes,
        units_per_carton: split.unitsPerCarton,
      }
      : {};
    entries.push({
      id: entryId,
      session_id: sessionId,
      kind: 'finished',
      name: line.name || farmAsm?.name || line.assembly_id,
      sku: line.sku || farmAsm?.family_sku || '',
      quantity: moveQty,
      metadata: farmFirestoreMetadata({
        assembly_id: creditAssemblyId,
        farm_assembly_id: line.assembly_id,
        finished_unit: true,
        units: moveQty,
        driver_checked: true,
        driver_checked_at: now,
        receiver_checked_at: toKitwe ? null : now,
        received_at: toKitwe ? null : now,
        source_stock_deducted_at: now,
        stock_deduct_qty: moveQty,
        stock_deduct_location_id: farmId,
        stock_credit_location_id: creditLocationId,
        credit_destination: destKey,
        ...(farmDeliveryCreditPortal(destKey) ? { credit_portal: farmDeliveryCreditPortal(destKey) } : {}),
        ...kitweBoxMeta,
      }, { kitweCredit: toKitwe }),
    });
    shareGroups.push({
      assembly_name: line.name || line.assembly_id,
      units: moveQty,
      lines: [],
    });
  }

  await Promise.all(recomputeIds.map((loc) => recomputeWarehouseLocationStockServer(sb, loc)));

  const { error: entErr } = await sb.from('warehouse_delivery_entries').insert(entries);
  if (entErr) throw new Error(entErr.message || 'Failed to save transfer lines');

  if (!resolvedSignatureUrl && signatureBase64) {
    const { uploadBufferToFirebaseStorage, firebaseStoragePublicUrl } = await import('./firebaseStorage.js');
    const buffer = Buffer.from(signatureBase64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const objectPath = `warehouse-delivery-signatures/farm-return-${sessionId}-${Date.now()}.png`;
    await uploadBufferToFirebaseStorage({
      bucketFolder: 'warehouse-delivery-signatures',
      objectPath,
      buffer,
      contentType: 'image/png',
    });
    resolvedSignatureUrl = firebaseStoragePublicUrl('warehouse-delivery-signatures', objectPath) || '';
  }

  const metadata = farmFirestoreMetadata({
    ...(session.metadata || {}),
    document_kind: 'farm_return',
    delivery_flow: 'farm_return',
    farm_to_kitwe: toKitwe,
    farm_to_floor1: toFloor1,
    farm_to_floor2: toFloor2,
    farm_to_factory: toWarehouse,
    credit_destination: destKey,
    ...(farmDeliveryCreditPortal(destKey) ? { credit_portal: farmDeliveryCreditPortal(destKey) } : {}),
    driver_name: driverName,
    driver_signature_url: resolvedSignatureUrl,
    dispatched_by_name: dispatchedBy,
    share_groups: shareGroups,
    print_groups: shareGroups,
    submitted_at: now,
    skip_print: false,
    hassan_alert_pending: toKitwe,
    ...(toKitwe ? { hassan_alert_at: now } : {}),
  }, { kitweCredit: toKitwe });

  const { error: updErr } = await sb
    .from('warehouse_delivery_sessions')
    .update({
      status: toKitwe ? 'submitted' : 'completed',
      submitted_at: now,
      completed_at: toKitwe ? null : now,
      transfer_datetime: now,
      total_qty: totalQty,
      to_location: creditLocationId,
      metadata,
    })
    .eq('id', sessionId);
  if (updErr) throw new Error(updErr.message || 'Failed to submit farm return');
  } catch (err) {
    await rollbackFarmReturnStock();
    throw new Error(farmReturnSubmitUserMessage(err));
  }

  const printWarehouseLabels = toWarehouse || toFloor1 || toFloor2;
  const labelJobIds = printWarehouseLabels
    ? await enqueueFarmSendWarehouseLabels(sb, {
      destKey,
      lines,
      skuAssemblies,
      dispatchedBy,
      now,
    })
    : [];

  return {
    session_id: sessionId,
    transfer_ref: session.delivery_number,
    total_qty: totalQty,
    share_groups: shareGroups,
    print_groups: shareGroups,
    driver_name: driverName,
    dispatched_by_name: dispatchedBy,
    driver_signature_url: resolvedSignatureUrl,
    submitted_at: now,
    document_kind: 'farm_return',
    credit_destination: destKey,
    label_job_ids: labelJobIds,
    labels_printed: printWarehouseLabels,
  };
}

export async function adjustFarmStock(sb, { assemblyId, delta, quantity, locationId }) {
  const ids = await resolveFarmWarehouseIds(sb);
  const aid = String(assemblyId || '').trim();
  if (!aid) throw new Error('assembly_id is required.');
  const loc = pickFarmGroupLocation(ids, locationId);
  const locId = loc.id;
  let nextQty;
  if (quantity !== undefined && quantity !== null && String(quantity).trim() !== '') {
    nextQty = Math.max(0, Math.floor(Number(quantity) || 0));
  } else {
    const deltaInt = Math.floor(Number(delta) || 0);
    if (!deltaInt) throw new Error('Enter a non-zero quantity change.');
    const current = await getAssemblyStockQty(sb, aid, locId);
    nextQty = Math.max(0, current + deltaInt);
  }
  const { upsertFinishedAssemblyInventoryQuantity } = await import('./warehouseCatalogMobile.js');
  await upsertFinishedAssemblyInventoryQuantity(sb, {
    assemblyId: aid,
    locationId: locId,
    quantity: nextQty,
  });
  await recomputeWarehouseLocationStockServer(sb, locId);
  return {
    quantity: nextQty,
    farm_location_id: ids.farmId,
    location_id: locId,
    location_name: loc.label || loc.name,
  };
}
