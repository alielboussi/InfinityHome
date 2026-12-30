import { isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from './warehouseScanResolver.js';
import { newUuid } from './uuid.js';

function dimKey(assembly) {
  const n = (v) => {
    if (v == null || v === '') return '';
    const num = Number(v);
    return Number.isFinite(num) ? String(num) : '';
  };
  return `${n(assembly?.dim_length)}|${n(assembly?.dim_width)}|${n(assembly?.dim_height)}`;
}

export const WAREHOUSE_PRODUCT_GROUPS_TABLE = 'warehouse_product_groups';
export const WAREHOUSE_SKU_RESERVATIONS_TABLE = 'warehouse_sku_reservations';
export const WAREHOUSE_PRODUCT_CREATE_CHILDREN_TABLE = 'warehouse_product_create_children';

export function generateProductCreateOperationId() {
  return `pgop_${newUuid()}`;
}

export function generateVariantClientKey() {
  return `vck_${newUuid()}`;
}

export function childCreateRecordId(operationId, clientKey) {
  return `${String(operationId || '').trim()}:${String(clientKey || '').trim()}`;
}

export function canonicalVariantAssemblyId(operationId, clientKey) {
  const op = String(operationId || '').trim();
  const ck = String(clientKey || '').trim();
  if (!op || !ck) return '';
  return `asm_${op}_${ck}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180);
}

export function isAlreadyExistsError(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  return msg.includes('ALREADY_EXISTS') || code === 'already-exists' || /already exists/i.test(msg);
}

export function isOpeningPlaceholderRow(row) {
  if (!row) return false;
  if (row.opening_placeholder !== true) return false;
  return Math.max(0, Number(row.quantity) || 0) === 0
    && !String(row.opening_create_operation_id || '').trim();
}

export function decideOpeningInventoryWrite(existing, {
  assemblyId,
  locationId,
  quantity,
  operationId,
  occupancy,
} = {}) {
  const op = String(operationId || '').trim();
  const qty = Math.max(0, Number(quantity) || 0);
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  const base = {
    assembly_id: aid,
    location_id: loc,
    quantity: qty,
    updated_at: new Date().toISOString(),
    opening_create_operation_id: op,
    opening_placeholder: false,
    inventory_revision: occupancy ? 1 : (Number(existing?.inventory_revision) || 0),
    ...(occupancy ? { physical_occupancy: { ...occupancy, inventory_revision: 1, base_qty: qty } } : {}),
  };
  if (!op) {
    return { action: 'write', row: { assembly_id: aid, location_id: loc, quantity: qty } };
  }
  if (!existing?.assembly_id && !existing?.id) {
    return { action: 'write', row: base };
  }
  const existingOp = String(existing.opening_create_operation_id || '').trim();
  if (existingOp && existingOp === op) return { action: 'skip' };
  if (existingOp && existingOp !== op) return { action: 'skip' };
  if (isOpeningPlaceholderRow(existing)) {
    return { action: 'write', row: base };
  }
  const current = Number(existing.quantity);
  const currentQty = Number.isFinite(current) ? current : 0;
  return {
    action: 'conflict',
    currentQty,
    message: `Opening stock was not applied because inventory already exists (qty ${currentQty}). Stock was not overwritten.`,
  };
}

export function openingInventoryAlreadyApplied(inventoryRows, operationId) {
  const op = String(operationId || '').trim();
  if (!op) return false;
  return (inventoryRows || []).some(
    (row) => String(row?.opening_create_operation_id || '').trim() === op,
  );
}

export function isVariantCreationComplete(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return meta.creation_complete === true;
}

export function findProductGroupPeer(peers, {
  clientKey,
  operationId,
  defKey,
  groupId,
} = {}) {
  const gid = String(groupId || '').trim();
  const ck = String(clientKey || '').trim();
  const op = String(operationId || '').trim();
  const list = (peers || []).filter((row) => String(readProductGroupId(row) || '') === gid);
  const canonicalId = canonicalVariantAssemblyId(op, ck);
  if (canonicalId) {
    const byId = (peers || []).find((row) => String(row.id) === canonicalId);
    if (byId) {
      const byGid = String(readProductGroupId(byId) || '');
      if (!byGid || byGid === gid) return byId;
    }
  }
  if (ck && op) {
    const byOpClient = list.find((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      return String(meta.client_key || '') === ck
        && String(meta.create_operation_id || '') === op;
    });
    if (byOpClient) return byOpClient;
  }
  if (!defKey) return null;
  return list.find((row) => {
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const candidateKey = variantDefinitionKey({
      ...row,
      variant_name: meta.variant_name,
    });
    return candidateKey === defKey && isVariantCreationComplete(row);
  }) || null;
}

export function authorizedCreateChildMatches(row, {
  operationId,
  clientKey,
  groupId,
  canonicalId,
} = {}) {
  if (!row?.id) return false;
  if (canonicalId && String(row.id) !== String(canonicalId)) return false;
  const gid = String(readProductGroupId(row) || '');
  const wantGroup = String(groupId || '').trim();
  if (wantGroup && gid && gid !== wantGroup) return false;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const op = String(meta.create_operation_id || '').trim();
  const ck = String(meta.client_key || '').trim();
  const wantOp = String(operationId || '').trim();
  const wantCk = String(clientKey || '').trim();
  if (wantOp && op && op !== wantOp) return false;
  if (wantCk && ck && ck !== wantCk) return false;
  return true;
}

export function stripExternalTestHooks(payload) {
  const next = { ...(payload && typeof payload === 'object' ? payload : {}) };
  Object.keys(next).forEach((key) => {
    if (key.startsWith('__')) delete next[key];
  });
  return next;
}

export function warehouseProductGroupImageFolder(groupId) {
  return `warehouse-product-groups/${String(groupId || '').trim()}`;
}

export function warehouseVariantImageFolder(assemblyId) {
  return `warehouse-assemblies/${String(assemblyId || '').trim()}`;
}

/** Opening qty is only applied when creating a child assembly, never when editing. */
export function variantOpeningStockPayload(variant) {
  if (variant?.id) return {};
  return {
    farm_qty: variant?.farm_qty,
    floor1_qty: variant?.floor1_qty,
    floor1_product_qty: variant?.floor1_product_qty,
    floor2_wip_qty: variant?.floor2_wip_qty,
    floor2_product_qty: variant?.floor2_product_qty,
    quantity: variant?.quantity,
  };
}

/** In-memory model of createDocIfAbsent — first writer wins. */
export function reserveSkuIfAbsent(store, sku) {
  const id = String(sku || '');
  if (!id) return { error: { message: 'SKU required', code: 'invalid' } };
  if (store.has(id)) {
    return { error: { message: 'ALREADY_EXISTS', code: 'already-exists' } };
  }
  store.set(id, { sku: id, committed_assembly_id: null });
  return { data: { id, sku: id } };
}

export function releaseUncommittedSku(store, sku) {
  const row = store.get(String(sku || ''));
  if (!row || row.committed_assembly_id) return false;
  store.delete(String(sku));
  return true;
}

export function readProductGroupId(row) {
  if (!row) return '';
  const direct = String(row.product_group_id || '').trim();
  if (direct) return direct;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(meta.product_group_id || '').trim();
}

export function readCountryOfOrigin(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const raw = String(meta.country_of_origin || row?.country_of_origin || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : '';
}

export function readVariantName(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(row?.variant_name || meta.variant_name || '').trim();
}

export function readParentProductName(row, groupRecord) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(
    groupRecord?.name || meta.parent_name || row?.parent_name || '',
  ).trim();
}

export function readParentProductImage(row, groupRecord) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(
    groupRecord?.image_url || meta.parent_image_url || row?.parent_image_url || '',
  ).trim();
}

export function variantPhotoFallback(groupRecord, variants) {
  const parent = String(groupRecord?.image_url || '').trim();
  if (parent) return parent;
  const list = variants || [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i];
    const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const inherited = String(meta.parent_image_url || row?.parent_image_url || '').trim();
    if (inherited) return inherited;
  }
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i];
    const url = String(
      row?.image_url || row?.thumbnail_url || row?.cover_image_url || row?.photo_url || '',
    ).trim();
    if (url) return url;
  }
  return '';
}

export function productGroupUpdatePatch(existing, payload) {
  const prev = existing && typeof existing === 'object' ? { ...existing } : {};
  const next = { ...prev };
  const name = String(payload?.name || '').trim();
  if (name) next.name = name;
  const setIfPresent = (key, transform) => {
    if (!payload || !Object.prototype.hasOwnProperty.call(payload, key)) return;
    if (payload[key] === undefined) return;
    next[key] = transform ? transform(payload[key]) : payload[key];
  };
  setIfPresent('category_id', (v) => v || null);
  setIfPresent('image_url', (v) => (v == null || v === '' ? null : v));
  setIfPresent('description', (v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s || null;
  });
  setIfPresent('catalog_scope', (v) => String(v || '').trim() || null);
  setIfPresent('active', (v) => v !== false);
  next.updated_at = new Date().toISOString();
  return next;
}

export function shouldDeleteNewParentGroup({ createdThisCall, persistedChildIds, queriedChildIds }) {
  if (!createdThisCall) return false;
  const persisted = (persistedChildIds || []).filter(Boolean);
  const queried = (queriedChildIds || []).filter(Boolean);
  return persisted.length === 0 && queried.length === 0;
}

export function reservationsSafeToRelease(reservedSkus, persistedChildren) {
  const keep = new Set((persistedChildren || []).map((row) => String(row?.sku || '').trim()).filter(Boolean));
  return (reservedSkus || []).filter((sku) => !keep.has(String(sku)));
}

export function resolveLiveInlayGroup(inlay, filteredRows) {
  if (!inlay) return null;
  const key = String(inlay._group?.key || inlay.groupKey || '').trim();
  const rows = filteredRows || [];
  const liveRow = key
    ? rows.find((row) => String(row?.group?.key || row?.id || '') === key)
    : null;
  const liveGroup = liveRow?.group || inlay._group || null;
  if (!liveGroup) {
    return { ...inlay, _group: null };
  }
  const host = liveGroup.variants?.[0] || liveRow?.assembly || inlay;
  return {
    ...host,
    name: liveGroup.displayName || host?.name,
    _group: liveGroup,
  };
}

export function showViewVariantsControl(group) {
  if (!group?.isProductGroup) return false;
  const n = Number(group.visibleCount ?? group.variants?.length ?? group.items?.length ?? 0);
  return n >= 1;
}

export function catalogGroupKey(assembly) {
  if (!assembly?.id && !readProductGroupId(assembly)) return '';
  if (isWarehouseSetAssembly(assembly)) return `set:${assembly.id}`;
  const gid = readProductGroupId(assembly);
  if (gid) return `group:${gid}`;
  const skuKey = normalizeWarehouseSkuKey(assembly.family_sku);
  if (skuKey) return `sku:${skuKey}`;
  return `id:${assembly.id}`;
}

export function variantDefinitionKey(row) {
  const name = String(readVariantName(row) || row?.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const dim = dimKey(row);
  const color = String(row?.color || row?.color_id || '').trim().toLowerCase();
  return `${name}|${dim}|${color}`;
}

export function collapseWarehouseCatalogGroups(assemblies, { groupRecords } = {}) {
  const list = assemblies || [];
  const groupsById = new Map((groupRecords || []).map((g) => [String(g.id), g]));
  const seen = new Map();
  const order = [];
  list.forEach((assembly) => {
    if (!assembly?.id) return;
    const key = catalogGroupKey(assembly);
    if (!key) return;
    if (!seen.has(key)) {
      const gid = readProductGroupId(assembly);
      const rec = gid ? groupsById.get(gid) : null;
      seen.set(key, {
        key,
        groupId: gid || '',
        isProductGroup: Boolean(gid),
        groupRecord: rec || null,
        assembly,
        variants: [],
        displayName: '',
        imageUrl: '',
      });
      order.push(key);
    }
    seen.get(key).variants.push(assembly);
  });
  return order.map((key) => {
    const g = seen.get(key);
    const rec = g.groupRecord;
    const parentName = g.isProductGroup
      ? (readParentProductName(g.variants[0], rec) || rec?.name || g.variants[0]?.name || '')
      : String(g.variants[0]?.name || '');
    return {
      ...g,
      displayName: parentName,
      imageUrl: variantPhotoFallback(rec, g.variants),
      allVariants: g.variants,
    };
  });
}

export function qtyFromResolver(row, qtyFor) {
  if (typeof qtyFor === 'function') return Math.max(0, Number(qtyFor(row)) || 0);
  return Math.max(0, Number(row?.quantity ?? row?.qty ?? 0) || 0);
}

/**
 * Filter variants by Qty 0 mode, then hide parents with no visible variants.
 * qtyZero: show only zero-stock variants; parent displayQty is 0.
 */
export function filterCatalogGroupsByQty(groups, { qtyFor, qtyZero = false } = {}) {
  return (groups || []).map((group) => {
    const source = group.allVariants || group.variants || [];
    const visible = source.filter((row) => {
      const q = qtyFromResolver(row, qtyFor);
      return qtyZero ? q === 0 : q > 0;
    });
    const displayQty = qtyZero
      ? 0
      : visible.reduce((sum, row) => sum + qtyFromResolver(row, qtyFor), 0);
    const qtyByLocation = {};
    visible.forEach((row) => {
      const by = row?.qty_by_location || {};
      Object.keys(by).forEach((lid) => {
        const n = Number(by[lid]);
        qtyByLocation[lid] = (qtyByLocation[lid] || 0) + (Number.isFinite(n) ? n : 0);
      });
    });
    return {
      ...group,
      variants: visible,
      items: visible,
      displayQty,
      totalFarm: displayQty,
      qtyByLocation,
      visibleCount: visible.length,
    };
  }).filter((group) => group.visibleCount > 0);
}

export function catalogGroupMatchesSearch(group, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (String(group.displayName || '').toLowerCase().includes(q)) return true;
  const pool = group.allVariants || group.variants || [];
  return pool.some((row) => {
    const sku = String(row.family_sku || row.sku || '').toLowerCase();
    const name = String(readVariantName(row) || row.name || '').toLowerCase();
    return sku.includes(q) || name.includes(q);
  });
}

export function mergeProductGroupMetadata(existing, {
  productGroupId,
  variantName,
  parentName,
  parentImageUrl,
  createOperationId,
  clientKey,
  openingStockApplied,
  reservationCommitted,
  creationComplete,
} = {}) {
  const meta = existing && typeof existing === 'object' ? { ...existing } : {};
  if (productGroupId) meta.product_group_id = String(productGroupId);
  if (variantName != null) meta.variant_name = String(variantName || '').trim();
  if (parentName != null) meta.parent_name = String(parentName || '').trim();
  if (parentImageUrl != null) meta.parent_image_url = String(parentImageUrl || '').trim();
  if (createOperationId) meta.create_operation_id = String(createOperationId);
  if (clientKey) meta.client_key = String(clientKey);
  if (openingStockApplied === true) meta.opening_stock_applied = true;
  if (reservationCommitted === true) meta.reservation_committed = true;
  if (creationComplete === true) meta.creation_complete = true;
  return meta;
}

export function parentHasNoSku(groupRecord) {
  if (!groupRecord) return true;
  return !normalizeWarehouseProductSku(groupRecord.family_sku || groupRecord.sku || '');
}
