import { newUuid } from './uuid.js';
import { HASSAN_AWAD, canManageCatalog, isHassanAwadUser } from '../../src/accessControl.js';
import { deliveryEntryReturnedToSource } from '../../src/utils/warehouseDelivery.js';
import { listWarehouseReturnOrders } from './warehouseReturnOrders.js';

export const FOLLOWUP_CASES = 'delivery_followup_cases';
export const FOLLOWUP_ACTIVITIES = 'delivery_followup_activities';

export const FOLLOWUP_STATUSES = Object.freeze(['pending', 'in_progress', 'resolved']);

export function canAccessFollowUp(user) {
  if (!user) return false;
  if (isHassanAwadUser(user)) return true;
  return canManageCatalog(user);
}

function aliasFromUser(user) {
  return String(
    user?.user_metadata?.full_name
    || user?.full_name
    || user?.displayName
    || user?.name
    || (isHassanAwadUser(user) ? HASSAN_AWAD.displayName : '')
    || user?.email
    || '',
  ).trim();
}

function normalizeStatus(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (s === 'in-progress' || s === 'inprogress') return 'in_progress';
  if (FOLLOWUP_STATUSES.includes(s)) return s;
  return 'pending';
}

function caseIdForSource(source, sourceId) {
  return `fu_${source}_${String(sourceId || '').trim()}`.slice(0, 120);
}

async function loadActivities(sb, caseId) {
  const { data } = await sb
    .from(FOLLOWUP_ACTIVITIES)
    .select('*')
    .eq('case_id', caseId)
    .order('created_at', { ascending: false })
    .limit(200);
  return data || [];
}

async function appendActivity(sb, caseId, {
  action, status, note, user,
}) {
  const now = new Date().toISOString();
  const row = {
    id: newUuid(),
    case_id: caseId,
    action: String(action || 'note').trim(),
    status: normalizeStatus(status),
    note: String(note || '').trim() || null,
    user_id: user?.id || user?.uid || null,
    user_alias: aliasFromUser(user) || null,
    user_email: user?.email || null,
    created_at: now,
  };
  await sb.from(FOLLOWUP_ACTIVITIES).insert(row);
  return row;
}

async function upsertCase(sb, payload) {
  const id = payload.id;
  const now = new Date().toISOString();
  const { data: existing } = await sb.from(FOLLOWUP_CASES).select('*').eq('id', id).maybeSingle();
  if (existing?.id) {
    const next = {
      ...existing,
      ...payload,
      followup_status: existing.followup_status || 'pending',
      updated_at: now,
    };
    await sb.from(FOLLOWUP_CASES).update(next).eq('id', id);
    return next;
  }
  const row = {
    followup_status: 'pending',
    followup_notes: '',
    created_at: now,
    updated_at: now,
    ...payload,
    id,
  };
  await sb.from(FOLLOWUP_CASES).insert(row);
  return row;
}

export async function ensureFollowUpCasesForReturnedDeliveryLines(sb, session, lines, user) {
  const cards = [];
  for (const line of lines || []) {
    if (!deliveryEntryReturnedToSource(line)) continue;
    const sourceId = String(line.id);
    const id = caseIdForSource('delivery_line', sourceId);
    const meta = line.metadata && typeof line.metadata === 'object' ? line.metadata : {};
    const sessMeta = session?.metadata && typeof session.metadata === 'object' ? session.metadata : {};
    const row = await upsertCase(sb, {
      id,
      source: 'delivery_return',
      source_id: sourceId,
      session_id: session?.id || null,
      delivery_number: session?.delivery_number || null,
      driver_name: sessMeta.driver_name || session?.driver_name || null,
      driver_alias: sessMeta.driver_alias || null,
      driver_phone: sessMeta.driver_phone || sessMeta.customer_driver_phone || null,
      customer_name: sessMeta.customer_name || sessMeta.quote_customer_name || null,
      customer_phone: sessMeta.customer_phone || sessMeta.quote_customer_phone || null,
      delivery_location: sessMeta.delivery_location || sessMeta.destination_label
        || session?.to_location_name || 'Kitwe',
      product_name: line.name || meta.quote_order_name || meta.assembly_name || meta.quote_product_name || null,
      sku: meta.family_sku || meta.sku || line.sku || null,
      quantity: Number(line.edited_quantity ?? line.quantity ?? 0) || 0,
      uom: meta.uom || meta.uom_label || null,
      return_reason: meta.return_reason || 'Returned to factory from delivery receive',
      original_delivered_at: session?.submitted_at || session?.created_at || null,
      returned_at: meta.returned_to_source_at || meta.received_at || null,
      recorded_by: meta.returned_to_source_by_email || user?.email || null,
    });
    cards.push(row);
  }
  return cards;
}

