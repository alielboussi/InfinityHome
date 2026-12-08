import { resolveSessionUserFromAuth } from '../../src/accessControl.js';

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

export function buildAuthUserPayload(authUser) {
  const metadata = authUser?.user_metadata || {};
  return resolveSessionUserFromAuth({
    id: authUser?.id || null,
    email: authUser?.email || null,
    full_name: metadata.full_name || metadata.name || metadata.display_name || null,
    user_metadata: metadata,
  });
}

/** Mobile + web session profile (Firebase bearer). */
export async function handleAuthProfile(req, res) {
  const header = req.headers?.authorization || req.headers?.Authorization || '';
  const match = String(header).match(/^Bearer\s+(.+)$/i);
  if (!match) {
    sendJson(res, 401, { ok: false, error: 'Authentication required' });
    return;
  }
  const token = match[1].trim();
  if (!token) {
    sendJson(res, 401, { ok: false, error: 'Authentication required' });
    return;
  }

  let authUser = null;
  try {
    const { verifyBearerUser } = await import('../lib/verifyBearerUser.js');
    authUser = await verifyBearerUser(req);
  } catch (err) {
    const status = err?.status === 403 ? 403 : 401;
    sendJson(res, status, {
      ok: false,
      error: err?.message || 'Invalid session',
      code: err?.code || null,
    });
    return;
  }

  if (!authUser?.id || !authUser?.email) {
    sendJson(res, 401, { ok: false, error: 'Authenticated account has no usable identity.' });
    return;
  }

  let mobileAccess = null;
  let loginRecord = null;
  try {
    const { getLoginAccessRecord } = await import('../lib/loginAccess.js');
    const { normalizeMobileAccessGrant } = await import('../lib/mobileAccessDefaults.js');
    loginRecord = await getLoginAccessRecord(authUser.id, authUser.email);
    mobileAccess = normalizeMobileAccessGrant(
      loginRecord?.mobile_access || {},
      authUser.email,
    );
  } catch (_) {
    const { normalizeMobileAccessGrant } = await import('../lib/mobileAccessDefaults.js');
    mobileAccess = normalizeMobileAccessGrant({}, authUser.email);
  }

  const profileUser = buildAuthUserPayload(authUser);
  if (loginRecord?.display_name) {
    profileUser.display_name = loginRecord.display_name;
  }
  if (loginRecord?.mobile_display_name) {
    profileUser.mobile_display_name = loginRecord.mobile_display_name;
  }

  let productionAppAllowed = false;
  let deliveryAppAllowed = false;
  try {
    const {
      evaluateWarehouseProductionAppAccess,
      evaluateWarehouseDeliveryDriverAppAccess,
    } = await import('../../src/mobile/mobileAccessManifest.js');
    productionAppAllowed = evaluateWarehouseProductionAppAccess(mobileAccess, authUser.email);
    deliveryAppAllowed = evaluateWarehouseDeliveryDriverAppAccess(mobileAccess, authUser.email);
  } catch (err) {
    console.warn('[auth-profile] access evaluation failed:', err?.message || err);
    const { isProductionLoginAccessAdminEmail } = await import('../../src/mobile/mobileAccessManifest.js');
    const admin = isProductionLoginAccessAdminEmail(authUser.email);
    productionAppAllowed = admin;
    deliveryAppAllowed = admin;
  }

  sendJson(res, 200, {
    ok: true,
    user: {
      ...profileUser,
      mobile_access: mobileAccess,
      production_app_allowed: productionAppAllowed,
      delivery_app_allowed: deliveryAppAllowed,
    },
  });
}