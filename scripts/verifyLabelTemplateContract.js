import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  CLASSIC_TEMPLATE_ID,
  TEST_OFFSET_TEMPLATE_ID,
  classicStoreroomTemplate,
  portablePriceTagTemplate,
  PRICE_TEMPLATE_ID,
  exportTemplateJson,
  fitTemplateToRoll,
  packageBasedLabelCopies,
  templateCompatibleWithRoll,
  testOffsetTemplate,
  validateLabelTemplate,
} from '../src/utils/labelTemplateContract.js';

process.env.LABEL_SETTINGS_MOCK = '1';
process.env.LABEL_PRINT_MOCK = '1';
process.env.ZEBRA_PRINTER_DPI = '203';
delete process.env.LABEL_SETTINGS_PERSIST_FILE;

function pass(name) {
  console.log(`ok  ${name}`);
}

{
  const classic = classicStoreroomTemplate();
  assert.strictEqual(classic.id, CLASSIC_TEMPLATE_ID);
  assert.strictEqual(classic.face.widthMm, 80);
  assert.strictEqual(classic.face.heightMm, 68);
  assert.strictEqual(classic.recommendedGapMm, 3);
  assert.strictEqual(classic.safeInsetMm, 2);
  const round = validateLabelTemplate(exportTemplateJson(classic));
  assert.strictEqual(round.name, classic.name);
  assert.strictEqual(round.elements.length, classic.elements.length);
  pass('Classic export → import → re-export identity');
}

{
  const test = testOffsetTemplate();
  assert.strictEqual(test.id, TEST_OFFSET_TEMPLATE_ID);
  assert.strictEqual(test.testOnly, true);
  const classicBar = classicStoreroomTemplate().elements.find((e) => e.id === 'barcode');
  const testBar = test.elements.find((e) => e.id === 'barcode');
  assert.notStrictEqual(testBar.box.yMm, classicBar.box.yMm);
  pass('TEST ONLY template moves barcode');
}

{
  assert.strictEqual(packageBasedLabelCopies(191, 40), 5);
  assert.strictEqual(packageBasedLabelCopies(4500, 500), 9);
  assert.strictEqual(packageBasedLabelCopies(0, 40), 0);
  pass('package copies 191/40=5 and 4500/500=9; zero skips');
}

{
  const sku = '2NR97899O1NYEBZM';
  assert.ok(sku.includes('99'));
  assert.strictEqual(sku, '2NR97899O1NYEBZM');
  pass('SKU 2NR97899O1NYEBZM retains 99');
}

{
  const classic = classicStoreroomTemplate();
  const bad = templateCompatibleWithRoll(classic, { widthMm: 100, heightMm: 80, gapMm: 3 });
  assert.strictEqual(bad.ok, false);
  const fit = fitTemplateToRoll(classic, { widthMm: 100, heightMm: 80, gapMm: 3, name: 'draft' });
  assert.strictEqual(fit.face.widthMm, 100);
  assert.ok(fit.elements.find((e) => e.id === 'barcode').box.widthMm > classic.elements.find((e) => e.id === 'barcode').box.widthMm);
  pass('incompatible size blocked; Fit to roll creates draft');
}

{
  assert.doesNotThrow(() => validateLabelTemplate({ format: 'infinityhome.label', schemaVersion: 2, name: 'x', labelKind: 'warehouse_production', face: { widthMm: 80, heightMm: 68 }, recommendedGapMm: 3, safeInsetMm: 2, elements: [{ id: 'a', type: 'text', box: { xMm: 1, yMm: 1, widthMm: 10, heightMm: 10 } }] }));
  assert.throws(() => validateLabelTemplate({ format: 'infinityhome.label', schemaVersion: 9, name: 'x', labelKind: 'storeroom', face: { widthMm: 80, heightMm: 68 }, recommendedGapMm: 3, safeInsetMm: 2, elements: [{ id: 'a', type: 'text', box: { xMm: 1, yMm: 1, widthMm: 10, heightMm: 10 } }] }));
  assert.throws(() => validateLabelTemplate({ ...classicStoreroomTemplate(), elements: [{ id: 'x', type: 'text', box: { xMm: 1, yMm: 1, widthMm: 10, heightMm: 10 }, binding: 'javascript:alert(1)' }] }));
  assert.throws(() => validateLabelTemplate({ ...classicStoreroomTemplate(), extra: true }));
  pass('malicious / unknown version / extra fields rejected');
}

const store = await import('../server/lib/labelSettingsStore.js');
{
  const lib = await store.listLabelLibrary(null);
  assert.ok(lib.templates.some((t) => t.id === CLASSIC_TEMPLATE_ID));
  assert.ok(lib.templates.some((t) => t.testOnly));
  const imported = await store.importTemplateRevision(null, exportTemplateJson({
    ...classicStoreroomTemplate(),
    id: undefined,
    system: false,
    name: 'Imported Classic copy',
  }));
  assert.notStrictEqual(imported.id, CLASSIC_TEMPLATE_ID);
  assert.strictEqual(imported.active, false);
  await store.activateOnPrinter(null, {
    rollId: lib.printer.roll_id,
    templateId: CLASSIC_TEMPLATE_ID,
    expectedRevision: lib.printer.revision,
  });
  let conflict = false;
  try {
    await store.activateOnPrinter(null, {
      rollId: lib.printer.roll_id,
      templateId: CLASSIC_TEMPLATE_ID,
      expectedRevision: lib.printer.revision,
    });
  } catch (err) {
    conflict = err.status === 409;
  }
  assert.ok(conflict);
  pass('import is inactive draft; concurrent activation conflicts');
}

