#!/usr/bin/env node
// Build-time environment verification (Firebase only).
const fs = require('fs');
const path = require('path');

const VERCEL_ENV = String(process.env.VERCEL_ENV || '').trim().toLowerCase();
if (String(process.env.REACT_APP_FIREBASE_EMULATOR || '').trim() === '1') {
  if (VERCEL_ENV === 'production' || String(process.env.VERCEL || '') === '1') {
    console.error('[env:fail] REACT_APP_FIREBASE_EMULATOR is not allowed in production/Vercel builds.');
    process.exit(1);
  }
}

function firstEnv(...keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (value && String(value).trim()) return String(value).trim();
  }
  return '';
}

try {
  try { require('dotenv').config({ path: path.resolve(process.cwd(), 'vercel.env'), override: true }); } catch {}
  try { require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local'), override: true }); } catch {}
  try { require('dotenv').config({ path: path.resolve(process.cwd(), '.env'), override: false }); } catch {}
} catch {}

const required = [
  'REACT_APP_FIREBASE_API_KEY',
  'REACT_APP_FIREBASE_AUTH_DOMAIN',
  'REACT_APP_FIREBASE_PROJECT_ID',
  'REACT_APP_FIREBASE_STORAGE_BUCKET',
  'REACT_APP_FIREBASE_MESSAGING_SENDER_ID',
  'REACT_APP_FIREBASE_APP_ID',
];

const missing = required.filter((k) => !process.env[k] || !String(process.env[k]).trim());
if (missing.length) {
  console.error('[env:fail] Missing required Firebase env vars: ' + missing.join(', '));
  if (VERCEL_ENV === 'preview' || VERCEL_ENV === 'development') {
    console.error(`[env:fail] This is a ${VERCEL_ENV || 'non-production'} Vercel build. Enable Preview for all REACT_APP_FIREBASE_* vars.`);
  }
  process.exit(1);
}

console.log('[env:info] Backend mode: firebase.');
console.log('[env:ok] Core environment variables present.');

try {
  const productionEnvPath = path.resolve(process.cwd(), '.env.production.local');
  const productionLines = [
    'REACT_APP_USE_FIREBASE=true',
    'USE_FIREBASE=true',
  ];
  for (const key of required) {
    productionLines.push(`${key}=${JSON.stringify(String(process.env[key]).trim())}`);
  }
  if (process.env.REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY) {
    productionLines.push(
      `REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY=${JSON.stringify(String(process.env.REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY).trim())}`,
    );
  }
  fs.writeFileSync(productionEnvPath, `${productionLines.join('\n')}\n`, 'utf8');
  console.log('[env:ok] Wrote .env.production.local for CRA build.');
} catch (err) {
  console.warn('[env:warn] Could not write .env.production.local: ' + (err?.message || err));
}

const optionalServerVars = [
  'FIREBASE_SERVICE_ACCOUNT',
  'FIREBASE_SERVICE_ACCOUNT_PATH',
  'FIREBASE_BACKUP_BUCKET',
  'CRON_SECRET',
  'LABEL_WORKER_SECRET',
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_PRODUCTION',
  'GEMINI_PRODUCTION_PHOTO_MODEL',
  'GEMINI_PRODUCTION_PHOTO_PREFER_FREE',
  'GEMINI_PRODUCTION_PHOTO_ASPECT',
];
const present = optionalServerVars.filter((k) => process.env[k] && String(process.env[k]).trim());
const absent = optionalServerVars.filter((k) => !present.includes(k));
console.log('[env:info] Serverless env present: ' + (present.length ? present.join(', ') : '(none)'));
if (absent.length) console.log('[env:info] Serverless env missing (ok for local build): ' + absent.join(', '));

try {
  const apiDir = path.resolve(process.cwd(), 'api');
  const apiFiles = fs.existsSync(apiDir)
    ? fs.readdirSync(apiDir).filter((name) => name.endsWith('.js'))
    : [];
  const hardLimit = 12;
  const target = 9;
  if (apiFiles.length > hardLimit) {
    console.error(`[api-budget:fail] ${apiFiles.length} api/*.js files found. Hard limit is ${hardLimit}.`);
    process.exit(1);
  }
  if (apiFiles.length > target) {
    console.warn(`[api-budget:warn] ${apiFiles.length} api/*.js files found. Target is ${target}; hard limit is ${hardLimit}.`);
  } else {
    console.log(`[api-budget:ok] ${apiFiles.length}/${hardLimit} api/*.js files found.`);
  }
} catch (e) {
  console.warn('[api-budget:warn] Could not check api/*.js budget: ' + (e?.message || e));
}

try {
  require('child_process').execSync('node scripts/verifyMobileAccessManifest.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[mobile-manifest:fail] verifyMobileAccessManifest.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyMobileAndroidLightweight.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[mobile-android-light:fail] verifyMobileAndroidLightweight.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionAppAccess.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-app-access:fail] verifyProductionAppAccess.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyOrdersApp.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[orders-app:fail] verifyOrdersApp.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionJobFlowStatus.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-job-flow:fail] verifyProductionJobFlowStatus.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/embedDeliveryNoteLogo.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[delivery-note-logo:fail] embedDeliveryNoteLogo.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseDeliveryFlow.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-delivery-flow:fail] verifyWarehouseDeliveryFlow.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyQuoteProductionIdentity.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[quote-production-identity:fail] verifyQuoteProductionIdentity.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionWorkflowRefactor.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-workflow-refactor:fail] verifyProductionWorkflowRefactor.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyZebraProductionLabelIntegration.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[zebra-production-label:fail] verifyZebraProductionLabelIntegration.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyHassanOrderProductionSend.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[hassan-order-send:fail] verifyHassanOrderProductionSend.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseDeliverySetPrint.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-delivery-set-print:fail] verifyWarehouseDeliverySetPrint.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseDeliveryDisplayName.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-delivery-display-name:fail] verifyWarehouseDeliveryDisplayName.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseSetDeliveryRecipe.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-set-delivery-recipe:fail] verifyWarehouseSetDeliveryRecipe.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyKitwePortalSetDeliveryAbsorb.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[kitwe-portal-set-delivery-absorb:fail] verifyKitwePortalSetDeliveryAbsorb.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseCatalogSetStock.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-catalog-set-stock:fail] verifyWarehouseCatalogSetStock.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseSkuDimensionVariants.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-sku-dimension-variants:fail] verifyWarehouseSkuDimensionVariants.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseProductGroups.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-product-groups:fail] verifyWarehouseProductGroups.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseProductionDeliverySearch.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-production-delivery-search:fail] verifyWarehouseProductionDeliverySearch.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseDeliveryStock.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-delivery-stock:fail] verifyWarehouseDeliveryStock.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyQuoteCustomerOrder.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[quote-customer-order:fail] verifyQuoteCustomerOrder.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyQuoteShowroomOrder.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[quote-showroom-order:fail] verifyQuoteShowroomOrder.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWorkshopCrossAppSmoke.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[workshop-cross-app:fail] verifyWorkshopCrossAppSmoke.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWorkshopTuiKeys.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[workshop-tui-keys:fail] verifyWorkshopTuiKeys.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWorkshopUnifiedOrdersHub.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[workshop-unified-orders:fail] verifyWorkshopUnifiedOrdersHub.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseReturnRepairDepartment.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[warehouse-return-repair-dept:fail] verifyWarehouseReturnRepairDepartment.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseReturnFlow.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[warehouse-return-flow:fail] verifyWarehouseReturnFlow.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWorkshopRepairReturnFlow.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[workshop-repair-return:fail] verifyWorkshopRepairReturnFlow.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyDeliveryRepairQueueFilter.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[delivery-repair-queue-filter:fail] verifyDeliveryRepairQueueFilter.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyDeliveryWorkshopParity.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[delivery-workshop-parity:fail] verifyDeliveryWorkshopParity.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionFloor1JobPolicy.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[production-floor1-job-policy:fail] verifyProductionFloor1JobPolicy.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseMobileHandlerLoad.js', {
    stdio: 'inherit',
    cwd: path.join(__dirname, '..'),
  });
} catch {
  console.error('[warehouse-mobile-handler:fail] verifyWarehouseMobileHandlerLoad.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyDeliverySignatureStrokes.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[delivery-signature:fail] verifyDeliverySignatureStrokes.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionDeliverySignatureFlow.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-delivery-signature-flow:fail] verifyProductionDeliverySignatureFlow.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWorkshopSignaturePadParity.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[workshop-signature-pad:fail] verifyWorkshopSignaturePadParity.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionFinishedCreate.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-finished-create:fail] verifyProductionFinishedCreate.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionPresetCategory.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-preset-category:fail] verifyProductionPresetCategory.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionLabelCatTime.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-label-cat-time:fail] verifyProductionLabelCatTime.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionItemPresets.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-item-presets:fail] verifyProductionItemPresets.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionPhotoRetouchPrompts.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-photo-retouch:fail] verifyProductionPhotoRetouchPrompts.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionPhotoAiPath.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-photo-retouch:fail] verifyProductionPhotoAiPath.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseSeaterSetCoverImage.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-seater-set-cover:fail] verifyWarehouseSeaterSetCoverImage.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionCatalogNameCheck.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-catalog-name:fail] verifyProductionCatalogNameCheck.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionNameClashUi.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-name-clash-ui:fail] verifyProductionNameClashUi.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionStockCatalog.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-stock-catalog:fail] verifyProductionStockCatalog.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionWhatsAppMessage.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-whatsapp:fail] verifyProductionWhatsAppMessage.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyUpholsteryProductionWhatsApp.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[upholstery-whatsapp:fail] verifyUpholsteryProductionWhatsApp.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyCarpentryProductionWhatsApp.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[carpentry-whatsapp:fail] verifyCarpentryProductionWhatsApp.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyProductionStockIncrease.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-stock-increase:fail] verifyProductionStockIncrease.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyWarehouseProductionPresetsPortal.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[production-presets-portal:fail] verifyWarehouseProductionPresetsPortal.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyMonthlyBalanceDues.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[monthly-balance-dues:fail] verifyMonthlyBalanceDues.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/bundleWarehouseMobileApi.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[warehouse-mobile-bundle:fail] bundleWarehouseMobileApi.js failed.');
  process.exit(1);
}

try {
  require('child_process').execSync('node scripts/verifyVercelApiModules.js', {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
} catch (e) {
  console.error('[vercel-api-modules:fail] verifyVercelApiModules.js failed.');
  process.exit(1);
}

for (const script of [
  'scripts/verifyStocktakeVarianceLedger.js',
  'scripts/verifyStocktakeTransferVariance.js',
  'scripts/verifyStocktakeLockMarkers.js',
]) {
  try {
    require('child_process').execSync(`node ${script}`, {
      cwd: process.cwd(),
      stdio: 'inherit',
    });
  } catch (e) {
    console.error(`[stocktake-lock:fail] ${script} failed.`);
    process.exit(1);
  }
}
