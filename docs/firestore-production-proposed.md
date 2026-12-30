# Proposed production Firestore rules (not deployed)

File: `firestore.production-proposed.rules`

Live `firestore.rules` remain signed-in catch-all until separately approved.

## Permission source

Production does **not** use `ihRole` custom claims. User Access lives in login-access records and is enforced on **HTTP APIs** (`carpentry-catalog`, `warehouse-mobile`) after Bearer verification. Firestore rules cannot distinguish Catalog vs web for the same Google account.

## Model

| Collection | Client SDK | Admin SDK (portal + workshop APIs) |
| --- | --- | --- |
| `warehouse_assembly_inventory` | read if signed in; **no writes** | full |
| `warehouse_stock_operations` | read if signed in; **no writes** | full |
| `warehouse_packaging_history` | read if signed in; **no writes** | full |
| `storeroom_scan_out_events` | read if signed in; **no writes** | full |
| `warehouse_assemblies` storeroom materials | read; **no create/update/delete** | full |
| other assemblies | signed-in create/update (packaging v2 preserved) | full |
| sales / stocktake / transfers / jobs | signed-in (unchanged catch-all) | full |
| unauthenticated | denied on protected collections | n/a |

Catalog storeroom mutations remain **403** on `warehouse-mobile` even when the same person is `canManageCatalog` on the web portal.

Workshop deductions stay on `POST /api/warehouse-mobile` `op=production-job-materials-save` (Admin).
