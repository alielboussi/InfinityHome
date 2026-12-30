# Phase 2.7.3 — legacy client metadata protection (proposal only)

**Not deployed.** Do not apply Firestore rules or force APK upgrades from this document.

## Current-source corrections (this branch)

Writers that could replace `warehouse_assemblies.metadata` now merge through `mergeAssemblyMetadataPreservingStoreroomPackaging` or already spread existing metadata:

| File | Function | Risk | Correction |
| --- | --- | --- | --- |
| `src/services/warehouseCatalog.js` | product save `update(row)` | Client `payload.metadata` could omit v2 packaging | Preserve packaging / history / occupancy from existing row |
| `src/FarmWarehouse1Page.js` | catalog number save | Rebuilds metadata from farm helpers | Preserve packaging on write |
| `src/WarehouseFloor2Page.js` | Floor 2 name (`floor2_set_name`) | Spread existing; still wrapped | Preserve packaging |
| `src/utils/storeroomStockMutations.js` | packaging / create / receive | Authoritative packaging writes | History collection + occupancy; omit packaging keeps v2 |
| `src/utils/storeroomLowStockAlert.js` | low-stock flag | Nested storeroom merge | Spread previous storeroom fields |
| `src/utils/kitweAssemblyMetadata.js` | `patchWarehouseAssemblyMetadata` | Field-level merge | Already safe |
| `src/utils/warehouseFloor2WipImage.js` | WIP image merge | Field-level merge | Already safe |
| `src/utils/carpentryCatalogMutations.js` | Floor 2 from farm | Spreads `whRow.metadata` | Already safe |

Stock receiving and stock corrections do not replace packaging unless a packaging payload is present.

## Remaining risk (installed APKs / old web)

Older Catalog / Orders / warehouse-mobile clients that still `update({ metadata: next })` with a full object **bypass these source fixes** if they talk to Firestore (or a server that forwards the object). Server-side merge in this branch protects **new** portal and API code paths. It does **not** fully protect:

- Previously installed Android APKs that write `warehouse_assemblies` directly.
- Cached JS bundles / old Vercel deployments still serving pre-merge catalog code.
- Any admin script using the Firebase console.

Do not claim complete protection while those clients remain.

## Minimal security rollout (when product owner authorizes)

1. Firestore rule (sketch, **do not deploy now**): on `warehouse_assemblies` update, if `resource.data.metadata.storeroom.packaging.version >= 2`, require `request.resource.data.metadata.storeroom.packaging` to remain present unless the caller is a listed admin function. Prefer field-level `storeroom.packaging` preservation over whole-document replace.
2. Ship a Catalog OTA/APK that only uses field-level metadata patches.
3. After install coverage, reject full metadata replace from unidentified clients at the warehouse-mobile dispatcher.

No production Firestore rules change in this review.
