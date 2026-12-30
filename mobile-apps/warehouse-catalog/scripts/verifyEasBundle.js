/**
 * Fail fast before EAS upload if Android bundle cannot be produced.
 */
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const catalogRoot = path.resolve(__dirname, '..');
const repoSrcVendor = path.join(catalogRoot, 'shared', 'repoSrc');

execSync('node scripts/materializeSharedForEas.js', { cwd: catalogRoot, stdio: 'inherit' });

if (!fs.existsSync(repoSrcVendor)) {
  console.error('[verifyEasBundle] missing shared/repoSrc after materialize');
  process.exit(1);
}

{
  const pendingPath = path.join(catalogRoot, 'shared', 'storeroomPendingStockOp.js');
  const pendingBody = fs.readFileSync(pendingPath, 'utf8');
  if (/\{\s*newUuid\s*\}\s*from\s*['"]\.\/uuid\.js['"]/.test(pendingBody)) {
    console.error('[verifyEasBundle] storeroomPendingStockOp.js still imports newUuid from Catalog uuid.js');
    process.exit(1);
  }
  const helperCheck = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { createStoreroomStockOpId, takePendingStockOp, clearPendingStockOp, fingerprintStockOpPayload } from './shared/storeroomPendingStockOp.js';
       import { uuid } from './shared/uuid.js';
       if (typeof uuid !== 'function') throw new Error('Catalog uuid() missing');
       const store = {};
       const key = 'recv:a:b';
       const fp = fingerprintStockOpPayload({ quantity: 100 });
       const a = takePendingStockOp(store, key, fp);
       if (takePendingStockOp(store, key, fp) !== a) throw new Error('retry id mismatch');
       if (!String(createStoreroomStockOpId()).startsWith('stockop_')) throw new Error('bad op id');
       clearPendingStockOp(store, key);
       if (takePendingStockOp(store, key, fp) === a) throw new Error('cleared id reused');`,
    ],
    { cwd: catalogRoot, encoding: 'utf8', windowsHide: true },
  );
  if (helperCheck.status !== 0) {
    console.error(helperCheck.stderr || helperCheck.stdout || '[verifyEasBundle] catalog pending op helper failed');
    process.exit(helperCheck.status || 1);
  }
}

const required = [
  'shared/repoSrc/utils/warehouseSetMath.js',
  'shared/repoSrc/utils/isMattressCatalogProductName.js',
  'shared/repoSrc/utils/warehouseSeaterSetCoverImage.js',
  'shared/repoSrc/utils/warehouseColorChip.js',
  'shared/repoSrc/constants/warehouseFloorLocations.js',
  'shared/repoSrc/constants/carpentryWarehouses.js',
  'shared/repoSrc/constants/carpentryUom.js',
  'shared/CatalogLabelPrintModal.js',
  'vendor/repoSrc/utils/isMattressCatalogProductName.js',
  'vendor/repoSrc/utils/warehouseColorChip.js',
  'vendor/repoSrc/constants/farmWarehouseLocations.js',
  'vendor/repoSrc/constants/warehouseShowroomLocations.js',
  'vendor/repoSrc/constants/warehouseFloorLocations.js',
  'shared/metroInlineRequires.js',
  'shared/expoAndroidLightweight.js',
  'shared/GenerateRandomSkuButton.js',
  'shared/warehouseSkuDimensionVariants.js',
];
for (const rel of required) {
  const full = path.join(catalogRoot, rel);
  if (!fs.existsSync(full)) {
    console.error('[verifyEasBundle] missing', rel);
    process.exit(1);
  }
}

const outDir = path.join(catalogRoot, `.expo-export-verify-${process.pid}`);
if (fs.existsSync(outDir)) {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch (err) {
    console.warn('[verifyEasBundle] could not clear', outDir, err.message);
  }
}

const expoCli = require.resolve('expo/bin/cli', { paths: [catalogRoot] });
const exportResult = spawnSync(
  process.execPath,
  [expoCli, 'export', '--platform', 'android', '--output-dir', outDir],
  {
    cwd: catalogRoot,
    stdio: 'inherit',
    env: { ...process.env, CI: '1' },
    windowsHide: true,
  },
);
if (exportResult.error) {
  console.error('[verifyEasBundle] expo export failed to start:', exportResult.error.message);
  process.exit(1);
}
if (exportResult.status !== 0) {
  console.error('[verifyEasBundle] expo export exited', exportResult.status);
  process.exit(exportResult.status || 1);
}

try {
  fs.rmSync(outDir, { recursive: true, force: true });
} catch (_) {
  /* keep folder if Windows still has a handle */
}

console.log('verifyEasBundle: ok');
