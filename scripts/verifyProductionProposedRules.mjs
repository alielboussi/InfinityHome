/**
 * Loads firestore.production-proposed.rules into the local emulator (hot reload)
 * and proves client SDK cannot write storeroom stock. Admin SDK still can.
 * Restores emulator/firestore.rules afterward.
 */
process.env.REACT_APP_FIREBASE_EMULATOR = '1';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19099';
process.env.GCLOUD_PROJECT = 'demo-ih-273-release';
process.env.GOOGLE_CLOUD_PROJECT = 'demo-ih-273-release';
process.env.REACT_APP_FIREBASE_PROJECT_ID = 'demo-ih-273-release';

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { signInAnonymously, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import admin from 'firebase-admin';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EMU_RULES = path.join(ROOT, 'emulator', 'firestore.rules');
const PROPOSED = path.join(ROOT, 'firestore.production-proposed.rules');
const original = fs.readFileSync(EMU_RULES, 'utf8');

const results = [];
function rec(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitPort(port, timeoutMs = 120000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`port ${port} not open`));
          return;
        }
        setTimeout(tryOnce, 400);
      });
    };
    tryOnce();
  });
}

let emuChild = null;
try {
  async function portOpen(port) {
    return new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => {
        socket.end();
        resolve(true);
      });
      socket.on('error', () => {
        socket.destroy();
        resolve(false);
      });
    });
  }
  const fsUp = await portOpen(18088);
  const authUp = await portOpen(19099);
  if (!fsUp || !authUp) {
    const only = !fsUp && !authUp ? 'firestore,auth,storage' : (!authUp ? 'auth,storage' : 'firestore,auth,storage');
    emuChild = spawn(
      'npx',
      ['--yes', 'firebase-tools@15.24.0', 'emulators:start', '--only', only, '--project', 'demo-ih-273-release', '--config', path.join('emulator', 'firebase.json')],
      { cwd: ROOT, stdio: 'inherit', shell: true, env: process.env },
    );
  }
  await waitPort(18088);
  await waitPort(19099);
  fs.copyFileSync(PROPOSED, EMU_RULES);
  await sleep(2500);

  if (!admin.apps.length) {
    admin.initializeApp({ projectId: 'demo-ih-273-release' });
  }
  const adb = admin.firestore();

  const { firestoreDb, firebaseAuth } = await import('../src/firebase.js');
  await signInAnonymously(firebaseAuth);

  const loc = 'loc-prod-rules';
  const aid = `asm-sr-${Date.now()}`;
  await adb.collection('warehouse_assemblies').doc(aid).set({
    id: aid,
    name: 'Proposed rules storeroom',
    family_sku: 'PR-001',
    metadata: {
      storeroom: {
        is_storeroom_material: true,
        packaging: { version: 2, levels: [{ id: 'ea', child_count: 1 }] },
      },
    },
  });
  const invId = `${aid}_${loc}`;
  await adb.collection('warehouse_assembly_inventory').doc(invId).set({
    assembly_id: aid,
    location_id: loc,
    quantity: 100,
    inventory_revision: 1,
  });

  const snap = await getDoc(doc(firestoreDb, 'warehouse_assemblies', aid));
  rec('signed-in can read storeroom assembly', snap.exists());

  let unauthReadDenied = false;
  await signOut(firebaseAuth);
  try {
    await getDoc(doc(firestoreDb, 'warehouse_assemblies', aid));
  } catch {
    unauthReadDenied = true;
  }
  rec('unauthenticated assembly read denied', unauthReadDenied);
  await signInAnonymously(firebaseAuth);

  let clientInvDenied = false;
  try {
    await setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', invId), {
      assembly_id: aid,
      location_id: loc,
      quantity: 999,
      inventory_revision: 2,
    }, { merge: true });
  } catch {
    clientInvDenied = true;
  }
  const afterInv = await adb.collection('warehouse_assembly_inventory').doc(invId).get();
  rec(
    'client inventory overwrite denied; qty unchanged',
    clientInvDenied && afterInv.data()?.quantity === 100,
    `qty=${afterInv.data()?.quantity}`,
  );

  let clientSrCreateDenied = false;
  try {
    await setDoc(doc(firestoreDb, 'warehouse_assemblies', `${aid}-new`), {
      metadata: { storeroom: { is_storeroom_material: true } },
    });
  } catch {
    clientSrCreateDenied = true;
  }
  rec('client storeroom assembly create denied', clientSrCreateDenied);

  let pkgStripDenied = false;
  try {
    await updateDoc(doc(firestoreDb, 'warehouse_assemblies', aid), {
      metadata: { hijack: true },
    });
  } catch {
    pkgStripDenied = true;
  }
  const still = await adb.collection('warehouse_assemblies').doc(aid).get();
  rec(
    'client cannot replace v2 packaging on storeroom assembly',
    pkgStripDenied && still.data()?.metadata?.storeroom?.packaging?.version >= 2,
  );

  let opDenied = false;
  try {
    await setDoc(doc(firestoreDb, 'warehouse_stock_operations', `op-${aid}`), { action: 'receive' });
  } catch {
    opDenied = true;
  }
  rec('client stock operation write denied', opDenied);

  await adb.collection('warehouse_assembly_inventory').doc(invId).set({
    assembly_id: aid,
    location_id: loc,
    quantity: 90,
    inventory_revision: 2,
    physical_occupancy: { invalidated: true, inventory_revision: 2, base_qty: 90 },
  }, { merge: true });
  const adminQty = await adb.collection('warehouse_assembly_inventory').doc(invId).get();
  rec('Admin SDK inventory write still works', adminQty.data()?.quantity === 90);

  const floorAid = `floor-${Date.now()}`;
  let floorOk = false;
  try {
    await setDoc(doc(firestoreDb, 'warehouse_assemblies', floorAid), {
      id: floorAid,
      name: 'Floor product',
      metadata: {},
    });
    floorOk = true;
  } catch (e) {
    rec('non-storeroom assembly create (signed-in)', false, e?.message);
  }
  rec('non-storeroom assembly create (signed-in)', floorOk);

  await setDoc(doc(firestoreDb, 'sales', `sale-${aid}`), { total: 1 });
  rec('unrelated sales write still allowed when signed in', true);
} catch (err) {
  rec('proposed-rules harness', false, err?.stack || err?.message || String(err));
} finally {
  fs.writeFileSync(EMU_RULES, original, 'utf8');
  if (emuChild) {
    try { emuChild.kill(); } catch { /* ignore */ }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nProposed production rules: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
