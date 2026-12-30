/**
 * Form-math + production adapter persistence for storeroom opening quantities.
 * Uses the same helpers as CarpentryWarehouseStockPage submitCreate.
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

import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';

const results = [];
function rec(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const { firestoreDb, firebaseAuth } = await import('../src/firebase.js');
await signInWithEmailAndPassword(firebaseAuth, 'emu@test.local', 'EmulatorTest1!');
const { applyStoreroomStockOpsAtomic } = await import('../src/db/firestoreAdapter.js');
const { docIdForTable } = await import('../src/db/docIds.js');
const {
  applyPresetToPackaging,
  PACKAGING_PRESETS,
  unitsFromPackagingEntry,
  buildStoreroomOpeningPayload,
} = await import('../src/utils/storeroomPackaging.js');

const loc1 = 'emu-carpentry-wh-1';
const loc2 = 'emu-carpentry-wh-2';
const run = `qty${Date.now()}`;

async function readInv(aid, loc) {
  const id = docIdForTable('warehouse_assembly_inventory', { assembly_id: aid, location_id: loc });
  const snap = await getDoc(doc(firestoreDb, 'warehouse_assembly_inventory', id));
  return snap.exists() ? snap.data() : null;
}

async function open(aid, loc, qty, op) {
  const { error } = await applyStoreroomStockOpsAtomic({
    operationId: op,
    action: 'receive',
    fingerprint: op,
    keys: [{ assemblyId: aid, locationId: loc }],
    compute: () => ({ moves: [{ assemblyId: aid, locationId: loc, delta: qty }] }),
  });
  if (error) throw new Error(error.message || String(error));
}

function expectUnits(label, pkg, entry, expected, uom) {
  let got;
  let err = '';
  try {
    got = unitsFromPackagingEntry(pkg, entry, { uom });
  } catch (e) {
    err = e.message;
  }
  rec(label, got === expected && !err, `got=${got} expected=${expected} err=${err}`);
  return got;
}

const units = applyPresetToPackaging({}, PACKAGING_PRESETS.INDIVIDUAL_UNITS);
expectUnits('form individual 250', units, { loose: 250 }, 250, 'pcs');
expectUnits('form explicit zero', units, { loose: 0 }, 0, 'pcs');
let blankErr = false;
try {
  unitsFromPackagingEntry(units, { loose: '' }, { uom: 'pcs' });
} catch {
  blankErr = true;
}
rec('form blank quantity rejected', blankErr);

const packets = applyPresetToPackaging({}, PACKAGING_PRESETS.PACKETS_UNITS);
packets.levels[0].child_count = 50;
expectUnits('form packets 10x50+5', packets, { packets: 10, loose: 5 }, 505, 'pcs');

const boxes = applyPresetToPackaging({}, PACKAGING_PRESETS.BOXES_UNITS);
boxes.levels[0].child_count = 24;
expectUnits('form boxes 4x24', boxes, { boxes: 4 }, 96, 'pcs');

const boxPkt = applyPresetToPackaging({}, PACKAGING_PRESETS.BOXES_PACKETS_UNITS);
boxPkt.levels[0].child_count = 10;
boxPkt.levels[1].child_count = 10;
expectUnits('form boxes+packets 2055', boxPkt, { boxes: 20, packets: 5, loose: 5 }, 2055, 'pcs');

const mixed = applyPresetToPackaging({}, PACKAGING_PRESETS.BOXES_PACKETS_UNITS);
mixed.levels[0].child_count = 20;
mixed.levels[1].child_count = 50;
const mixedPayload = buildStoreroomOpeningPayload({
  packaging: mixed,
  quantityEntry: 'packaging',
  qty_by_level: { [mixed.levels[0].id]: 5, [mixed.levels[1].id]: 3 },
  loose: 12,
});
const mixedUnits = unitsFromPackagingEntry(mixed, mixedPayload, { uom: 'pcs' });
rec('form mixed packaging 5162', mixedUnits === 5162, `got=${mixedUnits}`);

const bags = applyPresetToPackaging({}, PACKAGING_PRESETS.BAGS_UNITS);
bags.levels[0].child_count = 1;
expectUnits(
  'form variable bags 35+42+28',
  bags,
  { variable_containers: [{ base_qty: 35 }, { base_qty: 42 }, { base_qty: 28 }] },
  105,
  'pcs',
);

expectUnits('form fractional metres 157.5', units, { loose: 157.5 }, 157.5, 'm');

try {
  const aid250 = `u250-${run}`;
  await open(aid250, loc1, 250, `op-250-${run}`);
  const row250 = await readInv(aid250, loc1);
  rec('persist 250 loc1', row250?.quantity === 250, `qty=${row250?.quantity}`);

  const aid0 = `u0-${run}`;
  await open(aid0, loc1, 0, `op-0-${run}`);
  rec('explicit zero persist', (await readInv(aid0, loc1))?.quantity === 0);

  const aid505 = `p505-${run}`;
  await open(aid505, loc1, 505, `op-505-${run}`);
  rec('persist 505', (await readInv(aid505, loc1))?.quantity === 505);

  const aid96 = `b96-${run}`;
  await open(aid96, loc1, 96, `op-96-${run}`);
  rec('persist 96', (await readInv(aid96, loc1))?.quantity === 96);

  const aid2055 = `bp-${run}`;
  await open(aid2055, loc1, 2055, `op-2055-${run}`);
  rec('persist 2055', (await readInv(aid2055, loc1))?.quantity === 2055);

  const aidMix = `mix-${run}`;
  await open(aidMix, loc1, 5162, `op-mix-${run}`);
  rec('persist 5162', (await readInv(aidMix, loc1))?.quantity === 5162);

  const aidBag = `bag-${run}`;
  await open(aidBag, loc1, 105, `op-bag-${run}`);
  rec('persist 105 bags', (await readInv(aidBag, loc1))?.quantity === 105);

  const aidM = `m-${run}`;
  await open(aidM, loc1, 157.5, `op-m-${run}`);
  rec('persist 157.5 m', (await readInv(aidM, loc1))?.quantity === 157.5);

  await open(aid250, loc2, 11, `op-250-b-${run}`);
  rec(
    'two storerooms independent',
    (await readInv(aid250, loc1))?.quantity === 250
      && (await readInv(aid250, loc2))?.quantity === 11,
  );

  const recv = await applyStoreroomStockOpsAtomic({
    operationId: `recv-${run}`,
    action: 'receive',
    fingerprint: `recv-${run}`,
    keys: [{ assemblyId: aid250, locationId: loc1 }],
    compute: () => ({ moves: [{ assemblyId: aid250, locationId: loc1, delta: 5 }] }),
  });
  rec('receive +5', !recv.error && (await readInv(aid250, loc1))?.quantity === 255);

  const corr = await applyStoreroomStockOpsAtomic({
    operationId: `corr-${run}`,
    action: 'correct',
    fingerprint: `corr-${run}`,
    keys: [{ assemblyId: aid250, locationId: loc1 }],
    compute: (qty) => {
      const cur = Number(qty.get(`${aid250}:${loc1}`) || 0);
      return { moves: [{ assemblyId: aid250, locationId: loc1, delta: 40 - cur }] };
    },
  });
  rec('correct to 40', !corr.error && (await readInv(aid250, loc1))?.quantity === 40);

  const z = await applyStoreroomStockOpsAtomic({
    operationId: `zero-${run}`,
    action: 'correct',
    fingerprint: `zero-${run}`,
    keys: [{ assemblyId: aid250, locationId: loc1 }],
    compute: (qty) => {
      const cur = Number(qty.get(`${aid250}:${loc1}`) || 0);
      return { moves: [{ assemblyId: aid250, locationId: loc1, delta: -cur }] };
    },
  });
  rec('correct to zero', !z.error && (await readInv(aid250, loc1))?.quantity === 0);

  await open(aid250, loc1, 20, `reopen-${run}`);
  const dup = await applyStoreroomStockOpsAtomic({
    operationId: `reopen-${run}`,
    action: 'receive',
    fingerprint: `reopen-${run}`,
    keys: [{ assemblyId: aid250, locationId: loc1 }],
    compute: () => ({ moves: [{ assemblyId: aid250, locationId: loc1, delta: 20 }] }),
  });
  rec('duplicate opening id does not double', dup.data?.duplicate === true && (await readInv(aid250, loc1))?.quantity === 20);

  const bom = await applyStoreroomStockOpsAtomic({
    operationId: `bom-${run}`,
    action: 'deduct',
    fingerprint: `bom-${run}`,
    keys: [{ assemblyId: aid250, locationId: loc1 }],
    compute: () => ({ moves: [{ assemblyId: aid250, locationId: loc1, delta: -3 }] }),
  });
  rec('production deduct -3', !bom.error && (await readInv(aid250, loc1))?.quantity === 17);
} catch (err) {
  rec('quantity persistence harness', false, err?.stack || err?.message || String(err));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nPortal quantity suite: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
