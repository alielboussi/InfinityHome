import { warehouseSkuScanMatchesStored } from '../shared/warehouseScanResolver';
import { isSetAssembly as isWarehouseSetAssembly } from '../shared/warehouseCatalogProductCompleteness';
import { assembliesUsingPacket } from './deliveryPacketAssemblies';

function assemblyId(row) {
  return String(row?.id || '').trim();
}

export function matchAssembliesByFamilySku(scan, assemblies) {
  const value = String(scan || '').trim();
  if (!value) return [];
  return (assemblies || []).filter((a) => (
    warehouseSkuScanMatchesStored(value, a?.family_sku)
    || warehouseSkuScanMatchesStored(value, a?.metadata?.family_sku)
    || warehouseSkuScanMatchesStored(value, a?.metadata?.floor1_temp_family_sku)
  ));
}

export function parentSetAssembliesForComponent(componentId, setItems, assembliesById, allowedSetIds) {
  const cid = String(componentId || '').trim();
  if (!cid) return [];
  const out = [];
  const seen = new Set();
  (setItems || []).forEach((row) => {
    if (String(row?.component_assembly_id || '') !== cid) return;
    const setId = String(row?.set_assembly_id || '').trim();
    if (!setId || seen.has(setId)) return;
    if (allowedSetIds && !allowedSetIds.has(setId)) return;
    const setAsm = assembliesById.get(setId);
    if (!setAsm) return;
    seen.add(setId);
    out.push(setAsm);
  });
  return out;
}

/**
 * Component SKU → parent set(s) with Floor 1 set qty.
 * Standalone leftover product → the product.
 * Packet shared across products/sets → unique finished targets (picker if more than one).
 */
export function finishedTargetsFromMatchedAssemblies(
  matched,
  { setItems, assembliesById, deliveryIds },
) {
  const out = [];
  const seen = new Set();
  const add = (asm) => {
    const id = assemblyId(asm);
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(asm);
  };
  (matched || []).forEach((asm) => {
    if (!asm?.id) return;
    if (isWarehouseSetAssembly(asm)) {
      if (deliveryIds.has(assemblyId(asm))) add(assembliesById.get(assemblyId(asm)) || asm);
      return;
    }
    const parents = parentSetAssembliesForComponent(
      asm.id,
      setItems,
      assembliesById,
      deliveryIds,
    );
    if (parents.length) {
      parents.forEach((setAsm) => add(assembliesById.get(assemblyId(setAsm)) || setAsm));
      return;
    }
    if (deliveryIds.has(assemblyId(asm))) add(assembliesById.get(assemblyId(asm)) || asm);
  });
  return out;
}

export function finishedTargetsFromPacketScan(packet, {
  links,
  assemblies,
  packets,
  setItems,
  assembliesById,
  deliveryIds,
}) {
  if (!packet?.id) return [];
  const using = assembliesUsingPacket(packet.id, links, assemblies, packets);
  return finishedTargetsFromMatchedAssemblies(using, { setItems, assembliesById, deliveryIds });
}
