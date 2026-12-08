import admin from 'firebase-admin';
import { getFirebaseAdminApp } from './firebaseAdmin.js';
import { getFirestore } from './firestoreDb.js';
import { defaultMobileAccessGrant, normalizeMobileAccessGrant } from './mobileAccessDefaults.js';
import {
  buildMobileScreenAccessRow,
  PRODUCTION_LOGIN_ACCESS_ADMIN_EMAIL,
} from '../../src/mobile/mobileAccessManifest.js';

const COLLECTION = 'app_login_access';
const BLOCKED_EMAIL_COLLECTION = 'app_login_blocked_emails';
const PROTECTED_EMAILS = new Set([PRODUCTION_LOGIN_ACCESS_ADMIN_EMAIL]);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function disabledError() {
  const error = new Error('Your account has been disabled. Contact an administrator.');
  error.status = 403;
  error.code = 'login_disabled';
  return error;
}

export function isLoginAccessAdmin(email) {
  return normalizeEmail(email) === PRODUCTION_LOGIN_ACCESS_ADMIN_EMAIL;
}

export async function getLoginAccessRecord(uid, emailFallback = '') {
  const db = getFirestore();
  if (!db) return null;
  try {
    if (uid) {
      const snap = await db.collection(COLLECTION).doc(String(uid)).get();
      if (snap.exists) return { id: snap.id, ...snap.data() };
    }
    const normEmail = normalizeEmail(emailFallback);
    if (normEmail) {
      const qSnap = await db.collection(COLLECTION).where('email', '==', normEmail).limit(1).get();
      if (!qSnap.empty) {
        const docSnap = qSnap.docs[0];
        return { id: docSnap.id, ...docSnap.data() };
      }
    }
  } catch (err) {
    console.warn('[loginAccess] getLoginAccessRecord failed:', err?.message || err);
  }
  return null;
}

export async function isLoginEmailBlocked(email) {
  const db = getFirestore();
  const norm = normalizeEmail(email);
  if (!db || !norm) return false;
  try {
    const snap = await db.collection(BLOCKED_EMAIL_COLLECTION).doc(norm).get();
    return snap.exists;
  } catch (err) {
    console.warn('[loginAccess] isLoginEmailBlocked failed:', err?.message || err);
    return false;
  }
}

export async function listLoginAccessRecords() {
  const db = getFirestore();
  if (!db) return [];
  const snap = await db.collection(COLLECTION).get();
  return snap.docs
    .map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    }))
    .sort((a, b) => String(a.email || '').localeCompare(String(b.email || ''), undefined, { sensitivity: 'base' }));
}

export async function setLoginAccessEnabled({
  uid,
  loginEnabled,
  actorEmail,
}) {
  const db = getFirestore();
  if (!db || !uid) throw new Error('User id is required.');

  const ref = db.collection(COLLECTION).doc(String(uid));
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error('User has not signed in yet. They must log in once before access can be managed.');
  }

  const email = normalizeEmail(existing.data()?.email);
  if (PROTECTED_EMAILS.has(email)) {
    if (loginEnabled === false) {
      throw new Error('This administrator account cannot be disabled.');
    }
    const now = new Date().toISOString();
    await ref.set({
      updated_at: now,
      updated_by: normalizeEmail(actorEmail) || null,
    }, { merge: true });
    const updated = await ref.get();
    return { id: updated.id, ...updated.data() };
  }

  const now = new Date().toISOString();
  await ref.set({
    login_enabled: Boolean(loginEnabled),
    updated_at: now,
    updated_by: normalizeEmail(actorEmail) || null,
  }, { merge: true });

  const updated = await ref.get();
  return { id: updated.id, ...updated.data() };
}

/**
 * Register user on first auth and block disabled accounts.
 * Called after Firebase token verification.
 */
