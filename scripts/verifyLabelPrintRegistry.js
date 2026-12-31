#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { listLabelPrintJobs } from '../src/utils/labelPrintJobs.js';

const ROOT = path.resolve(process.cwd());
const jobs = listLabelPrintJobs({ includeDiscoveryMock: false });
const ids = new Set(jobs.map((j) => j.id));
if (ids.size !== jobs.length) {
  console.error('[label-print-registry:fail] duplicate job ids');
  process.exit(1);
}

const required = [
  'storeroom.material.print',
  'warehouse.catalog.print',
  'workshop.carpentry.catalog.print',
];
for (const id of required) {
  if (!ids.has(id)) {
    console.error(`[label-print-registry:fail] missing ${id}`);
    process.exit(1);
  }
}

const handlerSrc = fs.readFileSync(path.join(ROOT, 'server/handlers/warehouse-mobile.js'), 'utf8');
const vercelSrc = fs.readFileSync(path.join(ROOT, 'server/handlers/warehouse-mobile.vercel.cjs'), 'utf8');
for (const token of ['storeroom-label-print', 'production-label-print', 'label-settings-destinations', 'label-settings-test-print', 'price-label-print']) {
  if (!handlerSrc.includes(`case '${token}'`)) {
    console.error(`[label-print-registry:fail] handler missing ${token}`);
    process.exit(1);
  }
  if (!vercelSrc.includes(token)) {
    console.error(`[label-print-registry:fail] vercel bundle missing ${token} — run scripts/bundleWarehouseMobileApi.js`);
    process.exit(1);
  }
}

if (!fs.readFileSync(path.join(ROOT, 'server/lib/productionLabelPrint.js'), 'utf8').includes('resolveRouteLayout')) {
  console.error('[label-print-registry:fail] productionLabelPrint bypasses resolver');
  process.exit(1);
}

const manifest = {
  generatedAt: new Date().toISOString(),
  jobs: jobs.map((j) => ({ id: j.id, name: j.name, department: j.department, handler: j.handler })),
};
fs.mkdirSync(path.join(ROOT, 'src/generated'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/generated/labelPrintManifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`[label-print-registry:ok] ${jobs.length} destinations`);
