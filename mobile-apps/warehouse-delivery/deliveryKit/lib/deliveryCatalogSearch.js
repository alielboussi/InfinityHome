import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehouseProductSku,
} from '../shared/warehouseScanResolver';

function compactText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

function deliverySearchAssemblyRows(assemblies) {
  if (!Array.isArray(assemblies)) return [];
  return assemblies.filter((a) => a && typeof a === 'object');
}

/** Send Delivery product search — name or finished-product family SKU (including temp Floor 1 SKUs). */
export function filterAssembliesForDeliverySearch(assemblies, rawQuery, { limit = 25 } = {}) {
  const q = String(rawQuery || '').trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const qCompact = compactText(q);
  const scanKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(q));

  return deliverySearchAssemblyRows(assemblies)
    .filter((a) => {
      const name = String(a.name || '');
      const nameLower = name.toLowerCase();
      if (nameLower.includes(qLower)) return true;
      if (compactText(name).includes(qCompact)) return true;

      const meta = a?.metadata && typeof a.metadata === 'object' ? a.metadata : {};
      const sku = String(a.family_sku || meta.family_sku || meta.floor1_temp_family_sku || '').trim();
      if (sku) {
        const skuCompact = compactText(sku);
        if (skuCompact.includes(qCompact) || sku.toLowerCase().includes(qLower)) return true;
        const storedKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(sku));
        for (const key of scanKeys) {
          if (key && storedKeys.has(key)) return true;
        }
      }
      const quoteNum = String(meta.quote_number || '').trim();
      if (quoteNum && (quoteNum.toLowerCase().includes(qLower) || compactText(quoteNum).includes(qCompact))) {
        return true;
      }
      const cust = String(meta.customer_name || a.name || '').trim();
      if (cust && compactText(cust).includes(qCompact)) return true;
      return false;
    })
    .slice(0, limit);
}
