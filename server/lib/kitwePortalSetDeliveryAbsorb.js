import { KITWE_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { KITWE_CATALOG_LOOSE_META } from '../../src/utils/kitweCatalogComponentVisibility.js';
import { planKitwePortalSetAbsorb } from '../../src/utils/kitwePortalSetDeliveryAbsorb.js';
import { applyWarehouseSetQuantityFromRecipe } from '../../src/utils/warehouseSetAssemblyQty.js';
import {
  addProductInventoryAtKitwe,
  findOrCreateKitweProduct,
  readKitweAssemblyInventoryQty,
  readKitweAssemblyInventoryQtyMap,
} from './kitweDeliveryCatalogSync.js';

async function setKitweCatalogLooseFlag(sb, assemblyId, loose, now) {
  const aid = String(assemblyId || '').trim();
  if (!aid) return;
  const { data: row } = await sb
    .from('warehouse_assemblies')
    .select('metadata')
    .eq('id', aid)
    .maybeSingle();
  const prev = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const currently = prev[KITWE_CATALOG_LOOSE_META] === true;
  if (Boolean(loose) === currently) return;
  const next = { ...prev };
  if (loose) next[KITWE_CATALOG_LOOSE_META] = true;
  else delete next[KITWE_CATALOG_LOOSE_META];
  await sb.from('warehouse_assemblies').update({
    metadata: next,
    updated_at: now,
  }).eq('id', aid);
}

/**
 * Convert complete Kitwe portal-set recipes from newly received component stock into set qty.
 * Remainder component units stay on the component (shown as leftover / loose).
 */
export async function absorbDeliveredComponentsIntoKitwePortalSets(sb, receivedAssemblyIds, {
  now = new Date().toISOString(),
} = {}) {
  const receivedIds = [...new Set((receivedAssemblyIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!receivedIds.length) return { plans: [], sets_credited: [] };

  const [{ data: assemblies, error: aErr }, { data: setItems, error: sErr }] = await Promise.all([
    sb.from('warehouse_assemblies').select('id, name, family_sku, item_kind, metadata, retail_product_id, category_id'),
    sb.from('warehouse_set_items').select('*'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (sErr) throw new Error(sErr.message || 'Failed to load set recipes');

  const qtyIds = new Set(receivedIds);
  (setItems || []).forEach((row) => {
    if (String(row.location_id) !== KITWE_LOCATION_ID) return;
    const sid = String(row.set_assembly_id || '');
    const cid = String(row.component_assembly_id || '');
    if (receivedIds.includes(cid) && sid) qtyIds.add(sid);
    if (cid) qtyIds.add(cid);
  });

  const qtyByAssembly = await readKitweAssemblyInventoryQtyMap(sb, [...qtyIds]);
  const plans = planKitwePortalSetAbsorb({
    assemblies: assemblies || [],
    setItems: setItems || [],
    qtyByAssembly,
    receivedIds,
    locationId: KITWE_LOCATION_ID,
  });

  const setsCredited = [];
  const asmById = new Map((assemblies || []).map((a) => [String(a.id), a]));

  for (const plan of plans) {
    if (plan.add_units > 0) {
      const current = await readKitweAssemblyInventoryQty(sb, plan.set_assembly_id);
      await applyWarehouseSetQuantityFromRecipe(sb, {
        setAssemblyId: plan.set_assembly_id,
        locationId: KITWE_LOCATION_ID,
        targetUnits: current + plan.add_units,
        incrementOnly: true,
      });
      const setAsm = asmById.get(String(plan.set_assembly_id));
      if (setAsm) {
        const product = await findOrCreateKitweProduct(sb, setAsm);
        if (product?.id) await addProductInventoryAtKitwe(sb, product.id, plan.add_units);
      }
      setsCredited.push({
        set_assembly_id: plan.set_assembly_id,
        add_units: plan.add_units,
      });
    }
    for (const [componentId, remain] of Object.entries(plan.remainder || {})) {
      await setKitweCatalogLooseFlag(sb, componentId, remain > 0, now);
    }
  }

  return { plans, sets_credited: setsCredited };
}
