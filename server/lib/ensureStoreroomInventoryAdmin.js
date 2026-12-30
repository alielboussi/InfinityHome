import { setWarehouseCatalogPersistence } from '../../src/utils/warehouseCatalogPersistence.js';
import {
  applyOpeningInventoryIfSafeAdmin,
  applyStoreroomStockOpsAtomicAdmin,
  createDocIfAbsentAdmin,
} from './storeroomStockOpsAdmin.js';

let configured = false;

/** Bind Admin SDK stock transactions for all server inventory mutations. */
export function ensureStoreroomInventoryAdmin() {
  if (configured) return;
  setWarehouseCatalogPersistence({
    applyStoreroomStockOpsAtomic: applyStoreroomStockOpsAtomicAdmin,
    createDocIfAbsent: createDocIfAbsentAdmin,
    applyOpeningInventoryIfSafe: applyOpeningInventoryIfSafeAdmin,
  });
  configured = true;
}
