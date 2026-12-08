#!/usr/bin/env node
/**
 * Every api/*.js serverless entry must load under Node ESM (same as Vercel).
 * Extensionless relative imports in the dependency tree crash the whole function.
 *
 * Mobile apps (all use the same production host):
 * - Warehouse Catalog, Delivery, Upholstery, Carpentry, Painting, Orders
 *   → sign-in: GET /api/auth-profile  → api/health.js (action auth-profile)
 *   → data ops: POST /api/warehouse-mobile → api/warehouse-mobile.js
 * - Photos: /api/warehouse-catalog-photo, /api/warehouse-production-photo → api/admin.js
 * - Orders Hassan: /api/quote-production → api/admin.js
 * - Lusaka stock overlays: /api/inventory-bulk → api/admin.js
 *
 * If api/stocktake.js fails to load, every workshop app loses login and warehouse-mobile.
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const root = process.cwd();
const apiDir = path.join(root, 'api');
const files = fs.readdirSync(apiDir).filter((name) => name.endsWith('.js')).sort();

const MOBILE_LOGIN_APPS = [
  'warehouse-catalog',
  'warehouse-delivery',
  'warehouse-upholstery',
  'carpentry-workshop',
  'painting-workshop',
  'orders',
];

for (const slug of MOBILE_LOGIN_APPS) {
  const candidates = [
    path.join(root, 'mobile-apps', slug, 'shared', 'loginAccess.js'),
    path.join(root, 'mobile-apps', slug, 'productionKiosk', 'shared', 'loginAccess.js'),
  ];
  const loginPath = candidates.find((p) => fs.existsSync(p));
  if (!loginPath) {
    console.error(`[fail] missing loginAccess.js for mobile app: ${slug}`);
    process.exit(1);
  }
  const src = fs.readFileSync(loginPath, 'utf8');
  if (!src.includes('/api/auth-profile')) {
    console.error(`[fail] ${path.relative(root, loginPath)} must call /api/auth-profile`);
    process.exit(1);
  }
}

const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const rewrites = vercel.rewrites || [];
const authDest = rewrites.find((r) => r.source === '/api/auth-profile')?.destination || '';
const whDest = rewrites.find((r) => r.source === '/api/warehouse-mobile')?.destination || '';
if (!authDest.includes('/api/health')) {
  console.error('[fail] vercel.json must route /api/auth-profile to api/health (lightweight handler)');
  process.exit(1);
}
if (whDest && !whDest.includes('/api/warehouse-mobile')) {
  console.error(
    '[fail] vercel.json must not rewrite /api/warehouse-mobile away from api/warehouse-mobile.js',
  );
  process.exit(1);
}
const whApi = path.join(apiDir, 'warehouse-mobile.js');
if (!fs.existsSync(whApi)) {
  console.error('[fail] missing api/warehouse-mobile.js');
  process.exit(1);
}
const whSrc = fs.readFileSync(whApi, 'utf8');
if (!whSrc.includes('module.exports')) {
  console.error('[fail] api/warehouse-mobile.js must be a CJS wrapper (like api/health.js)');
  process.exit(1);
}
if (!whSrc.includes("import('../server/handlers/warehouse-mobile.js')")) {
  console.error('[fail] api/warehouse-mobile.js must dynamically import the ESM handler');
  process.exit(1);
}

let failed = false;
for (const name of files) {
  const filePath = path.join(apiDir, name);
  const url = pathToFileURL(filePath).href;
  try {
    await import(url);
    console.log(`[ok] api/${name}`);
  } catch (err) {
    failed = true;
    console.error(`[fail] api/${name} — ${err?.message || err}`);
  }
}

const manufactureOps = [
  'server/handlers/warehouse-mobile.js',
  'server/lib/carpentryProductionJobs.js',
  'server/lib/carpentryManufacture.js',
  'src/utils/warehouseAssemblyDelete.js',
];
for (const rel of manufactureOps) {
  const filePath = path.join(root, rel);
  const url = pathToFileURL(filePath).href;
  try {
    await import(url);
    console.log(`[ok] ${rel}`);
  } catch (err) {
    failed = true;
    console.error(`[fail] ${rel} — ${err?.message || err}`);
  }
}

if (failed) {
  process.exit(1);
}
console.log(
  `verifyVercelApiModules: ok (${files.length} handlers; ${MOBILE_LOGIN_APPS.length} mobile apps on health auth-profile)`,
);