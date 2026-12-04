import { warehouseMobileRequest } from './warehouseMobileApi';

function labelDimPayload({ dimLength, dimWidth, dimHeight } = {}) {
  const out = {};
  const l = dimLength ?? '';
  const w = dimWidth ?? '';
  const h = dimHeight ?? '';
  if (l !== '' && l != null) out.dim_length = l;
  if (w !== '' && w != null) out.dim_width = w;
  if (h !== '' && h != null) out.dim_height = h;
  return out;
}

export async function fetchWarehouseCatalogLabelPreview({
  name, sku, printedAt, color, boxUnitsPerCarton, boxLine, boxRowKind, dimLength, dimWidth, dimHeight, photoFloor, catalogNumber,
}) {
  return warehouseMobileRequest('production-label-preview', {
    name,
    sku,
    printed_at: printedAt,
    ...(color ? { color } : {}),
    ...(boxUnitsPerCarton > 0 ? { box_units_per_carton: boxUnitsPerCarton } : {}),
    ...(String(boxLine || '').trim() ? { box_line: String(boxLine).trim() } : {}),
    ...(String(boxRowKind || '').trim() ? { box_row_kind: String(boxRowKind).trim() } : {}),
    ...labelDimPayload({ dimLength, dimWidth, dimHeight }),
    ...(photoFloor ? { photo_floor: photoFloor } : {}),
    ...(String(catalogNumber || '').trim() ? { catalog_number: String(catalogNumber).trim() } : {}),
  });
}

export async function printWarehouseCatalogLabel({
  name, sku, copies = 1, color, boxUnitsPerCarton, boxLine, boxRowKind, dimLength, dimWidth, dimHeight, photoFloor, catalogNumber,
}) {
  const payload = await warehouseMobileRequest('production-label-print', {
    name,
    sku,
    qty: copies,
    client_source: photoFloor === 'floor2' ? 'warehouse_floor2_mobile' : 'warehouse_catalog_mobile',
    ...(color ? { color } : {}),
    ...(boxUnitsPerCarton > 0 ? { box_units_per_carton: boxUnitsPerCarton } : {}),
    ...(String(boxLine || '').trim() ? { box_line: String(boxLine).trim() } : {}),
    ...(String(boxRowKind || '').trim() ? { box_row_kind: String(boxRowKind).trim() } : {}),
    ...labelDimPayload({ dimLength, dimWidth, dimHeight }),
    ...(photoFloor ? { photo_floor: photoFloor } : {}),
    ...(String(catalogNumber || '').trim() ? { catalog_number: String(catalogNumber).trim() } : {}),
  });
  return {
    labelPrintWarning: payload?.label_print_warning || null,
    labelPreviewPngBase64: payload?.label_preview_png_base64 || '',
    labelCopies: Number(payload?.label_copies) || copies,
    label: payload?.label || null,
  };
}
