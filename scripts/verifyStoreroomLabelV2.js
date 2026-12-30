import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  STOREROOM_LABEL_KIND,
  STOREROOM_LABEL_FACE_WIDTH_MM,
  STOREROOM_LABEL_FACE_HEIGHT_MM,
  checkboxHeaderState,
  defaultStoreroomLabelCopies,
  dedupeStoreroomLabelSelections,
  formatStoreroomLabelCatStamp,
  formatStoreroomLabelSize,
  storeroomLabelDotsPerMm,
  storeroomLabelFaceDots,
  storeroomLabelPitchDots,
  storeroomLabelV2Zones,
  totalStoreroomPhysicalLabels,
  validateStoreroomLabelCopies,
  wrapStoreroomLabelText,
} from '../src/utils/storeroomLabelV2.js';
import { packMonoBitmapToGfaHex, decodeGfaHexToPixels } from '../server/lib/zebraGraphicGfa.js';
import {
  renderStoreroomLabelV2,
  renderStoreroomCalibrationLabel,
  storeroomLabelPrinterGeometry,
} from '../server/lib/storeroomLabelV2Render.js';
import { decodeCode128FromMonoPixels } from '../server/lib/decodeMonoBarcode.js';
import sharp from 'sharp';
import { jsPDF } from 'jspdf';

const outDir = path.join(
  process.env.STOREROOM_LABEL_PROOF_DIR
    || path.join(process.cwd(), 'tmp-storeroom-label-proofs'),
);
fs.mkdirSync(outDir, { recursive: true });

function pass(name) {
  console.log(`ok  ${name}`);
}

{
  const face = storeroomLabelFaceDots(8);
  assert.strictEqual(face.width, 640);
  assert.strictEqual(face.height, 544);
  assert.strictEqual(face.gap, 24);
  assert.strictEqual(storeroomLabelPitchDots(8), 568);
  assert.strictEqual(storeroomLabelDotsPerMm(203), 8);
  const z = storeroomLabelV2Zones(8);
  assert.strictEqual(z.header.y, 20);
  assert.strictEqual(z.details.x, 26);
  assert.strictEqual(z.qrPanel.x, 414);
  assert.strictEqual(z.sepTop.y, 316);
  const geo = storeroomLabelPrinterGeometry();
  assert.ok(geo.pitchDots > geo.face.height, 'pitch includes gap once');
  assert.strictEqual(geo.pitchDots, geo.face.height + geo.face.gap);
  pass('geometry 640x544 face, 24 gap, 568 pitch, ^LL uses pitch not 2x gap');
}

{
  assert.strictEqual(defaultStoreroomLabelCopies(), 1);
  assert.strictEqual(validateStoreroomLabelCopies('3'), 3);
  assert.throws(() => validateStoreroomLabelCopies(0));
  assert.throws(() => validateStoreroomLabelCopies(100));
  const items = [
    { assembly_id: 'a', copies: 2 },
    { assembly_id: 'a', copies: 9 },
    { assembly_id: 'b', copies: 1 },
  ];
  const d = dedupeStoreroomLabelSelections(items);
  assert.strictEqual(d.length, 2);
  assert.strictEqual(d[0].copies, 2);
  assert.strictEqual(totalStoreroomPhysicalLabels(d), 3);
  pass('copies independent of stock; dedupe; max copies');
}

{
  const empty = formatStoreroomLabelSize({});
  assert.strictEqual(empty.omitted, true);
  const noUnit = formatStoreroomLabelSize({ length: 2440, width: 1220, thickness: 16 });
  assert.strictEqual(noUnit.ambiguous, true);
  assert.strictEqual(noUnit.omitted, true);
  const sheet = formatStoreroomLabelSize({
    length: 2440, width: 1220, thickness: 16, unit: 'mm',
  });
  assert.strictEqual(sheet.line, '2440 × 1220 × 16 mm (L × W × T)');
  const wh = formatStoreroomLabelSize({ width: 12, height: 10, unit: 'mm' });
  assert.strictEqual(wh.line, '12 × 10 mm (W × H)');
  const dia = formatStoreroomLabelSize({ diameter: 8, unit: 'mm' });
  assert.strictEqual(dia.line, 'Ø 8 mm');
  const onlyH = formatStoreroomLabelSize({ height: 150, unit: 'mm' });
  assert.strictEqual(onlyH.line, '150 mm (H)');
  const zeros = formatStoreroomLabelSize({ length: 0, width: 0, height: 0, unit: 'mm' });
  assert.strictEqual(zeros.omitted, true);
  pass('SIZE omit missing/zero; never guess units; preserve precision');
}

