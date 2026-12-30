#!/usr/bin/env node
/**
 * Local-only: Firestore/Auth/Storage emulators + CRA with demo Firebase config.
 * Never loads production REACT_APP_FIREBASE_* into the child process.
 */
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const fs = require('fs');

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

const childEnv = {
  ...process.env,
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
  REACT_APP_VERCEL_BYPASS: '',
  BROWSER: 'none',
};

const envDevLocal = path.join(ROOT, '.env.development.local');
fs.writeFileSync(
  envDevLocal,
  [
    'REACT_APP_FIREBASE_EMULATOR=1',
    `REACT_APP_FIRESTORE_EMULATOR_HOST=${HOST}:${FIRESTORE_PORT}`,
    `REACT_APP_FIREBASE_PROJECT_ID=${DEMO_PROJECT}`,
    'REACT_APP_FIREBASE_API_KEY=demo-local-emulator-not-a-secret',
    'REACT_APP_FIREBASE_AUTH_DOMAIN=localhost',
    'REACT_APP_FIREBASE_STORAGE_BUCKET=demo-ih-273-release.appspot.com',
    'REACT_APP_FIREBASE_MESSAGING_SENDER_ID=0',
    'REACT_APP_FIREBASE_APP_ID=demo-ih-273-release',
    'REACT_APP_API_BASE=',
    'REACT_APP_FORCE_API=',
    '',
  ].join('\n'),
  'utf8',
);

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
  console.log('[start:emulator] Firestore %s:%s  Auth :%s  Storage :%s', HOST, FIRESTORE_PORT, AUTH_PORT, STORAGE_PORT);
  console.log('[start:emulator] TEST ENVIRONMENT — LOCAL DATA ONLY');
  const cra = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['react-scripts', 'start'],
    { cwd: ROOT, env: childEnv, stdio: 'inherit', shell: true },
  );
  const shutdown = () => {
    try { cra.kill(); } catch {}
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
