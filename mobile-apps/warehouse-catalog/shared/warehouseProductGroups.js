import { isWarehouseSetAssembly } from './repoSrc/utils/warehouseCatalogHierarchy.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from './warehouseScanResolver';

function dimKey(assembly) {
  const n = (v) => {
    if (v == null || v === '') return '';
    const num = Number(v);
    return Number.isFinite(num) ? String(num) : '';
  };
  return `${n(assembly?.dim_length)}|${n(assembly?.dim_width)}|${n(assembly?.dim_height)}`;
}

export function generateProductCreateOperationId() {
  return `pgop_${Date.now()}_${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
}

export function generateVariantClientKey() {
  return `vck_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function readProductGroupId(row) {
  if (!row) return '';
  const direct = String(row.product_group_id || '').trim();
  if (direct) return direct;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(meta.product_group_id || '').trim();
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

export function collapseWarehouseCatalogGroups(assemblies, { groupRecords } = {}) {
  const list = assemblies || [];
  const groupsById = new Map((groupRecords || []).map((g) => [String(g.id), g]));
  const seen = new Map();
  const order = [];
  list.forEach((assembly) => {
    const id = String(assembly?.assembly_id || assembly?.id || '').trim();
    if (!id) return;
    const row = { ...assembly, id };
    const key = catalogGroupKey(row);
    if (!key) return;
    if (!seen.has(key)) {
      const gid = readProductGroupId(row);
      const rec = gid ? groupsById.get(gid) : null;
      seen.set(key, {
        key,
        groupId: gid || '',
        isProductGroup: Boolean(gid),
        groupRecord: rec || null,
        assembly: row,
        variants: [],
      });
      order.push(key);
    }
    seen.get(key).variants.push(row);
  });
  return order.map((key) => {
    const g = seen.get(key);
    const rec = g.groupRecord;
    const parentName = g.isProductGroup
      ? (readParentProductName(g.variants[0], rec) || rec?.name || g.variants[0]?.name || '')
      : String(g.variants[0]?.name || g.variants[0]?.raw_name || '');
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

export { normalizeWarehouseProductSku };