export async function ensureFollowUpCasesForWarehouseReturns(sb, returnOrders) {
  const out = [];
  for (const order of returnOrders || []) {
    const sourceId = String(order.id);
    const id = caseIdForSource('warehouse_return', sourceId);
    const row = await upsertCase(sb, {
      id,
      source: 'warehouse_return',
      source_id: sourceId,
      session_id: order.delivery_session_id || null,
      delivery_number: order.return_number || order.delivery_number || null,
      driver_name: order.driver_name || null,
      driver_alias: null,
      driver_phone: order.driver_phone || null,
      customer_name: order.customer_name || null,
      customer_phone: order.customer_phone || null,
      delivery_location: 'Kitwe return',
      product_name: order.assembly_name || order.product_name || null,
      sku: order.assembly_sku || order.sku || null,
      quantity: Number(order.quantity) || 1,
      uom: order.unit_label || 'ea',
      return_reason: order.reason || order.reason_group || null,
      original_delivered_at: order.sale_date || null,
      returned_at: order.created_at || null,
      recorded_by: order.created_by_name || order.created_by_email || null,
    });
    out.push(row);
  }
  return out;
}

async function hydrateCases(sb, cases) {
  const out = [];
  for (const row of cases || []) {
    const activities = await loadActivities(sb, row.id);
    out.push({
      ...row,
      followup_status: normalizeStatus(row.followup_status),
      activities,
    });
  }
  return out;
}

