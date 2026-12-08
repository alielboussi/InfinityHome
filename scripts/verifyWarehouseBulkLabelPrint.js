/**
 * Bulk warehouse label print jobs (copies = complete units at warehouse).
 */
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  const modUrl = pathToFileURL(path.join(__dirname, '../src/utils/warehouseBulkLabelPrint.js')).href;
  const {
    buildWarehouseBulkLabelPrintJobs,
    buildWarehouseBulkLabelDialogRows,
    warehouseProductLabelCopiesAtLocation,
  } = await import(modUrl);

  const loc = 'wh-1';
  const stock = new Map([
    ['a1', new Map([[loc, 5]])],
    ['a2', new Map([[loc, 0]])],
  ]);

  assert.strictEqual(
    warehouseProductLabelCopiesAtLocation({ id: 'a1' }, loc, stock),
    5,
  );

  const jobs = buildWarehouseBulkLabelPrintJobs(
    [
      { id: 'a1', name: 'Sofa', family_sku: 'SKU1', has_color_variants: false },
      { id: 'a2', name: 'Chair', family_sku: 'SKU2' },
    ],
    {
      warehouseLocationId: loc,
      finishedStockByAssembly: stock,
      colorsByAssembly: new Map(),
      selectedIds: new Set(['a1', 'a2']),
    },
  );

  assert.strictEqual(jobs.length, 1);
  assert.strictEqual(jobs[0].copies, 5);

  const boxAssembly = {
    id: 'box1',
    name: 'Vanessa Dining Chair',
    family_sku: 'SKU3',
    inventory_mode: 'finished',
    units_per_carton: 2,
  };
  const boxPacket = [{ id: 'p1', qty_per_unit: 1 }];
  const boxStock = new Map([['box1', new Map([[loc, 6]])]]);
  const boxJobs = buildWarehouseBulkLabelPrintJobs([boxAssembly], {
    warehouseLocationId: loc,
    finishedStockByAssembly: boxStock,
    colorsByAssembly: new Map(),
    packetsByAssembly: new Map([['box1', boxPacket]]),
  });
  assert.strictEqual(boxJobs.length, 1);
  assert.strictEqual(boxJobs[0].copies, 3);
  assert.strictEqual(boxJobs[0].boxUnitsPerCarton, 2);

  const finishedNoPacket = {
    id: 'box2',
    name: 'Alya Dining Chair',
    family_sku: '3002791082000020',
    inventory_mode: 'finished',
    units_per_carton: 2,
  };
  const finishedNoPacketStock = new Map([['box2', new Map([[loc, 4]])]]);
  const noPktJobs = buildWarehouseBulkLabelPrintJobs([finishedNoPacket], {
    warehouseLocationId: loc,
    finishedStockByAssembly: finishedNoPacketStock,
    colorsByAssembly: new Map(),
    packetsByAssembly: new Map([['box2', []]]),
  });
  assert.strictEqual(noPktJobs.length, 1);
  assert.strictEqual(noPktJobs[0].copies, 2);
  assert.strictEqual(noPktJobs[0].boxUnitsPerCarton, 2);

  const dialogRows = buildWarehouseBulkLabelDialogRows(
    [
      { id: 'a1', name: 'Sofa', family_sku: 'SKU1', dim_length: 80, dim_width: 40, dim_height: 90 },
      { id: 'a2', name: 'Chair', family_sku: 'SKU2' },
    ],
    {
      warehouseLocationId: loc,
      finishedStockByAssembly: stock,
      colorsByAssembly: new Map(),
      selectedIds: new Set(['a1', 'a2']),
    },
  );
  assert.strictEqual(dialogRows.length, 2);
  const sofa = dialogRows.find((r) => r.assemblyId === 'a1');
  const chair = dialogRows.find((r) => r.assemblyId === 'a2');
  assert.strictEqual(sofa.stockOnHand, 5);
  assert.strictEqual(sofa.defaultCopies, 5);
  assert.strictEqual(chair.stockOnHand, 0);
  assert.strictEqual(chair.defaultCopies, 0);
  assert.strictEqual(sofa.dimLength, 80);
  assert.strictEqual(sofa.dimWidth, 40);
  assert.strictEqual(sofa.dimHeight, 90);

  const selectedOnly = buildWarehouseBulkLabelDialogRows(
    [
      { id: 'a1', name: 'Sofa', family_sku: 'SKU1' },
      { id: 'a2', name: 'Chair' },
      { id: 'a3', name: 'Table', family_sku: 'SKU3' },
    ],
    {
      warehouseLocationId: loc,
      finishedStockByAssembly: stock,
      colorsByAssembly: new Map(),
      selectedIds: new Set(['a1', 'a2', 'a3']),
    },
  );
  assert.strictEqual(selectedOnly.length, 3);
  assert.strictEqual(selectedOnly.find((r) => r.assemblyId === 'a2').sku, '');

  const farmPage = require('fs').readFileSync(
    path.join(__dirname, '../src/FarmWarehouse1Page.js'),
    'utf8',
  );
  assert(farmPage.includes('dimLength: job.dimLength'), 'farm bulk print sends product dimensions');
  assert(farmPage.includes('bulkLabelSelected.forEach'), 'farm bulk dialog lists every selected product');
  assert(!farmPage.includes('.filter((r) => r.assemblyId && r.sku && r.name)'), 'farm bulk must not drop selected products without SKU');
  const dialog = require('fs').readFileSync(
    path.join(__dirname, '../src/components/WarehouseCatalogBulkLabelDialog.js'),
    'utf8',
  );
  assert(dialog.includes('dimLength: row.dimLength'), 'bulk dialog forwards dimensions to print jobs');

  const page = require('fs').readFileSync(
    path.join(__dirname, '../src/WarehouseProductsPage.js'),
    'utf8',
  );
  assert(
    page.includes('WarehouseBulkLabelSelectCheckbox') || page.includes('WarehouseCatalogBulkLabelToolbar'),
    'bulk label select required',
  );

  console.log('verifyWarehouseBulkLabelPrint: ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
