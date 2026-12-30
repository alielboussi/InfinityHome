process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.EMU_PORTAL_PROOF = 'ih-emu-portal-2746';
process.env.GCLOUD_PROJECT = 'demo-ih-273-release';

import { assertPortalStoreroomRequest, PORTAL_ATTESTATION_REQUIRED } from '../server/lib/assertPortalStoreroomAccess.js';
import { WEB_STOREROOM_SURFACE_HEADER, WEB_STOREROOM_SURFACE_VALUE } from '../src/utils/storeroomAccessPolicy.js';

const user = { id: '00000000-0000-4000-8000-000000000099', email: 'emu@test.local' };
let fails = 0;
function rec(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (!ok) fails += 1;
}

try {
  await assertPortalStoreroomRequest({
    headers: { [WEB_STOREROOM_SURFACE_HEADER]: WEB_STOREROOM_SURFACE_VALUE },
  }, user);
  rec('surface header alone insufficient', false);
} catch (err) {
  rec('surface header alone insufficient', err.status === 403 && err.message === PORTAL_ATTESTATION_REQUIRED);
}

try {
  await assertPortalStoreroomRequest({
    headers: {
      [WEB_STOREROOM_SURFACE_HEADER]: WEB_STOREROOM_SURFACE_VALUE,
      'x-ih-portal-proof': 'ih-emu-portal-2746',
    },
  }, user);
  rec('portal proof allows emulator management', true);
} catch (err) {
  rec('portal proof allows emulator management', false);
  console.error(err.message);
}

process.env.VERCEL = '1';
try {
  await assertPortalStoreroomRequest({
    headers: {
      [WEB_STOREROOM_SURFACE_HEADER]: WEB_STOREROOM_SURFACE_VALUE,
      'x-ih-portal-proof': 'ih-emu-portal-2746',
    },
  }, user);
  rec('production rejects emulator portal proof', false);
} catch (err) {
  rec('production rejects emulator portal proof', err.status === 403);
}
delete process.env.VERCEL;

process.exit(fails ? 1 : 0);
