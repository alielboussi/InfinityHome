# TARGETED UI CORRECTION CHECKLIST

Last updated: 2026-12-07

Root cause (shared): `body.enterprise-theme button` in `corporate-ux.css` / `portal-global-theme.css` treated **every** button as a chrome action control (`inline-flex`, `nowrap`, navy fill). That stretched Refresh/Edit, turned User Activity and Delivery **cards** (they are `<button>`) into unreadable dark blocks, and clipped layby labels.

Global fix: content-sized buttons with exclusions for card-buttons, drawer, date-picker. Loaded last: `src/targeted-ui-corrections.css`.

Browser visual verification: **NOT STARTED** (no signed-in session this pass).

| Route | Screenshot issues | Extra issues | Status | Visual |
|---|---|---|---|---|
| `/customers` | Phone/country misaligned | Field height 36 vs 44 clash | IMPLEMENTED | NOT STARTED |
| `/all-sales` | Date picker lines/icon; payment vs Remove | Global input height on date | IMPLEMENTED | NOT STARTED |
| `/layby-management` | Clipped Add/Edit Payment; huge Delete | Grid 1fr + nowrap | IMPLEMENTED | NOT STARTED |
| `/ledger-mobile` | Wide Refresh/Edit/Close | Flex stretch on buttons | IMPLEMENTED | NOT STARTED |
| `/warehouse-deliveries-admin` | Dark navy card + black text | Card is a `<button>` | IMPLEMENTED | NOT STARTED |
| `/warehouse-sent-deliveries` | Huge Refresh; centred title | Search min-width + stretch | IMPLEMENTED | NOT STARTED |
| `/production-intake` | Report vs Refresh sizes | Link vs button + stretch | IMPLEMENTED | NOT STARTED |
| `/user-activity` | Overlapping name/email/count; huge header btns | Summary cards are `<button>` + nowrap | IMPLEMENTED | NOT STARTED |

## Files

- `src/corporate-ux.css` — de-stretched buttons; spinner CSS kept; no blanket `width:100%`
- `src/targeted-ui-corrections.css` — eight-route overrides
- `src/index.js` — import targeted CSS last
- `src/SentDeliveriesPage.js` — left header + toolbar class
- `src/ProductionAdminPage.js` — matching action classes

## Numeric

Spinner hide + wheel guard from previous pass remain. Not converted to `type=text`.

## Checks

Build / lint / tests: **NOT STARTED**.
