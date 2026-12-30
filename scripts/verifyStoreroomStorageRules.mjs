process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18088';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:19199';
process.env.GCLOUD_PROJECT = 'demo-ih-273-release';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getStorage, connectStorageEmulator, ref, uploadBytes } from 'firebase/storage';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jpeg = fs.readFileSync(path.join(ROOT, 'public', 'bestrest-logo.jpg'));

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'demo-ih-273-release', storageBucket: 'demo-ih-273-release.appspot.com' });
}

await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'emu@test.local', password: 'EmulatorTest1!', returnSecureToken: true }),
});

const app = initializeApp({
  apiKey: 'demo-local-emulator-not-a-secret',
  projectId: 'demo-ih-273-release',
  storageBucket: 'demo-ih-273-release.appspot.com',
});
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
await signInWithEmailAndPassword(auth, 'emu@test.local', 'EmulatorTest1!');
const storage = getStorage(app);
connectStorageEmulator(storage, '127.0.0.1', 19199);

const aid = 'asm_photo-jpg-1_standalone';
try {
  await uploadBytes(ref(storage, `productimages/warehouse-assemblies/${aid}/storeroom/hack.jpg`), jpeg, { contentType: 'image/jpeg' });
  console.log('CLIENT_STOREROOM FAIL unexpected-ok');
  process.exit(1);
} catch (e) {
  console.log('CLIENT_STOREROOM', e.code || e.message);
}

try {
  await uploadBytes(ref(storage, 'productimages/other/ok.jpg'), jpeg, { contentType: 'image/jpeg' });
  console.log('CLIENT_OTHER_PRODUCTIMAGES ok');
} catch (e) {
  console.log('CLIENT_OTHER_PRODUCTIMAGES', e.code || e.message);
}

const { uploadBufferToFirebaseStorage } = await import('../server/lib/firebaseStorage.js');
await uploadBufferToFirebaseStorage({
  bucketFolder: 'productimages',
  objectPath: `warehouse-assemblies/${aid}/storeroom/admin-${Date.now()}.jpg`,
  buffer: jpeg,
  contentType: 'image/jpeg',
});
console.log('ADMIN_STOREROOM ok');
process.exit(0);
