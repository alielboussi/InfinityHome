/**
 * Workshop mobile data API.
 * CJS entry (same as api/health.js) so Vercel does not crash the isolate on a
 * static ESM import of the large handler. Dynamic import matches admin/health.
 */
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
    const mod = await import('../server/handlers/warehouse-mobile.js');
    const handle = mod.default || mod.handler || mod;
    if (typeof handle !== 'function') {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        ok: false,
        error: 'warehouse-mobile handler has no callable export',
        stage: 'warehouse-mobile-load',
      }));
      return;
    }
    await handle(req, res);
  } catch (err) {
    if (res.headersSent) return;
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      ok: false,
      error: err?.message || String(err),
      stage: 'warehouse-mobile-load',
    }));
  }
};