{
  assert.strictEqual(formatStoreroomLabelCatStamp(new Date('2026-12-30T12:32:00+02:00')), '30 DEC 2026 12:32 CAT');
  const before = formatStoreroomLabelCatStamp(new Date('2026-12-30T21:59:00Z'));
  const after = formatStoreroomLabelCatStamp(new Date('2026-12-30T22:00:00Z'));
  assert.ok(before.includes('30 DEC'));
  assert.ok(after.includes('31 DEC'));
  pass('CAT footer Africa/Lusaka midnight rollover');
}

{
  const hdr = checkboxHeaderState(['1', '2', '3'], new Set(['1']));
  assert.strictEqual(hdr.indeterminate, true);
  assert.strictEqual(hdr.checked, false);
  pass('indeterminate page checkbox');
}

{
  const bits = new Uint8Array(8 * 8);
  bits[0] = 1;
  bits[7] = 1;
  const gfa = packMonoBitmapToGfaHex(bits, 8, 8);
  const back = decodeGfaHexToPixels(gfa.hex, 8, 8);
  assert.strictEqual(back[0], 1);
  assert.strictEqual(back[7], 1);
  pass('GFA lossless round-trip');
}

{
  try {
    wrapStoreroomLabelText('word '.repeat(80), 20, 2);
    assert.fail('expected wrap overflow');
  } catch (err) {
    assert.strictEqual(err.code, 'label-fit');
  }
  pass('long names block instead of silent truncate');
}

const samples = [
  {
    file: 'sample-1-staples',
    sku: '0000000000001037',
    product_name: 'Upholstery Staples',
    variation_name: 'Galvanised',
    room_name: 'Storeroom 1',
    width: 12,
    height: 10,
    unit: 'mm',
    defaultUom: 'pcs',
    packaging: { enabled: true, mode: 'box_packet_unit', packets_per_box: 20, units_per_packet: 50 },
    printed_at: '2026-12-30T12:32:00+02:00',
    skip_qr: false,
  },
  {
    file: 'sample-2-pine',
    sku: '00123',
    product_name: 'Pine Board',
    room_name: 'Storeroom 1',
    length: 2440,
    width: 1220,
    thickness: 16,
    unit: 'mm',
    defaultUom: 'pcs',
    printed_at: '2026-12-30T12:32:00+02:00',
    skip_qr: true,
  },
  {
    file: 'sample-3-legs',
    sku: 'AB-9x/0',
    product_name: 'Furniture Legs',
    variation_name: 'Angled Silver',
    room_name: 'Storeroom 1',
    height: 150,
    unit: 'mm',
    defaultUom: 'pcs',
    printed_at: '2026-12-30T12:32:00+02:00',
    skip_qr: false,
  },
  {
    file: 'sample-4-long',
    sku: '0000000000008842',
    product_name: 'Heavy Duty Galvanised Upholstery Staple Cartridge for Workshop Use',
    variation_name: 'Industrial 20mm Crown',
    room_name: 'Storeroom 2',
    length: 20,
    width: 12,
    height: 10,
    unit: 'mm',
    defaultUom: 'pcs',
    packaging: { enabled: true, mode: 'box_packet_unit', packets_per_box: 10, units_per_packet: 50 },
    printed_at: '2026-12-30T12:32:00+02:00',
    skip_qr: false,
  },
];

let jsQR = null;
try {
  jsQR = (await import('jsqr')).default;
} catch {
  jsQR = null;
}

