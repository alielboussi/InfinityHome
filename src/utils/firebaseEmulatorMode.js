/** Explicit local Firebase emulator isolation. Never infer production as a fallback. */

export const FIRESTORE_EMULATOR_HOST = '127.0.0.1';
export const FIRESTORE_EMULATOR_PORT = 18088;
export const AUTH_EMULATOR_PORT = 19099;
export const STORAGE_EMULATOR_PORT = 19199;
export const DEMO_FIREBASE_PROJECT_ID = 'demo-ih-273-release';

export const DEMO_FIREBASE_CONFIG = {
  apiKey: 'demo-local-emulator-not-a-secret',
  authDomain: 'localhost',
  projectId: DEMO_FIREBASE_PROJECT_ID,
  storageBucket: 'demo-ih-273-release.appspot.com',
  messagingSenderId: '0',
  appId: 'demo-ih-273-release',
};

function envFlag(name) {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env[name] || '').trim();
}

export function isFirebaseEmulatorMode() {
  // CRA only inlines *static* process.env.REACT_APP_* access.
  return String(process.env.REACT_APP_FIREBASE_EMULATOR || '').trim() === '1';
}

export function isProductionBuild() {
  return process.env.NODE_ENV === 'production'
    && String(process.env.REACT_APP_FIREBASE_EMULATOR || '').trim() !== '1';
}

function browserHost() {
  try {
    if (typeof window === 'undefined') return '';
    return String(window.location.hostname || '').toLowerCase();
  } catch {
    return '';
  }
}

export function isLocalBrowserHost() {
  const host = browserHost();
  return !host || /^(localhost|127\.0\.0\.1)$/i.test(host);
}

/**
 * Fail closed: emulator mode must be explicit, local, demo-project-only,
 * and must never keep production Firebase config.
 */
export function assertEmulatorIsolation() {
  if (!isFirebaseEmulatorMode()) return;
  if (envFlag('NODE_ENV') === 'production' && envFlag('VERCEL') === '1') {
    throw new Error('Firebase emulator mode is forbidden on Vercel/production builds.');
  }
  if (envFlag('VERCEL_ENV') === 'production') {
    throw new Error('Firebase emulator mode is forbidden in production.');
  }
  if (typeof window !== 'undefined' && !isLocalBrowserHost()) {
    throw new Error('Firebase emulator mode is only allowed on localhost.');
  }
  const host = String(process.env.REACT_APP_FIRESTORE_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST || '').trim()
    || `${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}`;
  const okHost = host === `${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}`
    || host === `localhost:${FIRESTORE_EMULATOR_PORT}`;
  if (!okHost) {
    throw new Error(`Firestore emulator host must be ${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}. Got: ${host}`);
  }
  const project = String(process.env.REACT_APP_FIREBASE_PROJECT_ID || '').trim() || DEMO_FIREBASE_PROJECT_ID;
  if (project !== DEMO_FIREBASE_PROJECT_ID && !String(project).startsWith('demo-')) {
    throw new Error('Emulator mode refuses non-demo Firebase project ids.');
  }
}

export function emulatorFirestoreAddress() {
  assertEmulatorIsolation();
  return { host: FIRESTORE_EMULATOR_HOST, port: FIRESTORE_EMULATOR_PORT };
}

/** Localhost using live Firebase/API (not emulator). */
export function isLocalhostLiveDataMode() {
  if (isFirebaseEmulatorMode()) return false;
  if (typeof window === 'undefined') return false;
  if (!isLocalBrowserHost()) return false;
  const base = String(process.env.REACT_APP_API_BASE || '').trim();
  const project = String(process.env.REACT_APP_FIREBASE_PROJECT_ID || '').trim();
  const liveProject = project && project !== DEMO_FIREBASE_PROJECT_ID && !String(project).startsWith('demo-');
  return Boolean(base) || Boolean(liveProject);
}

export function assertExternalSideEffectAllowed(kind) {
  if (!isFirebaseEmulatorMode()) return;
  throw new Error(`TEST ENVIRONMENT — ${kind} is disabled.`);
}
