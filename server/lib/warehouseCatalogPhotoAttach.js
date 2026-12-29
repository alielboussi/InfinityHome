import { createFirestoreServerClient } from './firestoreServerClient.js';
import { attachProductionAssemblyCatalogPhoto } from './productionPacketCatalogPhoto.js';
import { canManageCatalog } from '../../src/accessControl.js';
import { getLoginAccessRecord, isLoginAccessAdmin } from './loginAccess.js';
import { normalizeMobileAccessGrant } from './mobileAccessDefaults.js';
import {
  isProductionLoginAccessAdminEmail,
  isWarehouseCatalogPhotoImportAllowed,
} from '../../src/mobile/mobileAccessManifest.js';
import { rewriteLegacyProductImageUrl } from '../../src/utils/storageImageUrl.js';
import { isMattressCatalogProductName } from '../../src/utils/isMattressCatalogProductName.js';
import {
  WAREHOUSE_PRODUCT_GROUPS_TABLE,
  mergeProductGroupMetadata,
  warehouseProductGroupImageFolder,
} from '../../src/utils/warehouseProductGroups.js';
import { firebaseStoragePublicUrl, uploadBufferToFirebaseStorage } from './firebaseStorage.js';

const MAX_IMAGE_BASE64_CHARS = 3_200_000;

function getService() {
  const client = createFirestoreServerClient();
  if (!client) throw new Error('Firebase admin not configured');
  return client;
}

async function assertCatalogPhotoUser(user) {
  if (canManageCatalog(user) || isLoginAccessAdmin(user?.email)) return;
  if (isProductionLoginAccessAdminEmail(user?.email)) return;
  const record = await getLoginAccessRecord(user?.id);
  const grant = normalizeMobileAccessGrant(record?.mobile_access || {}, user?.email);
  if (isWarehouseCatalogPhotoImportAllowed(grant, user?.email)) return;
  const err = new Error('You do not have permission to upload catalog product photos.');
  err.status = 403;
  throw err;
}

/**
 * Upload catalog product photo from warehouse-catalog mobile (direct import, no AI retouch).
 */
export async function runCatalogAssemblyPhotoAttach(body, user) {
  await assertCatalogPhotoUser(user);

  const sb = getService();
  const groupId = String(body.product_group_id || body.productGroupId || '').trim();
  const assemblyId = String(body.assembly_id || body.assemblyId || '').trim();
  const imageBase64 = String(body.image_base64 || body.imageBase64 || '').trim();
  const forceReupload = body.force_reupload === true || body.forceReupload === true;
  if (groupId) {
    if (!imageBase64) throw new Error('Product photo is required.');
    if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
      throw new Error('Photo is too large. Choose a smaller image and try again.');
    }
    const { jpegBufferFromCatalogDirectUpload } = await import('./catalogDirectPhotoUpload.js');
    const jpeg = await jpegBufferFromCatalogDirectUpload(imageBase64);
    const objectPath = `${warehouseProductGroupImageFolder(groupId)}/main-${Date.now()}.jpg`;
    await uploadBufferToFirebaseStorage({
      bucketFolder: 'productimages',
      objectPath,
      buffer: jpeg,
      contentType: 'image/jpeg',
      cacheControl: '86400',
    });
    const publicUrl = firebaseStoragePublicUrl('productimages', objectPath);
    if (!publicUrl) throw new Error('Failed to resolve public image URL.');
    const now = new Date().toISOString();
    const { error: gErr } = await sb.from(WAREHOUSE_PRODUCT_GROUPS_TABLE).update({
      image_url: publicUrl,
      updated_at: now,
    }).eq('id', groupId);
    if (gErr) throw new Error(gErr.message || 'Failed to save parent photo');
    const { data: peers } = await sb.from('warehouse_assemblies').select('id, metadata');
    await Promise.all((peers || []).filter((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      return String(meta.product_group_id || '') === groupId;
    }).map((row) => sb.from('warehouse_assemblies').update({
      metadata: mergeProductGroupMetadata(row.metadata, {
        productGroupId: groupId,
        parentImageUrl: publicUrl,
      }),
      updated_at: now,
    }).eq('id', row.id)));
    return {
      product_group_id: groupId,
      catalog_image_url: publicUrl,
      parent_photo_only: true,
    };
  }
  if (!assemblyId) throw new Error('assembly_id is required.');
  if (!imageBase64) throw new Error('Product photo is required.');
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    throw new Error('Photo is too large. Choose a smaller image and try again.');
  }

  const { data: assembly, error: loadErr } = await sb
    .from('warehouse_assemblies')
    .select('id, name, family_sku, inventory_mode, image_url, category_id')
    .eq('id', assemblyId)
    .maybeSingle();
  if (loadErr) throw new Error(loadErr.message || 'Failed to load product');
  if (!assembly) throw new Error('Product not found.');
  if (isMattressCatalogProductName(assembly.name)) {
    throw new Error('Add mattress images from web admin.');
  }

  const existingUrl = String(assembly.image_url || '').trim();
  if (!forceReupload && existingUrl) {
    const catalogImageUrl = rewriteLegacyProductImageUrl(existingUrl) || existingUrl;
    return {
      assembly_id: assemblyId,
      catalog_image_url: catalogImageUrl,
      assembly: { ...assembly, image_url: catalogImageUrl },
      idempotent: true,
    };
  }

  const catalogImageUrl = await attachProductionAssemblyCatalogPhoto(sb, {
    assembly,
    imageBase64,
    productName: assembly.name,
    skipAiRetouch: true,
    requireAiRetouch: false,
    directCatalogUpload: true,
  });

  const { data: refreshed } = await sb
    .from('warehouse_assemblies')
    .select('id, name, family_sku, inventory_mode, image_url')
    .eq('id', assemblyId)
    .maybeSingle();

  return {
    assembly_id: assemblyId,
    catalog_image_url: catalogImageUrl,
    assembly: refreshed || { ...assembly, image_url: catalogImageUrl },
  };
}
