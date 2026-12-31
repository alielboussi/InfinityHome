// Compare against the values displayed at edit start, never a refreshed row.
export function storeroomEditPayload(assemblyId, locationId, draft) {
  const { original } = draft;
  const countryChanged = draft.country_of_origin !== original.country_of_origin;
  const qtyChanged = draft.qty !== original.qty && Number(draft.qty) !== Number(original.qty);
  const packagingChanged = JSON.stringify(draft.packaging || null) !== JSON.stringify(original.packaging || null);
  const dims = ['dim_length', 'dim_width', 'dim_height', 'dim_unit'];
  const dimensionsChanged = dims.some(key => draft[key] !== original[key]);
  const fieldsChanged = dimensionsChanged || ['name', 'sku', 'uom', 'minQty'].some(key => draft[key] !== original[key]);
  if (!countryChanged && !qtyChanged && !fieldsChanged && !packagingChanged) return null;
  const target = { assembly_id: assemblyId, location_id: locationId };
  if (draft.row && !countryChanged && !qtyChanged && !packagingChanged && !dimensionsChanged &&
      ['name', 'sku', 'uom'].every(key => draft[key] === original[key])) {
    return { ...target, minimum_only: true, apply_to_same_sku: false, min_qty: draft.minQty };
  }
  if (countryChanged && !qtyChanged && !fieldsChanged && !packagingChanged) {
    return { ...target, country_only: true, apply_to_same_sku: false, country_of_origin: draft.country_of_origin };
  }
  if (packagingChanged && !qtyChanged && !fieldsChanged && !countryChanged) {
    return { ...target, packaging_only: true, apply_to_same_sku: false, packaging: draft.packaging };
  }
  return {
    ...target,
    ...(draft.row?.product_group_id
      ? { product_group_id: draft.row.product_group_id,
        ...(draft.name !== original.name ? { variant_name: draft.name.trim() } : {}) }
      : { name: draft.name.trim() }),
    ...(dimensionsChanged ? Object.fromEntries(dims.map(key => [key, draft[key]])) : {}),
    family_sku: draft.sku.trim().toUpperCase(),
    default_uom: draft.uom,
    min_qty: draft.minQty,
    apply_to_same_sku: !draft.row,
    ...(qtyChanged ? { quantity: draft.qty, expected_quantity: original.qty } : {}),
    ...(countryChanged ? { country_of_origin: draft.country_of_origin } : {}),
    ...(packagingChanged ? { packaging: draft.packaging } : {}),
  };
}
