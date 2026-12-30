import { normalizeCarpentryUom } from '../constants/carpentryUom.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../constants/warehouseShowroomLocations.js';
import { resolveWarehouseFloor2Location } from '../constants/warehouseFloorLocations.js';
import { resolveFarmGroupStockLocation } from '../constants/farmWarehouseLocations.js';
import { loadMaterialUomAllowedSet } from './materialUomMutations.js';
import { isWarehouseSetAssembly } from './warehouseSetMath.js';
import { isStoreroomMaterialAssembly } from './warehouseCatalogProductCompleteness.js';
import { parseCarpentryMeta } from './carpentryCatalogView.js';
import { buildFloor2StockRows } from './carpentryFinishingView.js';
import { newUuid } from './uuid.js';
import { normalizeWarehouseProductSku } from './warehouseScanResolver.js';
import {
  WAREHOUSE_FLOOR2_FARM_MIRROR_META_KEY,
  farmCatalogPhotoUrl,
  findAssemblyBySkuInScope,
  readWarehouseFloor2FarmMirror,
} from './farmWarehouseCatalogView.js';
import { collectFactorySetComponentAssemblyIds } from './warehouseSetItems.js';
import { mergeWarehouseFloor2WipImageMetadata } from './warehouseFloor2WipImage.js';
import { mergeAssemblyMetadataPreservingStoreroomPackaging } from './storeroomPackaging.js';

const ASSEMBLIES = 'warehouse_assemblies';
const ASSEMBLY_INVENTORY = 'warehouse_assembly_inventory';
const SET_ITEMS = 'warehouse_set_items';
const LOCATIONS = 'locations';
const RUNS = 'carpentry_production_runs';

export async function saveCarpentryProductSelection(sb, assemblyId, selected) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id required');
  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata, item_kind')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Product not found');
  if (isWarehouseSetAssembly(row)) throw new Error('Sets cannot be added to Carpentry catalog');
  if (selected && isStoreroomMaterialAssembly(row)) {
    throw new Error('Storeroom materials cannot be added as Carpentry products');
  }
  const prev = parseCarpentryMeta(row);
  const metadata = {
    ...(row.metadata || {}),
    carpentry: {
      ...prev,
      selected: Boolean(selected),
      materials: selected ? prev.materials : [],
    },
  };
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to save carpentry selection');
}

export async function saveCarpentryProductMaterials(sb, assemblyId, materials) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id required');
  const { data: row, error: readErr } = await sb.from(ASSEMBLIES).select('id, metadata').eq('id', id).maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Product not found');
  const prev = parseCarpentryMeta(row);
  if (!prev.selected) throw new Error('Add product to Carpentry catalog first');
  const uomAllowed = await loadMaterialUomAllowedSet(sb);
  const normalized = (materials || []).map((m) => ({
    material_assembly_id: String(m.material_assembly_id || '').trim(),
    quantity: Math.max(0, Number(m.quantity) || 0),
    uom: normalizeCarpentryUom(m.uom, uomAllowed.size ? uomAllowed : undefined),
    warehouse_location_id: m.warehouse_location_id ? String(m.warehouse_location_id) : null,
  })).filter((m) => m.material_assembly_id && m.quantity > 0);
  const metadata = {
    ...(row.metadata || {}),
    carpentry: {
      selected: true,
      materials: normalized,
    },
  };
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to save materials');
}

