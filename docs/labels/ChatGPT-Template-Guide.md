# ChatGPT template guide (no repository access)

Use this with `Storeroom-Classic-80x68.json` and `infinityhome-label-v1.schema.json`. Return a **downloadable JSON file** only. Do not include product records, credentials, printer IPs, or ZPL.

## File contract

- `format` must be `"infinityhome.label"`
- `schemaVersion` must be `1` (Classic) or `2` (extra shapes / other families)
- `labelKind` for v1 must be `"storeroom"`; v2 may also use `warehouse_production`, `customer_order`, `storage_sale`, `price_tag`
- Origin is **top-left** of the printable **face**
- Geometry is millimetres. The printer rounds mm × dots-per-mm to integer dots (203 dpi → 8 dots/mm)
- `recommendedGapMm` is **outside** the face. Importing a design must **not** change the loaded roll
- `safeInsetMm` is 2 on Classic. Keep content inside the inset
- Approved font only: `DejaVu Sans`
- Element types: `text`, `line`, `rect`, `barcode_code128`, `qr`, `group`, `branding`
- Bindings (allowlist only):
  - `company.name`
  - `room.name`
  - `product.name`
  - `product.variant`
  - `product.size`
  - `product.uom`
  - `product.packaging`
  - `product.sku`
  - `product.photoQr` (photo URL from SKU; never an arbitrary URL)
  - `print.timestamp`
- Do not add `url`, `href`, `src`, `html`, `svg`, `zpl`, `script`, or unknown fields
- Do not override SKU text with a different code. Codes are generated from live data
- Copy counts are not in the template

## Classic geometry (must remain restoreable)

Face **80 × 68 mm**, recommended gap **3 mm**, inset **2 mm**. At 8 dots/mm the raster is **640 × 544**. Pitch (feed) is face height + gap, drawn only on the face.

## Safe resize

1. Keep relative layout.
2. Scale boxes by `min(newWidth/80, newHeight/68)`.
3. Do not stretch bitmaps, crop names, drop SKU/barcode/QR, or shrink below ~1.6 mm text.
4. Integer barcode/QR modules and quiet zones must still fit.
5. Set `face.widthMm` / `face.heightMm` to the **new face**. Leave gap to the roll.

## Example request

> Using Storeroom-Classic-80x68.json, create a valid infinityhome.label v1 JSON for a 100 × 80 mm face. Preserve every binding. Scale proportionally. Name it “Storeroom draft 100×80”. Return only the JSON file.

## Validation (operator)

After import, Infinity Home validates on the server. Local check from a checkout:

`node --import ./scripts/registerEsmJsOnly.mjs scripts/verifyLabelTemplateContract.js`