export async function assertLoginAllowed(authUser) {
  const uid = String(authUser?.id || authUser?.uid || '').trim();
  const email = normalizeEmail(authUser?.email);
  if (!uid || !email) {
    const error = new Error('Authenticated account has no usable identity.');
    error.status = 401;
    throw error;
  }

  const db = getFirestore();
  if (!db) return { uid, email, login_enabled: true };

  const displayName = authUser?.user_metadata?.full_name
    || authUser?.user_metadata?.name
    || authUser?.full_name
    || authUser?.displayName
    || null;

  try {
    if (await isLoginEmailBlocked(email)) {
      throw disabledError();
    }

    const ref = db.collection(COLLECTION).doc(uid);
    const snap = await ref.get();
    const now = new Date().toISOString();

    if (!snap.exists) {
      const byEmail = await getLoginAccessRecord(null, email);
      const inheritedAccess = byEmail?.id && byEmail.id !== uid && byEmail.mobile_access
        ? normalizeMobileAccessGrant(byEmail.mobile_access, email)
        : defaultMobileAccessGrant();
      const inheritedDisplayName = byEmail?.mobile_display_name || byEmail?.display_name || null;
      await ref.set({
        uid,
        email,
        display_name: displayName || byEmail?.display_name || null,
        mobile_display_name: inheritedDisplayName,
        login_enabled: byEmail?.login_enabled !== false,
        created_at: now,
        updated_at: now,
        last_seen_at: now,
        mobile_access: inheritedAccess,
      });
      if (byEmail?.login_enabled === false || byEmail?.access_revoked === true) {
        throw disabledError();
      }
      return { uid, email, login_enabled: true };
    }

    const data = snap.data() || {};
    if (data.login_enabled === false || data.access_revoked === true) {
      throw disabledError();
    }

    const patch = {
      email,
      last_seen_at: now,
      updated_at: now,
    };
    if (!data.display_name_locked) {
      patch.display_name = displayName || data.display_name || null;
    }
    if (!data.mobile_access) {
      patch.mobile_access = defaultMobileAccessGrant();
    }
    await ref.set(patch, { merge: true });

    return { uid, email, login_enabled: true };
  } catch (err) {
    if (err?.status === 403 || err?.code === 'login_disabled') throw err;
    console.error('[loginAccess] Firestore check failed; allowing login:', err?.message || err);
    return { uid, email, login_enabled: true };
  }
}

export async function isLoginAllowedForUid(uid) {
  const record = await getLoginAccessRecord(uid);
  if (!record) return true;
  return record.login_enabled !== false;
}

/**
 * Pre-register a Google sign-in user (no password). They must use the same email in the app.
 */
export async function provisionGoogleLoginUser({
  email,
  displayName,
  actorEmail,
}) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('A valid Google email is required.');
  }

  if (!getFirebaseAdminApp()) {
    throw new Error('Firebase Admin is not configured.');
  }

  let userRecord;
  try {
    userRecord = await admin.auth().getUserByEmail(normalizedEmail);
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') {
      throw err;
    }
    userRecord = await admin.auth().createUser({
      email: normalizedEmail,
      displayName: String(displayName || '').trim() || undefined,
      emailVerified: true,
    });
  }

  const db = getFirestore();
  const now = new Date().toISOString();
  const uid = userRecord.uid;
  if (db) {
    const ref = db.collection(COLLECTION).doc(uid);
    const existing = await ref.get();
    const base = existing.exists ? (existing.data() || {}) : {};
    await ref.set({
      uid,
      email: normalizedEmail,
      display_name: String(displayName || '').trim() || base.display_name || userRecord.displayName || null,
      login_enabled: base.login_enabled !== false,
      mobile_access: base.mobile_access || defaultMobileAccessGrant(),
      created_at: base.created_at || now,
      updated_at: now,
      last_seen_at: base.last_seen_at || null,
      created_by: base.created_by || normalizeEmail(actorEmail) || null,
      auth_provider: 'google',
    }, { merge: true });
    const snap = await ref.get();
    return { id: snap.id, ...snap.data() };
  }

  return {
    id: uid,
    uid,
    email: normalizedEmail,
    display_name: String(displayName || '').trim() || null,
    login_enabled: true,
  };
}

export async function createLoginAccessUser({
  email,
  password,
  displayName,
  actorEmail,
}) {
  const normalizedEmail = normalizeEmail(email);
  const cleanPassword = String(password || '');
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('A valid email is required.');
  }
  if (cleanPassword.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }

  if (!getFirebaseAdminApp()) {
    throw new Error('Firebase Admin is not configured.');
  }

  const userRecord = await admin.auth().createUser({
    email: normalizedEmail,
    password: cleanPassword,
    displayName: String(displayName || '').trim() || undefined,
    emailVerified: false,
  });

  const db = getFirestore();
  const now = new Date().toISOString();
  const uid = userRecord.uid;
  if (db) {
    await db.collection(COLLECTION).doc(uid).set({
      uid,
      email: normalizedEmail,
      display_name: String(displayName || '').trim() || null,
      login_enabled: true,
      created_at: now,
      updated_at: now,
      last_seen_at: null,
      created_by: normalizeEmail(actorEmail) || null,
      mobile_access: defaultMobileAccessGrant(),
    });
    const snap = await db.collection(COLLECTION).doc(uid).get();
    return { id: snap.id, ...snap.data() };
  }

  return {
    id: uid,
    uid,
    email: normalizedEmail,
    display_name: String(displayName || '').trim() || null,
    login_enabled: true,
  };
}

