import { WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { resolveQuoteLineQuantity } from '../../src/utils/quotationDisplay.js';
import { buildProductionLineSummaryRow } from '../../src/utils/quoteProductionItemFields.js';
import { assertSingleShowroomRoute, inferShowroomWorkshopRoute } from '../../src/utils/quoteShowroomOrder.js';
import { sendQuoteToProduction } from './quoteProductionRouting.js';
import { resolveWarehouseFloor2LocationId } from './warehouseProductionDeliveryStaging.js';
import { newUuid } from './uuid.js';

const ROUTING = 'quote_production_routing';

async function nextQuoteNumber(sb) {
  const { data: recent, error } = await sb
    .from('quotations')
    .select('quote_number, created_at')
    .ilike('quote_number', 'QT#%')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message || 'Failed to generate quote number');
  let maxNum = 0;
  (recent || []).forEach((r) => {
    const m = String(r.quote_number || '').match(/^QT#(\d+)$/i);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  });
  return `QT#${maxNum + 1}`;
}

export async function loadFloor2QtyMap(sb, assemblyIds) {
  const ids = [...new Set((assemblyIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return new Map();
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) return new Map();
  const { data, error } = await sb
    .from('warehouse_assembly_inventory')
    .select('assembly_id, quantity')
    .eq('location_id', floor2Id)
    .in('assembly_id', ids);
  if (error) throw new Error(error.message || 'Failed to load Floor 2 stock');
  const map = new Map();
  (data || []).forEach((row) => {
    map.set(String(row.assembly_id), Math.max(0, Number(row.quantity) || 0));
  });
  return map;
}

/**
 * Create a zero-price showroom quote from Floor 2 WIP lines and send to production immediately.
 */
function collectLineImageUrls(line) {
  const urls = [];
  const push = (val) => {
    const url = String(val || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  if (Array.isArray(line?.line_image_urls)) line.line_image_urls.forEach(push);
  push(line?.line_image_url);
  return urls;
}

export async function createShowroomQuoteAndSend(sb, body, user) {
  const linesIn = Array.isArray(body?.lines) ? body.lines : [];
  if (!linesIn.length) throw new Error('Add at least one showroom product.');

  const assemblyIds = linesIn.map((l) => String(l.assembly_id || '').trim()).filter(Boolean);
  let asmById = new Map();
  if (assemblyIds.length) {
    const { data: assemblies, error: asmErr } = await sb
      .from('warehouse_assemblies')
      .select('id, name, family_sku, metadata, category_id, image_url')
      .in('id', assemblyIds);
    if (asmErr) throw new Error(asmErr.message || 'Failed to load products');
    asmById = new Map((assemblies || []).map((a) => [String(a.id), a]));
  }

  const routes = [];
  const normalizedLines = [];
  for (const line of linesIn) {
    const aid = String(line.assembly_id || '').trim();
    const qty = Math.max(1, Math.floor(Number(line.quantity) || 0));
    const description = String(line.description || '').trim() || null;
    const images = collectLineImageUrls(line);
    if (!aid) {
      if (!description && !images.length) {
        throw new Error('New product lines need a description or at least one photo.');
      }
      const route = String(line.route || '').toLowerCase();
      routes.push(route);
      const name = String(line.name || '').trim() || 'Showroom product';
      normalizedLines.push({
        kind: 'custom',
        assembly: null,
        assembly_id: '',
        quantity: qty,
        route,
        name,
        description,
        images,
      });
      continue;
    }
    const asm = asmById.get(aid);
    if (!asm) throw new Error(`Unknown Floor 2 product: ${aid}`);
    const route = String(line.route || inferShowroomWorkshopRoute(asm)).toLowerCase();
    routes.push(route);
    const floor2Img = asm.metadata?.floor2_image_url || asm.image_url || null;
    if (floor2Img) images.unshift(floor2Img);
    normalizedLines.push({
      kind: 'floor2',
      assembly: asm,
      assembly_id: aid,
      quantity: qty,
      route,
      name: String(asm.name || '').trim(),
      description,
      images: [...new Set(images.filter(Boolean))],
    });
  }

  const workshopRoute = assertSingleShowroomRoute(routes);
  const qtyMap = await loadFloor2QtyMap(sb, assemblyIds);

  const nowIso = new Date().toISOString();
  const quote_number = await nextQuoteNumber(sb);
  const quoteId = newUuid();

  const { error: insErr } = await sb.from('quotations').insert([{
    id: quoteId,
    customer_id: null,
    quote_number,
    discount: 0,
    vat_apply: false,
    vat_inclusive: false,
    vat_rate: 0,
    currency: 'K',
    subtotal: 0,
    total: 0,
    status: 'quote',
    created_at: nowIso,
    updated_at: nowIso,
  }]);
  if (insErr) throw new Error(insErr.message || 'Failed to create showroom quote');

  const itemRows = normalizedLines.map((line, idx) => {
    const name = String(line.name || line.assembly?.name || '').trim();
    const isCustom = line.kind === 'custom';
    const images = line.images || [];
    return {
      id: newUuid(),
      quotation_id: quoteId,
      quote_product_id: null,
      product_id: null,
      name_override: name,
      description: line.description || null,
      unit_id: null,
      quantity: resolveQuoteLineQuantity(line.quantity, 0),
      unit_price: 0,
      sort_order: idx + 1,
      metadata: {
        showroom_order: true,
        showroom_new_product: isCustom,
        floor2_assembly_id: isCustom ? null : line.assembly_id,
        floor2_image_url: isCustom ? (images[0] || null) : (line.assembly?.metadata?.floor2_image_url || line.assembly?.image_url || images[0] || null),
        line_image_url: images[0] || null,
        line_image_urls: images.length ? images : undefined,
        production_route: line.route,
        floor2_stock_at_order: isCustom ? null : (qtyMap.get(line.assembly_id) ?? 0),
        floor2_wip_line: !isCustom,
      },
    };
  });

  const { error: itemsErr } = await sb.from('quotation_items').insert(itemRows);
  if (itemsErr) throw new Error(itemsErr.message || 'Failed to save quote lines');

  const lineSummary = itemRows.map((it) => buildProductionLineSummaryRow(it));
  const primary_assembly_id = normalizedLines.find((l) => l.assembly_id)?.assembly_id || null;
  const hasFloor2 = normalizedLines.some((l) => l.kind === 'floor2');

  const { data: existingRoute } = await sb.from(ROUTING).select('*').eq('quote_id', quoteId).maybeSingle();
  const routeRow = {
    quote_id: quoteId,
    route: workshopRoute,
    metadata: {
      ...(existingRoute?.metadata || {}),
      showroom_order: true,
      customer_order: false,
      primary_assembly_id,
      quote_number,
      lines: lineSummary,
      floor2_source: hasFloor2,
      showroom_new_product: !hasFloor2,
    },
    updated_at: nowIso,
  };
  if (existingRoute?.quote_id) {
    const { error: updErr } = await sb.from(ROUTING).update(routeRow).eq('quote_id', quoteId);
    if (updErr) throw new Error(updErr.message || 'Failed to save routing');
  } else {
    const { error: rtErr } = await sb.from(ROUTING).insert([{ ...routeRow, created_at: nowIso }]);
    if (rtErr) throw new Error(rtErr.message || 'Failed to save routing');
  }

  let floor2Debit = null;
  try {
    if (hasFloor2) {
      const { debitFloor2ForShowroomOrderCreate } = await import('./quoteProductionFloor2LineDeduct.js');
      floor2Debit = await debitFloor2ForShowroomOrderCreate(
        sb,
        normalizedLines.filter((l) => l.kind === 'floor2'),
      );
      const debitNow = new Date().toISOString();
      for (const it of itemRows) {
        const aid = String(it.metadata?.floor2_assembly_id || '').trim();
        if (!aid) continue;
        const qty = Math.max(1, Math.floor(Number(it.quantity) || 0));
        const nextMeta = {
          ...it.metadata,
          floor2_debited_qty: qty,
          floor2_debited_at: debitNow,
          floor2_debited_at_order: true,
        };
        it.metadata = nextMeta;
        const { error: debitMetaErr } = await sb.from('quotation_items').update({
          metadata: nextMeta,
        }).eq('id', it.id);
        if (debitMetaErr) throw new Error(debitMetaErr.message || 'Failed to stamp Floor 2 debit');
      }
      routeRow.metadata = {
        ...routeRow.metadata,
        floor2_debited_at_order: true,
        lines: itemRows.map((it) => buildProductionLineSummaryRow(it)),
      };
      const { error: routeDebitErr } = await sb.from(ROUTING).update({
        metadata: routeRow.metadata,
        updated_at: debitNow,
      }).eq('quote_id', quoteId);
      if (routeDebitErr) throw new Error(routeDebitErr.message || 'Failed to stamp Floor 2 debit on routing');
    }

    const shouldSend = body?.send !== false;
    if (!shouldSend) {
      return {
        quote_id: quoteId,
        quote_number,
        route: workshopRoute,
        sent_to_production_at: null,
        showroom_order: true,
        factory_location: WAREHOUSE_FACTORY_LOCATION_ID,
        floor2_debited: Boolean(floor2Debit?.debited?.length),
      };
    }
    const sendResult = await sendQuoteToProduction(sb, quoteId, user?.id);
    return {
      ...sendResult,
      quote_id: quoteId,
      quote_number,
      route: workshopRoute,
      showroom_order: true,
      factory_location: WAREHOUSE_FACTORY_LOCATION_ID,
      floor2_debited: Boolean(floor2Debit?.debited?.length),
    };
  } catch (err) {
    if (floor2Debit?.debited?.length) {
      try {
        const { restoreFloor2ShowroomOrderDebit } = await import('./quoteProductionFloor2LineDeduct.js');
        await restoreFloor2ShowroomOrderDebit(sb, floor2Debit.debited);
      } catch (restoreErr) {
        console.warn('[createShowroomQuoteAndSend] Floor 2 restore failed:', restoreErr?.message || restoreErr);
      }
    }
    throw err;
  }
}

function collectFloor2NeedsFromItems(items = []) {
  const needs = new Map();
  for (const line of items || []) {
    const meta = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
    const aid = String(meta.floor2_assembly_id || line?.floor2_assembly_id || '').trim();
    if (!aid) continue;
    const qty = Math.max(1, Math.floor(Number(line.quantity) || 0));
    needs.set(aid, (needs.get(aid) || 0) + qty);
  }
  return needs;
}

/**
 * Shortfall snapshot for workshop quote list cards (no throw).
 */
export async function computeFloor2ShortfallForQuoteLines(sb, lines = []) {
  const needs = collectFloor2NeedsFromItems(lines);
  if (!needs.size) {
    return { floor2_wip_required: false, floor2_ready: true, floor2_shortfalls: [] };
  }
  const qtyMap = await loadFloor2QtyMap(sb, [...needs.keys()]);
  const { data: assemblies } = await sb
    .from('warehouse_assemblies')
    .select('id, name')
    .in('id', [...needs.keys()]);
  const nameById = new Map((assemblies || []).map((a) => [String(a.id), String(a.name || a.id)]));
  const shortfalls = [];
  for (const [aid, need] of needs.entries()) {
    const have = qtyMap.get(aid) ?? 0;
    if (have < need) {
      shortfalls.push({
        assembly_id: aid,
        name: nameById.get(aid) || aid,
        need,
        have,
        shortfall: need - have,
      });
    }
  }
  return {
    floor2_wip_required: true,
    floor2_ready: shortfalls.length === 0,
    floor2_shortfalls: shortfalls,
  };
}

export async function bindQuoteLineFloor2Assembly(sb, { quoteId, itemId, assemblyId }) {
  const qid = String(quoteId || '').trim();
  const iid = String(itemId || '').trim();
  const aid = String(assemblyId || '').trim();
  if (!qid || !iid || !aid) throw new Error('quote_id, item_id, and assembly_id are required');

  const { data: assembly, error: aErr } = await sb
    .from('warehouse_assemblies')
    .select('id, name')
    .eq('id', aid)
    .maybeSingle();
  if (aErr) throw new Error(aErr.message || 'Failed to load Floor 2 product');
  if (!assembly?.id) throw new Error('Floor 2 WIP product not found');

  const { data: item, error: iErr } = await sb
    .from('quotation_items')
    .select('*')
    .eq('id', iid)
    .maybeSingle();
  if (iErr) throw new Error(iErr.message || 'Failed to load quote line');
  if (!item || String(item.quotation_id) !== qid) throw new Error('Quote line not found');

  const itemMeta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
  const { error: uErr } = await sb.from('quotation_items').update({
    metadata: { ...itemMeta, floor2_assembly_id: aid },
  }).eq('id', iid);
  if (uErr) throw new Error(uErr.message || 'Failed to save Floor 2 product on line');

  const { data: routing } = await sb.from(ROUTING).select('metadata').eq('quote_id', qid).maybeSingle();
  const rmeta = routing?.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  const nextLines = Array.isArray(rmeta.lines)
    ? rmeta.lines.map((line) => {
      if (String(line?.id || '') !== iid) return line;
      const lineMeta = line.metadata && typeof line.metadata === 'object' ? line.metadata : {};
      return {
        ...line,
        floor2_assembly_id: aid,
        metadata: { ...lineMeta, floor2_assembly_id: aid },
      };
    })
    : rmeta.lines;
  await sb.from(ROUTING).update({
    metadata: { ...rmeta, lines: nextLines },
  }).eq('quote_id', qid);

  return {
    quote_id: qid,
    item_id: iid,
    floor2_assembly_id: aid,
    assembly_name: assembly.name || '',
  };
}

/**
 * Block starting workshop production until Floor 2 WIP covers Floor 2-linked quote lines.
 */
export async function assertFloor2StockForQuoteItems(sb, items = []) {
  const { floor2_wip_required, floor2_shortfalls } = await computeFloor2ShortfallForQuoteLines(sb, items);
  if (!floor2_wip_required || !floor2_shortfalls.length) return;
  const first = floor2_shortfalls[0];
  throw new Error(
    `Manufacture "${first.name}" to Floor 2 before starting this order (need ${first.need} on Floor 2, have ${first.have}).`,
  );
}