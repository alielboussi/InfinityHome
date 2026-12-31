import { normalizeCarpentryUom } from '../constants/carpentryUom.js';
import { loadMaterialUomAllowedSet } from './materialUomMutations.js';
import {
  normalizeWarehousePacketScan,
  normalizeWarehouseProductSku,
  normalizeWarehouseSkuKey,
} from './warehouseScanResolver.js';
import { generateNumericWarehouseSku16, generateRandomWarehouseSku16, isNumericWarehouseVariantSku } from './warehouseRandomSku.js';
import { getApplyOpeningInventoryIfSafe, getCreateDocIfAbsent } from './warehouseCatalogPersistence.js';
import {
  WAREHOUSE_PRODUCT_GROUPS_TABLE,
  WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE,
  WAREHOUSE_SKU_RESERVATIONS_TABLE,
  childCreateRecordId,
  canonicalVariantAssemblyId,
  isAlreadyExistsError,
  findProductGroupPeer,
  authorizedCreateChildMatches,
  mergeProductGroupMetadata,
  reservationsSafeToRelease,
  shouldDeleteNewParentGroup,
  stripExternalTestHooks,
  variantDefinitionKey,
  isVariantCreationComplete,
} from './warehouseProductGroups.js';
import {
  applyCountryOfOriginToMetadata,
  assertAllSubmittedCountriesValid,
  assertNewCreationCountriesRequired,
} from './countryOfOrigin.js';
import { parseStoreroomMaterialMeta } from './productionPortalCatalog.js';
import { parseStoreroomMinQty } from './storeroomMinQty.js';
import { maybeNotifyStoreroomLowStock } from './storeroomLowStockAlert.js';
import {
  existingVariantBelongsToGroup,
  generateSkuReservationOwner,
  reservationIsConsumable,
} from './warehouseSkuReservation.js';
import { CARPENTRY_WAREHOUSE_NAMES } from '../constants/carpentryWarehouses.js';
import { assertStoreroomReceiveOrCorrectAccess } from './storeroomStockPermissions.js';
import {
  applyPackagingToStoreroomMetadata,
  assertAuthoritativeBaseQuantity,
  buildPhysicalOccupancyRecord,
  combinePhysicalOccupancy,
  openingBaseQuantityFromBody,
  packagingFromAssembly,
  packagingIsEnabled,
  persistPackagingChangeOrThrow,
  normalizeStoreroomQuantityBody,
  resolveCatalogStoreroomQtyFields,
  stockEntryHasExplicitQuantity,
  takePendingPackagingHistory,
  unitsFromPackagingEntry,
} from './storeroomPackaging.js';
import { applyStoreroomInventoryPlan, stockKey } from './storeroomInventoryAtomic.js';

const ASSEMBLIES = 'warehouse_assemblies';
const INVENTORY = 'warehouse_assembly_inventory';

async function createAbsent(table, id, data) {
  const fallback = (await import('../db/firestoreAdapter.js')).createDocIfAbsent;
  return getCreateDocIfAbsent(fallback)(table, id, data);
}

function commitPackagingMetadata(metadata, { assemblyId, sku, actor } = {}) {
  const taken = takePendingPackagingHistory(metadata);
  const historyRecord = taken.historyRecord
    ? {
      ...taken.historyRecord,
      assembly_id: taken.historyRecord.assembly_id || String(assemblyId || ''),
      sku: taken.historyRecord.sku || sku || '',
      actor: taken.historyRecord.actor || actor || '',
    }
    : null;
  return { metadata: taken.metadata, historyRecord };
}

async function persistHistoryOnly(sb, historyRecord, extras = {}) {
  if (!historyRecord) return;
  if (extras.assemblyId) {
    await persistPackagingChangeOrThrow(sb, {
      assemblyId: extras.assemblyId,
      metadata: extras.metadata,
      historyRecord,
      updatedAt: extras.updatedAt,
      createRow: extras.createRow,
      assemblyPatch: extras.assemblyPatch,
    });
    return;
  }
  throw new Error('Packaging history requires an atomic product write. Configuration was not saved.');
}

async function persistCommittedPackaging(sb, {
  assemblyId,
  metadata,
  historyRecord,
  updatedAt,
  assemblyPatch,
  createRow,
}) {
  await persistPackagingChangeOrThrow(sb, {
    assemblyId,
    metadata,
    historyRecord,
    updatedAt,
    assemblyPatch,
    createRow,
  });
}

