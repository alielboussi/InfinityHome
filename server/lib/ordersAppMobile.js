import { getLoginAccessRecord } from './loginAccess.js';
import { newUuid } from './uuid.js';
import {
  evaluateOrdersAppAccess,
  isOrdersAppOwnerEmail,
  isProductionLoginAccessAdminEmail,
} from '../../src/mobile/mobileAccessManifest.js';
import {
  computeQuotationTotals,
  normalizeQuotationItemRow,
  resolveQuoteLineQuantity,
  sortQuotationRows,
} from '../../src/utils/quotationDisplay.js';
import { buildQuoteItemMetadataFromPayload } from '../../src/utils/quoteProductionItemFields.js';
import { generateQuotePdf } from '../../src/quotespdf.js';
import {
  getQuoteProductionRouting,
  sendOrResendQuoteToProduction,
  upsertQuoteProductionRoute,
} from './quoteProductionRouting.js';
import {
  WAREHOUSE_FROM_LOCATION_ID,
  WAREHOUSE_RECEIVER_LIST_STATUSES,
  WAREHOUSE_RETURN_DELIVERY_SOURCES,
  WAREHOUSE_TO_LOCATION_ID,
} from '../../src/utils/warehouseDelivery.js';
import { deliverySessionQuoteId, deliverySessionQuoteNumber } from '../../src/utils/quoteCustomerOrder.js';
import {
  applyQuoteOrderDisplayNamesToDeliveryEntries,
  loadQuoteOrderDisplayLookupForDeliveries,
} from './quoteOrderDisplayName.js';
import { getQuoteDisplayLines } from '../../src/utils/quoteOrderDisplayName.js';
import {
  acceptWarehouseDeliveryServer,
  returnWarehouseDeliveryCheckedLinesToSource,
} from './warehouseDeliveryAccept.js';
import {
  createWarehouseReturnOrder,
  listKitweReturnProductOptions,
  listWarehouseReturnOrders,
} from './warehouseReturnOrders.js';
import {
  assertWarehouseStorageCreator,
  getPosSaleDetailForStorage,
  listPosSalesForStorage,
  listWarehouseStorageSends,
  submitWarehouseStorageSend,
} from './warehouseStorageSends.js';

function trim(value) {
  return String(value ?? '').trim();
}

function asArray(value, keys) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  return [];
}

export async function assertOrdersAppUser(user, grant) {
  if (evaluateOrdersAppAccess(grant, user?.email)) return;
  const err = new Error('You do not have access to the Orders app.');
  err.status = 403;
  throw err;
}

export async function opOrdersAccessSelf(user, grant) {
  const record = await getLoginAccessRecord(user?.id);
  return {
    allowed: evaluateOrdersAppAccess(grant, user?.email),
    display_name: record?.mobile_display_name || record?.display_name || user?.full_name || user?.email || null,
    grant,
    owner: isOrdersAppOwnerEmail(user?.email) || isProductionLoginAccessAdminEmail(user?.email),
  };
}

export async function opOrdersCustomersList(sb) {
  const { data, error } = await sb
    .from('quote_customers')
    .select('id, name, currency, phone, address, city, country, tpin, created_at')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message || 'Failed to load customers.');
  return { customers: data || [] };
}

export async function opOrdersCustomerSave(sb, body) {
  const name = trim(body.name);
  if (!name) throw new Error('Customer name is required.');
  const row = {
    name,
    phone: trim(body.phone) || null,
    currency: trim(body.currency) || 'K',
    address: trim(body.address) || null,
    city: trim(body.city) || null,
    country: trim(body.country) || null,
    tpin: trim(body.tpin) || null,
  };
  const id = trim(body.id);
  if (id) {
    const { data, error } = await sb.from('quote_customers').update(row).eq('id', id).select('*').maybeSingle();
    if (error) throw new Error(error.message || 'Failed to update customer.');
    return { customer: data };
  }
  const { data, error } = await sb.from('quote_customers').insert([{ id: newUuid(), ...row }]).select('*').maybeSingle();
  if (error) throw new Error(error.message || 'Failed to save customer.');
  return { customer: data };
}

export async function opOrdersProductsList(sb) {
  const { data, error } = await sb
    .from('quotation_products')
    .select('id, name, price, currency, unit_id, description, active, created_at')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message || 'Failed to load products.');
  return { products: data || [] };
}

