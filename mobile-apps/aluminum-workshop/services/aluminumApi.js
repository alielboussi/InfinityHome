import { warehouseMobileRequest } from '../shared/warehouseMobileApi';

const ROUTE = 'aluminum';

export async function fetchAluminumAccess() {
  const payload = await warehouseMobileRequest('aluminum-access-self');
  return {
    allowed: Boolean(payload?.allowed),
    displayName: payload?.display_name || null,
    grant: payload?.grant || null,
  };
}

export async function fetchAluminumQuotes() {
  const payload = await warehouseMobileRequest('production-quotes-list', {
    route: ROUTE,
    limit: 300,
  });
  return payload?.rows || [];
}

export async function acceptAluminumQuote(quoteId) {
  return warehouseMobileRequest('production-quote-accept', {
    route: ROUTE,
    quote_id: quoteId,
  });
}

export async function pauseAluminumQuote(quoteId) {
  return warehouseMobileRequest('production-quote-pause', { route: ROUTE, quote_id: quoteId });
}

export async function resumeAluminumQuote(quoteId) {
  return warehouseMobileRequest('production-quote-resume', { route: ROUTE, quote_id: quoteId });
}

export async function completeAluminumQuoteWithAck({
  quoteId,
  customerFullName,
  customerPhone,
  signaturePngBase64,
} = {}) {
  return warehouseMobileRequest('aluminum-quote-complete-ack', {
    quote_id: quoteId,
    customer_full_name: customerFullName,
    customer_phone: customerPhone,
    signature_png_base64: signaturePngBase64,
    confirm_text: 'OK',
    destination: 'delivery',
  });
}

export async function fetchAluminumStock() {
  const payload = await warehouseMobileRequest('aluminum-stock-list', {});
  return payload?.items || [];
}

export async function upsertMeasurement(body) {
  return warehouseMobileRequest('aluminum-measurement-upsert', body);
}

export async function uploadMeasurementPhoto(body) {
  return warehouseMobileRequest('aluminum-measurement-photo-upload', {
    session_id: body.sessionId || body.session_id,
    image_base64: body.imageBase64 || body.image_base64,
  });
}

export async function submitMeasurement(body) {
  return warehouseMobileRequest('aluminum-measurement-submit', body);
}

export async function listMeasurements() {
  const payload = await warehouseMobileRequest('aluminum-measurement-list', {
    submitted_only: false,
    limit: 100,
  });
  return payload?.sessions || [];
}