async function assertUniqueWarehouseSkuOnSb(sb, sku, { excludeAssemblyId, excludeAssemblyIds, reservationOwner } = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) throw new Error('SKU is required');
  const familySku = normalizeWarehouseProductSku(sku);
  const packetSku = normalizeWarehousePacketScan(sku);
  const [{ data: assemblies, error: aErr }, { data: packets, error: pErr }, { data: legacyProducts, error: lErr }] = await Promise.all([
    familySku
      ? sb.from(ASSEMBLIES).select('id, name, family_sku').eq('family_sku', familySku)
      : Promise.resolve({ data: [], error: null }),
    packetSku
      ? sb.from('warehouse_packets').select('id, name, sku').eq('sku', packetSku)
      : Promise.resolve({ data: [], error: null }),
    familySku
      ? sb.from('products').select('id, name, sku').eq('sku', familySku)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to validate SKU');
  if (pErr) throw new Error(pErr.message || 'Failed to validate SKU');
  if (lErr) throw new Error(lErr.message || 'Failed to validate SKU');
  const excludeIds = new Set(
    [excludeAssemblyId, ...(excludeAssemblyIds || [])]
      .filter(Boolean)
      .map((id) => String(id)),
  );
  if (familySku) {
    const { data: reserved, error: rErr } = await sb
      .from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
      .select('id, committed_assembly_id, owner_id, reservation_owner')
      .eq('id', familySku)
      .maybeSingle();
    if (rErr) throw new Error(rErr.message || 'Failed to validate SKU reservation');
    if (reserved?.id && !reservationIsConsumable(reserved, {
      owner: reservationOwner,
      excludeAssemblyId: excludeAssemblyId || [...excludeIds][0],
    })) {
      throw new Error(`SKU already reserved ("${familySku}").`);
    }
  }
  const productClash = (assemblies || []).find(
    (row) => normalizeWarehouseSkuKey(row.family_sku) === key
      && !excludeIds.has(String(row.id)),
  );
  if (productClash) {
    throw new Error(`SKU already used by warehouse product "${productClash.name || productClash.family_sku}".`);
  }
  const packetClash = (packets || []).find(
    (row) => normalizeWarehouseSkuKey(row.sku) === key,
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

function isStoreroomMaterialRow(assembly) {
  return assembly?.metadata?.storeroom?.is_storeroom_material === true;
}

function hasStoreroomMetadataBlock(assembly) {
  const block = assembly?.metadata?.storeroom;
  return Boolean(block && typeof block === 'object');
}

function isProductionCatalogAssembly(assembly) {
  const m = assembly?.metadata || {};
  return m.carpentry?.selected === true
    || m.upholstery?.selected === true
    || m.painting?.selected === true;
}

async function loadCarpentryStoreroomLocationIds(sb) {
  const { data: locs, error } = await sb.from('locations').select('id, name');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const names = new Set(CARPENTRY_WAREHOUSE_NAMES);
  return (locs || [])
    .filter((row) => names.has(String(row.name || '').trim()))
    .map((row) => String(row.id));
}

async function assemblyHasInventoryAtLocations(sb, assemblyId, locationIds) {
  const ids = (locationIds || []).filter(Boolean);
  if (!ids.length) return false;
  const { data, error } = await sb
    .from(INVENTORY)
    .select('location_id')
    .eq('assembly_id', String(assemblyId))
    .in('location_id', ids)
    .limit(1);
  if (error) throw new Error(error.message || 'Failed to read storeroom stock');
  return Boolean((data || []).length);
}

async function isAssemblyEligibleForStoreroomSkuReuse(sb, assembly, storeroomLocIds) {
  if (!assembly?.id) return false;
  if (isStoreroomMaterialRow(assembly) || hasStoreroomMetadataBlock(assembly)) return true;
  if (await assemblyHasInventoryAtLocations(sb, assembly.id, storeroomLocIds)) return true;
  if (isProductionCatalogAssembly(assembly)) return false;
  return false;
}

async function findAssemblyByFamilySku(sb, familySku) {
  const sku = normalizeWarehouseProductSku(familySku);
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return null;
  const { data, error } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata')
    .eq('family_sku', sku);
  if (error) throw new Error(error.message || 'Failed to look up SKU');
  const rows = data || [];
  if (!rows.length) return null;
  return rows.find((row) => normalizeWarehouseSkuKey(row.family_sku) === key) || rows[0];
}

/** One SKU = one storeroom material record; qty is per storeroom location. */
async function resolveStoreroomSkuReuseAssembly(sb, familySku) {
  const assembly = await findAssemblyByFamilySku(sb, familySku);
  if (!assembly) return null;
  const storeroomLocIds = await loadCarpentryStoreroomLocationIds(sb);
  if (!(await isAssemblyEligibleForStoreroomSkuReuse(sb, assembly, storeroomLocIds))) {
    return null;
  }
  return assembly;
}

/** Storeroom create form: existing material with this SKU in another storeroom (same name / UOM). */
export async function lookupStoreroomMaterialBySku(sb, familySkuInput) {
  const familySku = normalizeWarehouseProductSku(familySkuInput);
  if (!familySku) {
    return { ok: true, found: false };
  }
  const assembly = await findAssemblyByFamilySku(sb, familySku);
  if (!assembly) {
    return { ok: true, found: false, family_sku: familySku };
  }
  const storeroomLocIds = await loadCarpentryStoreroomLocationIds(sb);
  const eligible = await isAssemblyEligibleForStoreroomSkuReuse(sb, assembly, storeroomLocIds);
  const meta = parseStoreroomMaterialMeta(assembly);
  const uomAllowed = await loadMaterialUomAllowedSet(sb);
  const defaultUom = normalizeCarpentryUom(meta.default_uom, uomAllowed.size ? uomAllowed : undefined);
  if (!eligible) {
    return {
      ok: true,
      found: true,
      eligible: false,
      assembly_id: String(assembly.id),
      name: String(assembly.name || '').trim(),
      family_sku: String(assembly.family_sku || familySku).trim(),
      default_uom: defaultUom || '',
      reason: isProductionCatalogAssembly(assembly)
        ? 'warehouse_product'
        : 'not_storeroom',
    };
  }
  return {
    ok: true,
    found: true,
    eligible: true,
    assembly_id: String(assembly.id),
    name: String(assembly.name || '').trim(),
    family_sku: String(assembly.family_sku || familySku).trim(),
    default_uom: defaultUom || '',
    link_existing: true,
  };
}

async function ensureStoreroomMaterialFlags(sb, assemblyId, uom) {
  const id = String(assemblyId || '').trim();
  if (!id) return;
  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Material not found');
  const allowed = await loadMaterialUomAllowedSet(sb);
  const metadata = {
    ...(row.metadata || {}),
    storeroom: {
      ...(row.metadata?.storeroom && typeof row.metadata.storeroom === 'object' ? row.metadata.storeroom : {}),
      default_uom: normalizeCarpentryUom(uom, allowed.size ? allowed : undefined),
      is_storeroom_material: true,
    },
  };
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to mark storeroom material');
}

async function generateUniqueWarehouseSkuOnSb(sb) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const sku = generateRandomWarehouseSku16();
    try {
      await assertUniqueWarehouseSkuOnSb(sb, sku);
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

async function generateUniqueNumericStoreroomSku(sb, reservationOwner) {
  const owner = String(reservationOwner || '').trim();
  if (!owner) throw new Error('SKU reservation owner is required');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const sku = generateNumericWarehouseSku16();
    const reserved = await createAbsent(WAREHOUSE_SKU_RESERVATIONS_TABLE, sku, {
      sku,
      owner_id: owner,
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
      await assertUniqueWarehouseSkuOnSb(sb, sku, { reservationOwner: owner });
      if (!isNumericWarehouseVariantSku(sku)) throw new Error('Variant SKU must be 16 digits.');
      return sku;
    } catch (err) {
      const { data } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
        .select('committed_assembly_id, owner_id, reservation_owner')
        .eq('id', sku)
        .maybeSingle();
      if (data && reservationIsConsumable(data, { owner })) {
        const { error: delErr } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).delete().eq('id', sku);
        if (delErr) throw new Error(delErr.message || 'Failed to release SKU reservation');
      }
      const msg = String(err?.message || '');
      if (!msg.toLowerCase().includes('already used') && !msg.toLowerCase().includes('already reserved')) {
        throw err;
      }
    }
  }
  throw new Error('Could not generate a unique variant SKU. Try again.');
}

const STANDALONE_CREATE_CLIENT_KEY = 'standalone';

async function recoverStandaloneStoreroomCreate(sb, {
  operationId,
  locId,
  qty,
  now,
  minQty,
} = {}) {
  const op = String(operationId || '').trim();
  if (!op) return null;
  const childDocId = childCreateRecordId(op, STANDALONE_CREATE_CLIENT_KEY);
  const canonicalId = canonicalVariantAssemblyId(op, STANDALONE_CREATE_CLIENT_KEY);
  const { data: claim, error: claimErr } = await sb
    .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
    .select('*')
    .eq('id', childDocId)
    .maybeSingle();
  if (claimErr) throw new Error(claimErr.message || 'Failed to load standalone create claim');
  const assemblyId = String(claim?.assembly_id || canonicalId || '').trim();
  if (!assemblyId) return null;
  const { data: existingAsm, error: asmErr } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata')
    .eq('id', assemblyId)
    .maybeSingle();
  if (asmErr) throw new Error(asmErr.message || 'Failed to load material');
  if (!existingAsm?.id) return { claim, assemblyId: '', familySku: String(claim?.sku || '').trim() };
  const seeded = await seedStoreroomInventoryIfAbsent(sb, existingAsm.id, locId, qty, now, op);
  const meta = parseStoreroomMaterialMeta(existingAsm);
  return {
    claim,
    recovered: {
      assembly_id: String(existingAsm.id),
      name: existingAsm.name,
      family_sku: existingAsm.family_sku,
      location_id: locId,
      quantity: seeded,
      default_uom: meta.default_uom,
      min_qty: minQty != null ? minQty : parseStoreroomMinQty(meta.min_qty),
    },
  };
}

function occupancyFromOpeningBody(body, qty) {
  if (!body || !packagingIsEnabled(body.packaging)) return null;
  if (String(body.quantity_entry || body.entry_mode || '') === 'direct') return null;
  if (body.boxes == null && body.packets == null && body.loose == null
    && !body.qty_by_level && !body.variable_containers) {
    return null;
  }
  const unitDims = {
    length: body.dim_length,
    width: body.dim_width,
    height: body.dim_height,
    dim_unit: body.dim_unit || 'mm',
  };
  return buildPhysicalOccupancyRecord({
    boxes: body.boxes,
    packets: body.packets,
    loose: body.loose,
    qty_by_level: body.qty_by_level,
    variable_containers: body.variable_containers,
  }, qty, {
    pkg: body.packaging,
    unitDims,
    stock_op_id: body.stock_op_id || body.create_operation_id,
  });
}

async function seedStoreroomInventoryIfAbsent(sb, assemblyId, locId, qty, now, operationId = '', occupancy = null) {
  const op = String(operationId || '').trim();
  if (!op) {
    const { data: existing, error: readErr } = await sb
      .from(INVENTORY)
      .select('assembly_id, quantity')
      .eq('assembly_id', assemblyId)
      .eq('location_id', locId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message || 'Failed to read storeroom stock');
    if (existing?.assembly_id) return Number(existing.quantity) || 0;
    const { error } = await sb.from(INVENTORY).upsert({
      assembly_id: assemblyId,
      location_id: locId,
      quantity: qty,
      updated_at: now,
    }, { onConflict: 'assembly_id,location_id' });
    if (error) throw new Error(error.message || 'Failed to set storeroom stock');
    return qty;
  }
  const fallback = (await import('../db/firestoreAdapter.js')).applyOpeningInventoryIfSafe;
  const apply = getApplyOpeningInventoryIfSafe(fallback);
  const result = await apply({
    assemblyId,
    locationId: locId,
    quantity: qty,
    operationId: op,
    occupancy,
  });
  if (result?.error) {
    const err = new Error(result.error.message || 'Failed to apply opening stock');
    err.code = result.error.code;
    err.currentQty = result.error.currentQty;
    throw err;
  }
  if (result?.data?.skipped) {
    const { data: existing } = await sb
      .from(INVENTORY)
      .select('quantity')
      .eq('assembly_id', assemblyId)
      .eq('location_id', locId)
      .maybeSingle();
    return Number(existing?.quantity) || 0;
  }
  return qty;
}

export async function saveStoreroomMaterialDefaultUom(sb, assemblyId, uom) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id required');
  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Product not found');
  const prev = parseStoreroomMaterialMeta(row);
  const allowed = await loadMaterialUomAllowedSet(sb);
  const metadata = {
    ...(row.metadata || {}),
    storeroom: {
      ...(row.metadata?.storeroom && typeof row.metadata.storeroom === 'object' ? row.metadata.storeroom : {}),
      default_uom: normalizeCarpentryUom(uom || prev.default_uom, allowed.size ? allowed : undefined),
      is_storeroom_material: true,
    },
  };
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to save storeroom UOM');
}

/**
 * Create a new storeroom material (warehouse assembly + qty at storeroom location).
 * SKU: pass family_sku for manual entry, or omit / generate_sku for random 16-char SKU.
 */
export async function createStoreroomMaterial(sb, rawBody) {
  const body = stripExternalTestHooks(rawBody);
  assertAllSubmittedCountriesValid(body);
  const {
    name,
    family_sku: familySkuInput,
    location_id: locationId,
    default_uom: defaultUom,
    generate_sku: generateSku,
    min_qty: minQtyInput,
    variants: variantInput,
    product_group_id: productGroupIdInput,
    image_url: parentImageUrl,
    create_operation_id: createOperationIdInput,
  } = body;
  const locId = String(locationId || '').trim();
  const qty = assertAuthoritativeBaseQuantity(
    openingBaseQuantityFromBody({ ...body, default_uom: defaultUom }),
    defaultUom,
    { allowZero: true, label: 'Opening quantity' },
  );
  if (!locId) throw new Error('location_id is required');
  const variants = Array.isArray(variantInput) ? variantInput.filter((v) => String(v?.variant_name || v?.name || '').trim()) : [];
  const minQty = !variants.length && minQtyInput !== undefined && minQtyInput !== null && String(minQtyInput).trim() !== ''
    ? parseStoreroomMinQty(minQtyInput)
    : null;
  if (variants.length) {
    assertNewCreationCountriesRequired({ ...body, variants });
    const append = body.append_variants === true;
    let materialName = String(name || '').trim();
    if (!materialName) throw new Error('Material name is required');
    const uomAllowed = await loadMaterialUomAllowedSet(sb);
    const now = new Date().toISOString();
    const operationId = String(createOperationIdInput || '').trim();
    const groupIdHint = String(productGroupIdInput || '').trim();
    let inheritedPhoto = parentImageUrl;
    if (append) {
      if (!groupIdHint || !operationId || variants.some((v) => v.id || !v.client_key)) {
        throw new Error('Adding variations requires an existing product and new variation keys.');
      }
      const { data: parent, error } = await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
        .select('*').eq('id', groupIdHint).maybeSingle();
      if (error || !parent?.name || parent.active === false || parent.catalog_scope !== 'storeroom') {
        throw new Error('Cannot find the active storeroom product. Reload inventory.');
      }
      materialName = parent.name;
      inheritedPhoto = parent.image_url || '';
    }
    let groupId = groupIdHint;
    const reservationOwner = operationId ? `resown_${operationId}` : generateSkuReservationOwner();
    if (!groupId && operationId) {
      const { data: existingGroup } = await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
        .select('*')
        .eq('id', operationId)
        .maybeSingle();
      if (existingGroup?.id) groupId = existingGroup.id;
    }
    if (!groupId) {
      if (operationId) {
        const createdGroup = await createAbsent(WAREHOUSE_PRODUCT_GROUPS_TABLE, operationId, {
          id: operationId,
          name: materialName,
          image_url: parentImageUrl || null,
          catalog_scope: 'storeroom',
          active: true,
          create_operation_id: operationId,
          reservation_owner: reservationOwner,
          created_at: now,
          updated_at: now,
        });
        if (createdGroup.error && !(String(createdGroup.error.message || '').includes('ALREADY_EXISTS') || createdGroup.error.code === 'already-exists')) {
          throw new Error(createdGroup.error.message || 'Failed to create product group');
        }
        groupId = operationId;
      } else {
      const { data: group, error: gErr } = await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).insert({
        name: materialName,
        image_url: parentImageUrl || null,
        catalog_scope: 'storeroom',
        active: true,
        created_at: now,
        updated_at: now,
      }).select('*').single();
      if (gErr) throw new Error(gErr.message || 'Failed to create product group');
      groupId = group.id;
      }
    } else if (!append) {
      await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).update({
        name: materialName,
        ...(parentImageUrl ? { image_url: parentImageUrl } : {}),
        updated_at: now,
      }).eq('id', groupId);
    }
    const { data: peers, error: peerError } = await sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, dim_length, dim_width, dim_height');
    if (peerError) throw new Error(peerError.message || 'Cannot check existing variations.');
    if (append) {
      const seen = new Set();
      for (const variant of variants) {
        const defKey = variantDefinitionKey(variant);
        const clientKey = String(variant.client_key);
        const match = findProductGroupPeer(peers, { clientKey, operationId, defKey, groupId });
        const retry = match?.metadata?.create_operation_id === operationId
          && match?.metadata?.client_key === clientKey;
        if (seen.has(defKey) || (match && !retry)) {
          throw new Error('Variation already exists: ' + variant.variant_name);
        }
        seen.add(defKey);
      }
    }
    const existingKeys = new Set();
    (peers || []).forEach((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      if (String(meta.product_group_id || '') !== String(groupId)) return;
      existingKeys.add(variantDefinitionKey({
        ...row,
        variant_name: meta.variant_name,
      }));
    });
    const created = [];
    const reservedSkus = [];
    const persistedChildren = [];
    const createdGroupThisCall = !groupIdHint;
    try {
      for (const variant of variants) {
        const defKey = variantDefinitionKey(variant);
        const clientKey = String(variant.client_key || variant.key || '').trim();
        const peer = findProductGroupPeer(peers, {
          clientKey,
          operationId,
          defKey,
          groupId,
        });
        if (!variant.id && peer?.id) {
          persistedChildren.push({ id: peer.id, sku: peer.family_sku });
          if (!isVariantCreationComplete(peer)) {
            await seedStoreroomInventoryIfAbsent(sb, peer.id, locId, openingBaseQuantityFromBody({ ...variant, default_uom: variant.default_uom || variant.uom }), now, operationId, occupancyFromOpeningBody(variant, openingBaseQuantityFromBody({ ...variant, default_uom: variant.default_uom || variant.uom })));
            await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).update({
              committed_assembly_id: peer.id,
              committed_at: now,
            }).eq('id', peer.family_sku);
            await sb.from(ASSEMBLIES).update({
              metadata: mergeProductGroupMetadata(peer.metadata, { creationComplete: true, reservationCommitted: true, openingStockApplied: true }),
              updated_at: now,
            }).eq('id', peer.id);
          }
          created.push({
            assembly_id: peer.id,
            family_sku: peer.family_sku,
            variant_name: String(variant.variant_name || variant.name || '').trim(),
            client_key: clientKey,
          });
          continue;
        }
        const uom = normalizeCarpentryUom(
          variant.uom || variant.default_uom,
          uomAllowed.size ? uomAllowed : undefined,
        );
        if (!uom) throw new Error('Each variation needs its own unit of measure.');
        const variantQty = openingBaseQuantityFromBody({ ...variant, default_uom: uom });
        const variantName = String(variant.variant_name || variant.name || '').trim();
        const variantMin = variant.min_qty !== undefined && variant.min_qty !== null && String(variant.min_qty).trim() !== ''
          ? parseStoreroomMinQty(variant.min_qty)
          : null;
        // A family save shares one create operation, but each variation owns a history record.
        const historyChildId = canonicalVariantAssemblyId(operationId, clientKey || variant.id);
        const historyAssemblyId = String(variant.id || '').trim() || historyChildId;
        const dimUnit = String(variant.dim_unit || variant.unit || '').trim();
        const metadata = applyPackagingToStoreroomMetadata(applyCountryOfOriginToMetadata(mergeProductGroupMetadata({
          storeroom: {
            default_uom: uom,
            is_storeroom_material: true,
            ...(variantMin != null ? { min_qty: variantMin } : {}),
            ...(dimUnit ? { dim_unit: dimUnit } : {}),
            ...(variant.image_url ? { image_url: variant.image_url } : {}),
          },
        }, {
          productGroupId: groupId,
          variantName,
          parentName: materialName,
          parentImageUrl: inheritedPhoto || '',
          createOperationId: operationId,
          clientKey,
        }), variant), variant.packaging, {
          sku: variant.family_sku || variant.sku,
          actor: body.actor,
          operation_id: historyChildId ? `pkg_create_${historyChildId}` : '',
          assembly_id: historyAssemblyId,
          variation_id: historyAssemblyId,
        });
        const committedVariant = commitPackagingMetadata(metadata, {
          sku: variant.family_sku,
        });
        let assemblyId = String(variant.id || '').trim();
        let sku = String(variant.family_sku || '').trim();
        if (assemblyId) {
          const existing = (peers || []).find((row) => String(row.id) === assemblyId);
          if (!existingVariantBelongsToGroup(existing || { id: assemblyId, metadata: {} }, groupId)) {
            throw new Error('Variant does not belong to this product.');
          }
          sku = String(existing?.family_sku || sku).trim();
          const existingMeta = existing?.metadata && typeof existing.metadata === 'object'
            ? existing.metadata
            : {};
          const existingStoreroom = existingMeta.storeroom && typeof existingMeta.storeroom === 'object'
            ? existingMeta.storeroom
            : {};
          const mergedExistingMeta = applyCountryOfOriginToMetadata({
            ...existingMeta,
            storeroom: {
              ...existingStoreroom,
              is_storeroom_material: true,
              ...(uom ? { default_uom: uom } : {}),
              ...(variantMin != null ? { min_qty: variantMin } : {}),
              ...(variant.image_url ? { image_url: variant.image_url } : {}),
            },
          }, variant);
          const nextExistingMeta = mergeProductGroupMetadata(mergedExistingMeta, {
            productGroupId: groupId,
            variantName,
            parentName: materialName,
            ...(parentImageUrl ? { parentImageUrl } : {}),
          });
          const { error: existingUpdErr } = await sb.from(ASSEMBLIES).update({
            metadata: nextExistingMeta,
            updated_at: now,
          }).eq('id', assemblyId);
          if (existingUpdErr) throw new Error(existingUpdErr.message || 'Failed to update material');
          if (!isVariantCreationComplete(existing || { metadata: existingMeta })) {
            await seedStoreroomInventoryIfAbsent(sb, assemblyId, locId, variantQty, now, operationId, occupancyFromOpeningBody(variant, variantQty));
            const { error: flagErr } = await sb.from(ASSEMBLIES).update({
              metadata: mergeProductGroupMetadata(nextExistingMeta, {
                openingStockApplied: true,
                reservationCommitted: true,
                creationComplete: true,
              }),
              updated_at: now,
            }).eq('id', assemblyId);
            if (flagErr) throw new Error(flagErr.message || 'Failed to complete material');
          }
          await maybeNotifyStoreroomLowStock(sb, assemblyId);
          created.push({
            assembly_id: assemblyId,
            family_sku: sku,
            variant_name: variantName,
            client_key: clientKey,
          });
          existingKeys.add(defKey);
          continue;
        } else {
          const childDocId = operationId && clientKey ? childCreateRecordId(operationId, clientKey) : '';
          const canonicalId = canonicalVariantAssemblyId(operationId, clientKey);
          let childOp = null;
          if (childDocId) {
            const claimed = await createAbsent(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE, childDocId, {
              create_operation_id: operationId,
              client_key: clientKey,
              product_group_id: groupId,
              assembly_id: canonicalId,
            });
            if (claimed.error) {
              if (!isAlreadyExistsError(claimed.error)) {
                throw new Error(claimed.error.message || 'Failed to claim material create');
              }
              const { data: existingClaim, error: claimReadErr } = await sb
                .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
                .select('*')
                .eq('id', childDocId)
                .maybeSingle();
              if (claimReadErr) throw new Error(claimReadErr.message || 'Failed to load material create claim');
              if (!existingClaim) throw new Error('Material create claim exists but could not be loaded');
              childOp = existingClaim;
            } else {
              childOp = claimed.data;
            }
          }
          const claimedAssemblyId = String(childOp?.assembly_id || canonicalId || '').trim();
          const existingById = claimedAssemblyId
            ? (peers || []).find((row) => String(row.id) === claimedAssemblyId)
            : null;
          if (existingById?.id) {
            assemblyId = String(existingById.id);
            sku = String(existingById.family_sku || childOp?.sku || sku).trim();
            persistedChildren.push({ id: assemblyId, sku });
          } else {
            sku = String(childOp?.sku || sku).trim();
            if (!sku) {
              const candidate = await generateUniqueNumericStoreroomSku(sb, reservationOwner);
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
                    throw new Error(skuLock.error.message || 'Failed to claim material SKU');
                  }
                  const { data: resRow } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
                    .select('committed_assembly_id, owner_id, reservation_owner')
                    .eq('id', candidate)
                    .maybeSingle();
                  if (resRow && reservationIsConsumable(resRow, { owner: reservationOwner })) {
                    await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).delete().eq('id', candidate);
                  }
                  const { data: lockRow } = await sb
                    .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
                    .select('*')
                    .eq('id', skuLockId)
                    .maybeSingle();
                  sku = String(lockRow?.sku || '').trim();
                } else {
                  sku = candidate;
                  await sb.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).update({
                    sku,
                    assembly_id: claimedAssemblyId || canonicalId,
                  }).eq('id', childDocId);
                }
              } else {
                sku = candidate;
              }
              if (!sku) {
                throw new Error('Material creation is already in progress for this operation. Retry shortly.');
              }
            }
            reservedSkus.push(sku);
            const insertRow = {
              name: `${materialName} ${variantName}`.trim(),
              family_sku: sku,
              category_id: null,
              inventory_mode: 'finished',
              item_kind: 'product',
              dim_length: variant.dim_length ?? null,
              dim_width: variant.dim_width ?? null,
              dim_height: variant.dim_height ?? null,
              metadata: committedVariant.metadata,
              created_at: now,
              updated_at: now,
            };
            if (claimedAssemblyId) {
              const ownership = {
                operationId,
                clientKey,
                groupId,
                canonicalId: claimedAssemblyId,
              };
              if (committedVariant.historyRecord) {
                await persistHistoryOnly(sb, committedVariant.historyRecord, {
                  assemblyId: claimedAssemblyId,
                  metadata: committedVariant.metadata,
                  createRow: { ...insertRow, id: claimedAssemblyId },
                  updatedAt: now,
                });
              }
              const claimedAsm = committedVariant.historyRecord
                ? { error: null, data: { id: claimedAssemblyId, ...insertRow } }
                : await createAbsent(ASSEMBLIES, claimedAssemblyId, {
                ...insertRow,
                id: claimedAssemblyId,
              });
              if (claimedAsm.error) {
                if (!isAlreadyExistsError(claimedAsm.error)) {
                  throw new Error(claimedAsm.error.message || 'Failed to create material');
                }
                const { data: existingAsm } = await sb.from(ASSEMBLIES)
                  .select('id, name, family_sku, metadata')
                  .eq('id', claimedAssemblyId)
                  .maybeSingle();
                if (!existingAsm?.id || !authorizedCreateChildMatches(existingAsm, ownership)) {
                  throw new Error('A material already exists for this identity and does not belong to this create operation.');
                }
                assemblyId = String(existingAsm.id);
                sku = String(existingAsm.family_sku || sku).trim();
              } else {
                assemblyId = String(claimedAsm.data.id);
              }
            } else {
              const { data: createdRow, error: insErr } = await sb.from(ASSEMBLIES).insert(insertRow)
                .select('id, name, family_sku').single();
              if (insErr) throw new Error(insErr.message || 'Failed to create material');
              assemblyId = String(createdRow.id);
            }
            persistedChildren.push({ id: assemblyId, sku });
            const { data: resRow, error: resReadErr } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
              .select('committed_assembly_id, owner_id, reservation_owner')
              .eq('id', sku)
              .maybeSingle();
            if (resReadErr) throw new Error(resReadErr.message || 'Failed to read SKU reservation');
            if (resRow && !reservationIsConsumable(resRow, { owner: reservationOwner, excludeAssemblyId: assemblyId })) {
              throw new Error(`SKU already reserved ("${sku}").`);
            }
            const { error: commitErr } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).update({
              committed_assembly_id: assemblyId,
              committed_at: now,
            }).eq('id', sku);
            if (commitErr) throw new Error(commitErr.message || 'Failed to commit SKU reservation');
            if (operationId && clientKey) {
              await sb.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).update({
                assembly_id: assemblyId,
                sku,
              }).eq('id', childCreateRecordId(operationId, clientKey));
            }
          }
        }
        await seedStoreroomInventoryIfAbsent(sb, assemblyId, locId, variantQty, now, operationId, occupancyFromOpeningBody(variant, variantQty));
        await sb.from(ASSEMBLIES).update({
          metadata: mergeProductGroupMetadata(metadata, {
            openingStockApplied: true,
            reservationCommitted: true,
            creationComplete: true,
          }),
          updated_at: now,
        }).eq('id', assemblyId);
        await maybeNotifyStoreroomLowStock(sb, assemblyId);
        created.push({
          assembly_id: assemblyId,
          family_sku: sku,
          variant_name: variantName,
          client_key: clientKey,
        });
        existingKeys.add(defKey);
      }
    } catch (err) {
      const toRelease = reservationsSafeToRelease(reservedSkus, persistedChildren);
      await Promise.all(toRelease.map(async (sku) => {
        const { data, error } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE)
          .select('committed_assembly_id, owner_id, reservation_owner')
          .eq('id', sku)
          .maybeSingle();
        if (error) throw new Error(error.message || 'Failed to read SKU reservation');
        if (!data || !reservationIsConsumable(data, { owner: reservationOwner })) return;
        const { error: delErr } = await sb.from(WAREHOUSE_SKU_RESERVATIONS_TABLE).delete().eq('id', sku);
        if (delErr) throw new Error(delErr.message || 'Failed to release SKU reservation');
      }));
      if (createdGroupThisCall && groupId) {
        const { data: kids, error: kidErr } = await sb.from(ASSEMBLIES).select('id, metadata');
        if (!kidErr) {
          const queriedChildIds = (kids || [])
            .filter((row) => String(row?.metadata?.product_group_id || '') === String(groupId))
            .map((row) => row.id);
          if (!operationId && shouldDeleteNewParentGroup({
            createdThisCall: true,
            persistedChildIds: persistedChildren.map((row) => row.id),
            queriedChildIds,
          })) {
            await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).delete().eq('id', groupId);
          }
        }
      }
      throw err;
    }
    return {
      product_group_id: groupId,
      variants: created,
      location_id: locId,
      name: materialName,
    };
  }
  if (qty < 0) throw new Error('quantity cannot be negative');

  let familySku = String(familySkuInput || '').trim();
  const uomAllowed = await loadMaterialUomAllowedSet(sb);
  const uomInput = normalizeCarpentryUom(defaultUom, uomAllowed.size ? uomAllowed : undefined);
  const now = new Date().toISOString();

  if (generateSku || !familySku) {
    assertNewCreationCountriesRequired(body);
    const recoveredStandalone = await recoverStandaloneStoreroomCreate(sb, {
      operationId: createOperationIdInput,
      locId,
      qty,
      now,
      minQty,
    });
    if (recoveredStandalone?.recovered) return recoveredStandalone.recovered;
    const lockedSku = String(recoveredStandalone?.claim?.sku || recoveredStandalone?.familySku || '').trim();
    familySku = lockedSku || await generateUniqueWarehouseSkuOnSb(sb);
  } else {
    familySku = normalizeWarehouseProductSku(familySku);
    if (!familySku) throw new Error('SKU is required');
    const existing = await resolveStoreroomSkuReuseAssembly(sb, familySku);
    if (existing) {
      const linkedName = String(name || '').trim() || String(existing.name || '').trim();
      if (!linkedName) throw new Error('Material name is required');
      const meta = parseStoreroomMaterialMeta(existing);
      const uom = uomInput
        || normalizeCarpentryUom(meta.default_uom, uomAllowed.size ? uomAllowed : undefined);
      if (!uom) throw new Error('Choose a unit of measure (create UOMs under Materials first)');
      await ensureStoreroomMaterialFlags(sb, existing.id, uom);
      const assemblyId = String(existing.id);
      const { data: existingInv, error: invReadErr } = await sb
        .from(INVENTORY)
        .select('assembly_id, location_id, quantity')
        .eq('assembly_id', assemblyId)
        .eq('location_id', locId)
        .maybeSingle();
      if (invReadErr) throw new Error(invReadErr.message || 'Failed to read storeroom stock');
      if (existingInv?.assembly_id) {
        const currentQty = Number.isFinite(Number(existingInv.quantity))
          ? Number(existingInv.quantity)
          : 0;
        const err = new Error(
          `This SKU already exists at this storeroom (qty ${currentQty}). Use Receive Stock or Correct Stock.`,
        );
        err.code = 'already-exists-at-location';
        err.currentQty = currentQty;
        throw err;
      }
      const openOp = String(createOperationIdInput || '').trim();
      const seeded = await seedStoreroomInventoryIfAbsent(sb, assemblyId, locId, qty, now, openOp, occupancyFromOpeningBody(body, qty));
      await maybeNotifyStoreroomLowStock(sb, assemblyId);
      return {
        assembly_id: assemblyId,
        name: existing.name,
        family_sku: existing.family_sku,
        location_id: locId,
        quantity: seeded,
        default_uom: uom,
        min_qty: minQty != null ? minQty : parseStoreroomMinQty(meta.min_qty),
        linked_existing_storeroom_material: true,
      };
    }
    const clash = await findAssemblyByFamilySku(sb, familySku);
    if (clash) {
      throw new Error(
        `SKU already used by warehouse product "${clash.name || clash.family_sku}". `
        + 'Use “Stock at this storeroom” to add qty for storeroom materials, or choose another SKU.',
      );
    }
    assertNewCreationCountriesRequired(body);
    await assertUniqueWarehouseSkuOnSb(sb, familySku);
  }

  const materialName = String(name || '').trim();
  if (!materialName) throw new Error('Material name is required');
  const uom = uomInput;
  if (!uom) throw new Error('Choose a unit of measure (create UOMs under Materials first)');

  const operationId = String(createOperationIdInput || '').trim();
  const dimUnitStandalone = String(body.dim_unit || '').trim();
  const metadata = applyPackagingToStoreroomMetadata(applyCountryOfOriginToMetadata({
    storeroom: {
      default_uom: uom,
      is_storeroom_material: true,
      ...(minQty != null ? { min_qty: minQty } : {}),
      ...(dimUnitStandalone ? { dim_unit: dimUnitStandalone } : {}),
    },
    ...(operationId ? {
      create_operation_id: operationId,
      client_key: STANDALONE_CREATE_CLIENT_KEY,
    } : {}),
  }, body), body.packaging, {
    sku: familySku,
    actor: body.actor,
    operation_id: operationId,
  });
  const committedCreate = commitPackagingMetadata(metadata, { sku: familySku });

  const insertRow = {
    name: materialName,
    family_sku: familySku,
    category_id: null,
    inventory_mode: 'finished',
    item_kind: 'product',
    dim_length: body.dim_length ?? null,
    dim_width: body.dim_width ?? null,
    dim_height: body.dim_height ?? null,
    metadata: committedCreate.metadata,
    created_at: now,
    updated_at: now,
  };
  const childDocId = operationId
    ? childCreateRecordId(operationId, STANDALONE_CREATE_CLIENT_KEY)
    : '';
  const claimedAssemblyId = operationId
    ? canonicalVariantAssemblyId(operationId, STANDALONE_CREATE_CLIENT_KEY)
    : '';
  let created;

  if (claimedAssemblyId) {
    const claimedChild = await createAbsent(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE, childDocId, {
      create_operation_id: operationId,
      client_key: STANDALONE_CREATE_CLIENT_KEY,
      assembly_id: claimedAssemblyId,
      sku: familySku,
    });
    if (claimedChild.error && !isAlreadyExistsError(claimedChild.error)) {
      throw new Error(claimedChild.error.message || 'Failed to claim standalone create');
    }
    if (claimedChild.error && isAlreadyExistsError(claimedChild.error)) {
      const { data: existingClaim } = await sb
        .from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE)
        .select('*')
        .eq('id', childDocId)
        .maybeSingle();
      if (existingClaim?.sku) familySku = String(existingClaim.sku).trim() || familySku;
      insertRow.family_sku = familySku;
    }
    if (committedCreate.historyRecord) {
      await persistHistoryOnly(sb, committedCreate.historyRecord, {
        assemblyId: claimedAssemblyId,
        metadata: committedCreate.metadata,
        createRow: { ...insertRow, id: claimedAssemblyId },
        updatedAt: now,
      });
    }
    const claimedAsm = committedCreate.historyRecord
      ? { error: null, data: { id: claimedAssemblyId, ...insertRow } }
      : await createAbsent(ASSEMBLIES, claimedAssemblyId, {
      ...insertRow,
      id: claimedAssemblyId,
    });
    if (claimedAsm.error) {
      if (!isAlreadyExistsError(claimedAsm.error)) {
        throw new Error(claimedAsm.error.message || 'Failed to create material');
      }
      const { data: existingAsm } = await sb
        .from(ASSEMBLIES)
        .select('id, name, family_sku, metadata')
        .eq('id', claimedAssemblyId)
        .maybeSingle();
      if (!existingAsm?.id) throw new Error('Material create claim exists but could not be loaded');
      created = existingAsm;
    } else {
      created = claimedAsm.data;
    }
    await sb.from(WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE).update({
      assembly_id: String(created.id),
      sku: String(created.family_sku || familySku),
    }).eq('id', childDocId);
  } else {
    const inserted = await sb.from(ASSEMBLIES).insert(insertRow).select('id, name, family_sku').single();
    if (inserted.error) throw new Error(inserted.error.message || 'Failed to create material');
    created = inserted.data;
  }

  const assemblyId = String(created.id);
  const seeded = await seedStoreroomInventoryIfAbsent(sb, assemblyId, locId, qty, now, operationId, occupancyFromOpeningBody(body, qty));
  await maybeNotifyStoreroomLowStock(sb, assemblyId);

  return {
    assembly_id: assemblyId,
    name: created.name,
    family_sku: created.family_sku,
    location_id: locId,
    quantity: seeded,
    default_uom: uom,
    min_qty: minQty || 0,
  };
}

