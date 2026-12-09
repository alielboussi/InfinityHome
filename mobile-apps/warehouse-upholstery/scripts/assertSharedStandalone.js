const fs = require('fs');
const path = require('path');
const { assertCriticalSharedFiles } = require('../../shared/materializeCriticalShared');
const { assertEasignore } = require('../../shared/assertEasignore');

const appRoot = path.join(__dirname, '..');
const sharedPath = path.join(appRoot, 'shared');
const marker = path.join(sharedPath, '.standalone-shared');

if (!fs.existsSync(marker)) {
  console.error('FAIL: Run node scripts/materializeSharedStandalone.js');
  process.exit(1);
}
try {
  fs.readlinkSync(sharedPath);
  console.error('FAIL: shared/ must not be a junction');
  process.exit(1);
} catch {
  /* not a symlink — good */
}
function scanForbiddenSrc(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'scripts' || name === '.git') continue;
      const hit = scanForbiddenSrc(p);
      if (hit) return hit;
    } else if (name.endsWith('.js')) {
      const body = fs.readFileSync(p, 'utf8');
      if (/\.\.\/\.\.\/\.\.\/src\//.test(body) || /\.\.\/\.\.\/\.\.\/\.\.\/src\//.test(body)) {
        return p;
      }
    }
  }
  return null;
}

try {
  assertEasignore(appRoot, 'warehouse-upholstery');
  assertCriticalSharedFiles(sharedPath, 'warehouse-upholstery');
  const forbidden = scanForbiddenSrc(appRoot);
  if (forbidden) {
    throw new Error(`forbidden ../../../src import in ${forbidden} — run node scripts/vendorUpholsterySrcUtils.js`);
  }
  const mattress = path.join(appRoot, 'lib', '_repoUtils', 'isMattressCatalogProductName.js');
  if (!fs.existsSync(mattress)) {
    throw new Error('missing lib/_repoUtils/isMattressCatalogProductName.js — run vendorUpholsterySrcUtils.js');
  }
} catch (e) {
  console.error(e.message || e);
  process.exit(1);
}
console.log('[assertSharedStandalone] ok');
