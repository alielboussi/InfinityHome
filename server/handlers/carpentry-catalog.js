import { requireBearerUser } from '../lib/verifyBearerUser.js';
import { getDataClient } from '../lib/getDataClient.js';
import { canManageCatalog } from '../../src/accessControl.js';
import { assertWebStoreroomManagementAccess } from '../../src/utils/storeroomAccessPolicy.js';
import { assertPortalStoreroomRequest } from '../lib/assertPortalStoreroomAccess.js';
import {
  saveCarpentryProductMaterials,
  saveCarpentryProductSelection,
} from '../lib/carpentryCatalog.js';
import { buildCarpentryCatalogPayload } from '../../src/utils/carpentryCatalogView.js';
import { loadProductionPortalCatalogInputs } from '../lib/loadProductionPortalCatalogInputs.js';
import {
  receiveStoreroomMaterial,
  createStoreroomMaterial,
  lookupStoreroomMaterialBySku,
  setStoreroomMaterialStockQty,
  removeStoreroomMaterialStockAtLocation,
  updateStoreroomMaterial,
} from '../../src/utils/storeroomStockMutations.js';
import {
  createMaterialUom,
  listMaterialUoms,
  materialUomSelectOptions,
} from '../../src/utils/materialUomMutations.js';

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-ih-client-surface, x-ih-portal-proof, x-firebase-appcheck');
}

