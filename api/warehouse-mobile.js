/**
 * Workshop mobile data API.
 * Requires the CJS bundle (scripts/bundleWarehouseMobileApi.js) — Vercel cannot
 * execute the ESM handler graph from a CJS isolate.
 */
function sendJson(res, status, body) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function loadHandler() {
  // eslint-disable-next-line import/no-unresolved, global-require
  const mod = require('../server/handlers/warehouse-mobile.vercel.cjs');
  const handle = mod && (mod.default || mod.handler || mod);
  if (typeof handle !== 'function') {
    throw new Error('warehouse-mobile bundle has no callable export');
  }
  return handle;
}

module.exports = async function warehouseMobileApi(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-vercel-protection-bypass',
  );
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  try {
    const handle = loadHandler();
    await handle(req, res);
  } catch (err) {
    sendJson(res, 500, {
      ok: false,
      error: err?.message || String(err),
      stage: 'warehouse-mobile-load',
    });
  }
};
