/**
 * Kitwe portal sets: later Factory→Kitwe accepts credit the set, leftover components remain.
 */
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';
import { KITWE_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import {
  planKitwePortalSetAbsorb,
  isKitwePortalSetRecipeComponent,
} from '../src/utils/kitwePortalSetDeliveryAbsorb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const setId = 'kitwe-set-1';
const tableId = 'table-1';
const chairId = 'chair-1';
const assemblies = [
  { id: setId, name: 'Lounge set', item_kind: 'set', metadata: { kitwe_portal_set: true } },
  { id: tableId, name: 'Table', item_kind: 'product' },
  { id: chairId, name: 'Chair', item_kind: 'product' },
];
const setItems = [
  {
    set_assembly_id: setId,
    location_id: KITWE_LOCATION_ID,
    component_assembly_id: tableId,
    quantity: 1,
  },
  {
    set_assembly_id: setId,
    location_id: KITWE_LOCATION_ID,
    component_assembly_id: chairId,
    quantity: 2,
  },
];

const qty = new Map([
  [tableId, 3],
  [chairId, 5],
]);
const plans = planKitwePortalSetAbsorb({
  assemblies,
  setItems,
  qtyByAssembly: qty,
  receivedIds: [tableId, chairId],
});
assert.equal(plans.length, 1, 'one portal set plan');
assert.equal(plans[0].add_units, 2, '2 complete sets from 3 tables / 5 chairs (2 chairs each)');
assert.equal(plans[0].remainder[tableId], 1, '1 table leftover');
assert.equal(plans[0].remainder[chairId], 1, '1 chair leftover');
assert(isKitwePortalSetRecipeComponent(chairId, assemblies, setItems), 'chair is a portal set component');
assert(!isKitwePortalSetRecipeComponent(setId, assemblies, setItems), 'set itself is not a component');

const accept = fs.readFileSync(path.join(root, 'server/lib/warehouseDeliveryAccept.js'), 'utf8');
assert(
  accept.includes('absorbDeliveredComponentsIntoKitwePortalSets'),
  'Hassan accept must absorb delivered components into existing Kitwe portal sets',
);
const sync = fs.readFileSync(path.join(root, 'server/lib/kitweDeliveryCatalogSync.js'), 'utf8');
assert(
  sync.includes('isKitwePortalSetRecipeComponent'),
  'Kitwe catalog sync must skip recreating portal-set components',
);
const qtyJs = fs.readFileSync(path.join(root, 'src/utils/warehouseSetAssemblyQty.js'), 'utf8');
assert(
  qtyJs.includes('isWarehouseKitShowroomLocation'),
  'Kitwe set qty increase must consume on-hand remainder, not factory leftover reservation',
);

console.log('verifyKitwePortalSetDeliveryAbsorb: ok');