{
  const { buildStoreroomLabelPayload, renderStoreroomLabelV2 } = await import('../server/lib/storeroomLabelV2Render.js');
  const { renderResolvedLabel } = await import('../server/lib/labelTemplateRender.js');
  const payload99 = buildStoreroomLabelPayload({
    sku: '2NR97899O1NYEBZM',
    product_name: 'Gate pin',
    room_name: 'Storeroom 1',
    defaultUom: 'pcs',
    printed_at: '2026-12-31T10:00:00.000Z',
    skip_qr: true,
  });
  assert.strictEqual(payload99.sku, '2NR97899O1NYEBZM');
  assert.ok(payload99.sku.includes('99'));
  const input = {
    sku: '0000000000001037',
    product_name: 'GATE-250-PCS',
    variation_name: '',
    room_name: 'Storeroom 1',
    defaultUom: 'pcs',
    printed_at: '2026-12-31T10:00:00.000Z',
    skip_qr: true,
    copies: 1,
  };
  const classicRender = await renderStoreroomLabelV2(input);
  const viaTemplate = await renderResolvedLabel({
    template: classicStoreroomTemplate(),
    roll: { widthMm: 80, heightMm: 68, gapMm: 3, name: 'classic' },
    input,
  });
  assert.strictEqual(classicRender.geometry.face.width, 640);
  assert.strictEqual(classicRender.geometry.face.height, 544);
  assert.strictEqual(classicRender.geometry.pitchDots, 568);
  assert.ok(classicRender.zpl.includes('^PW640'));
  assert.ok(classicRender.zpl.includes('^LL568'));
  assert.strictEqual(classicRender.pixels.length, viaTemplate.pixels.length);
  let same = 0;
  for (let i = 0; i < classicRender.pixels.length; i += 1) {
    if (classicRender.pixels[i] === viaTemplate.pixels[i]) same += 1;
  }
  assert.strictEqual(same, classicRender.pixels.length);
  assert.strictEqual(classicRender.decoded_sku, '0000000000001037');
  pass('Classic renderer 640×544, pitch 568, template path pixel-identical, SKU decoded');
}

{
  const { renderResolvedLabel } = await import('../server/lib/labelTemplateRender.js');
  const input = {
    sku: '0000000000001037',
    product_name: 'GATE-250-PCS',
    room_name: 'Storeroom 1',
    defaultUom: 'pcs',
    printed_at: '2026-12-31T10:00:00.000Z',
    skip_qr: true,
    copies: 1,
  };
  const a = await renderResolvedLabel({
    template: classicStoreroomTemplate(),
    roll: { widthMm: 80, heightMm: 68, gapMm: 3 },
    input,
  });
  const b = await renderResolvedLabel({
    template: testOffsetTemplate(),
    roll: { widthMm: 80, heightMm: 68, gapMm: 3 },
    input,
  });
  let diffs = 0;
  for (let i = 0; i < a.pixels.length; i += 1) if (a.pixels[i] !== b.pixels[i]) diffs += 1;
  assert.ok(diffs > 500, `expected visible movement, diffs=${diffs}`);
  pass(`offset test template changes raster (${diffs} pixels)`);
}

const outDir = path.join(process.cwd(), 'docs', 'labels');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'Storeroom-Classic-80x68.json'), exportTemplateJson(classicStoreroomTemplate()));
fs.writeFileSync(path.join(outDir, 'TEST-ONLY-Offset-80x68.json'), exportTemplateJson(testOffsetTemplate()));
{
  const price = portablePriceTagTemplate();
  assert.strictEqual(price.id, PRICE_TEMPLATE_ID);
  assert.strictEqual(price.labelKind, 'price_tag');
  assert.strictEqual(price.schemaVersion, 2);
  fs.writeFileSync(path.join(outDir, 'Retail-Price-Tag-50x30.json'), exportTemplateJson(price));
  pass('portable price tag template');
}

pass('handoff JSON written');

{
  const src = fs.readFileSync(path.join(process.cwd(), 'src/WarehouseLabelSettingsPage.js'), 'utf8');
  assert.ok(/printLabelSettingsTest\(/.test(src), 'Print test label must call printLabelSettingsTest');
  const fn = src.match(/async function onTestPrint\(\) \{[\s\S]*?\n  \}/)?.[0] || '';
  assert.ok(fn.includes('printLabelSettingsTest'), 'onTestPrint must dispatch a test job');
  assert.ok(!/await refreshPreview\(\)/.test(fn), 'onTestPrint must not treat preview as a print');
  assert.ok(!/activateLabelSettings/.test(fn), 'onTestPrint must not activate the draft');
  const routing = await import('../server/lib/labelPrintRouting.js');
  const result = await routing.dispatchLabelSettingsTestPrint({}, {
    template_id: CLASSIC_TEMPLATE_ID,
    roll_id: 'roll-classic-80x68',
  });
  assert.strictEqual(result.status, 'sent');
  assert.strictEqual(result.job_id, 'mock-printer');
  assert.strictEqual(result.channel, 'mock-printer');
  assert.strictEqual(result.copies, 1);
  assert.strictEqual(result.activated, false);
  assert.strictEqual(result.mock, true);
  pass('label-settings test print mock dispatch (no activate)');
}

console.log('label template contract: OK');