async function listStoreroomMaterialsWithSameSku(sb, assemblyRow) {
  const key = normalizeWarehouseSkuKey(assemblyRow?.family_sku);
  if (!key) return assemblyRow?.id ? [assemblyRow] : [];
  const sku = normalizeWarehouseProductSku(assemblyRow.family_sku);
  const { data, error } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata')
    .eq('family_sku', sku);
  if (error) throw new Error(error.message || 'Failed to look up materials by SKU');
  const exact = (data || []).filter((row) => isStoreroomMaterialRow(row));
  if (exact.length) return exact;
  const { data: broad, error: broadErr } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata')
    .ilike('family_sku', sku);
  if (broadErr) throw new Error(broadErr.message || 'Failed to look up materials by SKU');
  return (broad || []).filter(
    (row) => isStoreroomMaterialRow(row)
      && normalizeWarehouseSkuKey(row.family_sku) === key,
  );
}

/**
 * Update storeroom material fields; when apply_to_same_sku (default), name/SKU/UOM apply
 * to every storeroom material assembly sharing the same SKU. Qty applies only to this row.
 */
export async function updateStoreroomMaterial(sb, body = {}) {
  const {
    assembly_id: assemblyId,
    location_id: locationId,
    name,
    family_sku: familySkuInput,
    default_uom: defaultUom,
    quantity,
    min_qty: minQtyInput,
    apply_to_same_sku: applyToSameSku = true,
  } = body;
  const countryFieldPresent = body && Object.prototype.hasOwnProperty.call(body, 'country_of_origin');
  const countryPayload = countryFieldPresent
    ? { country_of_origin: body.country_of_origin }
    : {};
  if (countryFieldPresent) {
    assertAllSubmittedCountriesValid(body);
  }
  const aid = String(assemblyId || '').trim();
  const locId = String(locationId || '').trim();
  if (!aid) throw new Error('assembly_id required');
  if (!locId) throw new Error('location_id required');

  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata, dim_length, dim_width, dim_height')
    .eq('id', aid)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Material not found');
  if (!isStoreroomMaterialRow(row)) throw new Error('Not a storeroom material');

  if (body.minimum_only === true) {
    if (minQtyInput == null || !Number.isSafeInteger(Number(minQtyInput)) || Number(minQtyInput) < 0) {
      throw new Error('Enter a whole minimum quantity of zero or more.');
    }
    const minimum = parseStoreroomMinQty(minQtyInput);
    const metadata = { ...row.metadata, storeroom: { ...row.metadata.storeroom, min_qty: minimum } };
    const { error } = await sb.from(ASSEMBLIES).update({
      metadata, updated_at: new Date().toISOString(),
    }).eq('id', aid);
    if (error) throw new Error(error.message || 'Failed to update minimum stock.');
    return { assembly_id: aid, updated_assembly_ids: [aid], location_id: locId, min_qty: minimum };
  }

  if (body.country_only === true) {
    if (!countryFieldPresent) throw new Error('Country field required for country-only update');
    const metadata = applyCountryOfOriginToMetadata(row.metadata || {}, countryPayload);
    const { error } = await sb.from(ASSEMBLIES).update({
      metadata, updated_at: new Date().toISOString(),
    }).eq('id', aid);
    if (error) throw new Error(error.message || 'Failed to update country of origin');
    return { assembly_id: aid, updated_assembly_ids: [aid], location_id: locId };
  }

  if (body.packaging_only === true) {
    const rawMeta = applyPackagingToStoreroomMetadata(takePendingPackagingHistory(row.metadata || {}).metadata, body.packaging, {
      assembly_id: aid,
      sku: row.family_sku || body.family_sku,
      actor: body.actor,
      operation_id: body.packaging_op_id || body.stock_op_id,
    });
    const { metadata, historyRecord } = commitPackagingMetadata(rawMeta, {
      assemblyId: aid,
      sku: row.family_sku,
    });
    await persistCommittedPackaging(sb, {
      assemblyId: aid,
      metadata,
      historyRecord,
    });
    return { assembly_id: aid, updated_assembly_ids: [aid], location_id: locId };
  }

  const dimensions = {};
  for (const field of ['dim_length', 'dim_width', 'dim_height']) {
    if (body[field] === undefined) continue;
    const raw = String(body[field] ?? '').trim();
    if (raw && (!Number.isFinite(Number(raw)) || Number(raw) <= 0)) {
      throw new Error('Enter positive dimensions or leave them empty.');
    }
    dimensions[field] = raw ? Number(raw) : null;
  }
  if (body.dim_unit !== undefined && !['mm', 'cm', 'm'].includes(body.dim_unit)) {
    throw new Error('Choose a measurement unit.');
  }
  const groupId = String(row.metadata?.product_group_id || '');
  let materialName = String(name ?? row.name ?? '').trim();
  if (body.product_group_id !== undefined && body.product_group_id !== groupId) {
    throw new Error('Product group changed. Reload before editing.');
  }
  const rename = body.variant_name !== undefined;
  const variant = String(body.variant_name ?? row.metadata?.variant_name ?? '').trim();
  if (rename) {
    if (!groupId || !variant || applyToSameSku) throw new Error('Choose one variation and enter its name.');
    const { data: parent, error } = await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE)
      .select('id, name').eq('id', groupId).maybeSingle();
    if (error || !parent?.name) throw new Error('Cannot load the main product.');
    materialName = [parent.name, variant].join(' ');
  }
  if (groupId && (rename || Object.keys(dimensions).length)) {
    const { data: peers, error } = await sb.from(ASSEMBLIES)
      .select('id, name, metadata, dim_length, dim_width, dim_height');
    if (error) throw new Error('Cannot check existing variations.');
    const key = variantDefinitionKey({ ...row, ...dimensions, variant_name: variant });
    if ((peers || []).some(peer => String(peer.id) !== aid &&
      peer.metadata?.product_group_id === groupId && variantDefinitionKey(peer) === key)) {
      throw new Error('A variation with that name and size already exists.');
    }
  }
  if (!materialName) throw new Error('Material name is required');

  const oldSkuKey = normalizeWarehouseSkuKey(row.family_sku);
  let newSku = normalizeWarehouseProductSku(
    familySkuInput !== undefined && familySkuInput !== null
      ? familySkuInput
      : row.family_sku,
  );
  if (!newSku) throw new Error('SKU is required');

  const uomAllowed = await loadMaterialUomAllowedSet(sb);
  const prevMeta = parseStoreroomMaterialMeta(row);
  const uom = normalizeCarpentryUom(
    defaultUom !== undefined && defaultUom !== null ? defaultUom : prevMeta.default_uom,
    uomAllowed.size ? uomAllowed : undefined,
  );
  if (!uom) throw new Error('Choose a unit of measure');
  const minQty = minQtyInput !== undefined && minQtyInput !== null
    ? parseStoreroomMinQty(minQtyInput)
    : prevMeta.min_qty;

  if (quantity != null && String(quantity).trim()) {
    assertAuthoritativeBaseQuantity(quantity, uom, { allowZero: true, label: 'Correction quantity' });
    if (!String(body.reason || '').trim() || body.expected_quantity == null || body.expected_quantity === '') {
      throw new Error('A stock correction requires a reason and the previous quantity.');
    }
    if (body.quantity_entry === 'packaging' &&
      unitsFromPackagingEntry(body.packaging ?? packagingFromAssembly(row), body, { uom }) !== Number(quantity)) {
      throw new Error('The pack counts do not match the corrected quantity.');
    }
  }

  const targets = applyToSameSku
    ? await listStoreroomMaterialsWithSameSku(sb, row)
    : [row];
  const targetIds = targets.map((t) => String(t.id)).filter(Boolean);
  if (!targetIds.length) throw new Error('Material not found');

  const newSkuKey = normalizeWarehouseSkuKey(newSku);
  if (newSkuKey !== oldSkuKey) {
    await assertUniqueWarehouseSkuOnSb(sb, newSku, { excludeAssemblyIds: targetIds });
  }

  const now = new Date().toISOString();
  for (const target of targets) {
    const metadata = applyCountryOfOriginToMetadata({
      ...(target.metadata || {}),
      ...(rename ? { variant_name: variant } : {}),
      storeroom: {
        ...(target.metadata?.storeroom && typeof target.metadata.storeroom === 'object'
          ? target.metadata.storeroom
          : {}),
        ...(String(target.id) === aid && body.dim_unit ? { dim_unit: body.dim_unit } : {}),
        default_uom: uom,
        is_storeroom_material: true,
        min_qty: minQty,
      },
    }, String(target.id) === aid ? countryPayload : {});
    // A pending marker read from an older product is not a new history event.
    let committed = { metadata, historyRecord: null };
    if (String(target.id) === aid && body.packaging != null) {
      const clean = takePendingPackagingHistory(metadata).metadata;
      const updated = applyPackagingToStoreroomMetadata(clean, body.packaging, {
        assembly_id: aid, sku: newSku, actor: body.actor,
        operation_id: body.packaging_op_id || body.stock_op_id,
      });
      committed = commitPackagingMetadata(updated, { assemblyId: aid, sku: newSku });
    }
    if (committed.historyRecord) {
      await persistCommittedPackaging(sb, {
        assemblyId: String(target.id),
        metadata: committed.metadata,
        historyRecord: committed.historyRecord,
        updatedAt: now,
        assemblyPatch: {
          ...(String(target.id) === aid ? dimensions : {}),
          name: materialName,
          family_sku: newSku,
        },
      });
    } else {
      const { error: updErr } = await sb.from(ASSEMBLIES).update({
        ...(String(target.id) === aid ? dimensions : {}),
        name: materialName,
        family_sku: newSku,
        metadata: committed.metadata,
        updated_at: now,
      }).eq('id', String(target.id));
      if (updErr) throw new Error(updErr.message || 'Failed to update material');
    }
  }

  let stockResult = {};
  if (quantity !== undefined && quantity !== null && String(quantity).trim() !== '') {
    stockResult = await setStoreroomMaterialStockQty(sb, {
      assembly_id: aid,
      location_id: locId,
      quantity,
      expected_quantity: body.expected_quantity,
      stock_op_id: body.stock_op_id,
      reason: body.reason,
      ...(body.quantity_entry === 'packaging' ? {
        quantity_entry: 'packaging', boxes: body.boxes, packets: body.packets,
        loose: body.loose, qty_by_level: body.qty_by_level, variable_containers: body.variable_containers,
      } : {}),
    });
  }

  return {
    assembly_id: aid,
    updated_assembly_ids: targetIds,
    family_sku: newSku,
    name: materialName,
    default_uom: uom,
    min_qty: minQty,
    ...stockResult,
  };
}

