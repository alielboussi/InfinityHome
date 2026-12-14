import { WAREHOUSE_FACTORY_LOCATION_ID } from '../constants/warehouseShowroomLocations';
import { completeUnitsAtLocation } from '../services/warehouseTransfer';
import { buildPacketsByAssembly } from './warehouseAssemblyPacketPool';
import { assemblyDerivesWarehouseStockFromPackets } from './warehouseAssemblyMath';
import {
  assemblyUsesPacketBom,
  isCompleteCatalogProduct,
  isSetAssembly,
  isStoreroomMaterialAssembly,
} from './warehouseCatalogProductCompleteness';
import { isWarehouseSetAssembly } from './warehouseSetMath';

function stockMapsFromCatalog(catalog) {
  const whId = String(catalog?.warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID);
  const packetsByAssembly = buildPacketsByAssembly(
    catalog?.assemblyPackets || [],
    catalog?.packets || [],
  );
  const assemblyWarehouseQty = {};
  const invRows = catalog?.assemblyInventory || [];
  const inventory = catalog?.inventory || [];

  const qtyForProduct = (assembly) => {
    const id = String(assembly.id);
    const pktList = packetsByAssembly.get(id) || [];
    if (assemblyDerivesWarehouseStockFromPackets(assembly, pktList)) {
      return completeUnitsAtLocation(pktList, inventory, whId, assembly.packet_count, {
        assemblyId: assembly.id,
        assemblyPacketRows: catalog?.assemblyPackets || [],
        catalogPackets: catalog?.packets || [],
      });
    }
    const row = invRows.find(
      (r) => String(r.assembly_id) === id && String(r.location_id) === whId,
    );
    return Math.max(0, Number(row?.quantity) || 0);
  };

  (catalog?.assemblies || []).forEach((a) => {
    const id = String(a.id);
    assemblyWarehouseQty[id] = qtyForProduct(a);
  });

  return { packetsByAssembly, assemblyWarehouseQty, whId };
}

function mapDeliveryRow(assembly, packetsByAssembly, assemblyWarehouseQty) {
  const id = String(assembly.id);
  const pktList = packetsByAssembly.get(id) || [];
  const onHand = Math.max(0, Number(assemblyWarehouseQty[id] ?? 0));
  return {
    assembly,
    pktList,
    onHand,
    kind: 'product',
  };
}

/**
 * Floor 1 product SKUs eligible for Factory → Kitwe delivery.
 * Sets are Kitwe-only; scan individual SKUs.
 * @param {object} catalog fetchWarehouseCatalog payload
 */
export function filterFulfillmentFloor1DeliveryProducts(catalog) {
  const list = catalog?.assemblies;
  if (!Array.isArray(list) || !list.length) return { products: [], packetsByAssembly: new Map() };

  const { packetsByAssembly, assemblyWarehouseQty } = stockMapsFromCatalog(catalog);

  const products = list.filter((assembly) => {
    if (!assembly?.id) return false;
    if (isStoreroomMaterialAssembly(assembly)) return false;
    if (isSetAssembly(assembly) || isWarehouseSetAssembly(assembly)) return false;

    const id = String(assembly.id);
    const pktList = packetsByAssembly.get(id) || [];
    const onHand = Math.max(0, Number(assemblyWarehouseQty[id] ?? 0));
    if (onHand <= 0) return false;

    // On-hand Floor 1 SKUs are deliverable (set leftovers / incomplete carton BOM do not hide them).
    if (isCompleteCatalogProduct(assembly, pktList)) return true;
    if (assemblyUsesPacketBom(assembly) && pktList.length > 0) return true;
    return true;
  }).map((assembly) => mapDeliveryRow(
    assembly,
    packetsByAssembly,
    assemblyWarehouseQty,
  ));

  products.sort((a, b) => String(a.assembly.name || '').localeCompare(String(b.assembly.name || '')));

  return { products, packetsByAssembly };
}

export function searchFulfillmentDeliveryProducts(productRows, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return productRows.slice(0, 40);
  return productRows.filter(({ assembly }) => {
    const hay = [
      assembly.name,
      assembly._displayName,
      assembly.family_sku,
      assembly.category_name,
      ...(Array.isArray(assembly._colorNames) ? assembly._colorNames : []),
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q)
      || String(assembly.family_sku || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(q.replace(/[^a-z0-9]/g, ''));
  }).slice(0, 40);
}
