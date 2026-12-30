import { CARPENTRY_WAREHOUSE_NAMES } from '../constants/carpentryWarehouses.js';
import { apiUrl } from './apiUrl.js';
import {
  buildStoreroomLowStockMessage,
  isStoreroomLowStockAlerted,
  parseStoreroomMinQtyFromAssembly,
  storeroomLowStockShouldAlert,
  storeroomLowStockShouldClear,
} from './storeroomMinQty.js';

const ASSEMBLIES = 'warehouse_assemblies';
const INVENTORY = 'warehouse_assembly_inventory';

async function postStoreroomLowStockWhatsApp(message) {
  if (String(process.env.REACT_APP_FIREBASE_EMULATOR || '').trim() === '1') {
    return { ok: false, skipped: true, reason: 'emulator' };
  }
  const path = '/api/notify?action=whatsapp-storeroom-low-stock';
  let url = apiUrl(path);
  if (typeof window === 'undefined' && url.startsWith('/')) {
    const raw = String(
      process.env.INFINITY_PUBLIC_URL
      || process.env.REACT_APP_API_BASE
      || process.env.VERCEL_URL
      || 'https://www.infinity-home.online',
    ).trim().replace(/\/+$/, '');
    const host = raw.startsWith('http') ? raw : `https://${raw}`;
    url = `${host}${path}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'whatsapp-storeroom-low-stock', message }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: res.status, ...payload };
  }
  return { ok: true, ...payload };
}

async function loadStoreroomLocationIds(sb) {
  const { data, error } = await sb.from('locations').select('id, name');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const names = new Set(CARPENTRY_WAREHOUSE_NAMES);
  return (data || [])
    .filter((row) => names.has(String(row.name || '').trim()))
    .map((row) => String(row.id));
}

async function sumStoreroomOnHand(sb, assemblyId, locationIds) {
  const ids = (locationIds || []).filter(Boolean);
  if (!ids.length) return 0;
  const { data, error } = await sb
    .from(INVENTORY)
    .select('quantity')
    .eq('assembly_id', String(assemblyId))
    .in('location_id', ids);
  if (error) throw new Error(error.message || 'Failed to read storeroom stock');
  return (data || []).reduce((sum, row) => sum + Math.max(0, Number(row.quantity) || 0), 0);
}

async function patchStoreroomAlertFlag(sb, assembly, alerted) {
  const prev = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  const block = prev.storeroom && typeof prev.storeroom === 'object' ? prev.storeroom : {};
  const storeroom = { ...block, is_storeroom_material: true };
  if (alerted) {
    storeroom.low_stock_alerted = true;
    storeroom.low_stock_alerted_at = new Date().toISOString();
  } else {
    delete storeroom.low_stock_alerted;
    delete storeroom.low_stock_alerted_at;
  }
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata: {
      ...prev,
      storeroom: {
        ...(prev.storeroom && typeof prev.storeroom === 'object' ? prev.storeroom : {}),
        ...storeroom,
      },
    },
    updated_at: new Date().toISOString(),
  }).eq('id', String(assembly.id));
  if (error) throw new Error(error.message || 'Failed to update low-stock flag');
}

/**
 * After any storeroom qty change: WhatsApp a personal number (not a group) when
 * on-hand first reaches min_qty. Recipient: WHATSAPP_STOREROOM_LOW_STOCK_TO (unset = skip).
 */
export async function maybeNotifyStoreroomLowStock(sb, assemblyId) {
  const aid = String(assemblyId || '').trim();
  if (!aid || !sb) return { ok: true, skipped: true, reason: 'no_assembly' };
  try {
    const { data: assembly, error } = await sb
      .from(ASSEMBLIES)
      .select('id, name, family_sku, metadata')
      .eq('id', aid)
      .maybeSingle();
    if (error) throw new Error(error.message || 'Failed to read material');
    if (!assembly?.id) return { ok: true, skipped: true, reason: 'not_found' };
    if (assembly.metadata?.storeroom?.is_storeroom_material !== true) {
      return { ok: true, skipped: true, reason: 'not_storeroom' };
    }

    const minQty = parseStoreroomMinQtyFromAssembly(assembly);
    const locIds = await loadStoreroomLocationIds(sb);
    const onHand = await sumStoreroomOnHand(sb, aid, locIds);
    const alreadyAlerted = isStoreroomLowStockAlerted(assembly);
    const ctx = { minQty, onHand, alreadyAlerted };

    if (storeroomLowStockShouldClear(ctx)) {
      await patchStoreroomAlertFlag(sb, assembly, false);
      return { ok: true, cleared: true, onHand, minQty };
    }

    if (!storeroomLowStockShouldAlert(ctx)) {
      return { ok: true, skipped: true, reason: alreadyAlerted ? 'already_alerted' : 'not_at_min', onHand, minQty };
    }

    const message = buildStoreroomLowStockMessage({
      name: assembly.name,
      sku: assembly.family_sku,
      onHand,
      minQty,
      uom: assembly.metadata?.storeroom?.default_uom,
    });
    const sent = await postStoreroomLowStockWhatsApp(message);
    if (sent?.ok && !sent?.skipped) {
      await patchStoreroomAlertFlag(sb, assembly, true);
    }
    return { ok: true, onHand, minQty, whatsapp: sent };
  } catch (err) {
    console.warn('[storeroom-low-stock]', err?.message || err);
    return { ok: false, error: String(err?.message || err) };
  }
}