/** Set on-hand qty for a material at a storeroom location (absolute, not delta). */
export async function setStoreroomMaterialStockQty(sb, {
  assembly_id: assemblyId,
  location_id: locationId,
  quantity,
  expected_quantity: expectedQuantity,
  stock_op_id: stockOpId,
  reason,
  boxes,
  packets,
  loose,
  qty_by_level,
  variable_containers,
  quantity_entry,
}) {
  const aid = String(assemblyId || '').trim();
  const locId = String(locationId || '').trim();
  if (!aid) throw new Error('assembly_id required');
  if (!locId) throw new Error('location_id required');
  if (!String(reason || '').trim()) {
    throw new Error('A reason is required for stock corrections.');
  }
  if (quantity === '' || quantity == null) {
    throw new Error('Correction quantity is required.');
  }
  const qty = Number(quantity);
  if (!Number.isFinite(qty)) throw new Error('Correction quantity is invalid.');
  if (qty < 0) throw new Error('Correction quantity cannot be negative.');

  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata, dim_length, dim_width, dim_height, dim_unit')
    .eq('id', aid)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Material not found');
  if (expectedQuantity === '' || expectedQuantity == null) {
    throw new Error('expected_quantity is required for stock corrections.');
  }
  const pkg = packagingFromAssembly(row);
  const uom = parseStoreroomMaterialMeta(row).default_uom;
  assertAuthoritativeBaseQuantity(qty, uom, { allowZero: true, label: 'Correction quantity' });

  const op = String(stockOpId || '').trim();
  const result = await applyStoreroomInventoryPlan({
    operationId: op,
    action: 'correct',
    fingerprint: op ? `correct:${aid}:${locId}:${qty}` : '',
    reason,
    keys: [{ assemblyId: aid, locationId: locId }],
    compute: (qtyMap) => {
      const current = Number(qtyMap.get(stockKey(aid, locId)) || 0);
      const delta = qty - current;
      if (!delta) return { moves: [] };
      const unitDims = {
        length: row.dim_length,
        width: row.dim_width,
        height: row.dim_height,
        dim_unit: row.metadata?.storeroom?.dim_unit || row.dim_unit || 'mm',
      };
      const isDirect = String(quantity_entry || '') === 'direct';
      const hasPack = !isDirect && (qty_by_level || variable_containers || boxes != null);
      return {
        moves: [{
          assemblyId: aid,
          locationId: locId,
          delta,
          expected: expectedQuantity,
          occupancy: packagingIsEnabled(pkg) && hasPack
            ? buildPhysicalOccupancyRecord({
              boxes,
              packets,
              loose,
              qty_by_level,
              variable_containers,
            }, qty, { pkg, unitDims, stock_op_id: op })
            : undefined,
        }],
      };
    },
  });
  if (result?.duplicate) {
    const invRow = result.inventory?.[0];
    return {
      assembly_id: aid,
      location_id: locId,
      quantity: Number(invRow?.quantity) || qty,
      duplicate: true,
    };
  }
  const invRow = result?.inventory?.[0];
  const nextQty = Number(invRow?.quantity) ?? qty;
  await maybeNotifyStoreroomLowStock(sb, aid);
  return {
    assembly_id: aid,
    location_id: locId,
    quantity: nextQty,
    previous: Number(invRow?.previous) || 0,
  };
}

