/**
 * Raw tUi keys on device (farm/sent-delivery i18n). Every workshop + delivery
 * tUi('key') call must exist in that app's UI_STRINGS.
 * Usage: node scripts/verifyWorkshopTuiKeys.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function walkJs(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory() && ent.name !== 'node_modules' && ent.name !== '.git') walkJs(p, acc);
    else if (/\.js$/.test(ent.name)) acc.push(p);
  }
  return acc;
}

function definedKeys(i18nPath) {
  const hubI18n = fs.readFileSync(i18nPath, 'utf8');
  const uiClose = hubI18n.indexOf('\nconst PRESET_I18N');
  const uiBlock = uiClose === -1 ? hubI18n : hubI18n.slice(0, uiClose);
  const defined = new Set();
  for (const m of uiBlock.matchAll(/\n  ([A-Za-z0-9_]+):\s*\{/g)) defined.add(m[1]);
  return defined;
}

function usedKeys(roots) {
  const used = new Set();
  for (const rel of roots) {
    for (const file of walkJs(path.join(root, rel))) {
      const body = fs.readFileSync(file, 'utf8');
      for (const m of body.matchAll(/tUi\(\s*['"]([^'"]+)['"]/g)) used.add(m[1]);
    }
  }
  return used;
}

const apps = [
  {
    name: 'delivery',
    i18n: 'mobile-apps/warehouse-delivery/deliveryKit/lib/productionKioskI18n.js',
    roots: ['mobile-apps/warehouse-delivery/deliveryKit', 'mobile-apps/warehouse-delivery/screens'],
  },
  {
    name: 'carpentry',
    i18n: 'mobile-apps/carpentry-workshop/lib/productionKioskI18n.js',
    roots: ['mobile-apps/carpentry-workshop'],
  },
  {
    name: 'carpentry-kiosk',
    i18n: 'mobile-apps/carpentry-workshop/productionKiosk/lib/productionKioskI18n.js',
    roots: ['mobile-apps/carpentry-workshop'],
  },
  {
    name: 'upholstery',
    i18n: 'mobile-apps/warehouse-upholstery/lib/productionKioskI18n.js',
    roots: ['mobile-apps/warehouse-upholstery'],
  },
  {
    name: 'painting',
    i18n: 'mobile-apps/painting-workshop/lib/productionKioskI18n.js',
    roots: ['mobile-apps/painting-workshop'],
  },
];

let failed = 0;
for (const app of apps) {
  const defined = definedKeys(path.join(root, app.i18n));
  const used = usedKeys(app.roots);
  const missing = [...used].filter((k) => !defined.has(k)).sort();
  if (missing.length) {
    failed += 1;
    console.error(`[verifyWorkshopTuiKeys] ${app.name} raw keys: ${missing.join(', ')}`);
  }
  for (const key of ['sentDeliveryKindFarm', 'sentDeliveryKindFarmReturn', 'sentDeliveryKindShowroom']) {
    if (!defined.has(key)) {
      failed += 1;
      console.error(`[verifyWorkshopTuiKeys] ${app.name} missing ${key}`);
    }
  }
}

const sentList = fs.readFileSync(
  path.join(root, 'mobile-apps/warehouse-delivery/deliveryKit/screens/KitweSentDeliveriesScreen.js'),
  'utf8',
);
if (!sentList.includes("dk === 'farm_delivery'")) {
  failed += 1;
  console.error('[verifyWorkshopTuiKeys] sent deliveries must label farm_delivery');
}

if (failed) process.exit(1);
console.log('verifyWorkshopTuiKeys: ok');
