import { getFirebaseAdminApp } from './firebaseAdmin.js';
import {
  assertWebStoreroomManagementAccess,
  WEB_STOREROOM_SURFACE_HEADER,
} from '../../src/utils/storeroomAccessPolicy.js';
import { canManageCatalog } from '../../src/accessControl.js';

export const PORTAL_PROOF_HEADER = 'x-ih-portal-proof';
export const PORTAL_ATTESTATION_REQUIRED =
  'Portal attestation required. Storeroom management is limited to the registered web application.';

function headerLookup(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const want = String(name).toLowerCase();
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || headers.get(want) || '').trim();
  }
  const match = Object.keys(headers).find((key) => String(key).toLowerCase() === want);
  return String(match ? headers[match] : '').trim();
}

function isLocalEmulator() {
  if (process.env.VERCEL === '1' || String(process.env.VERCEL_ENV || '') === 'production') {
    return false;
  }
  return Boolean(String(process.env.FIRESTORE_EMULATOR_HOST || '').trim());
}

/**
 * Server-verifiable portal boundary.
 * Production: Firebase App Check token whose app_id equals FIREBASE_WEB_APP_ID.
 * Emulator: EMU_PORTAL_PROOF (not the client surface header).
 */
export async function assertPortalStoreroomRequest(req, user) {
  assertWebStoreroomManagementAccess(user, canManageCatalog, req.headers);
  const headers = req.headers || {};
  if (isLocalEmulator()) {
    const expected = String(process.env.EMU_PORTAL_PROOF || '').trim();
    const proof = headerLookup(headers, PORTAL_PROOF_HEADER);
    if (!expected || proof !== expected) {
      const err = new Error(PORTAL_ATTESTATION_REQUIRED);
      err.status = 403;
      err.code = 'portal-attestation';
      throw err;
    }
    return { mode: 'emulator-proof' };
  }

  // Production never honors emulator portal proof.
  if (headerLookup(headers, PORTAL_PROOF_HEADER)) {
    const err = new Error(PORTAL_ATTESTATION_REQUIRED);
    err.status = 403;
    err.code = 'portal-attestation';
    throw err;
  }

  const webAppId = String(process.env.FIREBASE_WEB_APP_ID || '').trim();
  if (!webAppId) {
    const err = new Error(
      'FIREBASE_WEB_APP_ID is required so storeroom management can verify the registered web App Check application.',
    );
    err.status = 503;
    err.code = 'portal-appcheck-unconfigured';
    throw err;
  }

  const appCheckToken = headerLookup(headers, 'x-firebase-appcheck');
  if (!appCheckToken) {
    const err = new Error(PORTAL_ATTESTATION_REQUIRED);
    err.status = 403;
    err.code = 'portal-attestation';
    throw err;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    const err = new Error('Firebase Admin is not configured');
    err.status = 500;
    throw err;
  }
  const { getAppCheck } = await import('firebase-admin/app-check');
  let decoded;
  try {
    decoded = await getAppCheck(app).verifyToken(appCheckToken);
  } catch {
    const err = new Error(PORTAL_ATTESTATION_REQUIRED);
    err.status = 403;
    err.code = 'portal-attestation';
    throw err;
  }
  const tokenAppId = String(decoded?.appId || decoded?.app_id || '').trim();
  if (tokenAppId !== webAppId) {
    const err = new Error('App Check token is not the registered Infinity Home web application.');
    err.status = 403;
    err.code = 'portal-app-mismatch';
    throw err;
  }
  return { mode: 'app-check', appId: tokenAppId };
}

export function surfaceHeaderPresent(headers) {
  return Boolean(headerLookup(headers, WEB_STOREROOM_SURFACE_HEADER));
}