/** Toggle Production app access (and optional Kitwe delivery) without replacing the whole grant. */
export async function patchProductionAppAccess({
  uid,
  warehouseProductionApp,
  kitweSendDelivery,
  mobileDisplayName,
  actorEmail,
}) {
  const db = getFirestore();
  if (!db || !uid) throw new Error('User id is required.');
  const ref = db.collection(COLLECTION).doc(String(uid));
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error('User has not signed in yet.');
  }
  const prior = existing.data()?.mobile_access || defaultMobileAccessGrant();
  const allow = warehouseProductionApp === 'allow' || warehouseProductionApp === true;
  const merged = {
    ...prior,
    warehouse_production_app: allow ? 'allow' : 'deny',
    screens: { ...(prior.screens || {}) },
  };
  if (kitweSendDelivery !== undefined) {
    const kitweAllow = kitweSendDelivery === 'allow' || kitweSendDelivery === true;
    merged.warehouse_production_kitwe = kitweAllow ? 'allow' : 'deny';
    merged.screens.kitwe_send_delivery = buildMobileScreenAccessRow(kitweAllow);
  }
  return updateMobileAccessGrant({
    uid,
    mobileAccess: merged,
    mobileDisplayName,
    actorEmail,
  });
}

export async function setLoginAccessDisplayName({
  uid,
  displayName,
  actorEmail,
}) {
  const db = getFirestore();
  if (!db || !uid) throw new Error('User id is required.');
  const ref = db.collection(COLLECTION).doc(String(uid));
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error('User has not signed in yet.');
  }
  const trimmed = String(displayName || '').trim();
  const now = new Date().toISOString();
  await ref.set({
    display_name: trimmed || null,
    display_name_locked: Boolean(trimmed),
    updated_at: now,
    updated_by: normalizeEmail(actorEmail) || null,
  }, { merge: true });
  const updated = await ref.get();
  return { id: updated.id, ...updated.data() };
}

/**
 * Permanently revoke login: block email, disable Firebase user, remove access record.
 */
export async function deleteLoginAccess({ uid, actorEmail }) {
  const db = getFirestore();
  if (!db || !uid) throw new Error('User id is required.');

  const ref = db.collection(COLLECTION).doc(String(uid));
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error('User has not signed in yet.');
  }

  const data = existing.data() || {};
  const email = normalizeEmail(data.email);
  if (!email) throw new Error('User record has no email.');
  if (PROTECTED_EMAILS.has(email)) {
    throw new Error('This administrator account cannot be removed.');
  }

  const now = new Date().toISOString();
  const actor = normalizeEmail(actorEmail) || null;
  await db.collection(BLOCKED_EMAIL_COLLECTION).doc(email).set({
    email,
    uid: String(uid),
    blocked_at: now,
    blocked_by: actor,
  });

  if (getFirebaseAdminApp()) {
    try {
      await admin.auth().updateUser(String(uid), { disabled: true });
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') {
        console.warn('[loginAccess] deleteLoginAccess: Firebase disable failed:', err?.message || err);
      }
    }
  }

  await ref.delete();

  return { uid: String(uid), email, deleted: true };
}

export async function updateMobileAccessGrant({
  uid,
  mobileAccess,
  mobileDisplayName,
  portalDisplayName,
  actorEmail,
}) {
  const db = getFirestore();
  if (!db || !uid) throw new Error('User id is required.');
  const ref = db.collection(COLLECTION).doc(String(uid));
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error('User has not signed in yet.');
  }
  const now = new Date().toISOString();
  const patch = {
    updated_at: now,
    mobile_access_updated_by: normalizeEmail(actorEmail) || null,
  };
  if (mobileAccess && typeof mobileAccess === 'object') {
    const prior = existing.data()?.mobile_access;
    const mergedAccess = prior && typeof prior === 'object'
      ? {
        ...prior,
        ...mobileAccess,
        screens: {
          ...(prior.screens || {}),
          ...(mobileAccess.screens || {}),
        },
      }
      : mobileAccess;
    patch.mobile_access = normalizeMobileAccessGrant(
      mergedAccess,
      existing.data()?.email,
    );
  }
  if (mobileDisplayName !== undefined) {
    const trimmed = String(mobileDisplayName || '').trim();
    patch.mobile_display_name = trimmed || null;
  }
  if (portalDisplayName !== undefined) {
    const trimmed = String(portalDisplayName || '').trim();
    patch.display_name = trimmed || null;
    patch.display_name_locked = Boolean(trimmed);
  }
  if (!patch.mobile_access && mobileDisplayName === undefined && portalDisplayName === undefined) {
    throw new Error('Nothing to update.');
  }
  await ref.set(patch, { merge: true });
  const updated = await ref.get();
  return { id: updated.id, ...updated.data() };
}
