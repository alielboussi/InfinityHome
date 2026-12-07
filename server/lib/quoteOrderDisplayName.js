import {
  applyQuoteOrderDisplayNamesToDeliveryEntries,
  formatQuoteOrderLinesTitle,
  mapQuoteItemsToOrderDisplayLines,
  normalizeQuoteNumberKey,
  pickQuoteOrderDisplayName,
  preferQuoteOrderDisplayLines,
  quoteDisplayLinesFromRoutingMeta,
  quoteNumberLookupVariants,
} from '../../src/utils/quoteOrderDisplayName.js';

export {
  applyQuoteOrderDisplayNamesToDeliveryEntries,
  formatQuoteOrderLinesTitle,
  mapQuoteItemsToOrderDisplayLines,
  pickQuoteOrderDisplayName,
  quoteNumberLookupVariants,
};

export async function resolveQuoteIdsForDeliveryDisplay(sb, quoteIds = [], quoteNumbers = []) {
  const ids = new Set((quoteIds || []).map((id) => String(id || '').trim()).filter(Boolean));
  const variants = [...new Set((quoteNumbers || []).flatMap((n) => quoteNumberLookupVariants(n)))];
  if (variants.length) {
    const { data } = await sb.from('quotations').select('id, quote_number').in('quote_number', variants);
    (data || []).forEach((row) => {
      if (row?.id) ids.add(String(row.id));
    });
  }
  const keys = new Set((quoteNumbers || []).map((n) => normalizeQuoteNumberKey(n)).filter(Boolean));
  if (keys.size) {
    const [{ data: recentQuotes }, { data: routes }] = await Promise.all([
      sb.from('quotations').select('id, quote_number').limit(1500),
      sb.from('quote_production_routing').select('quote_id, metadata').limit(1500),
    ]);
    (recentQuotes || []).forEach((row) => {
      if (row?.id && keys.has(normalizeQuoteNumberKey(row.quote_number))) {
        ids.add(String(row.id));
      }
    });
    (routes || []).forEach((row) => {
      const n = String(row?.metadata?.quote_number || '').trim();
      if (n && keys.has(normalizeQuoteNumberKey(n)) && row?.quote_id) {
        ids.add(String(row.quote_id));
      }
    });
  }
  return [...ids];
}

export async function loadQuoteOrderDisplayLookupForDeliveries(sb, { quoteIds = [], quoteNumbers = [] } = {}) {
  const ids = await resolveQuoteIdsForDeliveryDisplay(sb, quoteIds, quoteNumbers);
  const byId = await loadQuoteOrderDisplayLinesByIds(sb, ids);
  let routingRows = [];
  if (ids.length) {
    const routed = await sb.from('quote_production_routing').select('quote_id, metadata').in('quote_id', ids);
    routingRows = routed?.data || [];
  }
  const routingById = new Map(
    (routingRows || []).map((row) => [String(row.quote_id), row.metadata || {}]),
  );
  const lookup = {};
  const put = (key, lines) => {
    const k = String(key || '').trim();
    if (!k || !Array.isArray(lines) || !lines.length) return;
    lookup[k] = lines;
  };
  for (const [qid, row] of byId) {
    const lines = preferQuoteOrderDisplayLines(
      row.lines || [],
      quoteDisplayLinesFromRoutingMeta(routingById.get(qid)),
    );
    put(qid, lines);
    put(row.quote_number, lines);
    put(normalizeQuoteNumberKey(row.quote_number), lines);
  }
  (quoteNumbers || []).forEach((n) => {
    const key = normalizeQuoteNumberKey(n);
    if (key && lookup[key]) put(n, lookup[key]);
  });
  return lookup;
}

async function attachQuoteProducts(sb, items) {
  const list = Array.isArray(items) ? items : [];
  const qpIds = [...new Set(
    list.flatMap((it) => [
      String(it?.quote_product_id || '').trim(),
      String(it?.product_id || '').trim(),
    ]).filter(Boolean),
  )];
  if (!qpIds.length) return new Map();
  const { data: qps } = await sb
    .from('quotation_products')
    .select('id, name')
    .in('id', qpIds);
  return new Map((qps || []).map((p) => [String(p.id), p]));
}

export async function loadQuoteOrderDisplayLines(sb, quoteId) {
  const qid = String(quoteId || '').trim();
  if (!qid) return { quote_id: '', quote_number: null, lines: [], title: '' };
  const [{ data: quote }, { data: items }] = await Promise.all([
    sb.from('quotations').select('id, quote_number').eq('id', qid).maybeSingle(),
    sb.from('quotation_items').select('*').eq('quotation_id', qid).order('sort_order'),
  ]);
  const productById = await attachQuoteProducts(sb, items || []);
  const lines = mapQuoteItemsToOrderDisplayLines(items || [], productById);
  return {
    quote_id: qid,
    quote_number: quote?.quote_number || null,
    lines,
    title: formatQuoteOrderLinesTitle(lines),
  };
}

export async function loadQuoteOrderDisplayLinesByIds(sb, quoteIds) {
  const ids = [...new Set((quoteIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const [{ data: quotes }, { data: items }] = await Promise.all([
    sb.from('quotations').select('id, quote_number').in('id', ids),
    sb.from('quotation_items').select('*').in('quotation_id', ids).order('sort_order'),
  ]);
  const productById = await attachQuoteProducts(sb, items || []);
  const itemsByQuote = new Map();
  for (const it of items || []) {
    const qid = String(it.quotation_id || '').trim();
    if (!qid) continue;
    if (!itemsByQuote.has(qid)) itemsByQuote.set(qid, []);
    itemsByQuote.get(qid).push(it);
  }
  const quoteById = new Map((quotes || []).map((q) => [String(q.id), q]));
  for (const qid of ids) {
    const lines = mapQuoteItemsToOrderDisplayLines(itemsByQuote.get(qid) || [], productById);
    out.set(qid, {
      quote_id: qid,
      quote_number: quoteById.get(qid)?.quote_number || null,
      lines,
      title: formatQuoteOrderLinesTitle(lines),
    });
  }
  return out;
}
