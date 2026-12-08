#!/usr/bin/env node
/**
 * Carpentry manufacture + orders list ops depend on server ESM imports
 * (carpentryProductionJobs, quoteProductionRouting, warehouseAssemblyDelete purge path).
 */
import path from 'path';
import { pathToFileURL } from 'url';

const root = process.cwd();
const modules = [
  'server/lib/carpentryProductionJobs.js',
  'server/lib/quoteProductionRouting.js',
  'server/handlers/warehouse-mobile.js',
  'src/utils/warehouseAssemblyDelete.js',
];

let failed = false;
for (const rel of modules) {
  const url = pathToFileURL(path.join(root, rel)).href;
  try {
    await import(url);
    console.log(`[ok] ${rel}`);
  } catch (err) {
    failed = true;
    console.error(`[fail] ${rel} — ${err?.message || err}`);
  }
}

if (failed) process.exit(1);
console.log('verifyCarpentryWarehouseMobileImport: ok');