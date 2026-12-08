#!/usr/bin/env node
/**
 * Vercel loads api/*.js as CJS. The warehouse-mobile handler is ESM.
 * Bundle it to CJS so POST /api/warehouse-mobile does not throw
 * "Cannot use import statement outside a module".
 */
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const entry = path.join(root, 'server', 'handlers', 'warehouse-mobile.js');
const outfile = path.join(root, 'server', 'handlers', 'warehouse-mobile.vercel.cjs');

async function main() {
  let esbuild;
  try {
    esbuild = require('esbuild');
  } catch (err) {
    console.error('[bundle-warehouse-mobile] esbuild is required:', err?.message || err);
    process.exit(1);
  }

  await esbuild.build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    packages: 'external',
    logLevel: 'warning',
    legalComments: 'none',
  });

  const size = fs.statSync(outfile).size;
  console.log(`[bundle-warehouse-mobile] wrote ${path.relative(root, outfile)} (${size} bytes)`);
}

main().catch((err) => {
  console.error('[bundle-warehouse-mobile:fail]', err?.message || err);
  process.exit(1);
});
