# Zebra production label configuration

Production completion labels use the existing **Weblink SendFileToPrinter** path when configured; otherwise jobs are queued in **`label_print_jobs`** for the warehouse label worker.

## Vercel / server environment

| Variable | Purpose |
|----------|---------|
| `ZEBRA_PRINT_HOST` | Printer Weblink host (required for direct print) |
| `ZEBRA_PRINT_USER` / `ZEBRA_PRINT_PASSWORD` | Weblink auth (see `server/lib/zebraSendFileToPrinter.js`) |
| `ZEBRA_PRINTER_DPI` | Default `203` |
| `ZEBRA_LABEL_WIDTH_MM` / `ZEBRA_LABEL_HEIGHT_MM` / `ZEBRA_LABEL_GAP_MM` | Physical stock (defaults 80×68 mm) |
| `WAREHOUSE_LABEL_CLOUD_ONLY` | Default `true` — skip local queue when Weblink missing |
| `ZEBRA_PRINT_FALLBACK_QUEUE` | Set `true` to enqueue on Weblink failure |

## Label kinds (automatic)

Selected in `server/lib/productionCompletionLabelPrint.js`:

- **Painting queue** — carpentry partial/finish → painting  
- **Delivery queue** — carpentry / painting → delivery  
- **Temp Floor 1** — customer order temp SKU (upholstery + painting)  
- **Permanent Floor 1** — showroom stock  

Idempotency: `quote_production_routing.metadata.label_print_ledger`.

## Regression

- `node scripts/verifyZebraProductionLabelIntegration.js`  
- `node scripts/previewZebraLabelsNow.js` (local ZPL preview when env allows)

Physical printer proof remains on-site (not CI).