export async function listCarpentryFloorRuns(sb, { limit = 200 } = {}) {
  const { data: locRows } = await sb.from(LOCATIONS).select('id, name');
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const floor2LocationId = floor2Loc?.id ? String(floor2Loc.id) : '';

  const [{ data, error }, { data: floor2InvRows }, { data: assemblies, error: asmErr }] = await Promise.all([
    sb
      .from(RUNS)
      .select('id, assembly_id, product_qty, started_at, completed_at, source, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.min(500, Math.max(1, Number(limit) || 200))),
    floor2LocationId
      ? sb.from(ASSEMBLY_INVENTORY).select('assembly_id, location_id, quantity').eq('location_id', floor2LocationId)
      : Promise.resolve({ data: [] }),
    sb.from(ASSEMBLIES).select('id, name, family_sku, item_kind, metadata'),
  ]);
  if (error) {
    if (/relation .* does not exist|not found/i.test(String(error.message || ''))) {
      return { rows: [], floor2Stock: [], tableMissing: true };
    }
    throw new Error(error.message || 'Failed to load floor runs');
  }
  if (asmErr) throw new Error(asmErr.message || 'Failed to load assemblies');
  const floor2Stock = floor2LocationId
    ? buildFloor2StockRows(assemblies || [], floor2InvRows || [], floor2LocationId)
    : [];
  return {
    rows: data || [],
    floor2_location_id: floor2LocationId || null,
    floor2Stock,
    tableMissing: false,
  };
}

/** Mirror Floor 2 WIP onto Warehouse Floor 1 (batch add or auto-list on Floor 2 create). */
export async function addFloor2ProductToFloor1Local(sb, {
  assemblyId,
  productQty = 1,
  userId = null,
  ensureInventoryRow = false,
} = {}) {
  const productId = String(assemblyId || '').trim();
  const qtyDelta = Math.max(0, Math.floor(Number(productQty) || 0));
  if (!productId) throw new Error('assembly_id required');

  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata, item_kind')
    .eq('id', productId)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read product');
  if (!row?.id) throw new Error('Product not found');
  if (isWarehouseSetAssembly(row)) throw new Error('Sets cannot be added directly — add individual components');

  const floor1Id = String(WAREHOUSE_FACTORY_LOCATION_ID);

  const { data: invRow } = await sb
    .from(ASSEMBLY_INVENTORY)
    .select('quantity')
    .eq('assembly_id', productId)
    .eq('location_id', floor1Id)
    .maybeSingle();
  const current = Math.max(0, Math.floor(Number(invRow?.quantity) || 0));
  let nextQty = current;
  if (qtyDelta > 0) {
    nextQty = current + qtyDelta;
  } else if (ensureInventoryRow || !invRow) {
    nextQty = current;
  }

  const now = new Date().toISOString();
  await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id: productId,
    location_id: floor1Id,
    quantity: nextQty,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });

  if (qtyDelta > 0) {
    const runId = newUuid();
    const { error: runErr } = await sb.from(RUNS).insert({
      id: runId,
      source: 'manual_floor2',
      quote_id: null,
      assembly_id: productId,
      product_qty: qtyDelta,
      started_at: now,
      completed_at: now,
      accepted_by: userId,
      metadata: { channel: 'warehouse_floor1_portal', manual_from_floor2: true },
      created_at: now,
    });
    if (runErr) throw new Error(runErr.message || 'Failed to save Floor 1 run');
  }

  return {
    assembly_id: productId,
    product_qty: qtyDelta,
    floor1_location_id: floor1Id,
    quantity: nextQty,
  };
}

export async function addFloor1ProductToFloor2Local(sb, {
  assemblyId,
  productQty = 1,
  userId = null,
}) {
  const productId = String(assemblyId || '').trim();
  const qty = Math.max(1, Math.floor(Number(productQty) || 1));
  if (!productId) throw new Error('assembly_id required');

  const [{ data: row, error: readErr }, { data: locRows, error: locErr }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, item_kind').eq('id', productId).maybeSingle(),
    sb.from(LOCATIONS).select('id, name'),
  ]);
  if (readErr) throw new Error(readErr.message || 'Failed to read product');
  if (!row?.id) throw new Error('Product not found');
  if (isWarehouseSetAssembly(row)) throw new Error('Sets cannot be added directly — add individual components');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');

  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const outputLocationId = floor2Loc?.id
    ? String(floor2Loc.id)
    : WAREHOUSE_FACTORY_LOCATION_ID;

  const prev = parseCarpentryMeta(row);
  if (!prev.selected) {
    await sb.from(ASSEMBLIES).update({
      metadata: {
        ...(row.metadata || {}),
        carpentry: {
          ...prev,
          selected: true,
        },
      },
      updated_at: new Date().toISOString(),
    }).eq('id', productId);
  }

  const { data: invRow } = await sb
    .from(ASSEMBLY_INVENTORY)
    .select('quantity')
    .eq('assembly_id', productId)
    .eq('location_id', outputLocationId)
    .maybeSingle();
  const current = Number(invRow?.quantity) || 0;
  const next = Math.max(0, current + qty);
  const now = new Date().toISOString();

  await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id: productId,
    location_id: outputLocationId,
    quantity: next,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });

  const runId = newUuid();
  const { error: runErr } = await sb.from(RUNS).insert({
    id: runId,
    source: 'manual_floor1',
    quote_id: null,
    assembly_id: productId,
    product_qty: qty,
    started_at: now,
    completed_at: now,
    accepted_by: userId,
    metadata: { channel: 'warehouse_floor2_portal', manual_from_floor1: true },
    created_at: now,
  });
  if (runErr) throw new Error(runErr.message || 'Failed to save Floor 2 run');

  return {
    run_id: runId,
    assembly_id: productId,
    product_qty: qty,
    floor2_location_id: outputLocationId,
  };
}

