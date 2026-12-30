/**
 * Exercises production applyStoreroomStockOpsAtomic / packaging commit
 * against the local demo Firestore emulator. No duplicated stock math.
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

import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signInAnonymously, signOut } from 'firebase/auth';
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
function rec(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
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

let emuChild = null;
if (!(await portOpen(18088))) {
  emuChild = spawn(
    'npx',
    [
      '--yes',
      'firebase-tools@15.24.0',
      'emulators:start',
      '--only',
      'firestore,auth,storage',
      '--project',
      'demo-ih-273-release',
      '--config',
      path.join('emulator', 'firebase.json'),
    ],
    { cwd: ROOT, stdio: 'inherit', shell: true, env: process.env },
  );
}
await waitPort(18088);
await waitPort(19099);
await waitPort(19199);

async function setIhRole(role) {
  const uid = firebaseAuth.currentUser.uid;
  const res = await fetch(
    'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/projects/demo-ih-273-release/accounts:update?key=fake-api-key',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({
        localId: uid,
        customAttributes: JSON.stringify({ ihRole: role }),
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`setIhRole ${role} failed: ${await res.text()}`);
  }
  await firebaseAuth.currentUser.getIdToken(true);
}

async function signInAs(role) {
  await signOut(firebaseAuth);
  await signInAnonymously(firebaseAuth);
  await setIhRole(role);
}

const { firestoreDb, firebaseAuth } = await import('../src/firebase.js');
const { applyStoreroomStockOpsAtomic, createFirestoreClient } = await import('../src/db/firestoreAdapter.js');
const { stockKey } = await import('../src/utils/storeroomInventoryAtomic.js');
const { setWarehouseCatalogPersistence } = await import('../src/utils/warehouseCatalogPersistence.js');
const { deductStoreroomBomMaterials } = await import('../server/lib/storeroomBomDeduction.js');
const {
  applyPresetToPackaging,
  PACKAGING_PRESETS,
  mergeAssemblyMetadataPreservingStoreroomPackaging,
  persistPackagingChangeOrThrow,
  packagingFromAssembly,
} = await import('../src/utils/storeroomPackaging.js');
const { docIdForTable } = await import('../src/db/docIds.js');
const { signInAnonymously: anon } = { signInAnonymously };

await anon(firebaseAuth);
await setIhRole('owner');

setWarehouseCatalogPersistence({ applyStoreroomStockOpsAtomic });

const client = createFirestoreClient(() => firebaseAuth);
const loc = 'loc-emu-a';
const run = `emu${Date.now()}`;

async function readQty(aid) {
  const id = docIdForTable('warehouse_assembly_inventory', { assembly_id: aid, location_id: loc });
  const snap = await getDoc(doc(firestoreDb, 'warehouse_assembly_inventory', id));
  return snap.exists() ? snap.data() : null;
}

function deductArgs(aid, opId, amount) {
  return {
    operationId: opId,
    action: 'deduct',
    fingerprint: opId,
    keys: [{ assemblyId: aid, locationId: loc }],
    compute: () => ({
      moves: [{ assemblyId: aid, locationId: loc, delta: -amount }],
    }),
  };
}

try {
  const openAid = `open-${run}`;
  const opened = await applyStoreroomStockOpsAtomic({
    operationId: `op-open-${run}`,
    action: 'receive',
    fingerprint: `op-open-${run}`,
    keys: [{ assemblyId: openAid, locationId: loc }],
    compute: () => ({
      moves: [{ assemblyId: openAid, locationId: loc, delta: 100 }],
    }),
  });
  rec('applyStoreroomStockOpsAtomic opening inventory', opened.data?.inventory?.[0]?.quantity === 100, opened.error?.message);

  const recv = await applyStoreroomStockOpsAtomic({
    operationId: `op-recv-${run}`,
    action: 'receive',
    fingerprint: `op-recv-${run}`,
    keys: [{ assemblyId: openAid, locationId: loc }],
    compute: () => ({
      moves: [{ assemblyId: openAid, locationId: loc, delta: 25 }],
    }),
  });
  rec('receiving stock', recv.data?.inventory?.[0]?.quantity === 125, recv.error?.message);

  const corr = await applyStoreroomStockOpsAtomic({
    operationId: `op-corr-${run}`,
    action: 'correct',
    fingerprint: `op-corr-${run}`,
    keys: [{ assemblyId: openAid, locationId: loc }],
    compute: (qtyMap) => {
      const current = Number(qtyMap.get(stockKey(openAid, loc)) || 0);
      return { moves: [{ assemblyId: openAid, locationId: loc, delta: 90 - current }] };
    },
  });
  rec('correcting stock', corr.data?.inventory?.[0]?.quantity === 90, corr.error?.message);

  const dup = await applyStoreroomStockOpsAtomic({
    operationId: `op-corr-${run}`,
    action: 'correct',
    fingerprint: `op-corr-${run}`,
    keys: [{ assemblyId: openAid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: openAid, locationId: loc, delta: -1 }] }),
  });
  const afterDup = await readQty(openAid);
  rec('duplicate retries', dup.data?.duplicate === true && afterDup?.quantity === 90, `dup=${dup.data?.duplicate} qty=${afterDup?.quantity}`);

  const occ = await applyStoreroomStockOpsAtomic({
    operationId: `op-occ-${run}`,
    action: 'receive',
    fingerprint: `op-occ-${run}`,
    keys: [{ assemblyId: openAid, locationId: loc }],
    compute: () => ({
      moves: [{ assemblyId: openAid, locationId: loc, delta: 1 }],
    }),
  });
  const occRow = await readQty(openAid);
  rec(
    'occupancy calculations / invalidation',
    occ.data && occRow?.physical_occupancy?.invalidated === true && occRow?.quantity === 91,
    `qty=${occRow?.quantity}`,
  );

  const raceAid = `race-${run}`;
  await applyStoreroomStockOpsAtomic({
    operationId: `seed-race-${run}`,
    action: 'receive',
    fingerprint: `seed-race-${run}`,
    keys: [{ assemblyId: raceAid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: raceAid, locationId: loc, delta: 100 }] }),
  });
  const [a80, b80] = await Promise.all([
    applyStoreroomStockOpsAtomic(deductArgs(raceAid, `race-a-${run}`, 80)),
    applyStoreroomStockOpsAtomic(deductArgs(raceAid, `race-b-${run}`, 80)),
  ]);
  const raceRow = await readQty(raceAid);
  const raceOk = [a80, b80].filter((r) => r.data && !r.error).length;
  const raceFail = [a80, b80].filter((r) => r.error).length;
  rec(
    'insufficient-stock race 80+80',
    raceOk === 1 && raceFail === 1 && raceRow?.quantity === 20 && raceRow?.quantity >= 0,
    `ok=${raceOk} fail=${raceFail} qty=${raceRow?.quantity}`,
  );

  const validAid = `valid-${run}`;
  await applyStoreroomStockOpsAtomic({
    operationId: `seed-valid-${run}`,
    action: 'receive',
    fingerprint: `seed-valid-${run}`,
    keys: [{ assemblyId: validAid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: validAid, locationId: loc, delta: 100 }] }),
  });
  const [a40, b40] = await Promise.all([
    applyStoreroomStockOpsAtomic(deductArgs(validAid, `valid-a-${run}`, 40)),
    applyStoreroomStockOpsAtomic(deductArgs(validAid, `valid-b-${run}`, 40)),
  ]);
  const validRow = await readQty(validAid);
  const validOk = [a40, b40].filter((r) => r.data && !r.error).length;
  rec(
    'simultaneous valid 40+40',
    validOk === 2 && validRow?.quantity === 20,
    `ok=${validOk} qty=${validRow?.quantity}`,
  );

  const histAid = `histfail-${run}`;
  await applyStoreroomStockOpsAtomic({
    operationId: `seed-hist-${run}`,
    action: 'receive',
    fingerprint: `seed-hist-${run}`,
    keys: [{ assemblyId: histAid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: histAid, locationId: loc, delta: 50 }] }),
  });
  const v2pkg = applyPresetToPackaging({}, PACKAGING_PRESETS.BOXES_PACKETS_UNITS);
  v2pkg.levels[0].child_count = 10;
  v2pkg.levels[1].child_count = 10;
  await setDoc(doc(firestoreDb, 'warehouse_assemblies', histAid), {
    id: histAid,
    name: 'History rollback',
    metadata: { storeroom: { is_storeroom_material: true, packaging: v2pkg } },
    updated_at: new Date().toISOString(),
  });
  const mergeBefore = await readQty(histAid);
  const mergeAsmBefore = await getDoc(doc(firestoreDb, 'warehouse_assemblies', histAid));
  const mergeOk = await applyStoreroomStockOpsAtomic({
    operationId: `hist-merge-${run}`,
    action: 'deduct',
    fingerprint: `hist-merge-${run}`,
    keys: [{ assemblyId: histAid, locationId: loc }],
    relatedGets: [{ table: 'warehouse_assemblies', id: histAid, key: 'asm' }],
    compute: () => ({
      moves: [{ assemblyId: histAid, locationId: loc, delta: -5 }],
      relatedSets: [{
        table: 'warehouse_assemblies',
        id: histAid,
        data: { metadata: { note: 'permitted-merge' } },
      }],
    }),
  });
  const mergeRow = await readQty(histAid);
  const mergeAsm = await getDoc(doc(firestoreDb, 'warehouse_assemblies', histAid));
  const mergeOp = await getDoc(doc(firestoreDb, 'warehouse_stock_operations', `hist-merge-${run}`));
  rec(
    'TEST A permitted metadata merge keeps packaging and deducts',
    !mergeOk.error
      && mergeBefore?.quantity === 50
      && mergeRow?.quantity === 45
      && mergeAsm.data()?.metadata?.storeroom?.packaging?.version >= 2
      && mergeAsm.data()?.metadata?.note === 'permitted-merge'
      && mergeOp.exists(),
    `beforeQty=${mergeBefore?.quantity} afterQty=${mergeRow?.quantity} err=${mergeOk.error?.message || ''} pkg=${mergeAsm.data()?.metadata?.storeroom?.packaging?.version} note=${mergeAsm.data()?.metadata?.note}`,
  );

  const deniedId = `denied-${run}`;
  const denyBefore = await readQty(histAid);
  const denyAsmBefore = await getDoc(doc(firestoreDb, 'warehouse_assemblies', histAid));
  const denyFail = await applyStoreroomStockOpsAtomic({
    operationId: `hist-deny-${run}`,
    action: 'deduct',
    fingerprint: `hist-deny-${run}`,
    keys: [{ assemblyId: histAid, locationId: loc }],
    relatedGets: [{ table: 'emulator_tx_denied', id: deniedId, key: 'denied' }],
    compute: () => ({
      moves: [{ assemblyId: histAid, locationId: loc, delta: -5 }],
      relatedSets: [{
        table: 'emulator_tx_denied',
        id: deniedId,
        data: { marker: 'should-not-write', n: 99 },
      }],
    }),
  });
  const denyRow = await readQty(histAid);
  const denyRelated = await getDoc(doc(firestoreDb, 'emulator_tx_denied', deniedId));
  const denyOp = await getDoc(doc(firestoreDb, 'warehouse_stock_operations', `hist-deny-${run}`));
  rec(
    'TEST B denied related write rolls back inventory',
    Boolean(denyFail.error)
      && /permission-denied|PERMISSION_DENIED/i.test(String(denyFail.error?.message || denyFail.error?.code || ''))
      && denyBefore?.quantity === denyRow?.quantity
      && Number(denyBefore?.inventory_revision || 0) === Number(denyRow?.inventory_revision || 0)
      && JSON.stringify(denyBefore?.physical_occupancy || null) === JSON.stringify(denyRow?.physical_occupancy || null)
      && !denyRelated.exists()
      && !denyOp.exists(),
    `beforeQty=${denyBefore?.quantity} afterQty=${denyRow?.quantity} beforeRev=${denyBefore?.inventory_revision} afterRev=${denyRow?.inventory_revision} occ=${JSON.stringify(denyRow?.physical_occupancy || null)} relatedExists=${denyRelated.exists()} err=${denyFail.error?.message || ''}`,
  );

  let fieldDeleteDenied = false;
  try {
    await updateDoc(doc(firestoreDb, 'warehouse_assemblies', histAid), {
      'metadata.storeroom.packaging': deleteField(),
    });
  } catch {
    fieldDeleteDenied = true;
  }
  const afterDelete = await getDoc(doc(firestoreDb, 'warehouse_assemblies', histAid));
  rec(
    'explicit packaging field deletion denied',
    fieldDeleteDenied && afterDelete.data()?.metadata?.storeroom?.packaging?.version >= 2,
    `pkg=${afterDelete.data()?.metadata?.storeroom?.packaging?.version}`,
  );

  const pkgAid = `pkg-${run}`;
  await setDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
    id: pkgAid,
    name: 'Emulator material',
    family_sku: `SKU-${run}`,
    metadata: { storeroom: { is_storeroom_material: true } },
    updated_at: new Date().toISOString(),
  });
  const pkg = applyPresetToPackaging({}, PACKAGING_PRESETS.BOXES_PACKETS_UNITS);
  pkg.levels[0].child_count = 10;
  pkg.levels[1].child_count = 10;
  const historyRecord = {
    operation_id: `pkghist-${run}`,
    assembly_id: pkgAid,
    previous: { enabled: false },
    next: pkg,
  };
  const committed = await client.commitPackagingAssemblyAndHistory({
    assemblyId: pkgAid,
    metadata: { storeroom: { is_storeroom_material: true, packaging: pkg } },
    historyRecord,
  });
  const histSnap = await getDoc(doc(firestoreDb, 'warehouse_packaging_history', historyRecord.operation_id));
  rec(
    'commitPackagingAssemblyAndHistory',
    committed?.ok && histSnap.exists(),
    committed?.ok ? '' : String(committed),
  );

  const merged = mergeAssemblyMetadataPreservingStoreroomPackaging(
    { storeroom: { packaging: pkg, packaging_history: [{ operation_id: historyRecord.operation_id }] } },
    { floor2_wip_image_url: 'https://example.invalid/x.png', storeroom: { is_storeroom_material: true } },
  );
  rec(
    'metadata preservation',
    Array.isArray(merged.storeroom.packaging.levels) && merged.storeroom.packaging.levels.length > 0,
  );

  await persistPackagingChangeOrThrow(client, {
    assemblyId: pkgAid,
    metadata: { storeroom: { is_storeroom_material: true, packaging: pkg } },
    historyRecord: {
      operation_id: `pkghist-${run}`,
      assembly_id: pkgAid,
      previous: { enabled: false },
      next: pkg,
    },
  });
  rec('packaging history duplicate persist', true);

  const { error: createErr } = await client.from('warehouse_assemblies').insert({
    id: `stand-${run}`,
    name: 'Standalone emu',
    family_sku: `ST-${run}`,
    metadata: { storeroom: { is_storeroom_material: true }, country_of_origin: 'CN' },
  });
  rec('standalone material creation', !createErr, createErr?.message);

  const { error: varErr } = await client.from('warehouse_assemblies').insert({
    id: `var-${run}`,
    name: 'Variation emu',
    family_sku: `VR-${run}`,
    metadata: {
      storeroom: { is_storeroom_material: true },
      product_group_id: `grp-${run}`,
      country_of_origin: 'TR',
    },
  });
  rec('independent variation creation', !varErr, varErr?.message);

  const bomAid = `bom-${run}`;
  await applyStoreroomStockOpsAtomic({
    operationId: `seed-bom-${run}`,
    action: 'receive',
    fingerprint: `seed-bom-${run}`,
    keys: [{ assemblyId: bomAid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: bomAid, locationId: loc, delta: 40 }] }),
  });
  const locObjs = [{ id: loc, name: 'Carpentry Storeroom 1' }];
  const sb = {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() { return chain; },
        async maybeSingle() { return { data: null, error: null }; },
        then(resolve) {
          if (table === 'warehouse_material_uoms') {
            return Promise.resolve({ data: [{ id: '1', code: 'pcs', label: 'Pieces' }], error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  };
  await deductStoreroomBomMaterials(
    sb,
    [{ material_assembly_id: bomAid, quantity: 7, uom: 'pcs' }],
    1,
    locObjs,
    { stock_op_id: `job-${run}`, preferredStoreroomLocationId: loc },
  );
  const bomRow = await readQty(bomAid);
  rec('BOM deductions', bomRow?.quantity === 33, `qty=${bomRow?.quantity}`);

  const { error: paintErr } = await client.from('warehouse_assemblies').update({
    metadata: mergeAssemblyMetadataPreservingStoreroomPackaging(
      { storeroom: { packaging: pkg } },
      { painting: { notes: 'emu' } },
    ),
  }).eq('id', pkgAid);
  rec('painting material metadata save', !paintErr, paintErr?.message);

  const overwrite = mergeAssemblyMetadataPreservingStoreroomPackaging(
    { storeroom: { packaging: { version: 2, levels: [{ id: 'box' }] } } },
    { name_note: 'legacy client' },
  );
  rec(
    'proposed client merge keeps v2 packaging',
    overwrite.storeroom.packaging.version === 2,
  );

  const stillPkg = await getDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid));
  let stripDenied = false;
  try {
    await updateDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
      metadata: { hijacked: true },
    });
  } catch {
    stripDenied = true;
  }
  rec(
    'old client metadata replace cannot drop v2 packaging',
    stripDenied && stillPkg.data()?.metadata?.storeroom?.packaging?.version >= 2,
  );
  const pkgAidSnap = await getDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid));
  const restoredPkg = packagingFromAssembly({
    ...pkgAidSnap.data(),
    metadata: { hijacked: true },
  });
  rec(
    'packaging_canonical restores config after metadata wipe',
    Boolean(pkgAidSnap.data()?.packaging_canonical) && restoredPkg?.version >= 2,
    `lock=${Boolean(pkgAidSnap.data()?.packaging_lock)} restoredVersion=${restoredPkg?.version}`,
  );

  await updateDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
    metadata: mergeAssemblyMetadataPreservingStoreroomPackaging(
      stillPkg.data()?.metadata,
      { painting: { notes: 'authorized' } },
    ),
  });
  rec('authorized packaging-preserving assembly update', true);

  const invDoc = `role-inv-${run}`;
  const opDoc = `role-op-${run}`;
  const histDoc = `role-hist-${run}`;
  const asmDoc = pkgAid;

  async function tryWrite(label, fn, expectOk) {
    let ok = false;
    let err = '';
    try {
      await fn();
      ok = true;
    } catch (e) {
      err = e?.code || e?.message || String(e);
    }
    rec(`${label} ${expectOk ? 'allowed' : 'denied'}`, expectOk ? ok : !ok, err);
  }

  await signInAs('owner');
  await tryWrite('owner inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', invDoc), {
    assembly_id: 'role', location_id: loc, quantity: 1,
  }), true);
  await tryWrite('owner stock op create', () => setDoc(doc(firestoreDb, 'warehouse_stock_operations', opDoc), {
    id: opDoc, action: 'receive',
  }), true);
  await tryWrite('owner stock op mutate', () => updateDoc(doc(firestoreDb, 'warehouse_stock_operations', opDoc), {
    action: 'tamper',
  }), false);
  await tryWrite('owner packaging history create', () => setDoc(doc(firestoreDb, 'warehouse_packaging_history', histDoc), {
    id: histDoc, assembly_id: asmDoc,
  }), true);
  await tryWrite('owner packaging history mutate', () => updateDoc(doc(firestoreDb, 'warehouse_packaging_history', histDoc), {
    note: 'tamper',
  }), false);
  await tryWrite('owner sales write', () => setDoc(doc(firestoreDb, 'sales', `sale-${run}`), { id: `sale-${run}`, total: 1 }), true);

  await signInAs('receiver');
  await tryWrite('receiver inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-r`), {
    assembly_id: 'role', location_id: loc, quantity: 2,
  }), true);
  await tryWrite('receiver history mutate', () => updateDoc(doc(firestoreDb, 'warehouse_packaging_history', histDoc), {
    note: 'receiver-tamper',
  }), false);

  await signInAs('corrector');
  await tryWrite('corrector inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-c`), {
    assembly_id: 'role', location_id: loc, quantity: 3,
  }), true);

  await signInAs('production');
  await tryWrite('production assembly product edit', () => updateDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
    name: 'hijack-name',
  }), false);
  await tryWrite('production opening inventory create', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-p`), {
    assembly_id: 'role', location_id: loc, quantity: 4,
  }), false);
  await tryWrite('production inventory increase', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', invDoc), {
    assembly_id: 'role', location_id: loc, quantity: 99, inventory_revision: 1,
  }, { merge: true }), false);
  await tryWrite('production inventory deduction', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', invDoc), {
    assembly_id: 'role', location_id: loc, quantity: 0, inventory_revision: 1,
  }, { merge: true }), true);

  await signInAs('receiver');
  await tryWrite('receiver inventory decrease', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-r`), {
    assembly_id: 'role', location_id: loc, quantity: 0, inventory_revision: 1,
  }, { merge: true }), false);
  await tryWrite('legacy qty overwrite without revision bump', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-r`), {
    assembly_id: 'role', location_id: loc, quantity: 999,
  }, { merge: true }), false);

  await signInAs('catalog_readonly');
  await tryWrite('catalog_readonly inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-ro`), {
    assembly_id: 'role', location_id: loc, quantity: 5,
  }), false);
  const catRead = await getDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid));
  rec('catalog_readonly assembly read', catRead.exists());

  await signInAs('employee');
  await tryWrite('unauthorized employee inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `${invDoc}-e`), {
    assembly_id: 'role', location_id: loc, quantity: 6,
  }), false);
  await tryWrite('unauthorized employee stock op create', () => setDoc(doc(firestoreDb, 'warehouse_stock_operations', `${opDoc}-e`), {
    id: `${opDoc}-e`,
  }), false);
  await tryWrite('signed-in employee sales write', () => setDoc(doc(firestoreDb, 'sales', `sale-emp-${run}`), { total: 2 }), true);

  await signOut(firebaseAuth);
  await tryWrite('unauthenticated inventory write', () => setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `unauth-${run}`), {
    assembly_id: 'x', location_id: loc, quantity: 9,
  }), false);

  await signInAs('owner');
  await tryWrite('owner stocktake period write', () => setDoc(doc(firestoreDb, 'stock_periods', `sp-${run}`), {
    id: `sp-${run}`, status: 'open',
  }), true);
} catch (err) {
  rec('emulator adapter harness', false, err?.stack || err?.message || String(err));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nAdapter emulator suite: ${results.length - failed.length}/${results.length} passed`);
if (emuChild) {
  try { emuChild.kill(); } catch {}
}
process.exit(failed.length ? 1 : 0);
