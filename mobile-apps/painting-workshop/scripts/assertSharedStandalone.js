const fs = require('fs');
const path = require('path');
const { assertCriticalSharedFiles } = require('../../shared/materializeCriticalShared');
const { assertEasignore } = require('../../shared/assertEasignore');

const appRoot = path.join(__dirname, '..');
const appShared = path.join(appRoot, 'shared');
const marker = path.join(appShared, '.standalone-shared');
if (!fs.existsSync(marker)) {
  console.error('FAIL: Run npm run materialize');
  process.exit(1);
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
  assertEasignore(appRoot, 'painting-workshop');
  assertCriticalSharedFiles(appShared, 'painting-workshop');
  const forbidden = scanForbiddenSrc(appRoot);
  if (forbidden) {
    throw new Error(`forbidden ../../../src import in ${forbidden} — run node scripts/vendorPaintingSrcUtils.js`);
  }
  const mattress = path.join(appRoot, 'lib', '_repoUtils', 'isMattressCatalogProductName.js');
  if (!fs.existsSync(mattress)) {
    throw new Error('missing lib/_repoUtils/isMattressCatalogProductName.js — run vendorPaintingSrcUtils.js');
  }
} catch (e) {
  console.error(e.message || e);
  process.exit(1);
}
console.log('[assertSharedStandalone] ok');