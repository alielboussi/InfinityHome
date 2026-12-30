import { initializeApp, getApps } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import {
  AUTH_EMULATOR_PORT,
  DEMO_FIREBASE_CONFIG,
  FIRESTORE_EMULATOR_HOST,
  FIRESTORE_EMULATOR_PORT,
  STORAGE_EMULATOR_PORT,
  assertEmulatorIsolation,
  isFirebaseEmulatorMode,
} from './utils/firebaseEmulatorMode.js';
import { startFirebaseAppCheck } from './utils/firebaseAppCheck.js';

function productionFirebaseConfig() {
  return {
    apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
    authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
    storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.REACT_APP_FIREBASE_APP_ID,
  };
}

function resolveFirebaseConfig() {
  if (isFirebaseEmulatorMode()) {
    assertEmulatorIsolation();
    return DEMO_FIREBASE_CONFIG;
  }
  return productionFirebaseConfig();
}

const firebaseConfig = resolveFirebaseConfig();

function getFirebaseApp() {
  if (getApps().length) return getApps()[0];
  return initializeApp(firebaseConfig);
}

const app = getFirebaseApp();
export const firebaseApp = app;
export const firebaseAuth = getAuth(app);
export const firestoreDb = getFirestore(app);
export const firebaseStorage = getStorage(app);

if (typeof window !== 'undefined' && !isFirebaseEmulatorMode()) startFirebaseAppCheck(app);

if (isFirebaseEmulatorMode()) {
  assertEmulatorIsolation();
  connectFirestoreEmulator(firestoreDb, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
  connectAuthEmulator(firebaseAuth, `http://${FIRESTORE_EMULATOR_HOST}:${AUTH_EMULATOR_PORT}`, {
    disableWarnings: true,
  });
  connectStorageEmulator(firebaseStorage, FIRESTORE_EMULATOR_HOST, STORAGE_EMULATOR_PORT);
}

export default firebaseConfig;
