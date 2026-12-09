/**
 * Static regression checks for Carpentry production Phase 1–2 (web + mobile ops + Expo SDK).
 * Usage: node scripts/verifyCarpentryPhase12.js
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
}

function includesAll(haystack, needles, label) {
  for (const n of needles) {
    assert(haystack.includes(n), `${label} missing: ${n}`);
  }
}

try {
  const pkg = JSON.parse(read('mobile-apps/carpentry-workshop/package.json'));
  assert(String(pkg.dependencies?.expo || '').includes('58'), 'carpentry-workshop must use Expo SDK 58');

  includesAll(read('server/handlers/warehouse-mobile.js'), [
    "case 'carpentry-access-self'",
    "case 'carpentry-catalog-list'",
    "case 'carpentry-manufacture'",
    'executeCarpentryFloorManufacture',
    'evaluateCarpentryWorkshopAppAccess',
  ], 'warehouse-mobile');

  includesAll(read('server/handlers/carpentry-catalog.js'), [
    'requireBearerUser',
    'listCarpentryFloorRunsEnriched',
  ], 'carpentry-catalog handler');

  includesAll(read('src/mobile/mobileAccessManifest.js'), [
    'carpentry_workshop_app',
    'evaluateCarpentryWorkshopAppAccess',
  ], 'mobile access manifest');

  includesAll(read('src/App.js'), ['/carpentry', 'WarehouseFloorsHubPage'], 'web routes');
  includesAll(read('api/admin.js'), ["'upholstery-catalog'", "'carpentry-catalog'"], 'admin dispatcher');

  includesAll(read('server/lib/carpentryProductionJobs.js'), [
    'carpentry_production_runs',
    'carpentry_production_material_usage',
  ], 'carpentry production tables');

  assert(fs.existsSync(path.join(root, 'scripts/seedCarpentryWarehouseLocations.js')), 'seed script missing');
  assert(fs.existsSync(path.join(root, 'scripts/applyCarpentryProductionSchema.js')), 'apply schema script missing');

  includesAll(read('mobile-apps/carpentry-workshop/services/carpentryApi.js'), [
    'carpentry-access-self',
    'carpentry-catalog-list',
    'carpentry-manufacture',
    'runCarpentryManufacture',
  ], 'carpentry app api');

  const manufactureLib = read('server/lib/carpentryManufacture.js');
  assert(
    manufactureLib.includes('deductStoreroomBomMaterials'),
    'carpentry manufacture must deduct catalog storeroom BOM',
  );
  assert(
    manufactureLib.includes('floor2_wip_only'),
    'carpentry manufacture must credit Floor 2 WIP',
  );
  assert(
    manufactureLib.includes('enqueueWarehouseProductionLabelJob'),
    'carpentry manufacture finish must print Floor 2 Zebra labels',
  );

  const createScreen = read('mobile-apps/carpentry-workshop/productionKiosk/screens/CreateScreen.js');
  assert(
    createScreen.includes('subtitleCarpentry') && createScreen.includes('productNameHintCarpentry'),
    'carpentry create must use combined product name + preset below (no separate base name UI)',
  );
  assert(
    createScreen.includes('qtyNum = 0') && createScreen.includes('carpentryOnly'),
    'carpentry create must save with qty 0 (manufacture adds stock)',
  );
  assert(
    createScreen.includes('{carpentryOnly ? (') && createScreen.includes('ProductionDimensionsInput'),
    'carpentry create UI must hide dimensions (upholstery branch only)',
  );
  const prodApiShim = read('mobile-apps/carpentry-workshop/services/productionApi.js');
  assert(
    prodApiShim.includes('fetchProductionStoreroomMaterials')
      && prodApiShim.includes('productionKiosk/services/productionApi'),
    'carpentry app needs services/productionApi.js shim for kiosk modals',
  );
  assert(
    !read('mobile-apps/carpentry-workshop/shared/warehouseCatalogStockMaps.js').includes('../../../src/'),
    'carpentry shared must not import repo src (run materialize)',
  );
  assert(
    createScreen.includes("from '../../components/KioskStickyFooter'"),
    'CreateScreen must import KioskStickyFooter from app-root components',
  );

  const manufactureScreen = read('mobile-apps/carpentry-workshop/screens/ManufactureScreen.js');
  assert(
    manufactureScreen.includes('onLongPress') && manufactureScreen.includes('sendCarpentryProductToPainting'),
    'manufacture grid must long-press send to painting',
  );
  assert(
    !manufactureScreen.includes("tUi('manufactureIntro'"),
    'manufacture page must not show intro above search',
  );

  const dash = read('mobile-apps/carpentry-workshop/screens/DashboardScreen.js');
  assert(
    dash.includes("key: 'painting'")
    && dash.includes("navigate('Painting')")
    && dash.includes('carpentry_painting'),
    'carpentry dashboard must have Floor 2 to Painting for Floor 2 WIP sends',
  );

  const jobsScreen = read('mobile-apps/carpentry-workshop/screens/JobsScreen.js');
  assert(
    (jobsScreen.match(/import \{ QuoteProductionOrderBadges \}/g) || []).length === 1,
    'JobsScreen must import QuoteProductionOrderBadges once',
  );
  assert(
    !jobsScreen.includes("tUi('upholsteryJobIntro'"),
    'orders page must not show intro above search',
  );
  assert(
    jobsScreen.includes('quoteBadgeRight') && jobsScreen.includes('play-circle'),
    'order cards must show QT# top-right and play/pause/stop',
  );

  const jobsLib = read('server/lib/carpentryProductionJobs.js');
  assert(
    !jobsLib.includes('deductStoreroomBomMaterials'),
    'carpentry job start must not auto-deduct storeroom BOM',
  );

  assert(
    !fs.existsSync(path.join(root, 'mobile-apps/carpentry-workshop/screens/FinishingScreen.js')),
    'FinishingScreen should be removed — WIP moves to Floor 1 via Painting or Upholstery only',
  );

  const localeLib = read('mobile-apps/carpentry-workshop/productionKiosk/lib/productionKioskLocale.js');
  assert(localeLib.includes('subscribeProductionKioskLocale'), 'carpentry locale must broadcast changes app-wide');
  const localeHook = read('mobile-apps/carpentry-workshop/productionKiosk/hooks/useProductionKioskLocale.js');
  assert(
    !localeHook.includes('subscribeProductionKioskLocale'),
    'locale hook must not call subscribeProductionKioskLocale (AuthGate crash)',
  );
  assert(
    localeHook.includes('AsyncStorageModule'),
    'locale hook must namespace-import AsyncStorage',
  );

  const localeScreens = [
    'DashboardScreen.js',
    'ManufactureScreen.js',
    'JobsScreen.js',
    'PaintingScreen.js',
    'QuotesScreen.js',
    'QuoteDetailScreen.js',
    'WarehouseRepairsScreen.js',
    'ProductionPushSettingsScreen.js',
  ];
  for (const name of localeScreens) {
    const body = read(`mobile-apps/carpentry-workshop/screens/${name}`);
    assert(body.includes('onToggleLocale={toggleLocale}'), `${name} must expose AR/EN toggle in top bar`);
  }
  assert(
    read('mobile-apps/carpentry-workshop/productionKiosk/screens/CreateScreen.js').includes('onToggleLocale={toggleLocale}'),
    'CreateScreen must expose AR/EN toggle',
  );

  console.log('verifyCarpentryPhase12: ok');
} catch (e) {
  if (!process.exitCode) process.exitCode = 1;
  console.error(e.message || e);
}
