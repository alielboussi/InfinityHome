import assert from 'node:assert/strict';
import { decodeCode128FromMonoPixels as decode } from '../server/lib/decodeMonoBarcode.js';

// Independent Code 128-B fixture (ReportLab), checksum 60. False stop at module 94.
const bits = '1101001000011001110010101110110001011000100011100010110110100010001011000100011101100010101110110001110101100011100010110101000110001110001011011101000110111011010001110100110010011101100111011110101100011101011';
for (const scale of [2, 3, 4]) {
  function read(row) {
    const line = Array.from('0000000000' + row + '0000000000', bit => bit.repeat(scale)).join('');
    return decode(Uint8Array.from(line.repeat(24), Number), line.length, 24);
  }
  assert.equal(read(bits), '2MDXGDZMVXAXWY80');
  assert.equal(read(bits.slice(0, 187) + '11011001100' + bits.slice(198)), '');
  assert.equal(read(bits.slice(0, -13)), '');
}
console.log('Barcode checks passed');

import { labelAllocation } from '../src/utils/storeroomLabelAllocation.js';
function allocation(qty, ...levels) {
  const packaging = { enabled: true, version: 2,
    levels: levels.map(([type, child_count, custom_name]) => ({ type, child_count, custom_name })) };
  return labelAllocation({ default_uom: 'pcs', packaging }, qty);
}
assert.deepEqual(allocation(4500, ['bag', 500]), {
  copies: 9, description: '9 full bags · 500 pcs per bag',
});
assert.equal(allocation(4500, ['bag', 10], ['packet', 50]).copies, 9);
assert.equal(allocation(750, ['box', 150]).copies, 5);
assert.equal(allocation(450, ['box', 150]).copies, 3);
assert.equal(allocation(191, ['box', 40]).copies, 5);
assert.equal(allocation(0, ['bag', 500]).copies, 0);
assert.equal(allocation(1, ['bag', 500]).copies, 1);
assert.equal(allocation(1200, ['carton', 4], ['box', 150]).copies, 2);
assert.match(allocation(200, ['custom', 50, 'Tray']).description, /Tray/);
assert.equal(labelAllocation({}, 21).copies, 21);
assert.equal(labelAllocation({ packaging: { enabled: true, mode: 'box_unit', units_per_box: 40 } }, 191).copies, 5);
console.log('Package checks passed');
