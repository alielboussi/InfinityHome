const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function compareCatalogNames(a, b) {
  return order.compare(String(a ?? '').trim(), String(b ?? '').trim());
}

export function compareVariants(a, b) {
  const name = (v) => v.variant_name || v.metadata?.variant_name || v.name;
  return compareCatalogNames(name(a), name(b))
    || compareCatalogNames(a.dim_length, b.dim_length)
    || compareCatalogNames(a.dim_width, b.dim_width)
    || compareCatalogNames(a.dim_height, b.dim_height)
    || compareCatalogNames(a.family_sku || a.sku, b.family_sku || b.sku);
}

// Resolve family display names once per row, never inside the sort comparator.
export function orderedStockGroups(groups, byId, displayName) {
  return groups.map((group) => {
    const row = group.rows[0];
    const item = byId.get(String(row?.assembly_id)) || row || {};
    const parentId = String(item.product_group_id || item.metadata?.product_group_id || '').trim();
    const parent = parentId && (item.metadata?.parent_name || item.parent_name);
    return { group, item, parentId, name: parent || displayName(item, group) };
  }).sort((a, b) => compareCatalogNames(a.name, b.name)
    || compareCatalogNames(a.parentId, b.parentId)
    || compareVariants(a.item, b.item))
    .map(({ group }) => group);
}
