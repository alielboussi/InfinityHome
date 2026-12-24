import { analyzeAssemblyPacketBom } from '../../src/utils/warehouseAssemblyMath.js';
import {
  assemblyUsesFinishedInventory,
  deliveryGroupSkipsFloor1PacketBom,
  deliverySessionSkipsFloor1PacketBom,
  isCustomerOrderTempFloor1Assembly,
  isFinishedProductWithoutPacketBom,
} from '../../src/utils/warehouseCatalogProductCompleteness.js';

export { deliveryGroupSkipsFloor1PacketBom, deliverySessionSkipsFloor1PacketBom };

/**
 * Factory→Kitwe truck line with no carton/packet checklist (e.g. mattress — finished qty only).
 * Requires driver confirmation on the group, not packet scans.
 */
export function isAssemblyDeliveryFinishedUnits(assembly, packetRows, options = {}) {
  if (options.skipPacketBom) return true;
  if (!assembly) return false;
  const list = packetRows || [];
  if (isCustomerOrderTempFloor1Assembly(assembly)) return true;
  if (list.length > 0) return false;
  if (isFinishedProductWithoutPacketBom(assembly, list)) return true;
  if (assemblyUsesFinishedInventory(assembly)) return true;
  const bom = analyzeAssemblyPacketBom(assembly?.packet_count, list);
  return bom.required === 0;
}

/**
 * @param {object} assembly — { id, name, packet_count }
 * @param {Array} packetRows — linked packets with id, packet_number, qty_per_unit
 * @param {Map<string, number>} scannedQtyByPacketId — cartons scanned per packet id
 * @param {number} units — finished units to ship for this assembly
 */
export function validateAssemblyShipmentBom(assembly, packetRows, scannedQtyByPacketId, units, options = {}) {
  const n = Math.max(1, Math.floor(Number(units) || 1));
  const list = packetRows || [];

  if (options.skipPacketBom) {
    return { ok: true, isComplete: true, missing: [], message: '' };
  }

  if (isAssemblyDeliveryFinishedUnits(assembly, list, options)) {
    if (!options.finishedDriverChecked) {
      return {
        ok: false,
        isComplete: true,
        missing: [],
        message: `Confirm finished units for ${assembly?.name || 'product'} before send.`,
      };
    }
    return { ok: true, isComplete: true, missing: [], message: '' };
  }

  const bom = analyzeAssemblyPacketBom(assembly?.packet_count, list);
  const missing = [];

  if (!bom.isComplete) {
    return {
      ok: false,
      isComplete: false,
      missing,
      message: `BOM incomplete on ${assembly?.name || 'product'} (${bom.cartonsPerUnit}/${bom.required} cartons).`,
    };
  }

  for (const packet of list) {
    const need = n * Math.max(1, Number(packet.qty_per_unit) || 1);
    const have = Number(scannedQtyByPacketId.get(String(packet.id)) || 0);
    if (have < need) {
      missing.push({
        packet_id: packet.id,
        packet_number: packet.packet_number,
        sku: packet.sku,
        name: packet.name,
        need,
        have,
        short_by: need - have,
      });
    }
  }

  if (missing.length) {
    const nums = missing.map((m) => `#${m.packet_number}`).join(', ');
    return {
      ok: false,
      isComplete: true,
      missing,
      message: `Missing packet line(s) ${nums} for ${n} unit(s) of ${assembly?.name || 'product'}.`,
    };
  }

  return { ok: true, isComplete: true, missing: [], message: '' };
}
