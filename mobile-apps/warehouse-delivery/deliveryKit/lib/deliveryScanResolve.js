import {
  expandWarehouseSkuMatchKeys,
  isWarehousePacketCartonSku,
  normalizeWarehouseProductSku,
  resolvePacketFromScan,
  warehouseSkuScanMatchesStored,
} from '../shared/warehouseScanResolver';
import { isFinishedProductWithoutPacketBom } from '../shared/warehouseCatalogProductCompleteness';
import {
  assemblyUsesWarehouseBoxLabels,
} from '../shared/warehouseDeliveryBoxUnits';
import { buildPacketsByAssembly } from '../shared/warehousePacketGrouping';
import { productionScanResolveCandidates } from './productionLabelQrScan';

function resolveAssemblyFromScanCandidates(candidates, assemblies) {
  for (const candidate of candidates) {
    const productKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(candidate));
    const assembly = (Array.isArray(assemblies) ? assemblies : [])
      .filter((a) => a && typeof a === 'object')
      .find((a) => {
        const metaSku = String(a?.metadata?.family_sku || a?.metadata?.floor1_temp_family_sku || '').trim();
        if (warehouseSkuScanMatchesStored(candidate, a.family_sku)
          || (metaSku && warehouseSkuScanMatchesStored(candidate, metaSku))) {
          return true;
        }
        const stored = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(a.family_sku));
        const extra = metaSku ? expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(metaSku)) : new Set();
        for (const key of productKeys) {
          if (key && (stored.has(key) || extra.has(key))) return true;
        }
        return false;
      });
    if (assembly) return assembly;
  }
  return null;
}

function packetRowsForAssembly(assemblyId, assemblyPackets, packets) {
  const byAssembly = buildPacketsByAssembly(assemblyPackets, packets);
  return byAssembly.get(String(assemblyId)) || [];
}

function classifyAssemblyScan(assembly, pktList) {
  if (isFinishedProductWithoutPacketBom(assembly, pktList)) {
    return { kind: 'assembly', assembly, pktList };
  }
  if (assemblyUsesWarehouseBoxLabels(assembly, pktList)) {
    return { kind: 'assembly_box', assembly, pktList, truckBoxes: 1 };
  }
  if ((pktList || []).length > 0) {
    return { kind: 'assembly', assembly, pktList };
  }
  return { kind: 'assembly_sku_needs_carton', assembly };
}

/**
 * @returns {{ kind: 'packet', packet } | { kind: 'assembly', assembly, pktList? } | { kind: 'assembly_box', assembly, pktList } | { kind: 'assembly_sku_needs_carton', assembly } | null}
 */
export function resolveDeliveryCatalogScan(scan, { assemblies, packets, assemblyPackets }) {
  const value = String(scan || '').trim();
  if (!value) return null;

  const candidates = productionScanResolveCandidates(value);
  const productNorm = normalizeWarehouseProductSku(value);
  const preferProductFirst = Boolean(
    productNorm && !isWarehousePacketCartonSku(productNorm),
  );

  if (preferProductFirst) {
    const assembly = resolveAssemblyFromScanCandidates(candidates, assemblies);
    if (assembly) {
      const pktList = packetRowsForAssembly(assembly.id, assemblyPackets, packets);
      return classifyAssemblyScan(assembly, pktList);
    }
  }

  for (const candidate of candidates) {
    const packet = resolvePacketFromScan(candidate, packets || []);
    if (packet) return { kind: 'packet', packet };
  }

  if (!preferProductFirst) {
    const assembly = resolveAssemblyFromScanCandidates(candidates, assemblies);
    if (assembly) {
      const pktList = packetRowsForAssembly(assembly.id, assemblyPackets, packets);
      return classifyAssemblyScan(assembly, pktList);
    }
  }

  const qtDigits = String(value || '').trim().replace(/^qt[#\s-]*/i, '').replace(/\D/g, '');
  if (qtDigits) {
    const quoteLabel = `QT#${qtDigits}`.toUpperCase();
    const quoteAssembly = (Array.isArray(assemblies) ? assemblies : []).find((a) => {
      const m = a?.metadata;
      if (!m || (m.customer_order_temp_floor1 !== true && m.delete_after_floor1_delivery !== true)) return false;
      return String(m.quote_number || '').trim().toUpperCase() === quoteLabel
        || expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(a.family_sku)).has(value);
    });
    if (quoteAssembly) {
      const pktList = packetRowsForAssembly(quoteAssembly.id, assemblyPackets, packets);
      return classifyAssemblyScan(quoteAssembly, pktList);
    }
  }

  return null;
}
