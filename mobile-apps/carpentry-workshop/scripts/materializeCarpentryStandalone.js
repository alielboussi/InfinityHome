/**
 * Real productionKiosk/ copy from warehouse-production (Upholstery) — no junctions.
 */
const fs = require('fs');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(appRoot, '..', '..');
const upholsteryRoot = path.resolve(appRoot, '..', 'warehouse-upholstery');
const kioskPath = path.join(appRoot, 'productionKiosk');
const templateShared = path.resolve(appRoot, '..', 'shared');
const { ensureCriticalSharedFiles } = require('../../shared/materializeCriticalShared');

const KIOSK_SCREENS = new Set(['CreateScreen.js', 'ManufactureScreen.js']);
const COPY_DIRS = ['components', 'hooks', 'lib', 'services'];

function isPathLink(targetPath) {
  if (!fs.existsSync(targetPath)) return false;
  try {
    if (fs.lstatSync(targetPath).isSymbolicLink()) return true;
  } catch {
    return false;
  }
  if (process.platform === 'win32') {
    try {
      fs.readlinkSync(targetPath);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function rmDeep(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

function safeWriteFileSync(filePath, contents) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fs.writeFileSync(filePath, contents, 'utf8');
  } catch {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      /* ignore */
    }
    fs.writeFileSync(filePath, contents, 'utf8');
  }
}

function copyFile(src, dest) {
  const buf = fs.readFileSync(src);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.writeFileSync(dest, buf);
  } catch {
    try {
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
    } catch {
      /* ignore */
    }
    fs.writeFileSync(dest, buf);
  }
}

function copyDir(srcDir, destDir, { fileFilter } = {}) {
  if (!fs.existsSync(srcDir)) return;
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    const dest = path.join(destDir, name);
    if (fs.statSync(src).isDirectory()) {
      copyDir(src, dest, { fileFilter });
    } else if (!fileFilter || fileFilter(name)) {
      copyFile(src, dest);
    }
  }
}

function patchRepoImports(root) {
  for (const sub of ['lib', 'shared']) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.js')) continue;
      const filePath = path.join(dir, name);
      if (!fs.statSync(filePath).isFile()) continue;
      let text = fs.readFileSync(filePath, 'utf8');
      const next = text.replace(/(['"])(\.\.\/){3}src\//g, '$1../../../../src/');
      if (next !== text) safeWriteFileSync(filePath, next);
    }
  }
  const zambiaSrc = path.join(repoRoot, 'src', 'utils', 'zambiaDateTime.js');
  const zambiaDest = path.join(root, 'lib', 'zambiaDateTime.js');
  if (fs.existsSync(zambiaSrc)) {
    safeWriteFileSync(
      zambiaDest,
      '/** Standalone for carpentry-workshop. */\n' + fs.readFileSync(zambiaSrc, 'utf8'),
    );
  }
}

const VENDORED_REPO_UTIL_FILES = [
  'productionNameClashUi.js',
  'warehouseSetMath.js',
  'isMattressCatalogProductName.js',
  'warehouseSetDeliveryRecipe.js',
  'warehouseDeliverySetPrint.js',
  'warehouseDeliveryNotePrint.js',
  'buildDeliveryNotePrintHtml.js',
  'warehouseDeliveryPrintGroups.js',
  'warehouseScanResolver.js',
  'warehouseAssemblyMath.js',
  'warehouseSetItems.js',
  'warehouseUnitsPerCarton.js',
];

function copyRepoUtilFile(name, repoUtils, vendorDir) {
  const src = path.join(repoUtils, name);
  if (!fs.existsSync(src)) return;
  copyFile(src, path.join(vendorDir, name));
}

function vendorRepoUtils(root) {
  const repoUtils = path.join(repoRoot, 'src', 'utils');
  const vendorDir = path.join(root, 'lib', '_repoUtils');
  if (!fs.existsSync(repoUtils)) return;
  rmDeep(vendorDir);
  fs.mkdirSync(vendorDir, { recursive: true });
  copyDir(repoUtils, vendorDir, {
    fileFilter: (name) => name.endsWith('.js'),
  });
  for (const name of VENDORED_REPO_UTIL_FILES) {
    copyRepoUtilFile(name, repoUtils, vendorDir);
  }
  const repoConstants = path.join(repoRoot, 'src', 'constants');
  const constVendor = path.join(root, 'lib', '_repoConstants');
  if (fs.existsSync(repoConstants)) {
    rmDeep(constVendor);
    copyDir(repoConstants, constVendor);
    for (const name of fs.readdirSync(vendorDir)) {
      if (!name.endsWith('.js')) continue;
      const p = path.join(vendorDir, name);
      let text = fs.readFileSync(p, 'utf8');
      const next = text.replace(/\.\.\/constants\//g, '../_repoConstants/');
      if (next !== text) safeWriteFileSync(p, next);
    }
  }
  function rewriteFile(filePath) {
    let text = fs.readFileSync(filePath, 'utf8');
    const relToLib = path.relative(path.dirname(filePath), path.join(root, 'lib', '_repoUtils')).replace(/\\/g, '/');
    const prefix = relToLib.startsWith('.') ? relToLib : `./${relToLib}`;
    const next = text.replace(/\.\.\/\.\.\/\.\.\/\.\.\/src\/utils\//g, `${prefix}/`);
    if (next !== text) safeWriteFileSync(filePath, next);
  }
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        if (p === vendorDir) continue;
        walk(p);
      } else if (name.endsWith('.js')) {
        rewriteFile(p);
      }
    }
  }
  walk(root);
  ensureProductionNameClashUiShim(root);
}

