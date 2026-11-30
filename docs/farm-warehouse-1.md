# Farm Warehouse 1

Farm has its **own product list** (not Floor 1 / Floor 2 rows). **SKUs may match** Floor 1 or Floor 2.

Add farm products with the same **Product** form as Floor 1 (name, **Random SKU**, photo, category, finished/packets, farm qty). Web: Warehouses → Farm → **Product**. Catalog app: Farm → **+**.

Farm on-hand is stored on location **Farm Warehouse 1**.

## One-time setup

```bash
node scripts/ensureFarmWarehouseLocation.js
```

Deploy API changes, then confirm `locations` contains `Farm Warehouse 1`.

## User access (web `/user-access`)

| App | Screen | Purpose |
|-----|--------|---------|
| Warehouse Catalog | **Farm Warehouse 1** | Farm product list; add products (SKU may match Floor 1/2); stock increase |
| Delivery | **Farm deliveries** (`delivery_farm`) | Send **from farm** → Floor 2 WIP (auto credit by SKU, or create Floor 2 product) or Kitwe. Driver + signature. WhatsApp PDF required before leaving. |

## Delivery notes

- Number sequence: **FRM0000000001** (`server/lib/warehouseFarmDeliveryNumber.js`)
- Print layout: same A4 delivery note HTML as Floor 1 send (`documentKind: farm_delivery`)
- Timestamps on print: Zambia (CAT, GMT+2) via existing `formatZambiaDate` / `formatZambiaTime`

## Farm deliveries (Delivery app)

One dashboard tile → `WarehouseFromFarmHome`. Source is farm warehouse stock. Destination is **Floor 2 WIP** or **Kitwe**.

1. Catalog is farm on-hand (`farm-return-catalog`). Cart deducts Farm stock on submit (`farm-return-submit`).
2. **Floor 2:** match warehouse product by SKU and **credit qty**; if no Floor 2 product with that SKU, **create it** then credit. Zebra labels as before.
3. **Kitwe:** session stays submitted until Hassan Awad accepts on Warehouse Deliveries (Farm badge). Accept credits Kitwe and mirrors `/kitwe-products`. No Zebra print.
4. Fleet driver + signature required. Done screen forces system share of the A4 PDF (WhatsApp) before returning to the dashboard.

Floor 2 → Farm (Send to Farm) credits a **farm catalog** row with the same SKU (creates the farm product if needed).

## Verification

```bash
node scripts/verifyFarmWarehouse.js
node scripts/syncMobileAccessManifest.js
node scripts/verifyMobileAccessManifest.js
```
