# Zebra production label integration checklist

Statuses: NOT STARTED | IN PROGRESS | IMPLEMENTED | VERIFIED | BLOCKED

## Phase 1 — Architecture audit

| Item | Status | Notes |
|------|--------|-------|
| Zebra Weblink (`server/lib/zebraSendFileToPrinter.js`) | IMPLEMENTED | SendFileToPrinter when `ZEBRA_PRINT_*` configured; else `label_print_jobs` queue |
| ZPL warehouse labels 80×68 mm (`zebraProductionLabelZpl.js`, `warehouseProductionLabelLayout.js`) | IMPLEMENTED | DPI via `ZEBRA_PRINTER_DPI` (default 203) |
| Return/customer route labels (`zebraReturnCustomerLabelZpl.js`) | IMPLEMENTED | Code 128 + product QR |
| Production enqueue (`productionLabelPrint.js`) | IMPLEMENTED | Extended with `labelKind`, destination banners |
| Bulk kiosk / portal (`warehouseBulkLabelPrint.js`, catalog modals) | IMPLEMENTED | Unchanged; reuse same ZPL stack |
| Physical printer verification | BLOCKED | Requires on-site Zebra device |

## Phase 2 — Central label selection

| Item | Status | Notes |
|------|--------|-------|
| `src/utils/productionCompletionLabelKind.js` | IMPLEMENTED | Painting / Delivery / Temp Floor 1 / Permanent Floor 1 |
| `server/lib/productionCompletionLabelPrint.js` | IMPLEMENTED | `printProductionCompletionLabels`, idempotency ledger |
| Rule A/B overlap (single label per completion event) | IMPLEMENTED | Temp Floor 1 prints inside credit; completion path skips duplicate |
| Duplicate prevention (`label_print_ledger` in routing metadata) | IMPLEMENTED | Stable `idempotencyKey` per handoff/finish |

## Phase 3–9 — Workflow integration

| Item | Status | Notes |
|------|--------|-------|
| Carpentry +1 → Painting | IMPLEMENTED | `sendPartialCarpentryQuoteLineToPainting` |
| Carpentry / partial → Delivery | IMPLEMENTED | `handoffQuoteLinePartialToDelivery` destination labels |
| Upholstery / Painting customer → Floor 1 temp SKU | IMPLEMENTED | `creditCustomerOrderTempFloor1` + temp SKU barcode on warehouse ZPL |
| Showroom → Floor 1 permanent label | IMPLEMENTED | `printQuoteOrderLineLabels` + permanent template |
| Painting job finish → Delivery / Floor 1 | IMPLEMENTED | `finishPaintingProductionJob` |
| Full quote complete labels | IMPLEMENTED | `completeQuoteProductionOrder` + idempotency prefix |
| Mandatory typed OK | VERIFIED | Unchanged; print only after successful commit |
| Signed delivery temp cleanup | VERIFIED | Pre-existing `retireCustomerOrderTempFloor1IfEmpty` |

## Phase 10–13 — Jobs, failures, reprint, portal

| Item | Status | Notes |
|------|--------|-------|
| Persistent `label_print_jobs` payloads | IMPLEMENTED | `label_kind`, `completion_idempotency_key` on payload |
| Printer offline / completion still succeeds | IMPLEMENTED | Existing warning pattern (`label_print_warning`) |
| Manual reprint UI (apps + portal) | IN PROGRESS | Reuse existing label modals; carpentry handoff shows `label_print_warning` |
| Web portal print visibility | IN PROGRESS | Extend production tracking when print job id returned |
| English / Arabic UI strings | IMPLEMENTED | `productionLabelPrintTitle` + related keys (carpentry i18n); see `docs/zebra-production-label-configuration.md` |

## Testing

| Test | Status | Notes |
|------|--------|-------|
| Z01–Z12 automated markers | IMPLEMENTED | `scripts/verifyZebraProductionLabelIntegration.js` |
| Z13–Z18 physical / E2E | BLOCKED / NOT STARTED | Needs devices and staging |
| Build hook | IMPLEMENTED | `scripts/checkEnv.js` runs verify script |

## Configuration required (not guessed)

- `ZEBRA_PRINT_HOST` / Weblink credentials (see `zebraSendFileToPrinter.js`)
- Optional: `ZEBRA_LABEL_WIDTH_MM`, `ZEBRA_LABEL_HEIGHT_MM`, `ZEBRA_PRINTER_DPI`
- Windows label worker for `label_print_jobs` when Weblink absent and `WAREHOUSE_LABEL_CLOUD_ONLY=false`

Last updated: 2025-12-08 (implementation pass — software verification only for physical print)