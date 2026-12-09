import { quoteItemLineImageUrl, quoteLineOrderDisplayName } from './quoteProductionItemFields.js';

export function formatQuoteOrderLinesTitle(lines) {
  const parts = (Array.isArray(lines) ? lines : [])
    .map((line) => {
      const name = String(line?.name || '').trim();
      if (!name) return '';
      const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
      return qty > 1 ? `${name} ×${qty}` : name;
    })
    .filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0];
  return parts.join(' · ');
}

export function mapQuoteItemsToOrderDisplayLines(items, productById = new Map()) {
  return (Array.isArray(items) ? items : [])
    .map((it) => {
      const qp = productById.get(String(it?.quote_product_id || ''))
        || productById.get(String(it?.product_id || ''));
      const name = quoteLineOrderDisplayName(
        { ...it, quote_product_name: it?.quote_product_name || qp?.name },
        qp,
      ) || String(it?.description || '').trim();
      if (!name) return null;
      return {
        id: it.id || null,
        name,
        quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
        metadata: it.metadata && typeof it.metadata === 'object' ? it.metadata : {},
        assembly_id: it.assembly_id || it.floor2_assembly_id || null,
        floor2_assembly_id: it.floor2_assembly_id || null,
        quote_product_id: it.quote_product_id || it.product_id || null,
        line_image_url: quoteItemLineImageUrl(it) || quoteItemLineImageUrl(qp) || null,
      };
    })
    .filter(Boolean);
}

export function quoteDisplayLinesFromRoutingMeta(routingMeta) {
  const lines = Array.isArray(routingMeta?.lines) ? routingMeta.lines : [];
  return lines
    .map((line) => {
      const name = String(quoteLineOrderDisplayName(line) || line?.name || '').trim();
      if (!name) return null;
      return {
        ...line,
        name,
        quantity: Math.max(1, Math.floor(Number(line.quantity) || 1)),
        line_image_url: line.line_image_url || quoteItemLineImageUrl(line) || null,
      };
    })
    .filter(Boolean);
}

export function preferQuoteOrderDisplayLines(itemLines, routingLines) {
  const items = (Array.isArray(itemLines) ? itemLines : []).filter((l) => String(l?.name || '').trim());
  const routing = (Array.isArray(routingLines) ? routingLines : []).filter((l) => String(l?.name || '').trim());
  if (!items.length) return routing;
  if (!routing.length) return items;
  const itemTitle = formatQuoteOrderLinesTitle(items);
  const routingTitle = formatQuoteOrderLinesTitle(routing);
  if (itemTitle && routingTitle && itemTitle !== routingTitle) {
    return [...items, ...routing];
  }
  return items;
}

export function normalizeQuoteNumberKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^qt[#\s-]*/i, '')
    .replace(/[^a-z0-9]/g, '');
}

export function quoteNumberLookupVariants(value) {
  const raw = String(value || '').trim();
  if (!raw) return [];
  const key = normalizeQuoteNumberKey(raw);
  const out = new Set([raw]);
  if (key) {
    out.add(key);
    out.add(`QT#${key}`);
    out.add(`QT ${key}`);
    out.add(`QT${key}`);
    out.add(`#${key}`);
  }
  return [...out];
}

export function putQuoteDisplayLookup(lookup, { quoteId, quoteNumber, lines } = {}) {
  const map = lookup instanceof Map ? lookup : new Map();
  const list = Array.isArray(lines) ? lines : [];
  const id = String(quoteId || '').trim();
  const num = String(quoteNumber || '').trim();
  if (id) map.set(id, list);
  if (num) map.set(num, list);
  const key = normalizeQuoteNumberKey(num);
  if (key) map.set(key, list);
  return map;
}

function firstNonEmptyLookupLines(lookup, keys) {
  for (const raw of keys) {
    const k = String(raw || '').trim();
    if (!k || !lookup.has(k)) continue;
    const lines = lookup.get(k);
    if (Array.isArray(lines) && lines.length) return lines;
  }
  return [];
}

export function getQuoteDisplayLines(lookup, quoteId, quoteNumber) {
  if (!(lookup instanceof Map)) return [];
  const id = String(quoteId || '').trim();
  const num = String(quoteNumber || '').trim();
  const key = normalizeQuoteNumberKey(num);
  return firstNonEmptyLookupLines(lookup, [
    id,
    num,
    key,
    key ? `QT#${key}` : '',
  ]);
}

export function pickQuoteOrderDisplayName(quoteLines, _assemblyId = '', fallback = '') {
  const lines = (Array.isArray(quoteLines) ? quoteLines : [])
    .map((line) => ({
      ...line,
      name: String(quoteLineOrderDisplayName(line) || line?.name || '').trim(),
    }))
    .filter((line) => line.name);
  if (!lines.length) return String(fallback || '').trim();
  if (lines.length === 1) return lines[0].name;
  return formatQuoteOrderLinesTitle(lines) || String(fallback || '').trim();
}

/** Replace catalog/workshop names on delivery rows with quotation line names. */
export function applyQuoteOrderDisplayNamesToDeliveryEntries(entries, quoteLines) {
  const list = Array.isArray(entries) ? entries : [];
  const named = (Array.isArray(quoteLines) ? quoteLines : [])
    .map((line) => ({
      ...line,
      name: String(quoteLineOrderDisplayName(line) || line?.name || '').trim(),
    }))
    .filter((line) => line.name);
  if (!list.length || !named.length) return list;
  const catalogKeys = new Set(
    list
      .flatMap((entry) => [entry?.name, entry?.metadata?.assembly_name])
      .map((n) => String(n || '').trim().toLowerCase())
      .filter(Boolean),
  );
  const orderNamed = named.filter((line) => !catalogKeys.has(String(line.name || '').trim().toLowerCase()));
  const useLines = orderNamed.length ? orderNamed : named;
  const title = formatQuoteOrderLinesTitle(useLines);
  return list.map((entry) => {
    const meta = entry?.metadata && typeof entry.metadata === 'object' ? entry.metadata : {};
    const nextName = pickQuoteOrderDisplayName(useLines, meta.assembly_id, title);
    if (!nextName) return entry;
    const packetId = String(meta.packet_id || '').trim();
    const finishedUnit = meta.finished_unit === true && !packetId;
    const nextMeta = {
      ...meta,
      assembly_name: nextName,
      quote_order_name: nextName,
    };
    if (
      entry.kind === 'assembly-header'
      || entry.kind === 'assembly'
      || finishedUnit
    ) {
      return { ...entry, name: nextName, metadata: nextMeta };
    }
    return { ...entry, metadata: nextMeta };
  });
}