/** Remove a material’s on-hand row at one storeroom (does not delete the material assembly). */
export async function removeStoreroomMaterialStockAtLocation(sb, {
  assembly_id: assemblyId,
  location_id: locationId,
}) {
  const aid = String(assemblyId || '').trim();
  const locId = String(locationId || '').trim();
  if (!aid) throw new Error('assembly_id required');
  if (!locId) throw new Error('location_id required');

  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata')
    .eq('id', aid)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Material not found');
  if (row.metadata?.storeroom?.is_storeroom_material !== true) {
    throw new Error('Not a storeroom material');
  }

  const { error: delErr } = await sb
    .from(INVENTORY)
    .delete()
    .eq('assembly_id', aid)
    .eq('location_id', locId);
  if (delErr) throw new Error(delErr.message || 'Failed to remove storeroom stock');
  await maybeNotifyStoreroomLowStock(sb, aid);
  return { assembly_id: aid, location_id: locId, removed: true };
}

/** @deprecated Use createStoreroomMaterial — adds qty to an existing assembly at a storeroom. */
export async function receiveStoreroomMaterial(sb, body) {
  const aid = String(body.assembly_id || '').trim();
  const locId = String(body.location_id || '').trim();
  const { data: asm } = await sb.from(ASSEMBLIES).select('id, metadata, dim_length, dim_width, dim_height, dim_unit').eq('id', aid).maybeSingle();
  const pkg = body.packaging != null ? body.packaging : asm?.metadata?.storeroom?.packaging;
  const delta = packagingIsEnabled(pkg)
    && String(body.quantity_entry || body.entry_mode || '') !== 'direct'
    && (body.boxes != null || body.packets != null || body.loose != null
      || body.qty_by_level != null || body.variable_containers != null)
    ? unitsFromPackagingEntry(pkg, {
      boxes: body.boxes,
      packets: body.packets,
      loose: body.loose ?? 0,
      qty_by_level: body.qty_by_level,
      variable_containers: body.variable_containers,
    }, { uom: parseStoreroomMaterialMeta(asm).default_uom })
    : Number(body.quantity);
  if (!aid) throw new Error('assembly_id required');
  if (!locId) throw new Error('location_id required');
  const uom = parseStoreroomMaterialMeta(asm).default_uom;
  const deltaQty = assertAuthoritativeBaseQuantity(delta, uom, { allowZero: false, label: 'Receive quantity' });
  const receivedDelta = deltaQty;

  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id')
    .eq('id', aid)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Product not found');

  if (body.default_uom) {
    await saveStoreroomMaterialDefaultUom(sb, aid, body.default_uom);
  }

  const op = String(body.stock_op_id || body.receive_operation_id || '').trim();
  const result = await applyStoreroomInventoryPlan({
    operationId: op,
    action: 'receive',
    fingerprint: op ? `receive:${aid}:${locId}:${receivedDelta}` : '',
    keys: [{ assemblyId: aid, locationId: locId }],
    compute: (qtyMap, related) => {
      const prev = Number(qtyMap.get(stockKey(aid, locId)) || 0);
      const unitDims = {
        length: asm?.dim_length,
        width: asm?.dim_width,
        height: asm?.dim_height,
        dim_unit: asm?.metadata?.storeroom?.dim_unit || asm?.dim_unit || 'mm',
      };
      const addEntry = {
        boxes: body.boxes,
        packets: body.packets,
        loose: body.loose,
        qty_by_level: body.qty_by_level,
        variable_containers: body.variable_containers,
        stock_op_id: op,
      };
      const isDirect = String(body.quantity_entry || body.entry_mode || '') === 'direct';
      const hasPack = !isDirect && (
        body.boxes != null || body.packets != null || body.loose != null
        || body.qty_by_level || body.variable_containers
      );
      const prevMeta = related?.inventoryMeta?.get(stockKey(aid, locId)) || {};
      let occupancy;
      if (hasPack) {
        const combined = combinePhysicalOccupancy(prevMeta.physical_occupancy, addEntry, {
          pkg,
          unitDims,
          nextQty: prev + receivedDelta,
          liveQty: prev,
          inventoryRevision: prevMeta.inventory_revision,
        });
        if (combined) occupancy = combined;
        else if (prev <= 0) {
          occupancy = buildPhysicalOccupancyRecord(addEntry, prev + receivedDelta, {
            pkg,
            unitDims,
            stock_op_id: op,
          });
        } else occupancy = undefined;
      }
      return {
        extra: {
          received: receivedDelta,
          previous: prev,
          packaging_receipt: {
            boxes: body.boxes ?? null,
            packets: body.packets ?? null,
            loose: body.loose ?? null,
            qty_by_level: body.qty_by_level || null,
            variable_containers: body.variable_containers || null,
            packaging: pkg || null,
          },
        },
        moves: [{
          assemblyId: aid,
          locationId: locId,
          delta: receivedDelta,
          expected: body.expected_quantity,
          occupancy,
        }],
      };
    },
  });
  if (result?.duplicate) {
    const invRow = result.inventory?.[0];
    return {
      assembly_id: aid,
      location_id: locId,
      quantity: Number(invRow?.quantity) || 0,
      received: 0,
      duplicate: true,
    };
  }
  const invRow = result?.inventory?.[0];
  await maybeNotifyStoreroomLowStock(sb, aid);
  return {
    assembly_id: aid,
    location_id: locId,
    quantity: Number(invRow?.quantity) || 0,
    received: receivedDelta,
  };
}

