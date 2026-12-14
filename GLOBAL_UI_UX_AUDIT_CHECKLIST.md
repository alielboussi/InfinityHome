# GLOBAL UI/UX AUDIT CHECKLIST

Last updated: 2026-12-07  
Theme: Corporate Navy (preserved). Layout/UX overlay: `src/corporate-ux.css`. Wheel guard: `src/utils/preventNumberInputWheel.js`.

Status key: NOT STARTED | IN PROGRESS | IMPLEMENTED | VERIFIED | BLOCKED

## Architecture

| Item | Status | Notes |
|---|---|---|
| Route inventory (`src/App.js`) | IMPLEMENTED | See routes below |
| Design tokens (`src/design-tokens.css`) | IMPLEMENTED | `--brand-btn-height` 36px; navy tokens unchanged |
| Spinner hide (global CSS) | IMPLEMENTED | `input[type=number]` appearance textfield; webkit spin buttons none |
| Wheel vs number value | IMPLEMENTED | Capture `wheel` on number inputs; scroll parent instead of changing value |
| Button height scale | IMPLEMENTED | xs 28 / sm 32 / std 36 / POS lg 40 |
| Toolbar / header / form footer CSS | IMPLEMENTED | Flex align, wrap, 8px gaps |
| Warehouse card actions | IMPLEMENTED | Shared action row, matching 32px buttons |
| Print CSS | NOT STARTED | Intentionally not restyled |
| Stocktake PDF/period pipeline | BLOCKED | STOCKTAKE_PIPELINE_LOCKED — no file edits |
| Kitwe set-row display | BLOCKED | KITWE_PRODUCTS_SET_DISPLAY_LOCKED — no set-row UI edits |
| Browser visual verification | NOT STARTED | No signed-in portal session this pass |
| `npm run build` / lint / tests | NOT STARTED | Not run this pass |

## Shared components

| Component | Status | Button | Inputs | Wheel/spinners | Notes |
|---|---|---|---|---|---|
| `AppChrome` sidebar/header | IMPLEMENTED | — | — | — | Layout only via global CSS |
| `WarehouseCatalogListChrome` | IMPLEMENTED | IN PROGRESS | IMPLEMENTED | IMPLEMENTED | Inherits global |
| `WarehouseAssemblyInlineSpecs` | IMPLEMENTED | n/a (blur-save) | IMPLEMENTED | IMPLEMENTED | L/W/H aligned, no spinner |
| `WarehouseCatalogBulkLabelToolbar` | IMPLEMENTED | IN PROGRESS | IMPLEMENTED | IMPLEMENTED | |
| Modals (portal / POS / warehouse) | IMPLEMENTED | IMPLEMENTED | IMPLEMENTED | IMPLEMENTED | Footer flex end via CSS |
| Tables / data grids | IMPLEMENTED | IMPLEMENTED | IMPLEMENTED | IMPLEMENTED | Compact 32px row buttons |

## Routes / pages

Redirect-only routes inherit parent module status.

| Route | Module | Status | Visual |
|---|---|---|---|
| `/login` | Auth | IMPLEMENTED | NOT STARTED |
| `/dashboard` | Overview | IMPLEMENTED | NOT STARTED |
| `/customers` | Sales | IMPLEMENTED | NOT STARTED |
| `/all-sales` `/pos` `/pos-mobile` | POS | IMPLEMENTED | NOT STARTED |
| `/layby-management` `/layby-management-mobile` | Sales | IMPLEMENTED | NOT STARTED |
| `/quotes-board` `/orders` `/factory-orders` | Orders | IMPLEMENTED | NOT STARTED |
| `/orders/create` `/showroom-orders/create` | Orders | IMPLEMENTED | NOT STARTED |
| `/hassan-floor-2` `/hassan-farm` | Orders | IMPLEMENTED | NOT STARTED |
| `/quotationer` | Quotes | IMPLEMENTED | NOT STARTED |
| `/ledger-mobile` | Sales | IMPLEMENTED | NOT STARTED |
| `/sales-report-mobile` | Reports | IMPLEMENTED | NOT STARTED |
| `/warehouse-deliveries-admin` | Fulfillment | IMPLEMENTED | NOT STARTED |
| `/warehouse-sent-deliveries` | Fulfillment | IMPLEMENTED | NOT STARTED |
| `/warehouse-deliveries` | Fulfillment | IMPLEMENTED | NOT STARTED |
| `/warehouse-repairs-admin` `/warehouse-returns` | Fulfillment | IMPLEMENTED | NOT STARTED |
| `/transfers` `/All-Transfers` | Fulfillment | IMPLEMENTED | NOT STARTED |
| `/warehouse-floors` Floor 1/2/Farm | Warehouse | IMPLEMENTED | NOT STARTED |
| `/warehouse-storerooms` | Warehouse | IMPLEMENTED | NOT STARTED |
| `/warehouse-products/new` `/edit` | Warehouse | IMPLEMENTED | NOT STARTED |
| `/warehouse-products/packets` | Warehouse | IMPLEMENTED | NOT STARTED |
| `/materials-uom` | Warehouse | IMPLEMENTED | NOT STARTED |
| `/production-catalogs` `/production-jobs` `/production-intake` | Production | IMPLEMENTED | NOT STARTED |
| `/categories` | Inventory | IMPLEMENTED | NOT STARTED |
| `/kitwe-products` `/kitwe-products/sets` | Inventory | IMPLEMENTED | NOT STARTED (set-row UI locked) |
| `/products-list` `/products-list/locations` | Inventory | IMPLEMENTED | NOT STARTED |
| `/products` `/sets` `/edit-set/:id` | Inventory | IMPLEMENTED | NOT STARTED |
| `/price-labels` `/price-label-mobile` | Inventory | IMPLEMENTED | NOT STARTED |
| `/stocktake` `/stocktake/count/:slug` | Stocktake | BLOCKED | Locked pipeline files |
| `/reports` | Reports | IMPLEMENTED | NOT STARTED |
| `/reversal` | Admin | IMPLEMENTED | NOT STARTED |
| `/user-activity` (Log) | Admin | IMPLEMENTED | NOT STARTED |
| `/user-access` (User Control) | Admin | IMPLEMENTED | NOT STARTED |
| `/warehouse-delivery-drivers` | Admin | IMPLEMENTED | NOT STARTED |
| `/warehouse-production-presets` | Admin | IMPLEMENTED | NOT STARTED |
| `/company-settings` | Admin | IMPLEMENTED | NOT STARTED |
| `/fulfillment-floor1-delivery` | Hidden route | IMPLEMENTED | NOT STARTED |
| `/lusaka-stock` `/stock-app` mobile locked | Special | IMPLEMENTED | NOT STARTED |
| `/warehouse-returns-trackage` `/warehouse-storage` | Warehouse | IMPLEMENTED | NOT STARTED |
| `/zero-stock-location` | Admin | IMPLEMENTED | NOT STARTED |

## Intentional exceptions

- POS `+` / `−` quantity stepper buttons kept (not native spinners).
- Native `type="number"` kept (validation, min/max/step, mobile numeric keyboard).
- Print / PDF document CSS not changed.
- Stocktake period/PDF code not edited.
- Kitwe set expand/hide rules not edited.
- Product/swatch/chart data colours unchanged.

## Visual verification

None this session (no authenticated browser pass). Do not mark VERIFIED until pages are rendered.

## Resume

Next: sign in and inspect warehouse floors, POS, products list, deliveries, User Control; then run `npm run build`.