async function requireCatalogUser(req) {
  const user = await requireBearerUser(req);
  await assertPortalStoreroomRequest(req, user);
  const db = getDataClient();
  return { db, user };
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const { db, user } = await requireCatalogUser(req);
    const body = req.method === 'GET' ? req.query : (req.body || {});
    const op = String(body.op || body.action || 'list').trim().toLowerCase();

    if (op === 'list') {
      const [{ data: assemblies, error }, { data: setItems, error: setItemsErr }] = await Promise.all([
        db.from('warehouse_assemblies').select('id, name, family_sku, item_kind, category_id, metadata'),
        db.from('warehouse_set_items').select('set_assembly_id, component_assembly_id, quantity, location_id'),
      ]);
      if (error) throw new Error(error.message || 'Failed to load catalog');
      if (setItemsErr) throw new Error(setItemsErr.message || 'Failed to load set lines');
      const portalInputs = await loadProductionPortalCatalogInputs(db);
      res.status(200).json(buildCarpentryCatalogPayload(assemblies || [], setItems || [], portalInputs));
      return;
    }

    if (op === 'receive-storeroom') {
      const result = await receiveStoreroomMaterial(db, body);
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'create-storeroom-material') {
      const result = await createStoreroomMaterial(db, body);
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'lookup-storeroom-sku') {
      const sku = body.family_sku || body.sku || body.familySku;
      const result = await lookupStoreroomMaterialBySku(db, sku);
      res.status(200).json(result);
      return;
    }

    if (op === 'set-storeroom-stock') {
      if (!String(body.reason || '').trim()) {
        throw new Error('A reason is required for stock corrections.');
      }
      const result = await setStoreroomMaterialStockQty(db, body);
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'delete-storeroom-stock') {
      const result = await removeStoreroomMaterialStockAtLocation(db, body);
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'update-storeroom-material') {
      const result = await updateStoreroomMaterial(db, body);
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'list-material-uoms') {
      const uoms = await listMaterialUoms(db);
      res.status(200).json({ ok: true, uoms, options: materialUomSelectOptions(uoms) });
      return;
    }

    if (op === 'save-material-uom') {
      const uom = await createMaterialUom(db, body);
      res.status(200).json({ ok: true, uom });
      return;
    }

    if (op === 'save-product') {
      const assemblyId = body.assembly_id || body.assemblyId;
      const selected = body.selected !== false;
      await saveCarpentryProductSelection(db, assemblyId, selected);
      res.status(200).json({ ok: true });
      return;
    }

    if (op === 'save-materials') {
      await saveCarpentryProductMaterials(db, body.assembly_id || body.assemblyId, body.materials);
      res.status(200).json({ ok: true });
      return;
    }

    if (op === 'list-floor-runs') {
      const { listCarpentryFloorRunsEnriched } = await import('../lib/carpentryManufacture.js');
      const result = await listCarpentryFloorRunsEnriched(db, { limit: body.limit });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'list-carpentry-jobs') {
      const { listCarpentryProductionJobs } = await import('../lib/carpentryProductionJobs.js');
      const { listProductionQuotesForRoute } = await import('../lib/quoteProductionRouting.js');
      const activeOnly = body.active_only === true || body.activeOnly === true;
      const [result, quoteResult] = await Promise.all([
        listCarpentryProductionJobs(db, {
          activeOnly,
          limit: body.limit ?? 150,
        }),
        listProductionQuotesForRoute(db, 'carpentry', { limit: 150 }).catch(() => ({ rows: [] })),
      ]);
      res.status(200).json({
        ok: true,
        ...result,
        quote_orders: quoteResult?.rows || [],
      });
      return;
    }

    if (op === 'list-painting-jobs') {
      const { listPaintingProductionJobs } = await import('../lib/paintingProductionJobs.js');
      const activeOnly = body.active_only === true || body.activeOnly === true;
      const result = await listPaintingProductionJobs(db, {
        activeOnly,
        limit: body.limit ?? 150,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'add-floor2-product') {
      const { addFloor1ProductToFloor2 } = await import('../lib/carpentryManufacture.js');
      const result = await addFloor1ProductToFloor2(db, {
        assemblyId: body.assembly_id || body.assemblyId,
        productQty: body.product_qty ?? body.productQty ?? body.quantity ?? 1,
        userId: user?.id || user?.uid || null,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'add-floor1-product') {
      const { addFloor2ProductToFloor1 } = await import('../lib/carpentryManufacture.js');
      const result = await addFloor2ProductToFloor1(db, {
        assemblyId: body.assembly_id || body.assemblyId,
        productQty: body.product_qty ?? body.productQty ?? body.quantity ?? 1,
        userId: user?.id || user?.uid || null,
        ensureInventoryRow: body.ensure_inventory_row === true,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'set-floor2-stock') {
      const { setFloor2ProductStockQty } = await import('../lib/carpentryManufacture.js');
      const result = await setFloor2ProductStockQty(db, {
        assemblyId: body.assembly_id || body.assemblyId,
        quantity: body.quantity ?? body.product_qty ?? body.productQty ?? 0,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'set-farm-stock') {
      const { setFarmProductStockQty } = await import('../lib/carpentryManufacture.js');
      const result = await setFarmProductStockQty(db, {
        assemblyId: body.assembly_id || body.assemblyId,
        quantity: body.quantity ?? body.product_qty ?? body.productQty ?? 0,
        locationId: body.location_id || body.locationId || body.warehouse_id,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    if (op === 'read-storeroom-photo' || op === 'edit-storeroom-group') {
      if (req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'POST required' });
        return;
      }
      const { readStoreroomPhoto, editStoreroomGroup } = await import('../lib/storeroomGroupPortal.js');
      res.setHeader('Cache-Control', 'private, no-store');
      const data = op === 'read-storeroom-photo'
        ? await readStoreroomPhoto(body) : await editStoreroomGroup(body);
      res.status(200).json({ ok: true, ...data });
      return;
    }

    if (op === 'upload-storeroom-photo') {
      const assemblyId = String(body.assembly_id || body.assemblyId || '').trim();
      const imageBase64 = String(body.image_base64 || body.imageBase64 || '').trim();
      if (!assemblyId) throw new Error('assembly_id is required.');
      if (!imageBase64) throw new Error('Photo is required.');
      if (imageBase64.length > 3_200_000) {
        throw new Error('Photo is too large. Try selecting a smaller image.');
      }
      const { data: existing, error: loadErr } = await db
        .from('warehouse_assemblies')
        .select('id, name, metadata')
        .eq('id', assemblyId)
        .maybeSingle();
      if (loadErr) throw new Error(loadErr.message || 'Failed to load material');
      if (!existing) throw new Error('Material not found.');
      const isStoreroom = existing?.metadata?.storeroom?.is_storeroom_material === true;
      if (!isStoreroom) {
        throw new Error('This upload path is for storeroom materials only.');
      }
      const { jpegBufferFromCatalogDirectUpload } = await import('../lib/catalogDirectPhotoUpload.js');
      const { uploadBufferToFirebaseStorage, firebaseStoragePublicUrl } = await import('../lib/firebaseStorage.js');
      const jpeg = await jpegBufferFromCatalogDirectUpload(imageBase64);
      const objectPath = `warehouse-assemblies/${assemblyId}/storeroom/main-${Date.now()}.jpg`;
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
      const prevMeta = existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {};
      const prevStoreroom = prevMeta.storeroom && typeof prevMeta.storeroom === 'object' ? prevMeta.storeroom : {};
      const metadata = {
        ...prevMeta,
        storeroom: {
          ...prevStoreroom,
          image_url: publicUrl,
        },
      };
      const { error: updErr } = await db
        .from('warehouse_assemblies')
        .update({ metadata, image_url: publicUrl, updated_at: now })
        .eq('id', assemblyId);
      if (updErr) throw new Error(updErr.message || 'Failed to save material photo');
      res.status(200).json({ ok: true, assembly_id: assemblyId, image_url: publicUrl });
      return;
    }

    if (op === 'create-farm-product') {
      const { createFarmCatalogProduct } = await import('../lib/farmWarehouseDelivery.js');
      const result = await createFarmCatalogProduct(db, {
        name: body.name,
        sku: body.sku || body.family_sku || body.familySku,
        quantity: body.quantity ?? body.farm_qty ?? 0,
        categoryId: body.category_id || body.categoryId,
        dimLength: body.dim_length ?? body.dimLength,
        dimWidth: body.dim_width ?? body.dimWidth,
        dimHeight: body.dim_height ?? body.dimHeight,
        catalogNumber: body.catalog_number ?? body.catalogNumber ?? body.farm_catalog_number,
      });
      res.status(200).json({ ok: true, ...result });
      return;
    }

    res.status(400).json({ ok: false, error: `Unknown op: ${op}` });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ ok: false, error: err.message || 'carpentry-catalog failed' });
  }
}
