import { isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { collectFactorySetComponentAssemblyIds } from './warehouseSetItems.js';
import {
  buildWarehouseAssemblyLeftoverQtyMap,
  computeWarehouseSetBuildableQty,
} from './warehouseSetMath.js';

/** Hide set components unless leftover (excess) qty remains — same rule as Floors. */
export function shouldShowFarmWarehouseSetAwareRow(assembly, {
  setComponentIds,
  leftoverQty = 0,
  setQty = 0,
  searchActive = false,
} = {}) {
  if (!assembly) return false;
  if (isWarehouseSetAssembly(assembly)) {
    if (searchActive) return true;
    return Math.max(0, Math.floor(Number(setQty) || 0)) > 0;
  }
  const id = String(assembly.id || assembly.assembly_id || '');
  if (!id) return true;
  if (!(setComponentIds instanceof Set) || !setComponentIds.has(id)) return true;
  if (searchActive) return true;
  return Math.max(0, Math.floor(Number(leftoverQty) || 0)) > 0;
}

export function buildFarmWarehouseSetStockMaps({
  assemblies,
  setItems,
  recipeLocationId,
  qtyAt,
  locationIds = [],
} = {}) {
  const loc = String(recipeLocationId || '').trim();
  const setComponentIds = collectFactorySetComponentAssemblyIds(setItems, loc);
  const leftoverByLocation = {};
  const setQtyByLocation = {};
  const lids = (locationIds || []).map((id) => String(id || '').trim()).filter(Boolean);

  lids.forEach((lid) => {
    const qtyMap = {};
    (assemblies || []).forEach((asm) => {
      const id = String(asm.id || '');
      if (!id) return;
      const onHand = Math.max(0, Math.floor(Number(qtyAt?.(id, lid)) || 0));
      if (isWarehouseSetAssembly(asm)) {
        const buildable = computeWarehouseSetBuildableQty(
          id,
          setItems,
          (componentId) => Math.max(0, Math.floor(Number(qtyAt?.(componentId, lid)) || 0)),
          loc,
        );
        qtyMap[id] = buildable;
      } else {
        qtyMap[id] = onHand;
      }
    });
    leftoverByLocation[lid] = buildWarehouseAssemblyLeftoverQtyMap(
      qtyMap,
      setItems,
      assemblies,
      { locationId: loc },
    );
    const setQty = {};
    (assemblies || []).forEach((asm) => {
      if (!isWarehouseSetAssembly(asm)) return;
      const id = String(asm.id);
      setQty[id] = qtyMap[id] || 0;
    });
    setQtyByLocation[lid] = setQty;
  });

  return { setComponentIds, leftoverByLocation, setQtyByLocation };
}
