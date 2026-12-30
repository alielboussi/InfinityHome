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
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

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
} = await import('../src/utils/storeroomPackaging.js');
const { docIdForTable } = await import('../src/db/docIds.js');
const { signInAnonymously: anon } = { signInAnonymously };

await anon(firebaseAuth);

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
  const histFail = await applyStoreroomStockOpsAtomic({
    operationId: `hist-fail-${run}`,
    action: 'deduct',
    fingerprint: `hist-fail-${run}`,
    keys: [{ assemblyId: histAid, locationId: loc }],
    relatedGets: [{ table: 'warehouse_assemblies', id: histAid, key: 'asm' }],
    compute: () => ({
      moves: [{ assemblyId: histAid, locationId: loc, delta: -5 }],
      relatedSets: [{
        table: 'warehouse_assemblies',
        id: histAid,
        data: { metadata: { note: 'old-client-strip' } },
      }],
    }),
  });
  const histRow = await readQty(histAid);
  const histAsm = await getDoc(doc(firestoreDb, 'warehouse_assemblies', histAid));
  rec(
    'rollback when packaging strip in same transaction',
    Boolean(histFail.error) && histRow?.quantity === 50
      && histAsm.data()?.metadata?.storeroom?.packaging?.version >= 2,
    `err=${histFail.error?.message || ''} qty=${histRow?.quantity}`,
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

  await signOut(firebaseAuth);
  let unauthDenied = false;
  try {
    await setDoc(doc(firestoreDb, 'warehouse_assembly_inventory', `unauth-${run}`), {
      assembly_id: 'x',
      location_id: loc,
      quantity: 9,
    });
  } catch {
    unauthDenied = true;
  }
  rec('unauthenticated inventory write denied', unauthDenied);
  await signInAnonymously(firebaseAuth);

  let stripDenied = false;
  try {
    await updateDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
      metadata: { hijacked: true },
    });
  } catch {
    stripDenied = true;
  }
  const stillPkg = await getDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid));
  rec(
    'old client metadata replace cannot drop v2 packaging',
    stripDenied && stillPkg.data()?.metadata?.storeroom?.packaging?.version >= 2,
  );

  await setDoc(doc(firestoreDb, 'sales', `sale-${run}`), { id: `sale-${run}`, total: 1 });
  rec('authorized sales/POS write', true);
  await setDoc(doc(firestoreDb, 'stock_periods', `sp-${run}`), { id: `sp-${run}`, status: 'open' });
  rec('authorized stocktake period write', true);

  await updateDoc(doc(firestoreDb, 'warehouse_assemblies', pkgAid), {
    metadata: mergeAssemblyMetadataPreservingStoreroomPackaging(
      stillPkg.data()?.metadata,
      { painting: { notes: 'authorized' } },
    ),
  });
  rec('authorized packaging-preserving assembly update', true);
} catch (err) {
  rec('emulator adapter harness', false, err?.stack || err?.message || String(err));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nAdapter emulator suite: ${results.length - failed.length}/${results.length} passed`);
if (emuChild) {
  try { emuChild.kill(); } catch {}
}
process.exit(failed.length ? 1 : 0);
