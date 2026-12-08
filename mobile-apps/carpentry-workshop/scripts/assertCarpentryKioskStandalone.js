const fs = require('fs');
const path = require('path');

const kiosk = path.join(__dirname, '..', 'productionKiosk');
if (!fs.existsSync(path.join(kiosk, '.standalone-materialized'))) {
  console.error('FAIL: Run npm run materialize');
  process.exit(1);
}
try {
  fs.readlinkSync(kiosk);
  console.error('FAIL: productionKiosk must not be a junction');
  process.exit(1);
} catch {
  /* not a junction */
}

const clashShim = path.join(kiosk, 'lib', 'productionNameClashUi.js');
if (fs.existsSync(clashShim)) {
  const text = fs.readFileSync(clashShim, 'utf8');
  if (/\.\.\/\.\.\/\.\.\/\.\.\/src\//.test(text)) {
    console.error('FAIL: productionNameClashUi.js still imports ../../../../src — run npm run materialize');
    process.exit(1);
  }
  if (!text.includes('_repoUtils/productionNameClashUi')) {
    console.error('FAIL: productionNameClashUi.js must re-export from ./_repoUtils — run npm run materialize');
    process.exit(1);
  }
  const vendored = path.join(kiosk, 'lib', '_repoUtils', 'productionNameClashUi.js');
  if (!fs.existsSync(vendored)) {
    console.error('FAIL: missing lib/_repoUtils/productionNameClashUi.js — run npm run materialize');
    process.exit(1);
  }
}

function scanForForbiddenRepoImports(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (name === 'node_modules') continue;
      const hit = scanForForbiddenRepoImports(p);
      if (hit) return hit;
    } else if (name.endsWith('.js')) {
      const body = fs.readFileSync(p, 'utf8');
      if (/\.\.\/\.\.\/\.\.\/\.\.\/src\//.test(body) || /\.\.\/\.\.\/\.\.\/src\//.test(body)) {
        return p;
      }
    }
  }
  return null;
}

const badImport = scanForForbiddenRepoImports(kiosk);
if (badImport) {
  console.error('FAIL: forbidden ../../../../src import in', badImport);
  console.error('Run: npm run materialize');
  process.exit(1);
}

const appSharedDir = path.join(__dirname, '..', 'shared');
const kioskSharedDir = path.join(kiosk, 'shared');
for (const label of [['app', appSharedDir], ['kiosk', kioskSharedDir]]) {
  const badAppShared = scanForForbiddenRepoImports(label[1]);
  if (badAppShared) {
    console.error(`FAIL: ${label[0]} shared must not import repo src:`, badAppShared);
    console.error('Run: npm run materialize');
    process.exit(1);
  }
}
const servicesProductionApi = path.join(__dirname, '..', 'services', 'productionApi.js');
if (!fs.existsSync(servicesProductionApi)) {
  console.error('FAIL: services/productionApi.js shim missing');
  process.exit(1);
}

const topBarAppRoot = path.join(__dirname, '..', 'components', 'ProductionKioskTopBar.js');
if (!fs.existsSync(topBarAppRoot)) {
  console.error('FAIL: components/ProductionKioskTopBar.js missing — run npm run materialize');
  process.exit(1);
}

const localeHook = path.join(__dirname, '..', 'productionKiosk', 'hooks', 'useProductionKioskLocale.js');
if (!fs.existsSync(localeHook) || fs.readFileSync(localeHook, 'utf8').includes('subscribeProductionKioskLocale')) {
  console.error('FAIL: productionKiosk locale hook must not call subscribe — run npm run materialize');
  process.exit(1);
}

const carpentryAccessHook = path.join(__dirname, '..', 'hooks', 'useCarpentryAccessGrant.js');
if (!fs.existsSync(carpentryAccessHook)) {
  console.error('FAIL: hooks/useCarpentryAccessGrant.js missing — restore from git or run materialize');
  process.exit(1);
}

const appBuildNoteShim = path.join(__dirname, '..', 'lib', 'buildDeliveryNotePrintHtml.js');
if (fs.existsSync(appBuildNoteShim)) {
  const body = fs.readFileSync(appBuildNoteShim, 'utf8');
  if (/\.\/_repoUtils\//.test(body)) {
    console.error('FAIL: lib/buildDeliveryNotePrintHtml.js still imports ./_repoUtils — run npm run materialize');
    process.exit(1);
  }
}
const kioskRepoUtils = path.join(__dirname, '..', 'productionKiosk', 'lib', '_repoUtils', 'buildDeliveryNotePrintHtml.js');
if (!fs.existsSync(kioskRepoUtils)) {
  console.error('FAIL: productionKiosk/lib/_repoUtils missing — run npm run materialize');
  process.exit(1);
}

console.log('[assertCarpentryKioskStandalone] ok');
