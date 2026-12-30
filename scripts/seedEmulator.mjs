/**
 * Emulator-only synthetic business. Refuses unless demo-ih-273-release
 * and local emulator hosts are verified. Idempotent stable document IDs.
 */
process.env.REACT_APP_FIREBASE_EMULATOR = '1';
process.env.REACT_APP_FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:19199';
process.env.GCLOUD_PROJECT = 'demo-ih-273-release';
process.env.GOOGLE_CLOUD_PROJECT = 'demo-ih-273-release';
process.env.REACT_APP_FIREBASE_PROJECT_ID = 'demo-ih-273-release';
process.env.REACT_APP_API_BASE = '';
delete process.env.REACT_APP_FORCE_API;

import { signInAnonymously, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';

const DEMO = 'demo-ih-273-release';
const HOST = '127.0.0.1';
const FS_PORT = 18088;
const AUTH_PORT = 19099;
const ST_PORT = 19199;

function fail(msg) {
  console.error('[seed:emulator] REFUSED:', msg);
  process.exit(2);
}

async function assertEmulator() {
  if (process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production') {
    fail('Vercel/production is not allowed.');
  }
  const fsHost = String(process.env.FIRESTORE_EMULATOR_HOST || '');
  if (fsHost !== `${HOST}:${FS_PORT}`) {
    fail(`FIRESTORE_EMULATOR_HOST must be ${HOST}:${FS_PORT} (got ${fsHost || '(empty)'})`);
  }
  const fsRoot = await fetch(`http://${HOST}:${FS_PORT}/`).catch(() => null);
  if (!fsRoot) fail('Firestore emulator HTTP is not reachable.');
  const list = await fetch(
    `http://${HOST}:${FS_PORT}/emulator/v1/projects/${DEMO}/databases/(default)/documents`,
  ).catch(() => null);
  if (!list) fail(`Firestore emulator project ${DEMO} is not reachable.`);
  if (list.status >= 500) {
    fail(`Firestore emulator project ${DEMO} HTTP ${list.status}`);
  }
  const auth = await fetch(`http://${HOST}:${AUTH_PORT}/`).catch(() => null);
  if (!auth) fail('Auth emulator is not reachable.');
  const st = await fetch(`http://${HOST}:${ST_PORT}/storage/v1/b`).catch(() => null);
  if (!st) fail('Storage emulator is not reachable.');
}

await assertEmulator();

const portalEmail = 'emu@test.local';
const portalPassword = 'EmulatorTest1!';
const signup = await fetch(
  `http://${HOST}:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: portalEmail,
      password: portalPassword,
      returnSecureToken: true,
    }),
  },
);
const signupBody = await signup.json().catch(() => ({}));
if (!signup.ok && !/EMAIL_EXISTS/i.test(String(signupBody?.error?.message || ''))) {
  fail(`could not create portal user: ${JSON.stringify(signupBody)}`);
}

const { firestoreDb, firebaseAuth } = await import('../src/firebase.js');
await signInWithEmailAndPassword(firebaseAuth, portalEmail, portalPassword).catch(async () => {
  await signInAnonymously(firebaseAuth);
});
const claimRes = await fetch(
  `http://${HOST}:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/projects/${DEMO}/accounts:update?key=fake-api-key`,
  {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({
      localId: firebaseAuth.currentUser.uid,
      customAttributes: JSON.stringify({ ihRole: 'owner' }),
    }),
  },
);
if (!claimRes.ok) fail(`could not set seed owner role: ${await claimRes.text()}`);
await firebaseAuth.currentUser.getIdToken(true);

const FACTORY_ID = '39ffaa82-8aee-4a33-8de8-06584cbaffcf';
const locations = [
  { id: 'emu-carpentry-wh-1', name: 'Carpentry Warehouse 1', footprint_m3: 120 },
  { id: 'emu-carpentry-wh-2', name: 'Carpentry Warehouse 2', footprint_m3: 80 },
  { id: 'emu-carpentry-wh-3', name: 'Carpentry Warehouse 3', footprint_m3: 60 },
  { id: 'emu-floor-1', name: 'Warehouse Floor 1' },
  { id: 'emu-floor-2', name: 'Warehouse Floor 2' },
  { id: 'emu-farm-wh-1', name: 'Farm Warehouse 1' },
  { id: 'emu-pep', name: 'PEP' },
  { id: 'emu-lubambe', name: 'Lubambe' },
  { id: FACTORY_ID, name: 'Factory Warehouse' },
];

const uoms = [
  { id: 'emu-uom-pcs', code: 'pcs', name: 'Pieces' },
  { id: 'emu-uom-m', code: 'm', name: 'Metres' },
  { id: 'emu-uom-kg', code: 'kg', name: 'Kilograms' },
  { id: 'emu-uom-bag', code: 'bag', name: 'Bag' },
];

const packagingBoxes = {
  version: 2,
  kind: 'boxes_packets_units',
  levels: [
    { id: 'box', name: 'Box', child_count: 10 },
    { id: 'packet', name: 'Packet', child_count: 10 },
    { id: 'unit', name: 'Unit', child_count: 1 },
  ],
};

const assemblies = [
  {
    id: 'emu-mat-plywood',
    name: 'SYN-Plywood sheet',
    family_sku: 'SYN-PLY-001',
    metadata: {
      storeroom: {
        is_storeroom_material: true,
        country_of_origin: 'ZM',
        uom: 'pcs',
        packaging: packagingBoxes,
      },
    },
  },
  {
    id: 'emu-prod-chair-parent',
    name: 'SYN-Chair family',
    family_sku: 'SYN-CHAIR',
    metadata: { storeroom: { is_storeroom_material: false } },
  },
  {
    id: 'emu-prod-chair-a',
    name: 'SYN-Chair Oak',
    family_sku: 'SYN-CHAIR-OAK',
    parent_id: 'emu-prod-chair-parent',
    metadata: {
      storeroom: {
        country_of_origin: 'ZA',
        uom: 'pcs',
        packaging: { version: 2, kind: 'bags', levels: [{ id: 'bag', name: 'Bag', child_count: 0 }] },
      },
    },
  },
  {
    id: 'emu-prod-chair-b',
    name: 'SYN-Chair Teak',
    family_sku: 'SYN-CHAIR-TEAK',
    parent_id: 'emu-prod-chair-parent',
    metadata: { storeroom: { country_of_origin: 'TZ', uom: 'pcs' } },
  },
  {
    id: 'emu-prod-chair-c',
    name: 'SYN-Chair Pine',
    family_sku: 'SYN-CHAIR-PINE',
    parent_id: 'emu-prod-chair-parent',
    metadata: { storeroom: { country_of_origin: 'MW', uom: 'm' } },
  },
];

for (const loc of locations) {
  await setDoc(doc(firestoreDb, 'locations', loc.id), {
    id: loc.id,
    name: loc.name,
    metadata: {
      emulator_seed: true,
      ...(loc.footprint_m3 ? { footprint_m3: loc.footprint_m3 } : {}),
    },
  });
}
for (const u of uoms) {
  await setDoc(doc(firestoreDb, 'warehouse_material_uoms', u.id), {
    ...u,
    emulator_seed: true,
  });
}
for (const a of assemblies) {
  await setDoc(doc(firestoreDb, 'warehouse_assemblies', a.id), {
    ...a,
    updated_at: new Date().toISOString(),
    emulator_seed: true,
  });
}

const inventory = [
  { assembly_id: 'emu-mat-plywood', location_id: 'emu-carpentry-wh-1', quantity: 40 },
  { assembly_id: 'emu-mat-plywood', location_id: 'emu-carpentry-wh-2', quantity: 12 },
  { assembly_id: 'emu-prod-chair-a', location_id: 'emu-floor-1', quantity: 5 },
  { assembly_id: 'emu-prod-chair-a', location_id: 'emu-farm-wh-1', quantity: 2 },
];

const { docIdForTable } = await import('../src/db/docIds.js');
for (const row of inventory) {
  const id = docIdForTable('warehouse_assembly_inventory', row);
  await setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', id), {
    ...row,
    revision: 1,
    physical_occupancy_m3: 0,
    emulator_seed: true,
  });
}

await setDoc(doc(firestoreDb, 'emulator_seed_meta', 'business'), {
  project: DEMO,
  seeded_at: new Date().toISOString(),
  synthetic: true,
});

console.log('[seed:emulator] OK — synthetic locations, UOMs, products, packaging, inventory');
console.log('[seed:emulator] project', DEMO, 'locations', locations.length, 'assemblies', assemblies.length);
console.log('[seed:emulator] portal login (Auth emulator only):', portalEmail);
process.exit(0);