export async function setFloor2ProductStockQtyLocal(sb, {
  assemblyId,
  quantity,
}) {
  const productId = String(assemblyId || '').trim();
  const nextQty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!productId) throw new Error('assembly_id required');

  const [{ data: row, error: readErr }, { data: locRows, error: locErr }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, item_kind').eq('id', productId).maybeSingle(),
    sb.from(LOCATIONS).select('id, name'),
  ]);
  if (readErr) throw new Error(readErr.message || 'Failed to read product');
  if (!row?.id) throw new Error('Product not found');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');

  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const outputLocationId = floor2Loc?.id
    ? String(floor2Loc.id)
    : WAREHOUSE_FACTORY_LOCATION_ID;

  const prev = parseCarpentryMeta(row);
  if (!prev.selected && nextQty > 0) {
    await sb.from(ASSEMBLIES).update({
      metadata: {
        ...(row.metadata || {}),
        carpentry: {
          ...prev,
          selected: true,
        },
      },
      updated_at: new Date().toISOString(),
    }).eq('id', productId);
  }

  const now = new Date().toISOString();
  const { error: invErr } = await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id: productId,
    location_id: outputLocationId,
    quantity: nextQty,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
  if (invErr) throw new Error(invErr.message || 'Failed to update Floor 2 quantity');

  return {
    assembly_id: productId,
    quantity: nextQty,
    floor2_location_id: outputLocationId,
  };
}

/**
 * After a farm-group warehouse create: ensure a warehouse (Floor 2) assembly exists for the SKU
 * and has a Floor 2 inventory row at qty 0 when none exists yet (does not reduce existing stock).
 */
async function loadFactorySetComponentIds(sb) {
  const { data: setRows, error } = await sb.from(SET_ITEMS).select('component_assembly_id, location_id');
  if (error) throw new Error(error.message || 'Failed to load set recipes');
  return collectFactorySetComponentAssemblyIds(setRows || []);
}

function stripFarmFloor2MirrorMeta(metadata) {
  const base = metadata && typeof metadata === 'object' ? { ...metadata } : {};
  delete base[WAREHOUSE_FLOOR2_FARM_MIRROR_META_KEY];
  return base;
}

