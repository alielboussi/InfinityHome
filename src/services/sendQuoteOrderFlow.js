import db from '../dataClient';
import { normalizeQuotationItemRow } from '../utils/quotationDisplay';
import { buildFactoryOrderWhatsAppMessage, generateFactoryOrderBilingualPdf } from '../utils/quoteFactoryOrderPdf';
import generateQuotePdf from '../quotespdf';
import {
  fetchQuoteProductionRouting,
  saveQuoteProductionRoute,
  sendFactoryOrderWhatsApp,
  sendQuoteToWarehouseProduction,
} from './quoteProductionApi';
import {
  assertQuoteReadyForSendOrder,
  assertCustomerOrderCatalogLines,
  assertShowroomOrderFloor2Lines,
  assertCustomerOrderZambiaPhone,
} from '../utils/quoteSendOrderValidate';
import { isQuoteShowroomOrderFromRouting } from '../utils/quoteShowroomOrder';
import { resolveQuoteOrderCustomerContact } from '../utils/quoteOrderCustomerContact';

const VALID_ROUTES = new Set(['carpentry', 'upholstery', 'aluminum']);

async function blobToBase64(blob) {
  if (!blob) return '';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read PDF'));
    reader.readAsDataURL(blob);
  });
}

function titleCaseWords(text) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Full "Send Order" action from `/quotes-board` (and Quotationer list view):
 * 1. Loads quote, items, units, customer contact, and routing (`upholstery` | `carpentry`).
 * 2. Completes English/Arabic factory PDF (blocks until every line is Arabic).
 * 3. Then sends to the workshop app, Factory New WhatsApp (no-price PDF), and
 *    Carpentry Production (priced PDF only).
 */
export async function executeSendQuoteOrder(quoteRowOrId, { fallbackRoute = '', route: presetRoute = '' } = {}) {
  const quoteId = typeof quoteRowOrId === 'object' ? quoteRowOrId?.id : quoteRowOrId;
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('Quote ID is required.');

  const [{ data: quoteRow, error: qErr }, { data: rawItems, error: iErr }, { data: units }, routingInitial] =
    await Promise.all([
      db.from('quotations').select('*').eq('id', qid).maybeSingle(),
      db.from('quotation_items').select('*').eq('quotation_id', qid).order('sort_order'),
      db.from('quotation_units').select('*'),
      fetchQuoteProductionRouting(qid).catch(() => null),
    ]);

  if (qErr) throw new Error(qErr.message || 'Failed to load quote.');
  if (iErr) throw new Error(iErr.message || 'Failed to load quote items.');
  if (!quoteRow) throw new Error('Quote not found.');

  let routing = routingInitial;
  let route = String(presetRoute || routing?.route || fallbackRoute || '').trim().toLowerCase();
  if (!VALID_ROUTES.has(route)) {
    throw new Error('Choose Carpentry, Upholstery, or Aluminum on the quote before sending the order.');
  }
  if (!routing?.route || String(routing.route).toLowerCase() !== route) {
    routing = await saveQuoteProductionRoute(qid, route);
  }

  const contact = await resolveQuoteOrderCustomerContact(db, quoteRow, routing?.metadata);
  const customerName = titleCaseWords(contact.name);
  const customerPhone = String(contact.phone || '').trim();

  const qpIds = [...new Set((rawItems || []).map((i) => i.quote_product_id).filter(Boolean))];
  const productMap = new Map();
  if (qpIds.length) {
    const { data: qps } = await db
      .from('quotation_products')
      .select('id, name, unit_id, description')
      .in('id', qpIds);
    (qps || []).forEach((p) => productMap.set(p.id, p));
  }

  assertQuoteReadyForSendOrder(rawItems || []);
  const isShowroom = isQuoteShowroomOrderFromRouting(routing);
  if (isShowroom) {
    assertShowroomOrderFloor2Lines(rawItems || []);
  } else {
    assertCustomerOrderCatalogLines(rawItems || []);
    assertCustomerOrderZambiaPhone(customerPhone);
  }

  const enrichedItems = (rawItems || []).map((raw) => {
    const norm = normalizeQuotationItemRow(raw);
    const qp = productMap.get(raw.quote_product_id || '');
    const unitId = raw.unit_id ?? qp?.unit_id ?? null;
    const unitMeta = (units || []).find((u) => String(u.id) === String(unitId));
    return {
      ...norm,
      name: norm.name || qp?.name || '',
      description: norm.description || qp?.description || '',
      unit_label: unitMeta?.name || '',
      unit_abbr: unitMeta?.abbreviation || unitMeta?.name || '',
    };
  });

  const message = buildFactoryOrderWhatsAppMessage({
    route,
    customerName,
    customerPhone,
    createdAt: quoteRow.created_at || new Date().toISOString(),
    sentAt: new Date().toISOString(),
    quoteNumber: quoteRow.quote_number,
    items: enrichedItems,
  });

  const safeQuoteNum = String(quoteRow.quote_number || qid).replace(/[^a-zA-Z0-9#_-]/g, '_');
  const pdfFilename = `Factory_Order_${safeQuoteNum}.pdf`;

  let pdfBase64 = '';
  try {
    const pdf = await generateFactoryOrderBilingualPdf(
      {
        ...quoteRow,
        customer_name: customerName,
        customer_phone: customerPhone,
      },
      enrichedItems,
      { route },
    );
    pdfBase64 = String(pdf?.base64 || '').replace(/\s+/g, '');
    if (!pdfBase64 && pdf?.blob) {
      pdfBase64 = await blobToBase64(pdf.blob);
    }
  } catch (pdfErr) {
    throw new Error(`Factory order PDF: ${pdfErr?.message || pdfErr}`);
  }
  if (!pdfBase64) throw new Error('Factory order PDF: empty document');

  try {
    await sendQuoteToWarehouseProduction(qid);
  } catch (prodErr) {
    throw new Error(`Production app: ${prodErr?.message || prodErr}`);
  }

  try {
    await sendFactoryOrderWhatsApp({
      message,
      pdfBase64,
      pdfFilename,
      route,
      quote_id: qid,
    });
  } catch (waErr) {
    throw new Error(`Factory group: ${waErr?.message || waErr}`);
  }

  if (route === 'carpentry') {
    let pricedBase64 = '';
    try {
      const pricedBlob = await generateQuotePdf(
        {
          ...quoteRow,
          customer_name: customerName,
          customer_phone: customerPhone,
        },
        enrichedItems,
        { mode: 'blob' },
      );
      pricedBase64 = await blobToBase64(pricedBlob);
    } catch (pricedErr) {
      throw new Error(`Carpentry quote PDF: ${pricedErr?.message || pricedErr}`);
    }
    if (!pricedBase64) throw new Error('Carpentry quote PDF: empty document');
    const safeCust = (customerName || 'Customer').replace(/[^a-zA-Z0-9_-]/g, '_') || 'Customer';
    try {
      await sendFactoryOrderWhatsApp({
        message,
        pdfBase64: pricedBase64,
        pdfFilename: `${safeCust}_Quote_${safeQuoteNum}.pdf`,
        route,
        quote_id: qid,
        targetKinds: ['productionCarpentry'],
        skipIllustration: true,
      });
    } catch (waErr) {
      throw new Error(`Carpentry production group: ${waErr?.message || waErr}`);
    }
  }

  return {
    ok: true,
    quote_id: qid,
    route,
    sent_to_production_at: new Date().toISOString(),
  };
}