function groupByDelivery(cases) {
  const map = new Map();
  for (const row of cases || []) {
    const key = String(row.delivery_number || row.session_id || row.id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  const groups = [];
  for (const [key, products] of map.entries()) {
    const first = products[0];
    const returnedAt = products
      .map((p) => Date.parse(p.returned_at || p.created_at || 0))
      .reduce((a, b) => Math.max(a, b), 0);
    groups.push({
      group_key: key,
      delivery_number: first.delivery_number,
      driver_name: first.driver_name,
      driver_alias: first.driver_alias,
      driver_phone: first.driver_phone,
      customer_name: first.customer_name,
      customer_phone: first.customer_phone,
      delivery_location: first.delivery_location,
      original_delivered_at: first.original_delivered_at,
      returned_at: first.returned_at,
      recorded_by: first.recorded_by,
      products,
      newest_ms: returnedAt,
    });
  }
  groups.sort((a, b) => b.newest_ms - a.newest_ms);
  return groups;
}

function matchGroup(group, filters) {
  const q = String(filters.q || '').trim().toLowerCase();
  const status = String(filters.status || '').trim().toLowerCase();
  const start = filters.start_date ? Date.parse(`${filters.start_date}T00:00:00+02:00`) : null;
  const end = filters.end_date ? Date.parse(`${filters.end_date}T23:59:59+02:00`) : null;
  const products = group.products.filter((p) => {
    if (status && status !== 'all' && normalizeStatus(p.followup_status) !== normalizeStatus(status)) {
      return false;
    }
    if (start != null && p.returned_at && Date.parse(p.returned_at) < start) return false;
    if (end != null && p.returned_at && Date.parse(p.returned_at) > end) return false;
    if (q) {
      const hay = [
        group.delivery_number, group.driver_name, group.driver_alias, group.customer_name,
        p.product_name, p.sku, p.return_reason,
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.delivery_number) {
      if (!String(group.delivery_number || '').toLowerCase().includes(String(filters.delivery_number).toLowerCase())) {
        return false;
      }
    }
    if (filters.driver) {
      const d = String(filters.driver).toLowerCase();
      if (!`${group.driver_name || ''} ${group.driver_alias || ''}`.toLowerCase().includes(d)) return false;
    }
    if (filters.customer) {
      if (!String(group.customer_name || '').toLowerCase().includes(String(filters.customer).toLowerCase())) {
        return false;
      }
    }
    if (filters.product_name) {
      if (!String(p.product_name || '').toLowerCase().includes(String(filters.product_name).toLowerCase())) {
        return false;
      }
    }
    if (filters.sku) {
      if (!String(p.sku || '').toLowerCase().includes(String(filters.sku).toLowerCase())) return false;
    }
    return true;
  });
  if (!products.length) return null;
  return { ...group, products };
}

export async function listDeliveryFollowUp(sb, filters = {}) {
  const { data: existing } = await sb
    .from(FOLLOWUP_CASES)
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(2000);

  let cases = existing || [];

  const { data: returnedLines } = await sb
    .from('warehouse_delivery_entries')
    .select('*')
    .eq('returned_to_source', true)
    .limit(2000);
  const lines = returnedLines || [];
  const sessionIds = [...new Set(lines.map((l) => String(l.session_id || '')).filter(Boolean))];
  const sessionsById = new Map();
  for (const sid of sessionIds) {
    const { data: session } = await sb.from('warehouse_delivery_sessions').select('*').eq('id', sid).maybeSingle();
    if (session) sessionsById.set(sid, session);
  }
  const bySession = new Map();
  for (const line of lines) {
    const sid = String(line.session_id || '');
    if (!bySession.has(sid)) bySession.set(sid, []);
    bySession.get(sid).push(line);
  }
  for (const [sid, sessLines] of bySession.entries()) {
    await ensureFollowUpCasesForReturnedDeliveryLines(sb, sessionsById.get(sid) || { id: sid }, sessLines, null);
  }

  try {
    const payload = await listWarehouseReturnOrders(sb, { hassanOnly: false, limit: 400 });
    const orders = payload?.return_orders || payload?.repairs || [];
    await ensureFollowUpCasesForWarehouseReturns(sb, orders);
  } catch (err) {
    console.warn('[follow-up] warehouse returns list failed:', err?.message || err);
  }

  const { data: refreshed } = await sb
    .from(FOLLOWUP_CASES)
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(2000);
  cases = refreshed || cases;

  const hydrated = await hydrateCases(sb, cases);
  let groups = groupByDelivery(hydrated)
    .map((g) => matchGroup(g, filters))
    .filter(Boolean);

  const allProducts = groups.flatMap((g) => g.products);
  const summary = {
    total_returned_deliveries: groups.length,
    total_returned_qty: allProducts.reduce((n, p) => n + (Number(p.quantity) || 0), 0),
    pending: allProducts.filter((p) => normalizeStatus(p.followup_status) === 'pending').length,
    in_progress: allProducts.filter((p) => normalizeStatus(p.followup_status) === 'in_progress').length,
    resolved: allProducts.filter((p) => normalizeStatus(p.followup_status) === 'resolved').length,
  };

  return { groups, summary };
}

export async function updateDeliveryFollowUp(sb, body, user) {
  const caseId = String(body.case_id || body.id || '').trim();
  if (!caseId) throw new Error('case_id is required');
  const { data: row } = await sb.from(FOLLOWUP_CASES).select('*').eq('id', caseId).maybeSingle();
  if (!row) throw new Error('Follow-up case not found.');
  const nextStatus = body.followup_status != null ? normalizeStatus(body.followup_status) : normalizeStatus(row.followup_status);
  const note = String(body.note || body.followup_notes || '').trim();
  const now = new Date().toISOString();
  const patch = {
    followup_status: nextStatus,
    updated_at: now,
  };
  if (note) patch.followup_notes = note;
  await sb.from(FOLLOWUP_CASES).update(patch).eq('id', caseId);
  const action = body.followup_status != null && nextStatus !== normalizeStatus(row.followup_status)
    ? 'status'
    : 'note';
  await appendActivity(sb, caseId, {
    action,
    status: nextStatus,
    note,
    user,
  });
  const { data: updated } = await sb.from(FOLLOWUP_CASES).select('*').eq('id', caseId).maybeSingle();
  const activities = await loadActivities(sb, caseId);
  return { case: { ...updated, activities } };
}