for (const sample of samples) {
  const rendered = await renderStoreroomLabelV2(sample);
  assert.strictEqual(rendered.kind, STOREROOM_LABEL_KIND);
  assert.strictEqual(rendered.payload.sku, sample.sku);
  assert.strictEqual(rendered.decoded_sku, sample.sku);
  const b = rendered.barcode;
  const crop = new Uint8Array(b.width * b.height);
  const fw = rendered.geometry.face.width;
  for (let y = 0; y < b.height; y += 1) {
    for (let x = 0; x < b.width; x += 1) {
      crop[y * b.width + x] = rendered.pixels[(b.y + y) * fw + (b.x + x)];
    }
  }
  const fromFace = decodeCode128FromMonoPixels(crop, b.width, b.height);
  assert.strictEqual(fromFace, sample.sku);
  const gfaPixels = decodeGfaHexToPixels(
    rendered.gfa.hex,
    rendered.geometry.face.width,
    rendered.geometry.face.height,
  );
  assert.strictEqual(gfaPixels.length, rendered.pixels.length);
  assert.ok(!rendered.zpl.includes('^BC'), 'bitmap path must not emit Code 128 command');
  assert.ok(rendered.zpl.includes('^GFA'));
  assert.ok(rendered.zpl.includes(`^LL${rendered.geometry.pitchDots}`));
  const pngPath = path.join(outDir, `${sample.file}.png`);
  fs.writeFileSync(pngPath, rendered.png);
  const doc = new jsPDF({
    unit: 'mm',
    format: [STOREROOM_LABEL_FACE_WIDTH_MM, STOREROOM_LABEL_FACE_HEIGHT_MM],
    orientation: 'landscape',
  });
  doc.addImage(`data:image/png;base64,${rendered.png_base64}`, 'PNG', 0, 0, STOREROOM_LABEL_FACE_WIDTH_MM, STOREROOM_LABEL_FACE_HEIGHT_MM);
  const pdfPath = path.join(outDir, `${sample.file}.pdf`);
  fs.writeFileSync(pdfPath, Buffer.from(doc.output('arraybuffer')));
  if (sample.skip_qr) {
    assert.ok(!rendered.qr);
  } else if (jsQR) {
    const { data, info } = await sharp(rendered.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const qr = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
    assert.ok(qr?.data, `QR missing on ${sample.sku}`);
    const qrUrl = String(qr.data || '');
    let qrSku = '';
    try { qrSku = new URL(qrUrl).searchParams.get('sku') || ''; } catch { qrSku = qrUrl; }
    assert.strictEqual(decodeURIComponent(qrSku), sample.sku, `QR ${qr.data} should match SKU`);
    pass(`QR decode ${sample.sku} → ${qr.data}`);
  } else {
    pass(`QR decode skipped (jsQR not installed) for ${sample.sku}`);
  }
  pass(`render ${sample.sku} PNG ${pngPath} PDF ${pdfPath} barcode=${fromFace}`);
}

{
  const cal = await renderStoreroomCalibrationLabel();
  fs.writeFileSync(path.join(outDir, 'storeroom-label-calibration.png'), cal.png);
  assert.strictEqual(cal.reference_line_mm, 50);
  assert.strictEqual(cal.reference_line_dots, 400);
  pass(`calibration proof ${path.join(outDir, 'storeroom-label-calibration.png')}`);
}

{
  const tooLong = 'N'.repeat(80);
  let blocked = false;
  try {
    await renderStoreroomLabelV2({
      sku: tooLong,
      product_name: 'X',
      room_name: 'Storeroom 1',
      skip_qr: true,
      printed_at: '2026-12-30T12:32:00+02:00',
    });
  } catch (err) {
    blocked = err.code === 'label-fit' || /fit|SKU/i.test(err.message);
  }
  assert.ok(blocked, 'oversized SKU must block');
  pass('oversized SKU blocked before send');
}

console.log(`proofs: ${outDir}`);
console.log('verifyStoreroomLabelV2: all checks passed');