export async function applyCatalogStoreroomQtyMutation(sb, {
  body = {},
  pkg,
  assemblyId,
  locationId,
  canReceive = true,
  canCorrect = true,
} = {}) {
  const normalizedBody = normalizeStoreroomQuantityBody({
    ...body,
    quantity: body.delta ?? body.quantity,
  }, pkg);
  if (body.correct === true && !stockEntryHasExplicitQuantity({
    packaging: pkg,
    quantityEntry: normalizedBody.quantity_entry || normalizedBody.entry_mode,
    quantity: normalizedBody.quantity,
    boxes: normalizedBody.boxes,
    packets: normalizedBody.packets,
    loose: normalizedBody.loose,
    qty_by_level: normalizedBody.qty_by_level,
    variable_containers: normalizedBody.variable_containers,
  })) {
    throw new Error('Correction quantity is required.');
  }
  const { data: asmRow } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata')
    .eq('id', assemblyId)
    .maybeSingle();
  const uom = body.default_uom || body.uom || parseStoreroomMaterialMeta(asmRow).default_uom;
  const qtyFields = resolveCatalogStoreroomQtyFields({ ...normalizedBody, default_uom: uom }, pkg);
  const delta = qtyFields.quantity;
  const stockOpId = String(body.stock_op_id || body.receive_operation_id || '').trim();
  const expected = body.expected_quantity;
  if (body.correct === true) {
    assertStoreroomReceiveOrCorrectAccess({
      correct: true,
      quantity: delta,
      canReceive,
      canCorrect,
      reason: body.reason,
    });
    return setStoreroomMaterialStockQty(sb, {
      assembly_id: assemblyId,
      location_id: locationId,
      packaging: pkg,
      ...qtyFields,
      quantity: delta,
      expected_quantity: expected,
      stock_op_id: stockOpId,
      reason: String(body.reason || '').trim(),
    });
  }
  assertStoreroomReceiveOrCorrectAccess({
    correct: false,
    delta,
    canReceive,
    canCorrect,
  });
  return receiveStoreroomMaterial(sb, {
    assembly_id: assemblyId,
    location_id: locationId,
    packaging: pkg,
    ...qtyFields,
    quantity: delta,
    expected_quantity: expected,
    stock_op_id: stockOpId,
  });
}