export async function opOrdersProductSave(sb, body) {
  const name = trim(body.name);
  if (!name) throw new Error('Product name is required.');
  const unitRaw = body.unit_id;
  const unit_id = unitRaw != null && unitRaw !== ''
    ? (Number.isFinite(Number(unitRaw)) ? Number(unitRaw) : unitRaw)
    : null;
  const row = {
    name,
    price: Number(body.price) || 0,
    currency: trim(body.currency) || 'K',
    unit_id,
    description: trim(body.description) || null,
    active: body.active === false ? false : true,
  };
  const id = trim(body.id);
  if (id) {
    const { data, error } = await sb.from('quotation_products').update(row).eq('id', id).select('*').maybeSingle();
    if (error) throw new Error(error.message || 'Failed to update product.');
    return { product: data };
  }
  const { data, error } = await sb.from('quotation_products').insert([{ id: newUuid(), ...row }]).select('*').maybeSingle();
  if (error) throw new Error(error.message || 'Failed to save product.');
  return { product: data };
}

async function attachCustomerNames(sb, quotes) {
  const rows = Array.isArray(quotes) ? quotes : [];
  const ids = [...new Set(rows.map((q) => q?.customer_id).filter(Boolean).map((v) => String(v)))];
  if (!ids.length) return rows;
  const nameById = {};
  const { data: qc } = await sb.from('quote_customers').select('id, name, phone').in('id', ids);
  (qc || []).forEach((c) => {
    nameById[String(c.id)] = { name: c.name, phone: c.phone };
  });
  return rows.map((q) => ({
    ...q,
    customer_name: nameById[String(q.customer_id)]?.name || null,
    customer_phone: nameById[String(q.customer_id)]?.phone || null,
  }));
}

function ordersUomBucket(unit) {
  const abbr = String(unit?.abbreviation || '').trim();
  const name = String(unit?.name || '').trim();
  const display = String(abbr || name || '').trim();
  if (!display || display === '-' || display === '—') return '';
  const compact = display.toLowerCase().replace(/\s+/g, '').replace(/²/g, '2');
  if (compact === 'm') return 'm';
  if (compact === 'pcs' || compact === 'pc') return 'pcs';
  if (compact === 'm2' || compact === 'sq' || compact === 'sqm') return 'sq';
  if (/^m\s*²$/i.test(abbr)) return 'sq';
  const nameCompact = name.toLowerCase().replace(/[^a-z]/g, '');
  if (nameCompact.includes('squaremeter') || nameCompact.includes('squaremetre') || nameCompact.includes('metersquared')) {
    return 'sq';
  }
  if (nameCompact === 'meter' || nameCompact === 'metre' || nameCompact === 'meters' || nameCompact === 'metres') {
    return 'm';
  }
  if (nameCompact.includes('piece')) return 'pcs';
  return '';
}

export async function opOrdersUnitsList(sb) {
  const { data, error } = await sb
    .from('quotation_units')
    .select('id, name, abbreviation')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message || 'Failed to load units.');
  const units = (data || []).filter((u) => ordersUomBucket(u) !== '');
  return { units };
}

export async function opOrdersQuotesList(sb) {
  const { data, error } = await sb
    .from('quotations')
    .select('id, quote_number, customer_id, created_at, updated_at, total, subtotal, status, currency, discount, vat_apply, vat_rate, sale_id, layby_id')
    .limit(400);
  if (error) throw new Error(error.message || 'Failed to load orders.');
  const rows = sortQuotationRows(data || []).slice(0, 200);
  const withNames = await attachCustomerNames(sb, rows);
  const ids = withNames.map((q) => q.id).filter(Boolean);
  let routingById = {};
  if (ids.length) {
    const { data: routings } = await sb
      .from('quote_production_routing')
      .select('quote_id, route, sent_to_production_at, accepted_at, completed_at, metadata')
      .in('quote_id', ids);
    (routings || []).forEach((r) => {
      routingById[String(r.quote_id)] = r;
    });
  }
  return {
    quotes: withNames.map((q) => ({
      ...q,
      routing: routingById[String(q.id)] || null,
    })),
  };
}

