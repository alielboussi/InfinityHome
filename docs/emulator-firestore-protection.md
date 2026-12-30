# Emulator-only stock write protection (not for `firebase deploy`)

Claims live on Auth emulator custom attributes `ihRole`. A signed-in user with no stock claim is **not** an inventory manager.

Inventory quantity changes must bump `inventory_revision`. Receivers may only increase quantity. Production may only decrease quantity and cannot create opening stock. Correctors and owners may set any quantity.

## Roles (synthetic)

| Role | Inventory / ops create | History mutate | Assemblies update (v2 packaging kept) |
| --- | --- | --- | --- |
| owner | yes | no (create only) | yes |
| receiver | increase only | no | yes |
| corrector | yes | no | yes |
| production | deduct only; no opening create | no | yes |
| catalog_readonly | no (read yes) | no | no |
| employee (signed in only) | no | no | no |
| unauthenticated | no | no | no |

`warehouse_stock_operations` and `warehouse_packaging_history` are immutable after create.

## Direct writers (production inventory)

| Surface | Path | How it writes today | Live-rules migration if this sketch were promoted |
| --- | --- | --- | --- |
| Portal receive/correct | `src/utils/storeroomStockMutations.js` → `applyStoreroomStockOpsAtomic` | Authenticated client Firestore transaction | Keep client tx **or** route through existing `api` Admin SDK (`server/lib/storeroomStockOpsAdmin.js` / warehouse-mobile). Prefer Admin if rules deny all client stock writes. |
| Portal catalog occupancy | `src/db/firestoreAdapter.js` `setInventory` | Same transaction | Same |
| Portal BOM deduct | `server/lib/storeroomBomDeduction.js` | Same adapter | Same |
| Manufacturing / carpentry catalog | `src/utils/carpentryCatalogMutations.js`, `warehouseSetAssemblyQty.js` | Client `from('warehouse_assembly_inventory')` | **Must** go through Admin stock API or keep `production` claim on workshop accounts. |
| Transfers / stocktake | POS `sales`, `stock_periods` (catch-all) | Unrelated collections | Do not tighten catch-all. |
| Android Warehouse Catalog | `mobile-apps/warehouse-catalog` + shared `warehouseCatalogStock.js` | Direct SDK upserts | **Migration required** before production rules: wrap receive/correct/occupancy in authenticated HTTP (`warehouse-mobile`) using Admin SDK. |
| Android Carpentry / Painting / Upholstery | `storeroomStockMutations` copies / production kiosk | Direct SDK | Same HTTP migration, or mint `ihRole=production` via Admin only (not client-writable ACL). |
| Backend | `server/handlers/warehouse-mobile.js`, `storeroomStockOpsAdmin.js` | Admin SDK (bypasses rules) | Preferred for protected collections. |

Do not deploy `emulator/firestore.rules`.
