/**
 * Ensures warehouse-mobile exposes catalog / production label print ops.
 */
const fs = require('fs');
const path = require('path');

const mobile = fs.readFileSync(
  path.join(__dirname, '../server/handlers/warehouse-mobile.js'),
  'utf8',
);

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(mobile.includes("case 'production-label-print':"), 'warehouse-mobile must handle production-label-print');
assert(mobile.includes('opProductionLabelPrint'), 'warehouse-mobile must define opProductionLabelPrint');
assert(mobile.includes('assertWarehouseLabelPrintUser'), 'catalog admins must be allowed to print labels');
assert(mobile.includes('isWarehouseCatalogLabelPrintAllowed'), 'catalog mobile label print must use user-access grant');

const labelImage = fs.readFileSync(
  path.join(__dirname, '../server/lib/warehouseProductionLabelImage.js'),
  'utf8',
);
assert(labelImage.includes('dejavuSansFontPath'), 'label PNG must load a bundled DejaVu font');
const fontHelper = fs.readFileSync(
  path.join(__dirname, '../server/lib/dejavuSansFontPath.js'),
  'utf8',
);
assert(fontHelper.includes('bundledFontFromImportMeta'), 'font helper must not throw Invalid URL on Vercel');
assert(fontHelper.includes('catch'), 'font path resolution must catch invalid import.meta.url');
const bundledFont = path.join(__dirname, '../server/lib/fonts/DejaVuSans.ttf');
assert(fs.existsSync(bundledFont), 'server/lib/fonts/DejaVuSans.ttf must ship with the API for Vercel previews');

console.log('verifyWarehouseProductionLabelPrint: ok');