function ensureProductionNameClashUiShim(root) {
  const vendorDir = path.join(root, 'lib', '_repoUtils');
  const vendored = path.join(vendorDir, 'productionNameClashUi.js');
  const shim = path.join(root, 'lib', 'productionNameClashUi.js');
  const repoUtil = path.join(repoRoot, 'src', 'utils', 'productionNameClashUi.js');
  if (!fs.existsSync(vendored) && fs.existsSync(repoUtil)) {
    fs.mkdirSync(vendorDir, { recursive: true });
    safeWriteFileSync(vendored, fs.readFileSync(repoUtil, 'utf8'));
  }
  if (!fs.existsSync(vendored)) return;
  safeWriteFileSync(
    shim,
    "export { formatProductionNameClashMessage } from './_repoUtils/productionNameClashUi.js';\n",
  );
}

function materializeSharedKioskHelpers() {
  const sharedRoot = path.resolve(appRoot, '..', 'shared');
  const componentNames = [
    'RunningJobElapsed.js',
    'RunningRepairElapsed.js',
  ];
  const libNames = [
    'productionRefreshBus.js',
    'productionPushNavigation.js',
  ];
  const destComponents = path.join(kioskPath, 'components');
  const destLib = path.join(kioskPath, 'lib');
  for (const name of componentNames) {
    const src = path.join(sharedRoot, 'components', name);
    if (fs.existsSync(src)) copyFile(src, path.join(destComponents, name));
  }
  for (const name of libNames) {
    const src = path.join(sharedRoot, 'lib', name);
    if (fs.existsSync(src)) copyFile(src, path.join(destLib, name));
  }
}

function materializeShared() {
  const appShared = path.join(appRoot, 'shared');
  if (isPathLink(appShared)) {
    console.log('[materializeCarpentryStandalone] removing shared/ junction');
    rmDeep(appShared);
  }
  if (!fs.existsSync(templateShared)) {
    console.warn('[materializeCarpentryStandalone] skip shared template');
    return;
  }
  copyDir(templateShared, appShared);
  ensureCriticalSharedFiles(appShared, templateShared);
  safeWriteFileSync(
    path.join(appShared, '.standalone-shared'),
    `Materialized for carpentry-workshop at ${new Date().toISOString()}\n`,
  );
}

