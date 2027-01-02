# Print route audit (local worktree)

Working path: `C:\Projects\IH-label-manager`  
Branch: `preview/label-manager-local`  
Latest reviewed Infinity-Home tip: `49a396d1` (production-only files checked out; overlapping storeroom print dialog / AppChrome catalog prefetch / group product names merged).  
Local label-manager work preserved. No production deploy.

## Active product-label sinks

| Route ID | App / screen | Trigger | Handler | Renderer | Transport | Status |
|---|---|---|---|---|---|---|
| storeroom.material.print | Portal storeroom Print | StoreroomLabelPrintDialog | storeroom-label-print | labelTemplateRender via resolveRouteLayout | Mock / Weblink / label_print_jobs | Active |
| warehouse.catalog.print | Portal catalog / floors | WarehouseProductionLabelPrintDialog | production-label-print | assigned portable **or** built-in ZPL | Mock / Weblink / queue | Active |
| warehouse.catalog.bulk | Bulk dialogs | production-label-print | same | same | Active |
| warehouse.farm.catalog.print | Farm | production-label-print + source | same | Active if source contains farm |
| warehouse.kitwe.catalog.print | Kitwe | same | Active if source contains kitwe |
| workshop.carpentry.catalog.print | Carpentry / floor 2 | same | Derived from source |
| workshop.upholstery.catalog.print | Upholstery | same | Derived from source |
| production.packet.create | Packet create | production-packet-create | same | Active |
| production.stock.increase | Stock increase | production-stock-increase | same | Active |
| orders.customer.completion | Quote completion | production-label-print | customer ZPL unless assigned | Active |
| returns.customer.pickup | Returns | return-order-customer-label-print | warehouseReturnCustomerLabelPrint | Active |
| sales.storage | Sales storage | orders-storage-label-test | storage ZPL | Active |
| retail.price.tag | /price-labels | price-label-queue | portable 50×30 template when assigned; thermal PDF otherwise | Mixed |

## Worker / mobile

- `label-worker/worker.py` still consumes `label_print_jobs`. Mock local (`LABEL_PRINT_MOCK=1`) never reaches a physical printer. **No worker.py change required** for routing: ZPL is built on the server before enqueue.
- Installed APKs still call `production-label-print`. Server derives the route from `client_source`. **No APK change in this task.** Future: send an explicit `route_id` from carpentry vs upholstery when `client_source` is missing.

## Generated duplicates

`server/handlers/warehouse-mobile.vercel.cjs` is a generated snapshot and does not yet include the extra `label-settings-*` ops. Canonical local API is `server/handlers/warehouse-mobile.js` (emu-api). Do not treat vercel.cjs as the settings source of truth until the bundle script is regenerated.

## Discovery

Print assignments poll destinations every 4s. Extra jobs in `tmp-storeroom-label-proofs/extra-print-jobs.json` appear while the page stays open (no UI seed). `LABEL_PRINT_DISCOVERY_MOCK=1` also injects `qa.discovery.mock`.
