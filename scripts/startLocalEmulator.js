#!/usr/bin/env node
/**
 * Local-only: Firestore/Auth/Storage emulators + CRA with demo Firebase config.
 * Configuration is passed only via the child process environment.
 * Does not write .env.development.local / .env.local.
 */
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
const FIRESTORE_PORT = 18088;
const AUTH_PORT = 19099;
const STORAGE_PORT = 19199;
const DEMO_PROJECT = 'demo-ih-273-release';

if (process.env.VERCEL === '1' || String(process.env.VERCEL_ENV || '') === 'production') {
  console.error('start:emulator is forbidden in Vercel/production.');
  process.exit(1);
}

function waitPort(port, timeoutMs = 120000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const socket = net.connect({ host: HOST, port }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Emulator port ${port} did not open in time.`));
          return;
        }
        setTimeout(tryOnce, 400);
      });
    };
    tryOnce();
  });
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function assertDemoEmulators() {
  const fsRes = await fetch(`http://${HOST}:${FIRESTORE_PORT}`);
  if (!fsRes.ok && fsRes.status !== 404) {
    throw new Error(`Firestore emulator HTTP ${fsRes.status}`);
  }
  const authRes = await fetch(`http://${HOST}:${AUTH_PORT}`);
  if (!authRes.ok && authRes.status !== 404) {
    throw new Error(`Auth emulator HTTP ${authRes.status}`);
  }
  const stRes = await fetch(`http://${HOST}:${STORAGE_PORT}/storage/v1/b`);
  if (!stRes.ok && stRes.status !== 400 && stRes.status !== 404) {
    throw new Error(`Storage emulator HTTP ${stRes.status}`);
  }
  const list = await fetch(
    `http://${HOST}:${FIRESTORE_PORT}/emulator/v1/projects/${DEMO_PROJECT}/databases/(default)/documents`,
  );
  if (list.status >= 500) {
    throw new Error(`Demo project ${DEMO_PROJECT} not reachable on Firestore emulator (${list.status})`);
  }
}

const childEnv = { ...process.env };
for (const key of Object.keys(childEnv)) {
  if (key.startsWith('REACT_APP_FIREBASE_') || key === 'REACT_APP_API_BASE' || key === 'REACT_APP_FORCE_API'
    || key === 'REACT_APP_VERCEL_BYPASS' || key === 'FIRESTORE_EMULATOR_HOST'
    || key === 'FIREBASE_AUTH_EMULATOR_HOST' || key === 'FIREBASE_STORAGE_EMULATOR_HOST') {
    delete childEnv[key];
  }
}
Object.assign(childEnv, {
  REACT_APP_FIREBASE_EMULATOR: '1',
  REACT_APP_FIRESTORE_EMULATOR_HOST: `${HOST}:${FIRESTORE_PORT}`,
  FIRESTORE_EMULATOR_HOST: `${HOST}:${FIRESTORE_PORT}`,
  FIREBASE_AUTH_EMULATOR_HOST: `${HOST}:${AUTH_PORT}`,
  FIREBASE_STORAGE_EMULATOR_HOST: `${HOST}:${STORAGE_PORT}`,
  GCLOUD_PROJECT: DEMO_PROJECT,
  GOOGLE_CLOUD_PROJECT: DEMO_PROJECT,
  REACT_APP_FIREBASE_PROJECT_ID: DEMO_PROJECT,
  REACT_APP_FIREBASE_API_KEY: 'demo-local-emulator-not-a-secret',
  REACT_APP_FIREBASE_AUTH_DOMAIN: 'localhost',
  REACT_APP_FIREBASE_STORAGE_BUCKET: 'demo-ih-273-release.appspot.com',
  REACT_APP_FIREBASE_MESSAGING_SENDER_ID: '0',
  REACT_APP_FIREBASE_APP_ID: 'demo-ih-273-release',
  REACT_APP_API_BASE: '',
  REACT_APP_FORCE_API: '',
  REACT_APP_EMU_API_BASE: `http://${HOST}:3101`,
  REACT_APP_EMU_PORTAL_PROOF: process.env.EMU_PORTAL_PROOF || 'ih-emu-portal-2746',
  EMU_PORTAL_PROOF: process.env.EMU_PORTAL_PROOF || 'ih-emu-portal-2746',
  BROWSER: 'none',
  PORT: process.env.EMU_PORT || '3001',
});

const emuArgs = [
  '--yes',
  'firebase-tools@15.24.0',
  'emulators:start',
  '--only',
  'firestore,auth,storage',
  '--project',
  DEMO_PROJECT,
  '--config',
  path.join('emulator', 'firebase.json'),
];

(async () => {
  const already = await portOpen(FIRESTORE_PORT);
  let emu;
  if (!already) {
    emu = spawn('npx', emuArgs, { cwd: ROOT, env: childEnv, stdio: 'inherit', shell: true });
    emu.on('exit', (code) => {
      if (code && code !== 0) process.exit(code);
    });
  }
  await waitPort(FIRESTORE_PORT);
  await waitPort(AUTH_PORT);
  await waitPort(STORAGE_PORT);
  await assertDemoEmulators();
  console.log('[start:emulator] Firestore %s:%s  Auth :%s  Storage :%s  project %s',
    HOST, FIRESTORE_PORT, AUTH_PORT, STORAGE_PORT, DEMO_PROJECT);
  console.log('[start:emulator] TEST ENVIRONMENT — LOCAL DATA ONLY');
  const api = spawn(
    process.execPath,
    ['--import', './scripts/registerEsmJsOnly.mjs', 'scripts/startStoreroomEmuApi.mjs'],
    { cwd: ROOT, env: childEnv, stdio: 'inherit' },
  );
  await waitPort(3101, 60000);
  const cra = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['react-scripts', 'start'],
    { cwd: ROOT, env: childEnv, stdio: 'inherit', shell: true },
  );
  const shutdown = () => {
    try { cra.kill(); } catch {}
    try { api.kill(); } catch {}
    try { if (emu) emu.kill(); } catch {}
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  cra.on('exit', (code) => {
    shutdown();
    process.exit(code || 0);
  });
})().catch((err) => {
  console.error('[start:emulator] FAIL CLOSED:', err.message || err);
  process.exit(2);
});