export async function opOrdersQuotePdf(sb, body) {
  const quoteId = trim(body.quote_id || body.id);
  if (!quoteId) throw new Error('quote_id is required.');
  const bundle = await opOrdersQuoteGet(sb, { quote_id: quoteId });
  const quote = bundle.quote;
  if (!quote) throw new Error('Order not found.');
  const units = bundle.units || [];
  const enrichedItems = (bundle.items || []).map((it) => ({
    ...it,
    unit_label: units.find((u) => String(u.id) === String(it.unit_id))?.name || '',
    unit_abbr: units.find((u) => String(u.id) === String(it.unit_id))?.abbreviation
      || units.find((u) => String(u.id) === String(it.unit_id))?.name
      || '-',
  }));
  let paid = 0;
  if (quote.sale_id) {
    const { data: pays } = await sb.from('sales_payments').select('amount').eq('sale_id', quote.sale_id);
    paid = (pays || []).reduce((s, row) => s + Number(row.amount || 0), 0);
  }
  const totalNum = Number(quote.total || 0);
  const arrayBuffer = await generateQuotePdf(
    {
      ...quote,
      paid_amount: paid,
      outstanding_amount: Math.max(0, totalNum - paid),
    },
    enrichedItems,
    {
      mode: 'arraybuffer',
      companyOverride: { name: 'Best Rest Furniture', company_name: 'Best Rest Furniture' },
    },
  );
  const pdfBase64 = Buffer.from(arrayBuffer).toString('base64');
  const customerPart = String(quote.customer_name || 'Customer')
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .replace(/\s+/g, '_') || 'Customer';
  const filename = `${customerPart}_Quote_${quote.quote_number || quoteId}.pdf`;
  return { pdf_base64: pdfBase64, filename };
}

export async function opOrdersQuoteGet(sb, body) {
  const quoteId = trim(body.quote_id || body.id);
  if (!quoteId) throw new Error('quote_id is required.');
  const [{ data: quote, error: qErr }, { data: items, error: iErr }] = await Promise.all([
    sb.from('quotations').select('*').eq('id', quoteId).maybeSingle(),
    sb.from('quotation_items').select('*').eq('quotation_id', quoteId).order('sort_order'),
  ]);
  if (qErr) throw new Error(qErr.message || 'Failed to load order.');
  if (iErr) throw new Error(iErr.message || 'Failed to load order lines.');
  if (!quote) throw new Error('Order not found.');
  const [named] = await attachCustomerNames(sb, [quote]);
  const routing = await getQuoteProductionRouting(sb, quoteId).catch(() => null);
  const { data: units } = await sb.from('quotation_units').select('id, name, abbreviation');
  return {
    quote: named,
    items: (items || []).map(normalizeQuotationItemRow),
    routing,
    units: units || [],
  };
}

