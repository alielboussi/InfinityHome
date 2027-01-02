# Original layout audit

Recorded **2026-12-31**.

| Item | Value |
|---|---|
| Worktree HEAD | `f51646e334802d0159d4bc3ab0c9fd81e9e589cc` (`preview/label-manager-local`) |
| Production baseline | `49a396d183cd6e98f9ebc5ca2ca1b0a58fa31f64` (reachable; Merge PR #2 label Code128 numeric 99) |
| Newer merge | Not applied. Worktree not merged or overwritten. |
| Local API | `http://127.0.0.1:3101` mock settings + mock print |
| Active printer roll (persist) | 100 × 100 mm, 3 mm gap, Storeroom Classic 100 × 100 assignment preserved |

**Finding:** Eleven catalog/production jobs share the **same original renderer** (`buildWarehouseProductionLabelZpl` / `warehouseProductionLabelImage`, 80×68 mm). That is **not** Storeroom Classic. Customer completion and returns share `buildWarehouseReturnCustomerLabelZpl`. Sales storage is a third layout. Retail is 50×30 portable (plus A4 PDF). Aluminium has **no** independent thermal print operation.

Thumbnails previously reused Storeroom Classic because jobs without `defaultTemplateId` fell back to Classic. That is corrected: each job inherits its original protected template.

## Destinations

### Storeroom · Material label
- **Route ID:** `storeroom.material.print`
- **Baseline:** `server/lib/storeroomLabelPrint.js`, `server/lib/storeroomLabelV2Render.js` (`49a396d1`)
- **Trigger:** Portal storeroom Print dialog / `storeroom-label-print`
- **Original renderer:** `renderStoreroomLabelV2`
- **ZPL:** GFA of V2 raster (`storeroomLabelV2Render.js`)
- **PDF:** none
- **Worker:** `label_print_jobs.payload.items[].zpl` if queued
- **Dimensions:** 80×68 mm, 3 mm gap
- **Fields:** company, room badge, name, size, UOM, packaging, SKU Code 128, photo QR, printed stamp
- **Current template:** user assignment Storeroom Classic 100×100 (`792977b6-…`) preserved; job default Classic 80×68
- **Thumbnail:** `renderResolvedLabel` Classic/V2 or assigned portable template
- **Original preserved:** **PASS** when Classic unmodified 80×68; 100×100 is an explicit user override
- **Integration:** none beyond routing
- **Verify:** V2 decode + designer explodeGroups

### Warehouse catalog · Product / bulk; Farm; Kitwe; Carpentry; Upholstery; Production packet; Production stock increase; Temp Floor 1
- **Route IDs:** `warehouse.catalog.print`, `warehouse.catalog.bulk`, `warehouse.farm.catalog.print`, `warehouse.kitwe.catalog.print`, `workshop.carpentry.catalog.print`, `workshop.upholstery.catalog.print`, `production.packet.create`, `production.stock.increase`, `production.completion.temp_floor1`
- **Baseline:** `server/lib/productionLabelPrint.js` → `buildWarehouseProductionLabelZpl` in `zebraProductionLabelZpl.js` (~line 48)
- **Trigger:** `production-label-print`, packet-create, stock-increase; carpentry/upholstery distinguished by `client_source` / `source`, **not** by a different ZPL file
- **Original renderer:** `buildWarehouseProductionLabelZpl` + PNG `buildWarehouseProductionLabelPngBuffer`
- **ZPL:** native Code 128 `^BC` + QR `^BQ`, 80×68
- **Worker:** queued `items[].zpl` or Weblink
- **Dimensions:** 80×68 mm
- **Fields:** Bestrest Furniture, SKU, Name (wrap), optional color/pack/dims/catalog, Date, Time, photo QR
- **Current template:** `builtin-warehouse-production-80x68` (`nativeRenderer: warehouse_production`)
- **Thumbnail:** native production PNG (not Storeroom)
- **Original preserved:** **PASS** (native ZPL attached for print; PNG for preview)
- **Limitation:** PNG preview is 10 px/mm then scaled to 8 dpmm mock raster — not a ZPL emulator
- **Ambiguous mobile:** `production-label-print` with empty source/kind falls back to `warehouse.catalog.print` (shared warehouse layout). Carpentry vs upholstery is **not** guessed.

### Orders · Customer completion; Production · Customer delivery; Production · Customer painting
- **Route IDs:** `orders.customer.completion`, `production.completion.customer_delivery`, `production.completion.customer_painting`
- **Baseline:** `productionLabelPrint.js` `useCustomerTemplate` when `labelKind` is `customer_delivery` / `customer_painting` or `customerName` set with empty kind → `buildWarehouseReturnCustomerLabelZpl`
- **Fields:** SKU, Product Name, QT#, Customer Name, Customer #, Date, Time, company ± banner (PAINTING QUEUE / DELIVERY QUEUE)
- **Dimensions:** 80×68 mm
- **Current template:** `builtin-customer-order-80x68`
- **Thumbnail:** `warehouseReturnCustomerLabelImage.js` from original millimetre plan
- **Original preserved:** **PASS** with synthetic customer sample; painting vs delivery is banner text, same geometry
- **Missing `route_id`:** `labelKind=customer_*` maps to the matching sub-destination

### Returns · Customer pickup
- **Route ID:** `returns.customer.pickup`
- **Baseline:** `warehouseReturnCustomerLabelPrint.js` → same ZPL as customer completion
- **Handler:** `return-order-customer-label-print`
- **Current template:** `builtin-customer-order-80x68` (shared original, distinct route)
- **Original preserved:** **PASS** (same renderer as orders customer, different trigger)

### Sales storage · Sold item
- **Route ID:** `sales.storage`
- **Baseline:** `warehouseStorageSaleLabelPrint.js`, `zebraWarehouseStorageSaleLabelZpl.js` `buildWarehouseStorageSaleLabelZpl`
- **Fields:** SKU, Name, Customer, Customer #, Sale Date, Receipt #, Set (conditional)
- **Not** storeroom and **not** collection layout
- **Current template:** `builtin-sales-storage-80x68`
- **Thumbnail:** `warehouseStorageSaleLabelImage.js`
- **Original preserved:** **PASS** vs original image renderer

### Retail · Price tag
- **Route ID:** `retail.price.tag`
- **Baseline:** `src/utils/priceLabelPrintQueue.js`, `priceLabelPdfBatch.js`, worker `build_zebra_zpl_price_label`
- **Portable template:** `retail-price-tag-50x30` (name, barcode, price, SKU)
- **PDF/A4:** preserved
- **Thermal:** assignment 50×30; incompatible with 100×100 roll (warning, print blocked)
- **Original preserved:** **PARTIAL** — portal thermal 50×30 is the portable contract; worker still has a separate price ZPL if item has no `zpl`

### Aluminium · Workshop
- **Route ID:** `workshop.aluminum.catalog.print`
- **Baseline:** `aluminumWorkshopOps.js` — stock/measurements, **no** `*-label-print`
- **Current:** registered so it appears in Print Assignments; uses production template as placeholder
- **Original preserved:** **N/A** (no original thermal label). Do not route to carpentry.

### QA discovery probe
- **Route ID:** `qa.discovery.temp`
- **Visible only if** `LABEL_PRINT_DISCOVERY_MOCK=1`
- Removed from default lists (`discoveryMock: true`)

## Conditional production (`productionLabelPrint.js`)

| Condition | Original ZPL | Sub-destination |
|---|---|---|
| `CUSTOMER_DELIVERY` | return customer | `production.completion.customer_delivery` |
| `CUSTOMER_PAINTING` | return customer + painting banner | `production.completion.customer_painting` |
| `TEMP_CUSTOMER_FLOOR1` | warehouse production + reserve line | `production.completion.temp_floor1` |
| `PERMANENT_FLOOR1` | warehouse production | `warehouse.catalog.print` |
| empty kind + `customerName` | return customer | `orders.customer.completion` |
| empty kind, no customer | warehouse production | `warehouse.catalog.print` |

## Worker / mobile

- Worker (`label-worker/worker.py`) prints `item.zpl` when present; otherwise builds a **generic** warehouse or price ZPL. Assigned native templates now attach original ZPL so the worker does not substitute the generic builder.
- Missing `route_id` and missing `client_source` together with `production-label-print` → warehouse catalog (shared production layout). Empty handler+source+kind → **409 ambiguous**.
- APK tests: **UNTESTED** (no APK builds).

## Thumbnail vs original

| Layout family | Distinct raster | Notes |
|---|---|---|
| Storeroom V2 / Classic | Yes | 100×100 user override on storeroom only |
| Warehouse production | Yes | 9 jobs, one original file |
| Customer / returns | Yes | Shared original, job-specific samples |
| Sales storage | Yes | |
| Retail 50×30 | Yes | |

## Commands

- `node --import ./scripts/registerEsmJsOnly.mjs scripts/verifyLabelDestinations.js`
- `node --import ./scripts/registerEsmJsOnly.mjs scripts/verifyLabelPrintRegistry.js`
- Native render decode SKU `2NR97899O1NYEBZM` for production, customer, storage: **PASS**
