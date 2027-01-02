import { labelErrorText } from '../utils/storeroomPrintStatus';
import { canManageCatalog, getCurrentUser } from '../accessControl';
import {
  defaultMobileAccessGrant,
  isWarehouseProductionAppAllowed,
  sanitizeMobileAccessGrantForUser,
} from '../mobile/mobileAccessManifest';
import { firebaseGetAccessToken } from '../utils/firebaseAuthApi';
import { apiUrl, withApiHeaders } from '../utils/apiUrl';

function isUnknownWarehouseOpError(message) {
  const msg = String(message || '').toLowerCase();
  return msg.includes('unknown op') || msg.includes('unknown action');
}

async function productionOp(op, body = {}) {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Authentication required');
  const response = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers: withApiHeaders({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({ op, ...body }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(labelErrorText(payload, `Request failed (${response.status})`));
  }
  return payload;
}

async function fetchAuthProfileUser() {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Authentication required');
  const response = await fetch(apiUrl('/api/auth-profile'), {
    method: 'GET',
    headers: withApiHeaders({ Authorization: `Bearer ${token}` }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Profile request failed (${response.status})`);
  }
  return payload?.user || null;
}

/** Kiosk access from login grant (works before production-* ops are deployed). */
async function suggestProductionBaseNameLocally(preset) {
  const {
    buildProductionItemName,
    fetchUniqueRandomProductionBaseName,
    pickRandomProductionBaseName,
  } = await import('../utils/productionItemName');
  const p = String(preset || '').trim();
  const baseName = p
    ? await fetchUniqueRandomProductionBaseName((candidate) => isProductionPacketNameTaken(
      buildProductionItemName(candidate, p),
    ))
    : pickRandomProductionBaseName();
  return {
    baseName,
    productName: p ? buildProductionItemName(baseName, p) : baseName,
  };
}

export async function fetchProductionSuggestedBaseName({ preset } = {}) {
  const p = String(preset || '').trim();
  const { buildProductionItemName, matchProductionGirlNameFromPool } = await import('../utils/productionItemName');
  try {
    const payload = await productionOp('production-suggest-base-name', {
      preset: p || undefined,
    });
    const baseName = matchProductionGirlNameFromPool(payload.base_name || '');
    if (baseName) {
      return {
        baseName,
        productName: p ? buildProductionItemName(baseName, p) : baseName,
      };
    }
  } catch (err) {
    if (!isUnknownWarehouseOpError(err?.message)) throw err;
  }
  return suggestProductionBaseNameLocally(p);
}

export async function isProductionPacketNameTaken(name, options = {}) {
  const check = await checkProductionProductName(name, options);
  return Boolean(check?.taken);
}

/** Same clash check as carpentry / upholstery Create (warehouse products + packets). */
export async function checkProductionProductName(name, options = {}) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return { taken: false, name: '' };
  try {
    return await productionOp('packet-name-check', {
      name: trimmed,
      exclude_packet_id: options.excludePacketId,
      exclude_assembly_id: options.excludeAssemblyId,
      farm_catalog: options.farmCatalog === true,
      create_portal: options.farmCatalog ? 'warehouse-farm-1' : undefined,
    });
  } catch (err) {
    if (!isUnknownWarehouseOpError(err?.message)) throw err;
    const { isWarehousePacketNameTaken } = await import('./warehouseCatalog');
    const taken = await isWarehousePacketNameTaken(trimmed, options);
    return { taken, name: trimmed, existing_kind: taken ? 'packet' : undefined };
  }
}

/** Pick an unused production first name (same pool + clash rules as workshop create). */
export async function suggestUnusedProductionBaseName(options = {}) {
  const { fetchUniqueRandomProductionBaseName } = await import('../utils/productionItemName');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let baseName = '';
    if (attempt === 0) {
      try {
        const suggested = await fetchProductionSuggestedBaseName({ preset: options.preset });
        baseName = String(suggested?.baseName || '').trim();
      } catch (err) {
        if (!isUnknownWarehouseOpError(err?.message)) throw err;
      }
    }
    if (!baseName) {
      baseName = await fetchUniqueRandomProductionBaseName(async (candidate) => {
        const check = await checkProductionProductName(candidate, options);
        return Boolean(check?.taken);
      });
      return baseName;
    }
    const check = await checkProductionProductName(baseName, options);
    if (!check?.taken) return baseName;
  }
  throw new Error('Could not find an unused name. Enter one manually.');
}

export async function fetchProductionKioskAccess() {
  try {
    const payload = await productionOp('production-access-self');
    return {
      allowed: Boolean(payload.allowed),
      displayName: payload.display_name || null,
    };
  } catch (err) {
    if (!isUnknownWarehouseOpError(err?.message)) {
      throw err;
    }
  }

  const profileUser = await fetchAuthProfileUser();
  const email = profileUser?.email || getCurrentUser()?.email || '';
  const grant = sanitizeMobileAccessGrantForUser(
    profileUser?.mobile_access || defaultMobileAccessGrant(),
    email,
  );
  const sessionUser = getCurrentUser();
  return {
    allowed: canManageCatalog(sessionUser) || isWarehouseProductionAppAllowed(grant),
    displayName: profileUser?.mobile_display_name
      || profileUser?.display_name
      || sessionUser?.full_name
      || null,
  };
}

export async function createProductionPacket({
  name,
  warehouseLocationId,
  initialQuantity,
  sku,
}) {
  const body = {
    name,
    warehouse_location_id: warehouseLocationId,
    initial_quantity: initialQuantity,
    packet_number: 1,
    qty_per_unit: 1,
    sku: sku || undefined,
  };
  const payload = await productionOp('production-packet-create', body);
  return payload.assembly || payload.packet;
}

export async function increaseProductionPacketStock({
  packetId,
  assemblyId,
  warehouseLocationId,
  delta,
}) {
  const body = {
    warehouse_location_id: warehouseLocationId,
    delta,
  };
  if (assemblyId) {
    body.assembly_id = assemblyId;
  } else {
    body.packet_id = packetId;
  }
  try {
    return await productionOp('production-stock-increase', body);
  } catch (err) {
    if (!isUnknownWarehouseOpError(err?.message)) throw err;
    const catalog = await productionOp('catalog-list');
    const inventory = (catalog.inventory || []).find(
      (row) => String(row.packet_id) === String(packetId)
        && String(row.location_id) === String(warehouseLocationId),
    );
    const current = Math.max(0, Number(inventory?.quantity) || 0);
    const next = current + Math.max(1, Math.floor(Number(delta) || 0));
    await productionOp('packet-quantity-set', {
      packet_id: packetId,
      warehouse_location_id: warehouseLocationId,
      quantity: next,
    });
    return {
      packet_id: packetId,
      qty_before: current,
      qty_after: next,
      delta: next - current,
    };
  }
}

export async function fetchProductionCatalog() {
  const payload = await productionOp('catalog-list');
  return payload;
}

export async function fetchUpholsteryProductionJobs({ activeOnly = true } = {}) {
  try {
    const payload = await productionOp('upholstery-job-list', { active_only: activeOnly });
    return payload?.jobs || [];
  } catch (err) {
    if (isUnknownWarehouseOpError(err?.message)) return [];
    throw err;
  }
}

export async function fetchUpholsteryQuoteOrders({ limit = 150 } = {}) {
  try {
    const payload = await productionOp('production-quotes-list', {
      route: 'upholstery',
      limit,
    });
    return payload?.rows || payload?.quotes || [];
  } catch (err) {
    if (isUnknownWarehouseOpError(err?.message)) return [];
    return [];
  }
}

export async function fetchProductionEventsLog(options = {}) {
  const body = { limit: options.limit ?? 800 };
  if (options.startDate) body.start_date = options.startDate;
  if (options.endDate) body.end_date = options.endDate;
  try {
    return await productionOp('production-events-list', body);
  } catch (err) {
    if (isUnknownWarehouseOpError(err?.message)) {
      return { creates: [], stock_increases: [] };
    }
    throw err;
  }
}

export async function amendProductionCreateLog({ logId, name, qtyAdded }) {
  const body = { log_id: logId };
  if (name !== undefined) body.name = name;
  if (qtyAdded !== undefined) body.qty_added = qtyAdded;
  const payload = await productionOp('production-edit-create', body);
  return payload.log;
}

export async function amendProductionStockIncreaseLog({ logId, qtyAdded }) {
  const payload = await productionOp('production-edit-stock-increase', {
    log_id: logId,
    qty_added: qtyAdded,
  });
  return payload.log;
}

export async function generateProductionSku(options = {}) {
  const payload = await productionOp('generate-unique-sku', {
    exclude_packet_id: options.excludePacketId,
    exclude_assembly_id: options.excludeAssemblyId,
  });
  return payload.sku;
}

export async function resolveProductionScan(scan) {
  const payload = await productionOp('scan-resolve', { scan });
  return payload;
}

function productionLabelDimBody({ dimLength, dimWidth, dimHeight } = {}) {
  const body = {};
  if (dimLength != null && dimLength !== '') body.dim_length = dimLength;
  if (dimWidth != null && dimWidth !== '') body.dim_width = dimWidth;
  if (dimHeight != null && dimHeight !== '') body.dim_height = dimHeight;
  return body;
}

export async function fetchProductionLabelPreview({
  name, sku, printedAt, color = '', boxUnitsPerCarton = 0, dimLength, dimWidth, dimHeight, photoFloor,
  catalogNumber,
}) {
  const per = Math.max(0, Math.floor(Number(boxUnitsPerCarton) || 0));
  return productionOp('production-label-preview', {
    name,
    sku,
    printed_at: printedAt,
    color: String(color || '').trim() || undefined,
    box_units_per_carton: per > 1 ? per : undefined,
    ...productionLabelDimBody({ dimLength, dimWidth, dimHeight }),
    ...(photoFloor ? { photo_floor: photoFloor } : {}),
    ...(catalogNumber ? { catalog_number: catalogNumber } : {}),
  });
}

export async function fetchStoreroomLabelPreview(body) {
  return productionOp('storeroom-label-preview', body);
}

export async function printStoreroomLabels(body) {
  return productionOp('storeroom-label-print', body);
}

export async function fetchLabelSettingsLibrary() {
  return productionOp('label-settings-library');
}

export async function saveLabelRollProfile(body) {
  return productionOp('label-settings-save-roll', body);
}

export async function deleteLabelRollProfile(id) {
  return productionOp('label-settings-delete-roll', { id });
}

export async function importLabelTemplate(template) {
  return productionOp('label-settings-import-template', { template });
}

export async function duplicateLabelTemplate(templateId, name) {
  return productionOp('label-settings-duplicate-template', { template_id: templateId, name });
}

export async function getLabelTemplate(templateId) {
  return productionOp('label-settings-get-template', { template_id: templateId });
}

export async function activateLabelSettings(body) {
  return productionOp('label-settings-activate', body);
}

export async function previewLabelSettings(body) {
  return productionOp('label-settings-preview', body);
}

export async function printLabelSettingsTest(body) {
  return productionOp('label-settings-test-print', body);
}

export async function fetchLabelPrintDestinations() {
  return productionOp('label-settings-destinations');
}

export async function saveLabelPrintAssignments(body) {
  return productionOp('label-settings-assignments-save', body);
}

export async function saveLabelTemplateRevision(body) {
  return productionOp('label-settings-save-template', body);
}

export async function deleteLabelTemplate(id) {
  return productionOp('label-settings-delete-template', { template_id: id });
}

export async function restoreLabelTemplate(id) {
  return productionOp('label-settings-restore-template', { template_id: id });
}

export async function printPriceLabelsViaRoute(body) {
  return productionOp('price-label-print', body);
}

export async function printWarehouseProductionLabel({
  name, sku, copies = 1, color = '', boxUnitsPerCarton = 0, dimLength, dimWidth, dimHeight, photoFloor,
  catalogNumber,
}) {
  try {
    const per = Math.max(0, Math.floor(Number(boxUnitsPerCarton) || 0));
    const payload = await productionOp('production-label-print', {
      name,
      sku,
      qty: copies,
      color: String(color || '').trim() || undefined,
      box_units_per_carton: per > 1 ? per : undefined,
      client_source: photoFloor === 'floor2' ? 'warehouse_floor2_portal' : 'warehouse_catalog_portal',
      ...productionLabelDimBody({ dimLength, dimWidth, dimHeight }),
      ...(photoFloor ? { photo_floor: photoFloor } : {}),
      ...(catalogNumber ? { catalog_number: catalogNumber } : {}),
    });
    return {
      labelPrintWarning: payload?.label_print_warning || null,
      labelPreviewPngBase64: payload?.label_preview_png_base64 || '',
      labelCopies: Number(payload?.label_copies) || copies,
      label: payload?.label || null,
      labelJobId: payload?.label_job_id || null,
    };
  } catch (err) {
    if (isUnknownWarehouseOpError(err?.message)) {
      throw new Error(
        'Label print is not available on the live API yet. Deploy the latest Infinity Home backend (includes production-label-print), then try again.',
      );
    }
    throw err;
  }
}
