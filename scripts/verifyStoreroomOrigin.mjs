import assert from 'node:assert/strict';
import sharp from 'sharp';
import { sampleForDestination } from '../src/utils/labelDestinationSamples.js';
import { classicStoreroomTemplate } from '../src/utils/labelTemplateContract.js';
import { renderResolvedLabel } from '../server/lib/labelTemplateRender.js';
import { renderStoreroomLabelV2 } from '../server/lib/storeroomLabelV2Render.js';
import { decodeGfaHexToPixels } from '../server/lib/zebraGraphicGfa.js';

async function verify() {
  const template = classicStoreroomTemplate();
  const roll = { widthMm: 80, heightMm: 68, gapMm: 3 };
  const sample = sampleForDestination({ labelKind: 'storeroom' });
  assert.equal(sample.country_of_origin, 'CN');
  let reference;
  for (const code of ['CN', 'EG', 'ZM', '', 'GS']) {
    const input = { ...sample, country_of_origin: code, copies: 1 };
    const preview = await renderResolvedLabel({ template, roll, input });
    const print = await renderStoreroomLabelV2({ ...input, copies: 3 });
    assert.equal(print.payload.country_of_origin, code);
    assert.equal(print.decoded_sku, sample.sku);
    const { width, height } = print.geometry.face;
    const hex = print.zpl.match(/\^GFA,\d+,\d+,\d+,([0-9a-f]+)\^FS/i)?.[1];
    assert.ok(hex);
    const dots = decodeGfaHexToPixels(hex, width, height);
    const png = await sharp(Buffer.from(preview.png_base64, 'base64')).greyscale().raw().toBuffer();
    assert.equal(png.length, dots.length);
    for (let i = 0; i < dots.length; i++) {
      if (png[i] !== (dots[i] ? 0 : 255)) throw new Error('Preview differs at pixel ' + i);
    }
    const footer = Math.floor(height * 490 / 544) * width;
    if (code === 'EG') {
      // Egypt should fit the first 90 reference dots. A prefixed footer spills past them.
      let ink = 0;
      for (let y = Math.floor(height * 490 / 544); y < height; y++) {
        for (let x = 0; x < width / 2; x++) {
          if (!dots[y * width + x]) continue;
          assert.ok(x < width * 117 / 640, 'Unexpected prefix in Egypt footer');
          ink++;
        }
      }
      assert.ok(ink > 0, 'Missing Egypt footer');
    }
    if (reference) {
      assert.ok(reference.subarray(0, footer).equals(png.subarray(0, footer)));
      assert.ok(!reference.subarray(footer).equals(png.subarray(footer)));
    } else reference = png;
  }
  console.log('Classic preview PNG matches Zebra GFA pixels for all origin cases.');
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
