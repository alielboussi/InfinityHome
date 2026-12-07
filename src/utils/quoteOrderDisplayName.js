import { quoteLineOrderDisplayName } from './quoteProductionItemFields.js';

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
      };
    })
    .filter(Boolean);
}

function quoteLineAssemblyIds(line) {
  const meta = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
  return [
    line?.assembly_id,
    line?.floor2_assembly_id,
    line?.catalog_assembly_id,
    meta.floor2_assembly_id,
    meta.assembly_id,
    meta.catalog_assembly_id,
    meta.product_id,
  ].map((id) => String(id || '').trim()).filter(Boolean);
}

export function pickQuoteOrderDisplayName(quoteLines, assemblyId = '', fallback = '') {
  const lines = (Array.isArray(quoteLines) ? quoteLines : [])
    .map((line) => ({
      ...line,
      name: String(quoteLineOrderDisplayName(line) || line?.name || '').trim(),
    }))
    .filter((line) => line.name);
  if (!lines.length) return String(fallback || '').trim();
  const aid = String(assemblyId || '').trim();
  if (aid) {
    const hit = lines.find((line) => quoteLineAssemblyIds(line).includes(aid));
    if (hit?.name) return hit.name;
  }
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
  const title = formatQuoteOrderLinesTitle(named);
  return list.map((entry) => {
    const meta = entry?.metadata && typeof entry.metadata === 'object' ? entry.metadata : {};
    const nextName = pickQuoteOrderDisplayName(named, meta.assembly_id, title);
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