export async function ensureWarehouseFloor2FromFarmCatalogCreate(sb, { farmAssemblyId, familySku } = {}) {
  const sku = normalizeWarehouseProductSku(familySku);
  const farmId = String(farmAssemblyId || '').trim();
  if (!sku || !farmId) return null;

  const [peerRes, setComponentIds] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, item_kind, category_id, dim_length, dim_width, dim_height, units_per_carton'),
    loadFactorySetComponentIds(sb),
  ]);
  const { data: peerRows, error: peerErr } = peerRes;
  if (peerErr) throw new Error(peerErr.message || 'Failed to load catalog products');

  const { data: farmAsm, error: farmErr } = await sb.from(ASSEMBLIES).select('*').eq('id', farmId).maybeSingle();
  if (farmErr) throw new Error(farmErr.message || 'Failed to load farm product');
  if (!farmAsm?.id) throw new Error('Farm product not found');

  let warehouseAsm = findAssemblyBySkuInScope(peerRows || [], sku, { farmCatalog: false });
  if (!warehouseAsm?.id) {
    const now = new Date().toISOString();
    const newWarehouseId = newUuid();
    const farmPhoto = farmCatalogPhotoUrl(farmAsm);
    const { error: insErr } = await sb.from(ASSEMBLIES).insert({
      id: newWarehouseId,
      name: farmAsm.name,
      family_sku: sku,
      category_id: farmAsm.category_id || null,
      item_kind: 'product',
      inventory_mode: 'finished',
      packet_count: null,
      image_url: null,
      turkish_name: farmAsm.turkish_name || null,
      dim_length: farmAsm.dim_length ?? null,
      dim_width: farmAsm.dim_width ?? null,
      dim_height: farmAsm.dim_height ?? null,
      units_per_carton: Math.max(1, Math.floor(Number(farmAsm.units_per_carton) || 1)),
      metadata: farmPhoto
        ? mergeWarehouseFloor2WipImageMetadata({
          carpentry: { ...parseCarpentryMeta(farmAsm), selected: true },
        }, farmPhoto)
        : {
          carpentry: { ...parseCarpentryMeta(farmAsm), selected: true },
        },
      created_at: now,
      updated_at: now,
    });
    if (insErr) {
      const { data: retryPeers } = await sb.from(ASSEMBLIES).select('id, name, family_sku, metadata');
      warehouseAsm = findAssemblyBySkuInScope(retryPeers || [], sku, { farmCatalog: false });
      if (!warehouseAsm?.id) {
        throw new Error(insErr.message || 'Failed to create warehouse product for Floor 2');
      }
    } else {
      warehouseAsm = { id: newWarehouseId };
    }
  }

  const warehouseId = String(warehouseAsm.id);
  const hasFarmCatalogPeer = Boolean(
    findAssemblyBySkuInScope(peerRows || [], sku, { farmCatalog: true })?.id,
  );
  if (setComponentIds.has(warehouseId) && !hasFarmCatalogPeer) {
    const { data: whRow } = await sb.from(ASSEMBLIES).select('id, metadata').eq('id', warehouseId).maybeSingle();
    if (whRow?.id && readWarehouseFloor2FarmMirror(whRow)) {
      await sb.from(ASSEMBLIES).update({
        metadata: stripFarmFloor2MirrorMeta(whRow.metadata),
        updated_at: new Date().toISOString(),
      }).eq('id', warehouseId);
    }
    return {
      skipped: 'factory_set_component',
      warehouse_assembly_id: warehouseId,
    };
  }

  const { data: locRows, error: locErr } = await sb.from(LOCATIONS).select('id, name');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const floor2Id = floor2Loc?.id ? String(floor2Loc.id) : WAREHOUSE_FACTORY_LOCATION_ID;

  const { data: invRow } = await sb
    .from(ASSEMBLY_INVENTORY)
    .select('quantity')
    .eq('assembly_id', warehouseId)
    .eq('location_id', floor2Id)
    .maybeSingle();
  if (!invRow) {
    const now = new Date().toISOString();
    await sb.from(ASSEMBLY_INVENTORY).upsert({
      assembly_id: warehouseId,
      location_id: floor2Id,
      quantity: 0,
      updated_at: now,
    }, { onConflict: 'assembly_id,location_id' });
  }

  const { data: whRow } = await sb.from(ASSEMBLIES).select('id, metadata, image_url').eq('id', warehouseId).maybeSingle();
  const prev = parseCarpentryMeta(whRow);
  const baseMeta = whRow?.metadata && typeof whRow.metadata === 'object' ? { ...whRow.metadata } : {};
  let nextMeta = {
    ...baseMeta,
    [WAREHOUSE_FLOOR2_FARM_MIRROR_META_KEY]: true,
    carpentry: { ...prev, selected: true },
  };
  const farmPhoto = farmCatalogPhotoUrl(farmAsm);
  if (farmPhoto) {
    nextMeta = mergeWarehouseFloor2WipImageMetadata(nextMeta, farmPhoto);
  }
  nextMeta = mergeAssemblyMetadataPreservingStoreroomPackaging(whRow?.metadata, nextMeta);
  await sb.from(ASSEMBLIES).update({
    name: farmAsm.name,
    category_id: farmAsm.category_id || null,
    turkish_name: farmAsm.turkish_name || null,
    dim_length: farmAsm.dim_length ?? null,
    dim_width: farmAsm.dim_width ?? null,
    dim_height: farmAsm.dim_height ?? null,
    units_per_carton: Math.max(1, Math.floor(Number(farmAsm.units_per_carton) || 1)),
    metadata: nextMeta,
    updated_at: new Date().toISOString(),
  }).eq('id', warehouseId);

  return { warehouse_assembly_id: warehouseId, floor2_location_id: floor2Id };
}

export async function setFarmProductStockQtyLocal(sb, {
  assemblyId,
  quantity,
  locationId,
}) {
  const productId = String(assemblyId || '').trim();
  const nextQty = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!productId) throw new Error('assembly_id required');

  const [{ data: row, error: readErr }, { data: locRows, error: locErr }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, item_kind').eq('id', productId).maybeSingle(),
    sb.from(LOCATIONS).select('id, name, metadata'),
  ]);
  if (readErr) throw new Error(readErr.message || 'Failed to read product');
  if (!row?.id) throw new Error('Product not found');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');

  const farmLoc = resolveFarmGroupStockLocation(locRows || [], locationId);
  if (!farmLoc?.id) {
    throw new Error('Farm Warehouse 1 location is not configured. Run node scripts/ensureFarmWarehouseLocation.js');
  }
  const outputLocationId = String(farmLoc.id);

  const now = new Date().toISOString();
  const { error: invErr } = await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id: productId,
    location_id: outputLocationId,
    quantity: nextQty,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
  if (invErr) throw new Error(invErr.message || 'Failed to update Farm warehouse quantity');

  return {
    assembly_id: productId,
    quantity: nextQty,
    farm_location_id: outputLocationId,
  };
}
