import { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } from 'firebase/app-check';
import { isFirebaseEmulatorMode } from './firebaseEmulatorMode.js';

let appCheck = null;
let started = false;

export function startFirebaseAppCheck(app) {
  if (started) return appCheck;
  started = true;
  if (typeof window === 'undefined') return null;
  if (isFirebaseEmulatorMode()) return null;
  const siteKey = String(process.env.REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY || '').trim();
  if (!siteKey || !app) return null;
  appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
  return appCheck;
}

export async function getPortalAppCheckHeaders() {
  if (isFirebaseEmulatorMode()) return {};
  if (!appCheck) {
    throw new Error('Portal App Check is not initialized. Set REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY.');
  }
  const { token } = await getToken(appCheck, false);
  if (!token) throw new Error('Portal App Check token is unavailable.');
  return { 'X-Firebase-AppCheck': token };
}
