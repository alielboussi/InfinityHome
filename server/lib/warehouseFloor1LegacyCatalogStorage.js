import admin from 'firebase-admin';
import { getFirebaseAdminApp } from './firebaseAdmin.js';
import { firebaseStoragePublicUrl } from './firebaseStorage.js';

function getBucket() {
  const app = getFirebaseAdminApp();
  if (!app) return null;
  const name = String(
    process.env.FIREBASE_STORAGE_BUCKET
    || process.env.REACT_APP_FIREBASE_STORAGE_BUCKET
    || '',
  ).trim();
  return name ? admin.storage().bucket(name) : admin.storage().bucket();
}

/**
 * Finished catalog uploads from production create (warehouse-production-products/{id}/catalog-*.jpg).
 * Used when the Firestore assembly row was replaced but Storage still has Floor 1 photos.
 */
export async function listLatestProductionCatalogUrl(legacyAssemblyId) {
  const id = String(legacyAssemblyId || '').trim();
  if (!id) return null;
  const bucket = getBucket();
  if (!bucket) return null;
  const prefix = `productimages/warehouse-production-products/${id}/catalog-`;
  const [files] = await bucket.getFiles({ prefix });
  const sorted = (files || []).sort((a, b) => a.name.localeCompare(b.name));
  const last = sorted[sorted.length - 1];
  if (!last) return null;
  const rel = last.name.startsWith('productimages/')
    ? last.name.slice('productimages/'.length)
    : last.name;
  return firebaseStoragePublicUrl('productimages', rel);
}

export async function productionCatalogPublicUrl(legacyAssemblyId, catalogFileName) {
  const id = String(legacyAssemblyId || '').trim();
  const file = String(catalogFileName || '').trim();
  if (!id || !file) return null;
  return firebaseStoragePublicUrl(
    'productimages',
    `warehouse-production-products/${id}/${file}`,
  );
}