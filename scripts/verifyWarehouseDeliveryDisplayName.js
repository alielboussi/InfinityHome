/**
 * Delivery note + WhatsApp product lines include variant color as "Name - Color".
 */
const assert = require('assert');
const {
  formatWarehouseDeliveryDisplayName,
  createWarehouseDeliveryNameFormatter,
} = require('../src/utils/warehouseDeliveryDisplayName.js');
const { buildDeliveryPrintGroupsFromEntries } = require('../src/utils/warehouseDeliveryPrintGroups.js');
const { buildWarehouseDeliveryWhatsAppMessage } = require('../src/utils/buildWarehouseDeliveryWhatsAppMessage.js');

assert.strictEqual(
  formatWarehouseDeliveryDisplayName('3 Seater Recliner', 'Cream White'),
  '3 Seater Recliner - Cream White',
);

const formatter = createWarehouseDeliveryNameFormatter({
  assemblies: [{ id: 'set1', name: 'Recliner 3+2 Set', has_color_variants: true }],
  assemblyColors: [{ assembly_id: 'set1', color_id: 'c1' }],
  colors: [{ id: 'c1', name: 'Cream White' }],
});

const groups = buildDeliveryPrintGroupsFromEntries([{
  kind: 'assembly',
  name: 'Recliner 3+2 Set',
  quantity: 1,
  metadata: { assembly_id: 'set1', assembly_name: 'Recliner 3+2 Set', finished_unit: true, units: 1 },
}], formatter);

const {
  applyQuoteOrderDisplayNamesToDeliveryEntries,
  getQuoteDisplayLines,
  pickQuoteOrderDisplayName,
  putQuoteDisplayLookup,
  quoteNumberLookupVariants,
} = require('../src/utils/quoteOrderDisplayName.js');

assert.strictEqual(
  pickQuoteOrderDisplayName(
    [{ name: 'Shoe Rack', name_override: 'Shoe Rack' }],
    'asm-nesting',
    '4pcs Nesting Table',
  ),
  'Shoe Rack',
  'quote order name must win over catalog fallback',
);

const overlaid = applyQuoteOrderDisplayNamesToDeliveryEntries([{
  kind: 'assembly',
  name: '4pcs Nesting Table',
  metadata: { assembly_id: 'asm-nesting', assembly_name: '4pcs Nesting Table', finished_unit: true },
}], [{ name: 'Shoe Rack', name_override: 'Shoe Rack' }]);
assert.strictEqual(overlaid[0].name, 'Shoe Rack');
assert.strictEqual(overlaid[0].metadata.assembly_name, 'Shoe Rack');

const mixed = applyQuoteOrderDisplayNamesToDeliveryEntries([{
  kind: 'assembly',
  name: '4pcs Nesting Table',
  metadata: { assembly_name: '4pcs Nesting Table', finished_unit: true },
}], [
  { name: '4pcs Nesting Table' },
  { name: 'Shoe Rack', name_override: 'Shoe Rack' },
]);
assert.strictEqual(mixed[0].name, 'Shoe Rack', 'must drop catalog SKU when quote also has the order product name');

assert(quoteNumberLookupVariants('QT#338').includes('338'), 'quote number variants must include the digits');
const lookup = putQuoteDisplayLookup(new Map(), {
  quoteId: 'qid-338',
  quoteNumber: 'QT#338',
  lines: [{ name: 'Shoe Rack' }],
});
assert.strictEqual(getQuoteDisplayLines(lookup, '', 'QT#338')[0].name, 'Shoe Rack');

const staleQuoteId = putQuoteDisplayLookup(new Map(lookup), {
  quoteId: '9997451d-c7cc-43cc-b593-1463a57fd257',
  quoteNumber: '',
  lines: [],
});
assert.strictEqual(
  getQuoteDisplayLines(staleQuoteId, '9997451d-c7cc-43cc-b593-1463a57fd257', 'QT#338')[0].name,
  'Shoe Rack',
  'stale/missing session quote_id must not hide the QT# order name',
);

const quoteKept = formatter.displayName('wardrobe (bedroom)', 'set1');
assert.strictEqual(
  quoteKept,
  'wardrobe (bedroom) - Cream White',
  'linked catalog assembly must not replace the quote product name',
);

assert.strictEqual(
  groups[0].assembly_name,
  'Recliner 3+2 Set - Cream White',
  'print group title must include color',
);

const waMessage = buildWarehouseDeliveryWhatsAppMessage({
  userAlias: 'Test',
  driverName: 'Driver',
  productGroups: [{
    assemblyName: groups[0].assembly_name,
    packetLines: [],
  }],
  totalPackets: 1,
  totalProducts: 1,
});
assert(
  waMessage.includes('Recliner 3+2 Set - Cream White'),
  'WhatsApp message must include colored product name',
);

const repairWa = buildWarehouseDeliveryWhatsAppMessage({
  title: 'Repair delivery',
  extraLines: ['Repair: RT-1', 'Driver: Test Driver'],
  fromName: 'Warehouse',
  toName: 'Customer',
  userAlias: 'Test',
  productGroups: [{ assemblyName: 'Chair', units: 1, packetLines: [] }],
  totalProducts: 1,
});
assert(repairWa.includes('Repair delivery'), 'repair WhatsApp must include Repair delivery title');
assert(repairWa.includes('Repair: RT-1'), 'repair WhatsApp must include return number');
assert(repairWa.startsWith('Repair delivery'), 'repair title must lead the WhatsApp message');

console.log('verifyWarehouseDeliveryDisplayName: ok');
