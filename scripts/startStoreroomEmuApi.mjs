/**
 * Local-only HTTP adapter for carpentry-catalog + warehouse-mobile
 * against the demo Firestore/Auth/Storage emulators.
 */
process.env.REACT_APP_FIREBASE_EMULATOR = '1';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:19199';
process.env.GCLOUD_PROJECT = 'demo-ih-273-release';
process.env.GOOGLE_CLOUD_PROJECT = 'demo-ih-273-release';
process.env.REACT_APP_FIREBASE_PROJECT_ID = 'demo-ih-273-release';
process.env.FIREBASE_STORAGE_BUCKET = 'demo-ih-273-release.appspot.com';
process.env.EMU_PORTAL_PROOF = process.env.EMU_PORTAL_PROOF || 'ih-emu-portal-2746';
delete process.env.FIREBASE_SERVICE_ACCOUNT;
delete process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.EMU_API_PORT || 3101);
const HOST = '127.0.0.1';
const DEMO = 'demo-ih-273-release';

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-ih-client-surface, x-ih-portal-proof, x-firebase-appcheck, x-vercel-protection-bypass',
  );
}

function wrapRes(res) {
  const api = {
    headersSent: false,
    statusCode: 200,
    setHeader: (k, v) => res.setHeader(k, v),
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      if (this.headersSent) return;
      this.headersSent = true;
      res.statusCode = this.statusCode;
      cors(res);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(body));
    },
    end(chunk) {
      if (this.headersSent) return;
      this.headersSent = true;
      res.statusCode = this.statusCode;
      cors(res);
      res.end(chunk);
    },
  };
  return api;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function loadProposedRules() {
  const proposed = fs.readFileSync(path.join(ROOT, 'firestore.production-proposed.rules'), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'emulator', 'firestore.rules'), proposed);
  const storageProposed = fs.readFileSync(path.join(ROOT, 'storage.production-proposed.rules'), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'emulator', 'storage.rules'), storageProposed);
}

const carpentryCatalog = (await import('../server/handlers/carpentry-catalog.js')).default;
const warehouseMobile = (await import('../server/handlers/warehouse-mobile.js')).default;
const { getFirebaseAdminApp } = await import('../server/lib/firebaseAdmin.js');

const adminApp = getFirebaseAdminApp();
if (!adminApp) {
  console.error('[emu-api] FAIL CLOSED: Admin SDK did not bind to emulator');
  process.exit(2);
}
if (adminApp.options?.projectId && adminApp.options.projectId !== DEMO) {
  console.error('[emu-api] FAIL CLOSED: Admin project is', adminApp.options.projectId);
  process.exit(2);
}

await loadProposedRules();
try {
  const emuUser = await admin.auth().getUserByEmail('emu@test.local');
  await admin.firestore().collection('app_login_access').doc(emuUser.uid).set({
    uid: emuUser.uid,
    email: 'emu@test.local',
    login_enabled: true,
    mobile_access: {
      warehouse_production_kiosk: 'allow',
      warehouse_production_app: 'allow',
      carpentry_workshop_app: 'allow',
      painting_workshop_app: 'allow',
    },
  }, { merge: true });
  console.log('[emu-api] workshop grants merged for', emuUser.uid);
} catch (err) {
  console.warn('[emu-api] workshop grant seed skipped:', err.message || err);
}
console.log('[emu-api] Admin bound to', DEMO, 'FIRESTORE_EMULATOR_HOST=', process.env.FIRESTORE_EMULATOR_HOST);

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;
  const adminAction = url.searchParams.get('adminAction');
  try {
    if (pathname === '/health') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        ok: true,
        projectId: DEMO,
        firestoreHost: process.env.FIRESTORE_EMULATOR_HOST,
        implementation: 'server/handlers/carpentry-catalog.js + server/handlers/warehouse-mobile.js',
      }));
      return;
    }
    const body = req.method === 'POST' ? await readBody(req) : {};
    const fakeReq = {
      method: req.method,
      headers: req.headers,
      body,
      query: Object.fromEntries(url.searchParams.entries()),
    };
    const fakeRes = wrapRes(res);
    if (
      pathname === '/api/admin'
      && (adminAction === 'carpentry-catalog' || pathname.endsWith('carpentry-catalog'))
    ) {
      await carpentryCatalog(fakeReq, fakeRes);
      if (!fakeRes.headersSent) fakeRes.status(500).json({ ok: false, error: 'handler produced no response' });
      return;
    }
    if (pathname === '/api/warehouse-mobile') {
      await warehouseMobile(fakeReq, fakeRes);
      if (!fakeRes.headersSent) fakeRes.status(500).json({ ok: false, error: 'handler produced no response' });
      return;
    }
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'not found' }));
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = err.status || 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: err.message || 'emu-api failed' }));
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[emu-api] http://${HOST}:${PORT}  TEST ENVIRONMENT — DEMO PROJECT ONLY`);
});
