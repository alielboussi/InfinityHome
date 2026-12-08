# Quote production identity (QT#282 / QT#307)

Marker: `QUOTE_PRODUCTION_IDENTITY_LOCKED` — `node scripts/verifyQuoteProductionIdentity.js` (build via `checkEnv.js`).

## Source of truth

| Field | Read from |
| --- | --- |
| `quote_id` | `quotations.id` / `quote_production_routing.quote_id` — never invent by product name |
| `quote_number` | `quotations.quote_number` |
| Customer name/phone | `customers` (then `quote_customers`), copied onto routing metadata at send |
| Line names, qty, dimensions, wood, colour | `quotation_items` + `quotation_products` stamped on send (`metadata.lines`) |
| Customer phone | Coerced Zambia 9-digit on send — required for customer orders |
| Showroom **New product** lines | `showroom_new_product` + name + (description or line photo); no customer/phone |
| Showroom **Floor 2** lines | `floor2_assembly_id` on each line (or new-product rule above) |
| Workshop list | `listProductionQuotesForRoute` — **requires** `sent_to_production_at` |
| Delivery QT# on a job | stored `quote_id` on the job / routing only — never inferred |

Catalog manufacture jobs (`metadata.catalog_manufacture === true`) are stock jobs. They must not receive a QT#. There is **no** name/SKU/assembly quote overlay (`lookupQuoteIdForAssembly` / `attachMissingQuoteIds` removed).

## Pipeline

1. **Send** (`/orders` `executeSendQuoteOrder`): **Incomplete orders cannot be sent.** `assertHassanProductionSendPayload` runs on the portal and on `sendQuoteToProduction` / `resendQuoteToProduction` before `sent_to_production_at` is set or a notify is resent. Then `sendQuoteToWarehouseProduction` stamps full `metadata.lines` + customer. Arabic PDF / WhatsApp **after**. Lists also omit any legacy incomplete row as a safety net.
2. **Received** in carpentry / upholstery / aluminum: only rows with `sent_to_production_at`. Identity from quotations + items, not warehouse catalog fallbacks.
3. **Started**: `acceptQuoteProductionOrder` — `accepted_at` + `carpentry_production_runs` with `source: quote_order` and `quote_id`.
4. **Ended**: `completeQuoteProductionOrder`.
5. **Carpentry finish**: **Painting** or **Delivery** only. Floor 1 is **not** a carpentry Orders destination (server `assertCarpentryQuoteFinishDestination`).
6. **Upholstery finish**: Floor 1 or Delivery.
7. **Painting start**: painting job with `metadata.quote_id` / `carpentry_quote_id` copied from the carpentry quote.
8. **Painting finish**: Floor 1 or Delivery. Delivery register uses that `quote_id`, not product-name overlay.

## Forbidden

- Guessing `quote_id` from product name, SKU, assembly_id, or quote number variants.
- Overlaying QT# onto `catalog_manufacture` jobs.
- Requiring Arabic PDF before workshop send.
- Sending the same quote to production twice (`Already sent to production`).
- Carpentry Orders Floor 1 credit.
