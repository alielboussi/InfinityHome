function notifyBaseUrl() {
  const raw = String(
    process.env.INFINITY_PUBLIC_URL
    || process.env.REACT_APP_API_BASE
    || process.env.VERCEL_URL
    || 'https://www.infinity-home.online',
  ).trim().replace(/\/+$/, '');
  if (!raw) return 'https://www.infinity-home.online';
  return raw.startsWith('http') ? raw : `https://${raw}`;
}

async function sendStoreroomLowStockWhatsAppHttp(body) {
  const url = `${notifyBaseUrl()}/api/notify?action=whatsapp-storeroom-low-stock`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, action: 'whatsapp-storeroom-low-stock' }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn('[storeroom-low-stock-whatsapp] HTTP', res.status, text.slice(0, 300));
    return { ok: false, status: res.status };
  }
  const payload = await res.json().catch(() => ({}));
  return { ok: true, ...payload };
}

/**
 * Personal WhatsApp (not a group). Recipient is WHATSAPP_STOREROOM_LOW_STOCK_TO.
 */
export async function sendStoreroomLowStockWhatsApp(payload) {
  if (String(process.env.REACT_APP_FIREBASE_EMULATOR || '').trim() === '1') {
    return { ok: false, skipped: true, reason: 'emulator' };
  }
  const message = String(payload?.message || '').trim();
  if (!message) return { ok: false, skipped: true, reason: 'empty_message' };

  try {
    const { deliverStoreroomLowStockMessage } = await import('../../api/notify.js');
    return await deliverStoreroomLowStockMessage({ message });
  } catch (err) {
    console.warn('[storeroom-low-stock-whatsapp] inline notify failed, trying HTTP:', err?.message || err);
    try {
      return await sendStoreroomLowStockWhatsAppHttp({ message });
    } catch (httpErr) {
      console.warn('[storeroom-low-stock-whatsapp]', httpErr?.message || httpErr);
      return { ok: false, error: String(httpErr?.message || httpErr) };
    }
  }
}
