import { farmDimensionVolumeQty } from './farmBoxStock.js';
import { addAssemblySpaceToTotals, assemblySpaceMeasure } from './warehouseAssemblySpecs.js';
import { buildPacketsByAssembly } from './warehouseAssemblyPacketPool.js';
import {
  dimsHostFromQuoteLine,
  flattenPacketDimensions,
} from './warehousePacketDimensions.js';
import {
  analyzeAssemblyPacketBom,
  assemblyUsesPacketBom,
  isCompleteCatalogProduct,
  isSetAssembly,
  isStoreroomMaterialAssembly,
} from './warehouseCatalogProductCompleteness.js';
import { farmProductHasFloor1Route } from './farmDeliveryRoutes.js';

function emptyVol() {
  return { stockM3: 0, stockM2: 0, linesWithVolume: 0, linesMissingDims: 0 };
}

function addVolume(vol, host, qty, peers) {
  const locQty = Math.max(0, Number(qty) || 0);
  if (locQty <= 0) return;
  const volumeQty = farmDimensionVolumeQty(host, locQty, peers);
  addAssemblySpaceToTotals(vol, host, volumeQty);
}

function skipFloor1Host(assembly) {
  if (!assembly) return true;
  if (isStoreroomMaterialAssembly(assembly)) return true;
  const meta = assembly.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  const isFarm = meta.farm_catalog === true || meta.farm_warehouse_product === true;
  if (isFarm && !farmProductHasFloor1Route(assembly)) return true;
  return false;
}

export function matchHassanLineToAssembly(line, assemblies) {
  const list = assemblies || [];
  const aid = String(line?.assembly_id || '').trim();
  if (aid) {
    const hit = list.find((row) => String(row.id) === aid);
    if (hit) return hit;
  }
  const sku = String(line?.family_sku || '').trim().toUpperCase();
  if (sku) {
    const hit = list.find((row) => String(row.family_sku || '').trim().toUpperCase() === sku);
    if (hit) return hit;
  }
  const name = String(line?.product_name || line?.name || '').trim().toLowerCase();
  if (!name) return null;
  return list.find((row) => String(row.name || '').trim().toLowerCase() === name) || null;
}

function allocatedCartonsForCompleteProducts({
  assemblies,
  packetsByAssembly,
  assemblyWarehouseQty,
}) {
  const allocated = new Map();
  (assemblies || []).forEach((assembly) => {
    if (isSetAssembly(assembly) || skipFloor1Host(assembly)) return;
    const assemblyId = String(assembly.id);
    const pktList = packetsByAssembly.get(assemblyId) || [];
    if (!isCompleteCatalogProduct(assembly, pktList)) return;
    if (!assemblyUsesPacketBom(assembly)) return;
    const bom = analyzeAssemblyPacketBom(assembly.packet_count, pktList);
    if (!bom.isComplete) return;
    const units = Math.max(0, Math.floor(Number(assemblyWarehouseQty?.[assemblyId]) || 0));
    if (units <= 0) return;
    pktList.forEach((packet) => {
      const packetId = String(packet.id);
      const perUnit = Math.max(1, Number(packet.qty_per_unit) || 1);
      allocated.set(packetId, (allocated.get(packetId) || 0) + units * perUnit);
    });
  });
  return allocated;
}


/**
 * Extra Floor 1 m³ not already counted as complete-catalog leftover/finished units:
 * incomplete-product packets, unused packets, Hassan Kitwe inbound units with portal dims.
 */
export function sumFloor1OccupancyExtrasM3({
  assemblies = [],
  packets = [],
  assemblyPackets = [],
  assemblyWarehouseQty = {},
  floor1ListedQtyById = {},
  packetWarehouseQty = {},
  hassanLines = [],
} = {}) {
  const vol = emptyVol();
  const peers = assemblies;
  const packetsByAssembly = buildPacketsByAssembly(assemblyPackets, packets);

  const allocated = allocatedCartonsForCompleteProducts({
    assemblies,
    packetsByAssembly,
    assemblyWarehouseQty,
  });

  (packets || []).forEach((packet) => {
    const id = String(packet.id);
    const onHand = Math.max(0, Math.floor(Number(packetWarehouseQty?.[id]) || 0));
    const used = Math.max(0, Math.floor(Number(allocated.get(id) || 0)));
    const unusedQty = Math.max(0, onHand - used);
    if (unusedQty <= 0) return;
    const host = flattenPacketDimensions(packet);
    addVolume(vol, host, unusedQty, peers);
  });

  (hassanLines || []).forEach((line) => {
    const catalogHost = matchHassanLineToAssembly(line, assemblies);
    const orderHost = dimsHostFromQuoteLine(line);
    const hassanQty = Math.max(0, Number(line.quantity) || 0);
    const already = catalogHost
      ? Math.max(0, Number(floor1ListedQtyById[String(catalogHost.id)]) || 0)
      : 0;
    const extra = Math.max(0, hassanQty - already);
    const host = assemblySpaceMeasure(orderHost, 1) != null ? orderHost : catalogHost;
    if (!host) {
      if (extra > 0) vol.linesMissingDims += 1;
      return;
    }
    addVolume(vol, host, extra, peers);
  });

  return vol;
}

export function mergeOccupancyVolume(a, b) {
  const left = a || emptyVol();
  const right = b || emptyVol();
  return {
    stockM3: (Number(left.stockM3) || 0) + (Number(right.stockM3) || 0),
    stockM2: (Number(left.stockM2) || 0) + (Number(right.stockM2) || 0),
    linesWithVolume: (Number(left.linesWithVolume) || 0) + (Number(right.linesWithVolume) || 0),
    linesMissingDims: (Number(left.linesMissingDims) || 0) + (Number(right.linesMissingDims) || 0),
  };
}
