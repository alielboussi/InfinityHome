import { formatAssemblyDimensions } from './warehouseAssemblySpecs.js';
import { isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from './warehouseScanResolver.js';

function readProductGroupIdLocal(row) {
  if (!row) return '';
  const direct = String(row.product_group_id || '').trim();
  if (direct) return direct;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(meta.product_group_id || '').trim();
}

/** Stable key for L×W×H so the same SKU may exist once per size. */
export function warehouseAssemblyDimensionKey(assembly) {
  const n = (v) => {
    if (v == null || v === '') return '';
    const num = Number(v);
    return Number.isFinite(num) ? String(num) : '';
  };
  return `${n(assembly?.dim_length)}|${n(assembly?.dim_width)}|${n(assembly?.dim_height)}`;
}

export function formatWarehouseDimensionQtyLine(assembly, qty) {
  const dim = formatAssemblyDimensions(assembly) || '—';
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  return `${dim} - Qty - ${n}`;
}

export function warehouseSkuDimensionClash(row, {
  skuKey,
  dimKey,
  excludeAssemblyId,
} = {}) {
  if (!row || !skuKey) return false;
  if (normalizeWarehouseSkuKey(row.family_sku) !== skuKey) return false;
  if (String(row.id || '') === String(excludeAssemblyId || '')) return false;
  return warehouseAssemblyDimensionKey(row) === dimKey;
}

export function skuDimensionPeerAssemblies(assemblies, sku, { excludeSet = true } = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return [];
  return (assemblies || []).filter((row) => {
    if (!row?.id) return false;
    if (excludeSet && isWarehouseSetAssembly(row)) return false;
    return normalizeWarehouseSkuKey(row.family_sku) === key;
  });
}

/**
 * One list row per SKU (sets stay one row each).
 * @returns {{ key: string, assembly: object, variants: object[] }[]}
 */
export function collapseWarehouseAssembliesBySku(assemblies, { keepSeparate } = {}) {
  const list = assemblies || [];
  const seen = new Set();
  const out = [];
  list.forEach((assembly) => {
    if (!assembly?.id) return;
    if (typeof keepSeparate === 'function' && keepSeparate(assembly)) {
      out.push({
        key: `id:${assembly.id}`,
        assembly,
        variants: [assembly],
      });
      return;
    }
    if (isWarehouseSetAssembly(assembly)) {
      out.push({
        key: `set:${assembly.id}`,
        assembly,
        variants: [assembly],
      });
      return;
    }
    const groupId = readProductGroupIdLocal(assembly);
    if (groupId) {
      const gKey = `group:${groupId}`;
      if (seen.has(gKey)) return;
      seen.add(gKey);
      const variants = list.filter((row) => readProductGroupIdLocal(row) === groupId && !isWarehouseSetAssembly(row));
      out.push({
        key: gKey,
        assembly,
        variants: variants.length ? variants : [assembly],
      });
      return;
    }
    const skuKey = normalizeWarehouseSkuKey(assembly.family_sku);
    if (!skuKey) {
      out.push({
        key: `id:${assembly.id}`,
        assembly,
        variants: [assembly],
      });
      return;
    }
    if (seen.has(skuKey)) return;
    seen.add(skuKey);
    const variants = list.filter(
      (row) => !isWarehouseSetAssembly(row)
        && normalizeWarehouseSkuKey(row.family_sku) === skuKey,
    );
    out.push({
      key: `sku:${skuKey}`,
      assembly,
      variants: variants.length ? variants : [assembly],
    });
  });
  return out;
}

export function dimensionQtyLinesForVariants(variants, qtyFor) {
  return (variants || []).map((assembly) => {
    const qty = typeof qtyFor === 'function' ? qtyFor(assembly) : 0;
    return {
      assemblyId: String(assembly.id || ''),
      assembly,
      qty: Math.max(0, Math.floor(Number(qty) || 0)),
      text: formatWarehouseDimensionQtyLine(assembly, qty),
    };
  });
}

export function sumVariantQty(variants, qtyFor) {
  return (variants || []).reduce((sum, assembly) => {
    const qty = typeof qtyFor === 'function' ? qtyFor(assembly) : 0;
    return sum + Math.max(0, Math.floor(Number(qty) || 0));
  }, 0);
}

export function groupStockRowsByProductSku(stockRows, assemblyById) {
  const map = new Map();
  (stockRows || []).forEach((row) => {
    const aid = String(row.assembly_id || row.id || '').trim();
    if (!aid) return;
    const asm = assemblyById?.get?.(aid);
    const sku = normalizeWarehouseProductSku(asm?.family_sku || row.family_sku || '');
    const key = sku ? normalizeWarehouseSkuKey(sku) : `id:${aid}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        familySku: sku || '',
        familyBase: String(asm?.name || row.name || sku || aid).trim(),
        assemblyIds: [],
        rows: [],
        totalQty: 0,
      });
    }
    const group = map.get(key);
    group.rows.push({ ...row, assembly_id: aid });
    group.assemblyIds.push(aid);
    group.totalQty += Math.max(0, Number(row.quantity) || 0);
  });
  return [...map.values()]
    .map((g) => ({
      ...g,
      assemblyIds: [...new Set(g.assemblyIds)],
      rows: g.rows.sort((a, b) => {
        const ka = warehouseAssemblyDimensionKey(assemblyById?.get?.(a.assembly_id));
        const kb = warehouseAssemblyDimensionKey(assemblyById?.get?.(b.assembly_id));
        return ka.localeCompare(kb);
      }),
    }))
    .sort((a, b) => String(a.familyBase || '').localeCompare(String(b.familyBase || '')));
}

/** Label dialog: one option per size when the same SKU has multiple dimensions. */
export function warehouseLabelPrintDimensionOptions(variants, qtyFor) {
  const list = (variants || []).filter((row) => row && (row.id || row.assembly_id));
  if (list.length < 2) return [];
  return list.map((assembly) => {
    const raw = typeof qtyFor === 'function' ? qtyFor(assembly) : 0;
    const stockQty = Math.max(0, Math.floor(Number(raw) || 0));
    return {
      id: String(assembly.id || assembly.assembly_id),
      dimLength: assembly.dim_length,
      dimWidth: assembly.dim_width,
      dimHeight: assembly.dim_height,
      dimensionsDisplay: formatAssemblyDimensions(assembly) || '—',
      stockQty,
      sku: assembly.family_sku || assembly.sku || '',
      name: assembly.variant_name || assembly.name || '',
    };
  });
}

export function withLabelPrintDimensionOptions(item, variants, qtyFor) {
  if (!item) return item;
  const dimensionOptions = warehouseLabelPrintDimensionOptions(variants, qtyFor);
  if (!dimensionOptions.length) return item;
  const first = dimensionOptions[0];
  return {
    ...item,
    dimensionOptions,
    sku: first.sku || item.sku,
    name: first.name || item.name,
    dimLength: first.dimLength,
    dimWidth: first.dimWidth,
    dimHeight: first.dimHeight,
    dimensionsDisplay: first.dimensionsDisplay,
    defaultCopies: Math.max(1, first.stockQty),
  };
}
