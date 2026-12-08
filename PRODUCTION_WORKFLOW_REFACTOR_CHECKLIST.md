# Production workflow refactor checklist

Spec source: `Massive Changes 1.txt`

Statuses: NOT STARTED | IN PROGRESS | IMPLEMENTED | VERIFIED | BLOCKED

## Initial codebase audit

- **Status:** IMPLEMENTED
- Entry points: mobile workshop apps, web `ProductionAdminPage` / tracking panel, `server/handlers/warehouse-mobile.js`.

## Timer removal

- **Status:** IMPLEMENTED
- Carpentry quote detail: no production timer UI; accept + line completion only.
- Upholstery quote detail + unified jobs: timer / pause UI removed; job start uses play → resume API only (no elapsed display).
- Painting jobs screen: timer / pause removed; start + finish with typed OK.
- Web `ProductionJobsTrackingPanel`: elapsed timer chips removed; started/completed timestamps retained.
- Return / repair orders: no elapsed timer or pause; play accepts (or resumes legacy paused rows); complete stops (`WorkshopRepairInboxCard`, `WarehouseRepairsScreen`, unified jobs lists).

## Carpentry workflow

- **Status:** IMPLEMENTED
- Single-unit **+** with Painting/Delivery + typed **OK** (`quoteProductionPartialUi`, `QuoteDetailScreen`).
- Server single-unit cap per partial-ready request.

## Upholstery workflow

- **Status:** IMPLEMENTED
- Floor 1–only completion (quotes, manufacture jobs, line handoffs); typed **OK** on handoff and order end.
- No delivery/painting destination selectors on upholstery completions.
- Customer temp Floor 1 products: existing `customerOrderFloor1Temp.js` + delivery sign-off retire path (see delivery cleanup).

## Painting workflow

- **Status:** IMPLEMENTED
- Finish: Floor 1 or Delivery Queue after typed **OK**; server validates `confirm_text`.
- Stage qty via existing unit stepper + painting job APIs (no timer gate).

## Hassan Awad showroom material before start

- **Status:** IMPLEMENTED
- Server `hassanProductionStartGate.js` on quote accept (`quoteProductionRouting.js`).

## Hassan Awad customer order rules

- **Status:** IMPLEMENTED
- Customer orders may start without showroom material gate (server exception path).

## Mandatory OK confirmation

- **Status:** IMPLEMENTED
- `ConfirmTypeOkModal` (exact `OK`); `productionCompletionConfirm.js` on quote complete/handoff, upholstery/painting job finish.

## Temporary Floor 1 products / SKU / cleanup

- **Status:** IMPLEMENTED
- Create/reuse: `customerOrderFloor1Temp.js`, quote/painting routing hooks.
- Retire on signed delivery: `warehouseDeliveryAcceptStock.js` → `retireCustomerOrderTempFloor1IfEmpty`.
- Regression: `scripts/verifyWarehouseDeliveryFlow.js`.

## Inventory integrity / Floor 2 location

- **Status:** IMPLEMENTED
- `resolveWarehouseFloor2LocationId` for quote Floor 2 gates (no legacy staging id).

## Delivery queue routing / driver confirmation

- **Status:** IMPLEMENTED (existing pipeline)
- Queue lists jobs finished to delivery only; signature flow unchanged.

## Web portal synchronisation

- **Status:** IMPLEMENTED
- Production tracking panel aligned with timer removal; destinations enforced server-side for mobile.

## Arabic / English i18n

- **Status:** IMPLEMENTED
- New upholstery keys: `upholsteryHandoffFloor1Confirm`, `upholsteryFinishFloor1Only`; existing OK hints on all touched flows.

## Delivery app performance (scroll / language switch)

- **Status:** IMPLEMENTED
- `DeliveryOrderQueueScreen`: memoized rows, FlatList tuning, no duplicate mount fetch, load not tied to locale (language toggle does not refetch).

## Automated testing

- **Status:** IMPLEMENTED
- `scripts/verifyProductionWorkflowRefactor.js` (wired in `scripts/checkEnv.js`).
- Existing delivery/temp tests in `verifyWarehouseDeliveryFlow.js`.

## Final regression

- **Status:** VERIFIED (automated markers)
- Run: `node scripts/verifyProductionWorkflowRefactor.js`, `node scripts/verifyWarehouseDeliveryFlow.js`, `node scripts/verifyQuoteProductionIdentity.js`.
- Manual QA recommended on device: upholstery Floor 1 credit, painting dual destination, delivery scroll + AR/EN toggle, Hassan showroom material block.

## Notes

- Deploy updated `warehouse-mobile` API before expecting mobile `confirm_text` on job finish ops.
- Acceptance tests T01–F07 in the spec are covered by automated markers + manual QA above where not scripted end-to-end.