/**
 * Partial quote line progress + factory PDF title row (text only, no line photos).
 * Run: node scripts/verifyQuoteProductionLineProgress.js
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

async function main() {
  const root = path.join(__dirname, '..');
  const mod = await import(
    pathToFileURL(path.join(root, 'src/utils/quoteProductionLineProgress.js')).href
  );
  const meta = {};
  const patch = mod.applyPartialLineProgressPatch(meta, 'line-1', 7, { userId: 'u1' });
  assert.strictEqual(patch.line_progress['line-1'].completed_qty, 7);
  const line = mod.enrichProductionLineWithProgress(
    { id: 'line-1', name: 'Bed', quantity: 10, ordered_qty: 10, production_completed_qty: 7 },
    patch,
  );
  assert.strictEqual(line.production_remaining_qty, 3);
  assert.strictEqual(line.quantity, 3);
  assert.strictEqual(
    mod.quoteLineUnlabeledQty({ id: 'line-1', quantity: 10 }, patch),
    10,
    'ready-only slices must still print on full delivery complete',
  );
  const labeled = {
    line_progress: {
      'line-1': {
        ordered_qty: 10,
        completed_qty: 10,
        slices: [{ qty: 4, disposition: 'delivery' }, { qty: 6 }],
      },
    },
  };
  assert.strictEqual(mod.quoteLineUnlabeledQty({ id: 'line-1', quantity: 10 }, labeled), 6);

  const pdfSrc = fs.readFileSync(path.join(root, 'src/utils/quoteFactoryOrderPdf.js'), 'utf8');
  assert(pdfSrc.includes('prod-title-row'), 'factory PDF must use bilingual title row');
  assert(!pdfSrc.includes('prod-line-photo'), 'factory PDF must not embed line product photos');
  assert(!pdfSrc.includes('lineImageDataByKey'), 'factory PDF must not preload line images');
  assert(pdfSrc.includes('collectFactoryOrderArabicCheckPhrases(items)'), 'factory PDF must use minimal Arabic phrase set');

  const apiSrc = fs.readFileSync(path.join(root, 'src/services/quoteProductionApi.js'), 'utf8');
  assert(apiSrc.includes('ARABIC_TRANSLATE_CHUNK'), 'Arabic API must chunk translate requests');

  const serverArabic = fs.readFileSync(path.join(root, 'server/lib/quoteArabicTranslate.js'), 'utf8');
  assert(serverArabic.includes('maxGeminiPhrases'), 'server Arabic must cap Gemini phrases per call');

  const quoteProd = fs.readFileSync(path.join(root, 'server/handlers/quote-production.js'), 'utf8');
  assert(quoteProd.includes('maxGeminiRounds: 1'), 'translate-arabic must not stack Gemini rounds per HTTP call');
  assert(
    !serverArabic.includes('gemini-2.0-flash-lite'),
    'Arabic translate fallbacks must not use retired gemini-2.0-flash-lite',
  );
  assert(
    !serverArabic.includes("'gemini-2.5-flash'"),
    'Arabic translate must not default to deprecated gemini-2.5-flash',
  );
  assert(serverArabic.includes('gemini-3.8-flash'), 'Arabic translate must use current gemini-3.8-flash');
  assert(serverArabic.includes("['gemini-3.8-flash', 'gemini-3.6-flash']"), 'Arabic translate must prefer accurate 3.8/3.6 over lite');

  const photoModels = fs.readFileSync(path.join(root, 'server/lib/productionPhotoGeminiModels.js'), 'utf8');
  assert(!photoModels.includes('gemini-2.0-flash-preview-image-generation'), 'production photo must not use shut-down Gemini 2.0 image models');

  const i18n = fs.readFileSync(
    path.join(root, 'mobile-apps/carpentry-workshop/lib/productionKioskI18n.js'),
    'utf8',
  );
  assert(i18n.includes("ar: 'كنسل'"), 'Consoles Arabic');
  assert(i18n.includes("presetBunkbeds"), 'Bunkbeds preset');

  console.log('verifyQuoteProductionLineProgress: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});