import admin from 'firebase-admin';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { getFirebaseAdminApp } from './firebaseAdmin.js';
import { firebaseStoragePublicUrl, uploadBufferToFirebaseStorage } from './firebaseStorage.js';
import { jpegBufferFromCatalogDirectUpload } from './catalogDirectPhotoUpload.js';
import { extractStorageObjectPath } from '../../src/utils/storageImageUrl.js';

function requireValue(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

function documentId(value) {
  const id = String(value || '').trim();
  requireValue(id && !id.includes('/') && id !== '.' && id !== '..', 'Invalid product ID.');
  return id;
}

function groupData(snapshot) {
  const group = snapshot.data();
  requireValue(group?.catalog_scope === 'storeroom' && group.active !== false,
    'Storeroom product not found.', 404);
  return group;
}

// Only resolve an object's recorded path under its owning document. Never fetch a client URL.
export async function readStoreroomPhoto(body, labelSku = null) {
  const app = getFirebaseAdminApp();
  const db = admin.firestore(app);
  const group = Boolean(body.group_id);
  const id = documentId(group ? body.group_id : body.assembly_id);
  let path;
  if (!group) {
    const item = (await db.collection('warehouse_assemblies').doc(id).get()).data();
    requireValue(item?.metadata?.storeroom?.is_storeroom_material === true, 'Material not found.', 404);
    if (labelSku !== null) requireValue(item.family_sku === labelSku, 'Material not found.', 404);
    path = extractStorageObjectPath(item.image_url || item.metadata.storeroom.image_url);
    if (item.metadata.product_group_id && (!path ||
        (labelSku !== null && path.startsWith('warehouse-product-groups/' + item.metadata.product_group_id + '/')))) {
      return readStoreroomPhoto({ group_id: item.metadata.product_group_id });
    }
    if (labelSku !== null) {
      requireValue(path?.startsWith('warehouse-assemblies/' + id + '/storeroom/'), 'No material photo.', 404);
    }
    requireValue(path?.startsWith('warehouse-assemblies/' + id + '/'), 'No material photo.', 404);
  } else {
    const row = groupData(await db.collection('warehouse_product_groups').doc(id).get());
    path = extractStorageObjectPath(row.image_url);
    requireValue(path?.startsWith('warehouse-product-groups/' + id + '/'), 'No parent photo.', 404);
  }
  requireValue(!path.split('/').some(part => !part || part === '.' || part === '..'), 'Invalid photo.');
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET || process.env.REACT_APP_FIREBASE_STORAGE_BUCKET;
  const file = admin.storage(app).bucket(bucketName || undefined).file('productimages/' + path);
  const [meta] = await file.getMetadata();
  requireValue(Number(meta.size) <= 12000000, 'Photo is too large.', 413);
  const [bytes] = await file.download();
  const jpeg = await sharp(bytes, { limitInputPixels: 50000000 }).rotate()
    .resize(640, 640, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 87 }).toBuffer();
  return { image_base64: jpeg.toString('base64') };
}

export async function editStoreroomGroup(body) {
  const id = documentId(body.group_id);
  const db = admin.firestore(getFirebaseAdminApp());
  const ref = db.collection('warehouse_product_groups').doc(id);
  const name = String(body.name || '').trim();
  requireValue(name && name.length <= 250, 'Enter a product name up to 250 characters.');
  const check = snap => {
    const group = groupData(snap);
    requireValue(group.name === body.previous_name && (group.image_url || '') === body.previous_image,
      'Product changed. Refresh and reopen Edit.', 409);
    return group;
  };
  check(await ref.get());
  let image;
  if (body.image_base64) {
    requireValue(typeof body.image_base64 === 'string' && body.image_base64.length <= 3200000,
      'Select a smaller photo.', 413);
    const buffer = await jpegBufferFromCatalogDirectUpload(body.image_base64);
    const objectPath = 'warehouse-product-groups/' + id + '/main-' + randomUUID() + '.jpg';
    image = firebaseStoragePublicUrl('productimages', objectPath);
    requireValue(image, 'Storage bucket is missing.', 500);
    await uploadBufferToFirebaseStorage({ bucketFolder: 'productimages', objectPath, buffer, contentType: 'image/jpeg' });
  }
  await db.runTransaction(async tx => {
    const { name: previousName } = check(await tx.get(ref));
    const query = db.collection('warehouse_assemblies').where('metadata.product_group_id', '==', id);
    const children = await tx.get(query);
    const updated_at = new Date().toISOString();
    tx.update(ref, { name, updated_at, ...(image ? { image_url: image } : {}) });
    for (const child of children.docs) {
      const row = child.data();
      requireValue(row.metadata?.storeroom?.is_storeroom_material === true,
        'A linked item is outside the storeroom.', 409);
      const variant = String(row.metadata.variant_name || '').trim();
      const generated = variant && row.name === previousName + ' ' + variant;
      tx.update(child.ref, {
        'metadata.parent_name': name, updated_at,
        ...(generated && name !== previousName ? { name: name + ' ' + variant } : {}),
        ...(image ? { 'metadata.parent_image_url': image } : {}),
      });
    }
  });
  return { group_id: id };
}
