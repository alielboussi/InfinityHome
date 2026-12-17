import { saveCarpentryProductSelection } from './carpentryCatalog.js';
import { addFloor1ProductToFloor2 } from './carpentryManufacture.js';
import {
  saveUpholsteryProductSelection,
  saveUpholsteryRawAssemblyLink,
} from './upholsteryCatalog.js';

function resolvePortalChannel(clientSource, explicit) {
  const fromBody = String(explicit || '').trim().toLowerCase();
  if (fromBody === 'carpentry' || fromBody === 'upholstery') return fromBody;
  const src = String(clientSource || '').trim();
  if (src === 'carpentry_workshop_app') return 'carpentry';
  if (src === 'warehouse_production_app' || src === 'upholstery_production_app') return 'upholstery';
  return '';
}

export function resolveProductionPortalChannel(clientSource, explicit) {
  return resolvePortalChannel(clientSource, explicit);
}

/** Qty to credit on Warehouse Floor 2 when a production app creates/adds a raw WIP line. */
export function resolveFloor2SeedQuantity(body, initialQty = 0) {
  const raw = body?.floor2_quantity
    ?? body?.floor2_product_qty
    ?? body?.raw_wip_qty
    ?? body?.initial_quantity
    ?? body?.initialQuantity
    ?? initialQty;
  return Math.max(0, Math.floor(Number(raw) || 0));
}

/**
 * After a deferred photo attach, credit Floor 2 WIP if the catalog row is already on /carpentry
 * but inventory was not seeded (legacy create path selected the product before the photo).
 */
export async function creditCarpentryFloor2SeedIfNeeded(sb, assemblyId, seedQty, userId = null) {
  const id = String(assemblyId || '').trim();
  const targetQty = Math.max(0, Math.floor(Number(seedQty) || 0));
  if (!id) return { credited: false, quantity: 0 };

  const { requireWarehouseFloor2Location } = await import('./productionFloor1StockPolicy.js');
  const { data: locRows, error: locErr } = await sb.from('locations').select('id, name');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  const floor2Id = requireWarehouseFloor2Location(locRows);

  const { data: inv, error: invErr } = await sb
    .from('warehouse_assembly_inventory')
    .select('quantity')
    .eq('assembly_id', id)
    .eq('location_id', floor2Id)
    .maybeSingle();
  if (invErr) throw new Error(invErr.message || 'Failed to read Floor 2 stock');

  const current = Math.max(0, Math.floor(Number(inv?.quantity) || 0));
  const { addFloor1ProductToFloor2 } = await import('./carpentryManufacture.js');
  if (!inv) {
    await addFloor1ProductToFloor2(sb, {
      assemblyId: id,
      productQty: 0,
      userId,
      ensureInventoryRow: true,
    });
  }
  if (current >= targetQty) {
    return { credited: false, quantity: current, floor2_location_id: floor2Id };
  }

  const delta = targetQty - current;
  await addFloor1ProductToFloor2(sb, {
    assemblyId: id,
    productQty: delta,
    userId,
    ensureInventoryRow: true,
  });
  return { credited: true, quantity: targetQty, floor2_location_id: floor2Id, floor2_product_qty: targetQty };
}

/**
 * When a workshop app creates a new product on Floor 1:
 * - Carpentry app: adds it to /carpentry only (and seeds Floor 2 qty when applicable).
 * - Upholstery app: adds it to /upholstery only, seeds Warehouse Floor 2 WIP, and links finished SKU to raw.
 *   Does not add the product to /carpentry — that catalog is explicit on the web Carpentry page only.
 */
export async function autoSelectProductionPortalCatalog(sb, assemblyId, {
  clientSource = '',
  portal_catalog: portalCatalog,
  auto_portal_catalog: autoPortalCatalog,
  initialQuantity = 1,
  floor2_product_qty: floor2ProductQty,
  userId = null,
} = {}) {
  const id = String(assemblyId || '').trim();
  if (!id) return { applied: null };
  const channel = resolvePortalChannel(
    clientSource,
    portalCatalog || autoPortalCatalog,
  );
  if (channel === 'carpentry') {
    const qty = resolveFloor2SeedQuantity({ initial_quantity: initialQuantity, floor2_product_qty: floor2ProductQty }, initialQuantity);
    await saveCarpentryProductSelection(sb, id, true);
    let floor2_added = false;
    let floor2_error = null;
    try {
      await addFloor1ProductToFloor2(sb, {
        assemblyId: id,
        productQty: qty,
        userId,
        ensureInventoryRow: true,
      });
      floor2_added = true;
    } catch (err) {
      throw new Error(err?.message || 'Failed to save Floor 2 quantity on the web portal.');
    }
    try {
      const { addFloor2ProductToFloor1 } = await import('./carpentryManufacture.js');
      await addFloor2ProductToFloor1(sb, {
        assemblyId: id,
        productQty: 0,
        userId,
        ensureInventoryRow: true,
      });
    } catch (mirrorErr) {
      console.warn('[productionPortalAutoSelect] Floor 1 mirror failed:', mirrorErr?.message || mirrorErr);
    }
    return {
      applied: 'carpentry',
      floor2_added,
      floor2_product_qty: qty,
      floor2_error,
    };
  }
  if (channel === 'upholstery') {
    const qty = resolveFloor2SeedQuantity(
      { floor2_product_qty: floor2ProductQty, initial_quantity: initialQuantity },
      initialQuantity,
    );
    await saveUpholsteryProductSelection(sb, id, true);
    await saveUpholsteryRawAssemblyLink(sb, id, id);
    let floor2_added = false;
    let floor2_error = null;
    try {
      await addFloor1ProductToFloor2(sb, {
        assemblyId: id,
        productQty: qty,
        userId,
        ensureInventoryRow: true,
        skipCarpentrySelect: true,
      });
      floor2_added = true;
    } catch (err) {
      throw new Error(err?.message || 'Failed to save Floor 2 quantity on the web portal.');
    }
    try {
      const { addFloor2ProductToFloor1 } = await import('./carpentryManufacture.js');
      await addFloor2ProductToFloor1(sb, {
        assemblyId: id,
        productQty: 0,
        userId,
        ensureInventoryRow: true,
      });
    } catch (mirrorErr) {
      console.warn('[productionPortalAutoSelect] Floor 1 mirror failed:', mirrorErr?.message || mirrorErr);
    }
    return {
      applied: 'upholstery',
      floor2_added,
      floor2_product_qty: qty,
      raw_assembly_id: id,
      floor2_error,
    };
  }
  return { applied: null };
}