/** Metro must never bundle ../../../src — vendored _repoUtils only. */
function patchWarehouseStockSharedDir(sharedDir, setMathImport) {
  if (!fs.existsSync(sharedDir)) return;
  for (const name of ['warehouseCatalogStockMaps.js', 'warehouseCatalogStock.js']) {
    const filePath = path.join(sharedDir, name);
    if (!fs.existsSync(filePath)) continue;
    let text = fs.readFileSync(filePath, 'utf8');
  const next = text
      .replace(
        /from\s+['"]\.\.\/\.\.\/\.\.\/src\/utils\/warehouseSetMath\.js['"]/g,
        `from '${setMathImport}'`,
      )
      .replace(
        /}\s+from\s+['"]\.\.\/\.\.\/\.\.\/src\/utils\/warehouseSetMath\.js['"]/g,
        `} from '${setMathImport}'`,
      );
    if (next !== text) safeWriteFileSync(filePath, next);
  }
}

function patchAppSharedNoRepoSrcImports() {
  patchWarehouseStockSharedDir(
    path.join(appRoot, 'shared'),
    '../productionKiosk/lib/_repoUtils/warehouseSetMath.js',
  );
}

function patchKioskSharedNoRepoSrcImports() {
  patchWarehouseStockSharedDir(
    path.join(kioskPath, 'shared'),
    '../lib/_repoUtils/warehouseSetMath.js',
  );
}

function ensureAppProductionApiShim() {
  const dest = path.join(appRoot, 'services', 'productionApi.js');
  const body = `/** App-root shim — kiosk components import ../services/productionApi. */
export {
  fetchProductionStoreroomMaterials,
  saveProductionJobMaterials,
  fetchProductionRecentBaseNames,
  fetchProductionLabelPreview,
  printProductionLabel,
  createCarpentryFloor2Product,
  uploadCarpentryFloor2ProductPhoto,
  createProductionPacket,
  createProductionProductOnly,
  attachProductionProductPhoto,
  cancelProductionPacketDraft,
  fetchProductionCatalog,
  fetchProductionPresets,
  fetchProductionSuggestedBaseName,
  checkProductionProductName,
} from '../productionKiosk/services/productionApi.js';
`;
  safeWriteFileSync(dest, body);
}

function upholsteryAuthGatePath() {
  return path.join(upholsteryRoot, 'components', 'ProductionAppAuthGate.js');
}

function kioskAuthGatePath() {
  return path.join(kioskPath, 'components', 'ProductionAppAuthGate.js');
}

function canCopyKioskFromUpholstery() {
  return fs.existsSync(upholsteryAuthGatePath());
}

function finishMaterialize() {
  if (!fs.existsSync(kioskAuthGatePath())) {
    console.error(
      '[materializeCarpentryStandalone] failed — missing',
      kioskAuthGatePath(),
      '(EAS archives omit warehouse-upholstery; keep a committed productionKiosk)',
    );
    process.exit(1);
  }

  materializeAppRootKioskUi();
  applyCarpentryLocaleRuntime();

  safeWriteFileSync(
    path.join(kioskPath, '.standalone-materialized'),
    `Materialized from warehouse-upholstery at ${new Date().toISOString()}\n`,
  );

  console.log('[materializeCarpentryStandalone] ok');
}

function patchCopiedKioskSources() {

  const pushNotifPath = path.join(kioskPath, 'lib', 'productionPushNotifications.js');
  if (fs.existsSync(pushNotifPath)) {
    let pushText = fs.readFileSync(pushNotifPath, 'utf8');
    pushText = pushText
      .replace("app_target: 'upholstery'", "app_target: 'carpentry'")
      .replace("quotesList: 'UpholsteryQuotes'", "quotesList: 'Quotes'")
      .replace("quotesDetail: 'UpholsteryQuoteDetail'", "quotesDetail: 'QuoteDetail'")
      .replace("jobs: 'Jobs',\n    repairs: 'Repairs',", "jobs: 'Jobs',\n    repairs: 'Repairs',\n    painting: 'Painting',")
      .replace("screen === 'UpholsteryQuotes' || screen === 'UpholsteryQuoteDetail'", "screen === 'Quotes' || screen === 'QuoteDetail'")
      .replace("nav.navigate('UpholsteryQuotes')", "nav.navigate('Quotes')")
      .replace("nav.navigate('UpholsteryQuoteDetail'", "nav.navigate('QuoteDetail'");
    safeWriteFileSync(pushNotifPath, pushText);
  }

  const i18nPath = path.join(kioskPath, 'lib', 'productionKioskI18n.js');
  if (fs.existsSync(i18nPath)) {
    let i18n = fs.readFileSync(i18nPath, 'utf8');
    if (!i18n.includes('subtitleCarpentry:')) {
      i18n = i18n.replace(
        `  subtitle: {
    en: 'Create in-house seating items (saved as warehouse packets).',
    ar: 'إنشاء قطع جلوس داخلية (تُحفظ كحزم في المستودع).',
  },`,
        `  subtitle: {
    en: 'Create in-house seating items (saved as warehouse packets).',
    ar: 'إنشاء قطع جلوس داخلية (تُحفظ كحزم في المستودع).',
  },
  subtitleCarpentry: {
    en: 'Add a Floor 2 catalog item with a photo. Stock starts at 0 — use Manufacture to add qty.',
    ar: 'أضف منتجًا في كتالوج الطابق 2 مع صورة. المخزون يبدأ من 0 — زِد الكمية من التصنيع.',
  },
  productNameHintCarpentry: {
    en: 'Type a name or tap Suggest, then choose carpentry type below. Photo required on save.',
    ar: 'اكتب اسمًا أو اقترح اسمًا، ثم اختر نوع الخشب أدناه. الصورة مطلوبة عند الحفظ.',
  },
  needProductName: { en: 'Enter or suggest a product name first.', ar: 'أدخل اسم المنتج أو اقترح اسمًا أولاً.' },`,
      );
    }
    if (!i18n.includes('quoteOrderEndSendPainting:')) {
      i18n = i18n.replace(
        "quoteOrderEndConfirmBody: { en: 'Complete this order?', ar: 'إكمال هذا الطلب؟' },",
        "quoteOrderEndConfirmBody: { en: 'Complete this order?', ar: 'إكمال هذا الطلب؟' },\n"
        + "  quoteOrderEndSendPainting: { en: 'End + send to painting', ar: 'إنهاء وإرسال للدهان' },\n"
        + "  carpentryQuoteSentToPainting: {\n"
        + "    en: 'Order completed and sent to the Painting app.',\n"
        + "    ar: 'اكتمل الطلب وأُرسل إلى تطبيق الدهان.',\n"
        + '  },',
      );
    }
    i18n = i18n.replace(
      "quoteOrderCompleteDone: { en: 'Production ended.', ar: 'انتهى الإنتاج.' },",
      "quoteOrderCompleteDone: { en: 'Production ended — Delivery app virtual hold.', ar: 'انتهى الإنتاج — حجز افتراضي في تطبيق التسليم.' },",
    );
    const carpentryManufactureIntro = {
      en: 'Carpentry catalog (same flow as Upholstery Manufacture). Pick qty to open a job — Floor 2 stock is not reduced here. On Jobs: add storeroom materials (wrench), then Finish to deduct BOM from storerooms and add WIP qty on Warehouse Floor 2.',
      ar: 'كتالوج النجارة (نفس تدفق التصنيع في التنجيد). اختر الكمية لبدء مهمة — لا يُخصم من Floor 2 هنا. في المهام: أضف مواد المستودع (مفتاح الربط)، ثم إنهاء لخصم BOM وإضافة WIP على Warehouse Floor 2.',
    };
    i18n = i18n.replace(
      /manufactureIntro: \{[\s\S]*?\n  \},/,
      `manufactureIntro: {\n    en: '${carpentryManufactureIntro.en.replace(/'/g, "\\'")}',\n    ar: '${carpentryManufactureIntro.ar.replace(/'/g, "\\'")}',\n  },`,
    );
  i18n = i18n.replace(
    /dashPaintingTitle: \{ en: 'Painting', ar: 'دهان' \},\s*dashPainting: \{ en: 'Painting', ar: 'دهان' \},\s*paintingTitle: \{ en: 'Painting', ar: 'دهان' \},/,
    `dashPaintingTitle: {
    en: 'Floor 2 to Painting',
    ar: 'الطابق الثاني إلى قسم الدهانات',
  },
  dashPainting: {
    en: 'Floor 2 to Painting',
    ar: 'الطابق الثاني إلى قسم الدهانات',
  },
  paintingTitle: {
    en: 'Floor 2 to Painting',
    ar: 'الطابق الثاني إلى قسم الدهانات',
  },`,
  );
  i18n = i18n.replace(
    "quoteLineHandoffPainting: { en: 'Send to painting', ar: 'إرسال للدهان' },",
    `quoteLineHandoffPainting: {
    en: 'Floor 2 to Painting',
    ar: 'الطابق الثاني إلى قسم الدهانات',
  },`,
  );
  if (!i18n.includes('quoteOrderCarpentryDispositionPrompt:')) {
    i18n = i18n.replace(
      `quoteOrderDispositionPrompt: {
    en: 'Store on Floor 1, or send to the Delivery app orders queue?',
    ar: 'تخزين في الطابق 1، أم إرسال إلى قائمة التسليم في تطبيق التوصيل؟',
  },`,
      `quoteOrderDispositionPrompt: {
    en: 'Store on Floor 1, or send to the Delivery app orders queue?',
    ar: 'تخزين في الطابق 1، أم إرسال إلى قائمة التسليم في تطبيق التوصيل؟',
  },
  quoteOrderCarpentryDispositionPrompt: {
    en: 'Credit Floor 1 stock, or send WIP from Floor 2 to the Painting department?',
    ar: 'إضافة مخزون الطابق 1، أم إرسال WIP من الطابق الثاني إلى قسم الدهانات؟',
  },`,
    );
  }
    safeWriteFileSync(i18nPath, i18n);
  }

  const prodApiPath = path.join(kioskPath, 'services', 'productionApi.js');
  if (fs.existsSync(prodApiPath)) {
    let apiText = fs.readFileSync(prodApiPath, 'utf8');
    apiText = apiText
      .replace("const CLIENT_SOURCE = 'warehouse_production_app';", "const CLIENT_SOURCE = 'carpentry_workshop_app';")
      .replace(/portal_catalog:\s*'upholstery'/g, "portal_catalog: 'carpentry'");
    safeWriteFileSync(prodApiPath, apiText);
  }

  const screensDest = path.join(kioskPath, 'screens');
  fs.mkdirSync(screensDest, { recursive: true });
  const carpentryManufactureSrc = path.join(appRoot, 'screens', 'ManufactureScreen.js');
  const carpentryManufactureDest = path.join(screensDest, 'ManufactureScreen.js');
  if (fs.existsSync(carpentryManufactureSrc)) {
    let manufactureSrc = fs.readFileSync(carpentryManufactureSrc, 'utf8');
    manufactureSrc = manufactureSrc
      .replaceAll('../productionKiosk/components/', '../components/')
      .replaceAll('../productionKiosk/lib/', '../lib/')
      .replaceAll('../productionKiosk/hooks/', '../hooks/')
      .replaceAll("../services/carpentryApi", "../services/carpentryApi");
    safeWriteFileSync(carpentryManufactureDest, manufactureSrc);
  }
  copyDir(path.join(upholsteryRoot, 'screens'), screensDest, {
    fileFilter: (name) => KIOSK_SCREENS.has(name) && name !== 'ManufactureScreen.js',
  });
  const createScreenDest = path.join(screensDest, 'CreateScreen.js');
  if (fs.existsSync(createScreenDest)) {
    let createSrc = fs.readFileSync(createScreenDest, 'utf8');
    createSrc = createSrc.replace(
      "from '../components/KioskStickyFooter'",
      "from '../../components/KioskStickyFooter'",
    );
    safeWriteFileSync(createScreenDest, createSrc);
  }
  const carpentryCreatePreserve = path.join(appRoot, 'kioskSources', 'CreateScreen.js');
  if (fs.existsSync(carpentryCreatePreserve)) {
    safeWriteFileSync(createScreenDest, fs.readFileSync(carpentryCreatePreserve, 'utf8'));
  }
  const carpentryApiSrc = path.join(appRoot, 'services', 'carpentryApi.js');
  const carpentryApiDest = path.join(kioskPath, 'services', 'carpentryApi.js');
  if (fs.existsSync(carpentryApiSrc)) {
    copyFile(carpentryApiSrc, carpentryApiDest);
  }

}

function materializeSharedAndVendor() {
  materializeSharedKioskHelpers();
  materializeShared();
  patchAppSharedNoRepoSrcImports();
  ensureAppProductionApiShim();
  const debugSrc = path.join(appRoot, 'kioskSources', 'carpentryScreenDebug.js');
  const debugDest = path.join(appRoot, 'shared', 'lib', 'carpentryScreenDebug.js');
  if (fs.existsSync(debugSrc)) {
    fs.mkdirSync(path.dirname(debugDest), { recursive: true });
    safeWriteFileSync(debugDest, fs.readFileSync(debugSrc, 'utf8'));
  }
  copyDir(path.join(appRoot, 'shared'), path.join(kioskPath, 'shared'));
  patchKioskSharedNoRepoSrcImports();
  const confirmModalKiosk = path.join(kioskPath, 'shared', 'components', 'ConfirmTypeOkModal.js');
  if (fs.existsSync(confirmModalKiosk)) {
    let confirmBody = fs.readFileSync(confirmModalKiosk, 'utf8');
    confirmBody = confirmBody.replace(
      "from '../../productionKiosk/components/kioskStyles'",
      "from '../../components/kioskStyles'",
    );
    safeWriteFileSync(confirmModalKiosk, confirmBody);
  }
  patchRepoImports(kioskPath);
  vendorRepoUtils(kioskPath);
}

function main() {
  if (!canCopyKioskFromUpholstery()) {
    if (!fs.existsSync(kioskAuthGatePath())) {
      console.error(
        '[materializeCarpentryStandalone] missing warehouse-upholstery AuthGate and no committed kiosk at',
        kioskAuthGatePath(),
      );
      process.exit(1);
    }
    console.log(
      '[materializeCarpentryStandalone] warehouse-upholstery not in archive — using committed productionKiosk',
    );
    materializeSharedAndVendor();
    finishMaterialize();
    return;
  }

  if (isPathLink(kioskPath)) {
    console.log('[materializeCarpentryStandalone] removing productionKiosk junction');
    rmDeep(kioskPath);
  }

  rmDeep(kioskPath);
  fs.mkdirSync(kioskPath, { recursive: true });

  for (const dir of COPY_DIRS) {
    copyDir(path.join(upholsteryRoot, dir), path.join(kioskPath, dir));
  }

  patchCopiedKioskSources();
  materializeSharedAndVendor();
  finishMaterialize();
}

/** Upholstery copy has no locale broadcast; AuthGate crashed on undefined subscribe/useCallback. */
function applyCarpentryLocaleRuntime() {
  const localeJs = `import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'warehouse-production-locale:v1';
const listeners = new Set();

function normalizeLocale(value) {
  return value === 'en' ? 'en' : 'ar';
}

export function subscribeProductionKioskLocale(handler) {
  if (typeof handler !== 'function') return () => {};
  listeners.add(handler);
  return () => listeners.delete(handler);
}

function emitLocale(locale) {
  listeners.forEach((fn) => {
    try {
      fn(locale);
    } catch {
      /* ignore subscriber errors */
    }
  });
}

export async function readProductionKioskLocale() {
  try {
    const v = await AsyncStorage.getItem(STORAGE_KEY);
    if (v === 'en' || v === 'ar') return v;
  } catch {
    /* ignore */
  }
  return 'ar';
}

export async function writeProductionKioskLocale(locale) {
  const v = normalizeLocale(locale);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, v);
  } catch {
    /* ignore */
  }
  emitLocale(v);
  return v;
}
`;

  const hookJs = `// @refresh reset
import { useEffect, useState } from 'react';
import * as AsyncStorageModule from '@react-native-async-storage/async-storage';
import { kioskTextAlign } from '../lib/kioskLayout';

const STORAGE_KEY = 'warehouse-production-locale:v1';

function localeStorage() {
  const mod = AsyncStorageModule;
  return mod?.default ?? mod?.AsyncStorage ?? mod;
}

export function useProductionKioskLocale(options = {}) {
  const forceArabic = options?.forceArabic === true;
  const [locale, setLocaleState] = useState('ar');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const store = localeStorage();
    const getItem = typeof store?.getItem === 'function' ? store.getItem.bind(store) : null;
    if (!getItem) {
      setReady(true);
      return undefined;
    }
    getItem(STORAGE_KEY)
      .then((v) => {
        if (v === 'en' || v === 'ar') setLocaleState(v);
      })
      .catch(() => {})
      .finally(() => setReady(true));
    return undefined;
  }, []);

  const setLocale = (next) => {
    const v = next === 'en' ? 'en' : 'ar';
    setLocaleState(v);
    const store = localeStorage();
    if (typeof store?.setItem === 'function') {
      store.setItem(STORAGE_KEY, v).catch(() => {});
    }
  };

  const toggleLocale = () => {
    setLocale(locale === 'ar' ? 'en' : 'ar');
  };

  useEffect(() => {
    if (forceArabic) setLocaleState('ar');
    return undefined;
  }, [forceArabic]);

  const effectiveLocale = forceArabic ? 'ar' : locale;
  const textAlign = typeof kioskTextAlign === 'function'
    ? kioskTextAlign(effectiveLocale)
    : (effectiveLocale === 'ar' ? 'right' : 'left');

  return {
    locale: effectiveLocale,
    setLocale,
    toggleLocale: forceArabic ? () => {} : toggleLocale,
    isArabic: effectiveLocale === 'ar',
    textAlign,
    ready,
    forceArabic,
  };
}
`;

  safeWriteFileSync(path.join(kioskPath, 'lib', 'productionKioskLocale.js'), localeJs);
  safeWriteFileSync(path.join(kioskPath, 'hooks', 'useProductionKioskLocale.js'), hookJs);
  safeWriteFileSync(path.join(appRoot, 'lib', 'productionKioskLocale.js'), localeJs);
  safeWriteFileSync(path.join(appRoot, 'hooks', 'useProductionKioskLocale.js'), hookJs);
}

const CARPENTRY_APP_HOOKS = new Set([
  'useCarpentryAccessGrant.js',
]);

const KIOSK_LIB_PREFIX = '../productionKiosk/lib';

/** App lib shims must not use ./_repoUtils (not vendored at app root) — use productionKiosk copy. */
function patchAppRootLibRepoShims() {
  const libDir = path.join(appRoot, 'lib');
  const kioskRepoUtils = path.join(kioskPath, 'lib', '_repoUtils', 'buildDeliveryNotePrintHtml.js');
  if (!fs.existsSync(kioskRepoUtils)) {
    console.error('[materializeCarpentryStandalone] missing productionKiosk/lib/_repoUtils — vendor step failed');
    process.exit(1);
  }
  const vendoredAtApp = path.join(libDir, '_repoUtils');
  if (fs.existsSync(vendoredAtApp)) rmDeep(vendoredAtApp);
  const vendoredConstsAtApp = path.join(libDir, '_repoConstants');
  if (fs.existsSync(vendoredConstsAtApp)) rmDeep(vendoredConstsAtApp);

  if (!fs.existsSync(libDir)) return;
  for (const name of fs.readdirSync(libDir)) {
    if (!name.endsWith('.js')) continue;
    const filePath = path.join(libDir, name);
    let text = fs.readFileSync(filePath, 'utf8');
    let next = text
      .replace(/from '\.\/_repoUtils\//g, `from '${KIOSK_LIB_PREFIX}/_repoUtils/`)
      .replace(/from "\.\/_repoUtils\//g, `from "${KIOSK_LIB_PREFIX}/_repoUtils/`);
    next = next
      .replace(/from '\.\/_repoConstants\//g, `from '${KIOSK_LIB_PREFIX}/_repoConstants/`)
      .replace(/from "\.\/_repoConstants\//g, `from "${KIOSK_LIB_PREFIX}/_repoConstants/`);
    if (next !== text) safeWriteFileSync(filePath, next);
  }
}

/** App-root components/hooks/lib for screens (Repairs) that match upholstery import paths. */
function materializeAppRootKioskUi() {
  const preservedHooks = new Map();
  const hooksDest = path.join(appRoot, 'hooks');
  if (fs.existsSync(hooksDest)) {
    for (const name of fs.readdirSync(hooksDest)) {
      if (!name.endsWith('.js')) continue;
      if (CARPENTRY_APP_HOOKS.has(name)) {
        preservedHooks.set(name, fs.readFileSync(path.join(hooksDest, name), 'utf8'));
      }
    }
  }

  for (const dirName of ['components', 'hooks']) {
    const src = path.join(kioskPath, dirName);
    const dest = path.join(appRoot, dirName);
    if (isPathLink(dest)) rmDeep(dest);
    rmDeep(dest);
    if (fs.existsSync(src)) copyDir(src, dest);
  }

  for (const [name, content] of preservedHooks) {
    safeWriteFileSync(path.join(hooksDest, name), content);
  }

  const srcLib = path.join(kioskPath, 'lib');
  const destLib = path.join(appRoot, 'lib');
  if (fs.existsSync(srcLib)) {
    if (isPathLink(destLib)) rmDeep(destLib);
    fs.mkdirSync(destLib, { recursive: true });
    for (const name of fs.readdirSync(srcLib)) {
      if (name === '_repoUtils' || name === '_repoConstants') continue;
      const src = path.join(srcLib, name);
      const dest = path.join(destLib, name);
      if (fs.statSync(src).isDirectory()) {
        copyDir(src, dest);
      } else if (name.endsWith('.js')) {
        copyFile(src, dest);
      }
    }
  }

  patchAppRootLibRepoShims();

  const topBar = path.join(appRoot, 'components', 'ProductionKioskTopBar.js');
  if (!fs.existsSync(topBar)) {
    console.error('[materializeCarpentryStandalone] failed — app-root ProductionKioskTopBar missing');
    process.exit(1);
  }
}

main();
