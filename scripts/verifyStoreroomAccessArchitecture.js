/**
 * Phase 2.7.4.3 — web manage / catalog read-only / workshop deduct-only.
 */
import { canManageCatalog } from '../src/accessControl.js';
import { resolveJobMaterialsStockOpId } from '../server/lib/productionJobMaterials.js';
import {
  STOREROOM_CATALOG_CLIENT_MUTATIONS_DENIED,
  STOREROOM_CATALOG_READONLY_MESSAGE,
  WORKSHOP_STOCK_CREDIT_DENIED_MESSAGE,
  assertWebStoreroomManagementAccess,
  assertWorkshopCannotCreditStoreroomStock,
  denyWarehouseCatalogStoreroomMutation,
  WEB_STOREROOM_SURFACE_HEADER,
  WEB_STOREROOM_SURFACE_VALUE,
  WEB_STOREROOM_SURFACE_REQUIRED_MESSAGE,
} from '../src/utils/storeroomAccessPolicy.js';

const failed = [];
function rec(name, ok, detail = '') {
  if (!ok) failed.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

rec('catalog client mutations flagged denied', STOREROOM_CATALOG_CLIENT_MUTATIONS_DENIED === true);

let catalogDenied = false;
try {
  denyWarehouseCatalogStoreroomMutation();
} catch (err) {
  catalogDenied = err.status === 403 && String(err.message).includes('read-only');
}
rec('catalog storeroom mutation throws 403', catalogDenied, STOREROOM_CATALOG_READONLY_MESSAGE);

let unauthWeb = false;
try {
  assertWebStoreroomManagementAccess(
    { id: '44f085ee-8ade-4da4-9b2f-d39fd0a34179', email: 'restricted@example.com' },
    canManageCatalog,
  );
} catch (err) {
  unauthWeb = err.status === 403;
}
rec('unauthorized web user denied management', unauthWeb);

const portalUser = { id: '00000000-0000-4000-8000-000000000099', email: 'emu@test.local' };
let mobileTokenDenied = false;
try {
  assertWebStoreroomManagementAccess(portalUser, canManageCatalog, {
    authorization: 'Bearer mobile-token',
  });
} catch (err) {
  mobileTokenDenied = err.status === 403 && String(err.message) === WEB_STOREROOM_SURFACE_REQUIRED_MESSAGE;
}
rec('mobile credentials cannot call web storeroom management', mobileTokenDenied);

assertWebStoreroomManagementAccess(portalUser, canManageCatalog, {
  [WEB_STOREROOM_SURFACE_HEADER]: WEB_STOREROOM_SURFACE_VALUE,
});
rec('web portal surface header allows management', true);

assertWorkshopCannotCreditStoreroomStock(12, { finishedFloor: false });
rec('workshop usage increase (inventory deduct) allowed', true);

let creditDenied = false;
try {
  assertWorkshopCannotCreditStoreroomStock(-5, { finishedFloor: false });
} catch (err) {
  creditDenied = err.status === 403 && String(err.message) === WORKSHOP_STOCK_CREDIT_DENIED_MESSAGE;
}
rec('workshop storeroom stock credit denied', creditDenied);

assertWorkshopCannotCreditStoreroomStock(-3, { finishedFloor: true });
rec('finished-floor usage reduce still allowed', true);

const fp = 'job-mat:carpentry:job1:aid::loc=3';
rec('old APK omitted stock_op_id uses fingerprint', resolveJobMaterialsStockOpId('', fp) === fp);
rec('explicit stock_op_id wins', resolveJobMaterialsStockOpId('stockop_1', fp) === 'stockop_1');

console.log(`\nAccess architecture: ${failed.length ? 'FAILED' : 'OK'}`);
if (failed.length) {
  failed.forEach((row) => console.error(' -', row));
  process.exit(1);
}