function nextQuoteNumber(recent) {
  let maxNum = 0;
  (recent || []).forEach((r) => {
    const m = String(r.quote_number || '').match(/^QT#(\d+)$/i);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  });
  return `QT#${maxNum + 1}`;
}

export async function opOrdersQuoteSave(sb, body, user) {
  const customerId = trim(body.customer_id || body.customerId);
  if (!customerId) throw new Error('Select a customer.');
  const items = Array.isArray(body.items) ? body.items : [];
  const cleanItems = items
    .map((it, idx) => {
      const name = trim(it.name || it.name_override);
      if (!name) return null;
      const metadata = buildQuoteItemMetadataFromPayload(it);
      const unitRaw = it.unit_id;
      const unit_id = unitRaw != null && unitRaw !== ''
        ? (Number.isFinite(Number(unitRaw)) ? Number(unitRaw) : unitRaw)
        : null;
      const row = {
        quote_product_id: it.quote_product_id || it.product_id || null,
        name_override: name,
        description: trim(it.description) || null,
        quantity: resolveQuoteLineQuantity(it.quantity, it.unit_price),
        unit_price: Number(it.unit_price || it.price || 0),
        unit_id,
        sort_order: idx + 1,
      };
      if (metadata) row.metadata = metadata;
      return row;
    })
    .filter(Boolean);
  if (!cleanItems.length) throw new Error('Add at least one product.');

  const route = trim(body.route || body.production_route).toLowerCase();
  if (route && route !== 'carpentry' && route !== 'upholstery' && route !== 'aluminum') {
    throw new Error('Workshop route must be Carpentry, Upholstery, or Aluminum.');
  }
  if (!trim(body.id || body.quote_id) && !route) {
    throw new Error('Choose Carpentry, Upholstery, or Aluminum before saving this quote.');
  }

  const subtotal = cleanItems.reduce((s, it) => s + (Number(it.quantity || 0) * Number(it.unit_price || 0)), 0);
  const discount = Number(body.discount || 0);
  const vatApply = String(body.vat_choice || body.vatChoice || '') === 'vat16';
  const vatRate = vatApply ? 0.16 : 0;
  const totals = computeQuotationTotals({ subtotal, discount, vatApply, vatRate });
  const nowIso = new Date().toISOString();
  const currency = trim(body.currency) || 'K';

  let quoteId = trim(body.id || body.quote_id);
  if (!quoteId) {
    const { data: recent } = await sb
      .from('quotations')
      .select('quote_number, created_at')
      .ilike('quote_number', 'QT#%')
      .order('created_at', { ascending: false })
      .limit(200);
    const header = {
      id: newUuid(),
      customer_id: customerId,
      quote_number: nextQuoteNumber(recent),
      discount,
      vat_apply: vatApply,
      vat_inclusive: false,
      vat_rate: vatRate,
      currency,
      subtotal,
      total: totals.total,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const { data: created, error } = await sb.from('quotations').insert([header]).select('*').maybeSingle();
    if (error) throw new Error(error.message || 'Failed to create order.');
    quoteId = created.id;
    const lines = cleanItems.map((it) => ({ ...it, id: newUuid(), quotation_id: quoteId }));
    const { error: lineErr } = await sb.from('quotation_items').insert(lines);
    if (lineErr) throw new Error(lineErr.message || 'Failed to save order lines.');
    if (route) {
      await upsertQuoteProductionRoute(sb, quoteId, route, {});
    }
    return { quote: created, quote_id: quoteId };
  }

  const { error: updErr } = await sb.from('quotations').update({
    customer_id: customerId,
    discount,
    vat_apply: vatApply,
    vat_rate: vatRate,
    currency,
    subtotal,
    total: totals.total,
    updated_at: nowIso,
  }).eq('id', quoteId);
  if (updErr) throw new Error(updErr.message || 'Failed to update order.');
  await sb.from('quotation_items').delete().eq('quotation_id', quoteId);
  const lines = cleanItems.map((it) => ({ ...it, id: newUuid(), quotation_id: quoteId }));
  const { error: lineErr } = await sb.from('quotation_items').insert(lines);
  if (lineErr) throw new Error(lineErr.message || 'Failed to save order lines.');
  if (route) {
    await upsertQuoteProductionRoute(sb, quoteId, route, {});
  }
  return { quote_id: quoteId };
}

export async function opOrdersQuoteDelete(sb, body) {
  let quoteId = trim(body.quote_id || body.id);
  const quoteNumber = trim(body.quote_number || body.quoteNumber);
  if (!quoteId && quoteNumber) {
    const { data: row } = await sb.from('quotations').select('id').eq('quote_number', quoteNumber).maybeSingle();
    if (!row?.id) throw new Error(`Quote ${quoteNumber} not found.`);
    quoteId = row.id;
  }
  if (!quoteId) throw new Error('quote_id is required.');
  const { getQuoteProductionRouting } = await import('./quoteProductionRouting.js');
  const routing = await getQuoteProductionRouting(sb, quoteId);
  if (routing?.sent_to_production_at && !routing?.completed_at) {
    throw new Error('This order was sent to production and cannot be deleted until workshop completes it.');
  }
  await sb.from('quotation_items').delete().eq('quotation_id', quoteId);
  await sb.from('quote_production_routing').delete().eq('quote_id', quoteId);
  const { error } = await sb.from('quotations').delete().eq('id', quoteId);
  if (error) throw new Error(error.message || 'Failed to delete quote.');
  return { ok: true };
}

export async function opOrdersQuoteSetRoute(sb, body) {
  const quoteId = trim(body.quote_id);
  if (!quoteId) throw new Error('quote_id is required.');
  await upsertQuoteProductionRoute(sb, quoteId, body.route, { metadata: body.metadata || {} });
  return { ok: true };
}

export async function opOrdersQuoteSendProduction(sb, body, user) {
  const quoteId = trim(body.quote_id);
  if (!quoteId) throw new Error('quote_id is required.');
  const result = await sendOrResendQuoteToProduction(sb, quoteId, user?.id);
  try {
    const { deliverQuoteFactoryOrderWhatsAppText } = await import('./quoteFactoryOrderWhatsApp.js');
    await deliverQuoteFactoryOrderWhatsAppText(sb, quoteId);
  } catch (waErr) {
    throw new Error(`WhatsApp group: ${waErr?.message || waErr}`);
  }
  return result;
}

const SESSION_SELECT = 'id, delivery_number, from_location, to_location, created_at, transfer_datetime, submitted_at, status, total_qty, created_by_id, created_by_email, created_by_name, accepted_at, applied_at, completed_at, last_edited_at, pdf_url, metadata';

function sortDeliverySessions(rows) {
  return [...rows].sort((a, b) => {
    const na = String(a.delivery_number || '');
    const nb = String(b.delivery_number || '');
    return nb.localeCompare(na, undefined, { numeric: true });
  });
}

async function loadDeliveryEntriesBySession(sb, sessionIds) {
  const ids = (sessionIds || []).filter(Boolean);
  if (!ids.length) return {};
  const { data, error } = await sb
    .from('warehouse_delivery_entries')
    .select('*')
    .in('session_id', ids);
  if (error) throw new Error(error.message || 'Failed to load delivery lines.');
  const bySession = {};
  (data || []).forEach((row) => {
    const key = String(row.session_id);
    if (!bySession[key]) bySession[key] = [];
    bySession[key].push(row);
  });
  return bySession;
}

export async function opOrdersDeliveriesList(sb) {
  const [{ data: factoryRows, error: sessErr }, { data: returnRows, error: returnErr }] = await Promise.all([
    sb
      .from('warehouse_delivery_sessions')
      .select(SESSION_SELECT)
      .eq('from_location', WAREHOUSE_FROM_LOCATION_ID)
      .eq('to_location', WAREHOUSE_TO_LOCATION_ID)
      .in('status', WAREHOUSE_RECEIVER_LIST_STATUSES)
      .order('delivery_number', { ascending: false }),
    sb
      .from('warehouse_delivery_sessions')
      .select(SESSION_SELECT)
      .in('metadata->>source', WAREHOUSE_RETURN_DELIVERY_SOURCES)
      .in('status', WAREHOUSE_RECEIVER_LIST_STATUSES)
      .order('delivery_number', { ascending: false }),
  ]);
  if (sessErr) throw new Error(sessErr.message || 'Failed to load deliveries.');
  if (returnErr) throw new Error(returnErr.message || 'Failed to load return deliveries.');
  const byId = new Map();
  [...(factoryRows || []), ...(returnRows || [])].forEach((row) => {
    if (row?.id) byId.set(String(row.id), row);
  });
  const sessions = sortDeliverySessions([...byId.values()]).slice(0, 200);
  const entriesBySession = await loadDeliveryEntriesBySession(sb, sessions.map((s) => s.id));
  const quoteIds = [];
  const quoteNumbers = [];
  sessions.forEach((session) => {
    const entries = entriesBySession[String(session.id)] || [];
    const qid = deliverySessionQuoteId(session, entries);
    const qn = deliverySessionQuoteNumber(session, entries);
    if (qid) quoteIds.push(qid);
    if (qn) quoteNumbers.push(qn);
  });
  const lookup = await loadQuoteOrderDisplayLookupForDeliveries(sb, { quoteIds, quoteNumbers });
  const lookupMap = new Map(Object.entries(lookup || {}));
  const namedEntries = {};
  Object.entries(entriesBySession).forEach(([sid, entries]) => {
    const session = sessions.find((s) => String(s.id) === String(sid));
    const qid = deliverySessionQuoteId(session, entries);
    const qn = deliverySessionQuoteNumber(session, entries);
    namedEntries[sid] = applyQuoteOrderDisplayNamesToDeliveryEntries(
      entries,
      getQuoteDisplayLines(lookupMap, qid, qn),
    );
  });
  return { sessions, entriesBySession: namedEntries };
}

export async function opOrdersDeliveryGet(sb, body) {
  const sessionId = trim(body.session_id || body.id);
  if (!sessionId) throw new Error('session_id is required.');
  const { data: session, error } = await sb
    .from('warehouse_delivery_sessions')
    .select(SESSION_SELECT)
    .eq('id', sessionId)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load delivery.');
  if (!session) throw new Error('Delivery not found.');
  const entriesBySession = await loadDeliveryEntriesBySession(sb, [sessionId]);
  const entries = entriesBySession[sessionId] || [];
  const qid = deliverySessionQuoteId(session, entries);
  const qn = deliverySessionQuoteNumber(session, entries);
  const lookup = await loadQuoteOrderDisplayLookupForDeliveries(sb, {
    quoteIds: qid ? [qid] : [],
    quoteNumbers: qn ? [qn] : [],
  });
  const lookupMap = new Map(Object.entries(lookup || {}));
  return {
    session,
    entries: applyQuoteOrderDisplayNamesToDeliveryEntries(
      entries,
      getQuoteDisplayLines(lookupMap, qid, qn),
    ),
  };
}

export async function opOrdersDeliveryReceiverCheck(sb, body, user) {
  void user;
  const entryId = trim(body.entry_id);
  const checked = body.checked !== false;
  if (!entryId) throw new Error('entry_id is required.');
  const { data: entry } = await sb.from('warehouse_delivery_entries').select('*').eq('id', entryId).maybeSingle();
  if (!entry) throw new Error('Delivery line not found.');
  const now = new Date().toISOString();
  const metadata = {
    ...(entry.metadata || {}),
    receiver_checked_at: checked ? now : null,
  };
  if (checked) {
    metadata.sent_to_customer = false;
    metadata.sent_to_customer_at = null;
    metadata.sent_to_customer_by_email = null;
  }
  const { error } = await sb.from('warehouse_delivery_entries').update({ metadata }).eq('id', entryId);
  if (error) throw new Error(error.message || 'Failed to update line');
  return { entry_id: entryId, receiver_checked: checked, metadata };
}

export async function opOrdersDeliverySendToCustomer(sb, body) {
  void sb;
  void body;
  throw new Error('Send to customer is disabled. Receive lines into Kitwe using the checklist only.');
}

export async function opOrdersDeliveryAccept(sb, body, user) {
  const sessionId = trim(body.session_id);
  if (!sessionId) throw new Error('session_id is required.');
  return acceptWarehouseDeliveryServer(sb, sessionId, {
    acceptedBy: user?.id || null,
    acceptedByEmail: user?.email || null,
  });
}

export async function opOrdersDeliveryReturn(sb, body, user) {
  const sessionId = trim(body.session_id);
  if (!sessionId) throw new Error('session_id is required.');
  return returnWarehouseDeliveryCheckedLinesToSource(sb, sessionId, {
    acceptedBy: user?.id || null,
    acceptedByEmail: user?.email || null,
  });
}

export async function opOrdersRepairsList(sb) {
  const payload = await listWarehouseReturnOrders(sb, { hassanOnly: true, limit: 200 });
  return { repairs: asArray(payload, ['return_orders', 'repairs']) };
}

export async function opOrdersTrackingList(sb, body = {}) {
  const { listProductionJobsForTracking } = await import('./productionJobsTracking.js');
  const payload = await listProductionJobsForTracking(sb, {
    department: body.department,
    track_kind: body.track_kind,
    limit: body.limit || 300,
  });
  return {
    jobs: asArray(payload, ['jobs']),
    departments: payload?.departments || ['upholstery', 'carpentry', 'painting'],
  };
}

export async function opOrdersStorageList(sb) {
  const payload = await listWarehouseStorageSends(sb, {});
  return { sends: asArray(payload, ['storage_sends', 'sends']) };
}

export async function opOrdersReturnProductsList(sb) {
  return listKitweReturnProductOptions(sb);
}

export async function opOrdersReturnCreate(sb, body, user) {
  return createWarehouseReturnOrder(sb, body, user);
}

export async function opOrdersStoragePosList(sb, user) {
  return listPosSalesForStorage(sb, user);
}

export async function opOrdersStoragePosDetail(sb, body, user) {
  return getPosSaleDetailForStorage(sb, user, body);
}

export async function opOrdersStorageSubmit(sb, body, user) {
  return submitWarehouseStorageSend(sb, body, user);
}

/** Preview or print a single Sales Storage Zebra label (80×68 mm) — for Storage screen testing. */
export async function opOrdersStorageLabelTest(sb, body, user) {
  await assertWarehouseStorageCreator(user);
  const {
    buildWarehouseStorageSaleLabelPngBase64,
    buildStorageSaleLabelFields,
    STORAGE_SALE_LABEL_SAMPLE,
  } = await import('./warehouseStorageSaleLabelImage.js');
  const { buildWarehouseStorageSaleLabelZpl } = await import('./zebraWarehouseStorageSaleLabelZpl.js');
  const { printWarehouseStorageSaleLabel } = await import('./warehouseStorageSaleLabelPrint.js');
  const { getFirestore } = await import('./firestoreDb.js');

  const printToZebra = body.print === true;
  let sample = { ...STORAGE_SALE_LABEL_SAMPLE };

  const saleId = trim(body.sale_id);
  const saleItemId = trim(body.sale_item_id);
  if (saleId) {
    const detail = await getPosSaleDetailForStorage(sb, user, { sale_id: saleId });
    const line = saleItemId
      ? (detail.items || []).find((i) => String(i.id) === saleItemId)
      : (detail.items || [])[0];
    if (detail?.sale) {
      sample = {
        ...sample,
        customerName: detail.sale.customer_name || sample.customerName,
        customerPhone: detail.sale.customer_phone || sample.customerPhone,
        receiptNumber: detail.sale.receipt_number || sample.receiptNumber,
        saleDate: detail.sale.sale_date || detail.sale.created_at || sample.saleDate,
      };
    }
    if (line) {
      sample = {
        ...sample,
        name: line.display_name || sample.name,
        sku: String(line.sku || line.product_sku || line.display_name || sample.sku).trim(),
      };
    }
  }

  const fields = buildStorageSaleLabelFields(sample);
  const label_preview_png_base64 = await buildWarehouseStorageSaleLabelPngBase64(sample);
  const zpl = buildWarehouseStorageSaleLabelZpl({ ...sample, copies: 1 });

  let print_result = null;
  let print_error = null;
  if (printToZebra) {
    try {
      print_result = await printWarehouseStorageSaleLabel(getFirestore(), {
        ...sample,
        qty: 1,
        printedBy: user?.email || 'orders-storage-test',
      });
    } catch (err) {
      print_error = err?.message || String(err);
    }
  }

  return {
    label: fields,
    label_preview_png_base64,
    label_size_mm: { width: 80, height: 68, gap: 3 },
    zpl_byte_length: zpl.length,
    print_result,
    print_error,
  };
}

export async function opOrdersQuoteLineImageUpload(sb, body, user) {
  void sb;
  void user;
  const quoteId = trim(body.quote_id || body.quoteId);
  const itemId = trim(body.item_id || body.itemId) || 'draft';
  const raw = String(body.image_base64 || body.imageBase64 || '').trim();
  if (!quoteId) throw new Error('quote_id is required');
  if (!raw) throw new Error('image_base64 is required');
  const dataUrl = raw.match(/^data:(image\/[\w+.-]+);base64,(.+)$/i);
  const buffer = dataUrl
    ? Buffer.from(dataUrl[2], 'base64')
    : Buffer.from(raw.replace(/\s+/g, ''), 'base64');
  const contentType = dataUrl ? dataUrl[1] : 'image/jpeg';
  const ext = contentType.includes('png') ? 'png' : (contentType.includes('webp') ? 'webp' : 'jpg');
  const { uploadQuoteLineImageBuffer } = await import('./quoteLineImageStorage.js');
  const line_image_url = await uploadQuoteLineImageBuffer({
    quoteId,
    itemId,
    buffer,
    contentType,
    ext,
  });
  return { line_image_url };
}

/** Kitwe stock from Hassan Awad quote orders — received factory deliveries awaiting customer release. */
export async function opOrdersKitweHassanInbound(sb) {
  const { data: entries, error } = await sb
    .from('warehouse_delivery_entries')
    .select('id, quantity, name, metadata, session_id')
    .limit(800);
  if (error) throw new Error(error.message || 'Failed to load Kitwe inbound lines.');
  const aggregated = new Map();
  for (const row of entries || []) {
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const quoteId = String(meta.quote_id || '').trim();
    if (!quoteId) continue;
    if (meta.sent_to_customer === true) continue;
    if (!meta.receiver_checked_at && !meta.received_at) continue;
    const product = String(meta.assembly_name || row.name || 'Product').trim();
    const quoteNumber = String(meta.quote_number || meta.quote_id || quoteId).trim();
    const key = `${quoteId}::${product}`;
    const qty = Math.max(0, Number(row.quantity) || 0);
    if (!aggregated.has(key)) {
      aggregated.set(key, {
        quote_id: quoteId,
        quote_number: quoteNumber,
        product_name: product,
        quantity: qty,
        assembly_id: String(meta.assembly_id || '').trim(),
        family_sku: String(meta.family_sku || '').trim(),
      });
    } else {
      aggregated.get(key).quantity += qty;
    }
  }
  const lines = [...aggregated.values()].sort((a, b) => (
    String(a.quote_number).localeCompare(String(b.quote_number))
      || String(a.product_name).localeCompare(String(b.product_name))
  ));
  const quoteIds = [...new Set(lines.map((line) => String(line.quote_id || '').trim()).filter(Boolean))];
  let quoteItems = [];
  if (quoteIds.length) {
    const { data: itemRows, error: itemErr } = await sb
      .from('quotation_items')
      .select('*')
      .in('quotation_id', quoteIds);
    if (!itemErr) quoteItems = itemRows || [];
  }
  const { pickQuoteItemProductionFields } = await import('../../src/utils/quoteProductionItemFields.js');
  const itemName = (it) => String(
    it?.name_override || it?.name || it?.metadata?.assembly_name || '',
  ).trim().toLowerCase();
  const withOrderDims = lines.map((line) => {
    const qid = String(line.quote_id || '');
    const pname = String(line.product_name || '').trim().toLowerCase();
    const candidates = quoteItems.filter((it) => String(it.quotation_id) === qid);
    const hit = candidates.find((it) => itemName(it) === pname)
      || candidates.find((it) => {
        const n = itemName(it);
        return n && pname && (n.includes(pname) || pname.includes(n));
      })
      || (candidates.length === 1 ? candidates[0] : null);
    const fields = hit
      ? pickQuoteItemProductionFields(hit)
      : pickQuoteItemProductionFields({ metadata: {} });
    return {
      ...line,
      dim_length: fields.dim_l_cm || null,
      dim_width: fields.dim_w_cm || null,
      dim_height: fields.dim_h_cm || null,
      dim_l_cm: fields.dim_l_cm || null,
      dim_w_cm: fields.dim_w_cm || null,
      dim_h_cm: fields.dim_h_cm || null,
      dimensions_lwh: fields.dimensions_lwh || '',
    };
  });
  return { lines: withOrderDims };
}

/** Floor 2 WIP stock for Hassan Orders app (showroom picker + read-only Floor 2 page). */
export async function opOrdersShowroomFloor2List(sb) {
  const { resolveWarehouseFloor2Location } = await import('../../src/constants/warehouseFloorLocations.js');
  const { readWarehouseFloor2WipImageUrl } = await import('../../src/utils/warehouseFloor2WipImage.js');
  const { parseUpholsteryMeta } = await import('../../src/utils/upholsteryCatalogView.js');
  const { buildCarpentryFinishingCandidates } = await import('../../src/utils/carpentryFinishingView.js');

  const [{ data: assemblies, error: aErr }, { data: locRows, error: locErr }, { data: catRows }] = await Promise.all([
    sb.from('warehouse_assemblies').select('id, name, family_sku, item_kind, metadata, category_id, image_url'),
    sb.from('locations').select('id, name'),
    sb.from('categories').select('id, name'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  if (!floor2Loc?.id) {
    return { products: [], floor2Missing: true };
  }
  const floor2Id = String(floor2Loc.id);
  const { data: invRows, error: invErr } = await sb
    .from('warehouse_assembly_inventory')
    .select('assembly_id, quantity')
    .eq('location_id', floor2Id);
  if (invErr) throw new Error(invErr.message || 'Failed to load Floor 2 stock');
  const allRows = assemblies || [];
  const floor2Inv = (invRows || []).map((row) => ({ ...row, location_id: floor2Id }));
  const candidates = buildCarpentryFinishingCandidates(allRows, floor2Inv, floor2Id);
  const asmById = new Map(allRows.map((row) => [String(row.id), row]));
  const categoryNameById = new Map((catRows || []).map((c) => [String(c.id), String(c.name || '').trim()]));
  const products = candidates.map((row) => {
    const aid = String(row.assembly_id || row.id);
    const asm = asmById.get(aid);
    const wipImage = readWarehouseFloor2WipImageUrl(asm || row);
    const floor2SetName = String(asm?.metadata?.floor2_set_name || '').trim();
    const workshop_route = parseUpholsteryMeta(asm || {}).selected ? 'upholstery' : 'carpentry';
    const categoryId = asm?.category_id || row.category_id || null;
    return {
      assembly_id: aid,
      name: String(row.name || aid).trim(),
      family_sku: String(row.family_sku || asm?.family_sku || '').trim(),
      category_id: categoryId,
      category_name: categoryId ? (categoryNameById.get(String(categoryId)) || '') : '',
      quantity: Math.max(0, Number(row.floor2_qty) || 0),
      image_url: wipImage || String(asm?.image_url || '').trim(),
      floor2_image_url: wipImage,
      floor2_set_name: floor2SetName || undefined,
      workshop_route,
    };
  });
  return { products, floor2_location_id: floor2Id };
}

/** Farm warehouse stock for Hassan Orders app (read-only, same catalog as web Farm). */
export async function opOrdersFarmList(sb) {
  const { catalogFarmList } = await import('./farmWarehouseDelivery.js');
  return catalogFarmList(sb);
}

export async function opOrdersShowroomCreate(sb, body, user) {
  const { createShowroomQuoteAndSend } = await import('./showroomQuoteOrder.js');
  return createShowroomQuoteAndSend(sb, body, user);
}
