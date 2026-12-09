/**
 * Copy src/utils (+ constants) Metro needs into lib/_repoUtils, then rewrite
 * ../../../src/... imports. EAS archives omit /src/.
 */
const fs = require('fs');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(appRoot, '..', '..');
const destDir = path.join(appRoot, 'lib', '_repoUtils');
const srcUtils = path.join(repoRoot, 'src', 'utils');

const ENTRY_FILES = [
  'isMattressCatalogProductName.js',
  'warehouseSetMath.js',
  'warehouseSetDeliveryRecipe.js',
  'warehouseDeliverySetPrint.js',
  'warehouseDeliveryPrintGroups.js',
  'buildDeliveryNotePrintHtml.js',
  'warehouseDeliveryNotePrint.js',
  'zambiaDateTime.js',
];

const RELATIVE_FROM = /(?:from|import)\s+['"](\.[^'"]+)['"]/g;

function writeUtf8(dest, body) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, body, 'utf8');
}

function resolveJs(fromFile, spec) {
  if (!spec || spec.startsWith('@') || !spec.startsWith('.')) return null;
  const raw = path.normalize(path.join(path.dirname(fromFile), spec));
  const candidates = [raw, `${raw}.js`, path.join(raw, 'index.js')];
  return candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}

function collectGraph(entryAbs) {
  const seen = new Set();
  const queue = [entryAbs];
  while (queue.length) {
    const file = queue.shift();
    const key = path.normalize(file);
    if (seen.has(key) || !fs.existsSync(file)) continue;
    seen.add(key);
    const text = fs.readFileSync(file, 'utf8');
    const re = new RegExp(RELATIVE_FROM.source, 'g');
    let m;
    while ((m = re.exec(text))) {
      const resolved = resolveJs(file, m[1]);
      if (resolved) queue.push(resolved);
    }
  }
  return [...seen];
}

function rewriteInternalImports(text, fromAbs, destBySrc) {
  return text.replace(RELATIVE_FROM, (full, spec) => {
    const resolved = resolveJs(fromAbs, spec);
    if (!resolved) return full;
    const destFile = destBySrc.get(path.normalize(resolved));
    if (!destFile) return full;
    return full.replace(spec, `./${path.basename(destFile)}`);
  });
}

function vendorFromRepo() {
  if (!fs.existsSync(srcUtils)) return false;
  const destBySrc = new Map();
  const files = [];
  for (const name of ENTRY_FILES) {
    const abs = path.join(srcUtils, name);
    if (!fs.existsSync(abs)) {
      console.warn('[vendorUpholsterySrcUtils] missing entry', name);
      continue;
    }
    files.push(...collectGraph(abs));
  }
  fs.mkdirSync(destDir, { recursive: true });
  for (const abs of new Set(files)) {
    destBySrc.set(path.normalize(abs), path.join(destDir, path.basename(abs)));
  }
  for (const [src, dest] of destBySrc) {
    const body = rewriteInternalImports(fs.readFileSync(src, 'utf8'), src, destBySrc);
    writeUtf8(dest, body);
  }
  console.log(`[vendorUpholsterySrcUtils] wrote ${destBySrc.size} files to lib/_repoUtils`);
  return destBySrc.size > 0;
}

function rewriteAppImports() {
  const roots = [path.join(appRoot, 'lib'), path.join(appRoot, 'shared'), path.join(appRoot, 'screens')];
  const importRe = /(['"])((?:\.\.\/)+src\/(?:utils|constants)\/)([^'"]+)\1/g;
  let changed = 0;
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        if (name === 'node_modules' || name === '_repoUtils') continue;
        walk(full);
        continue;
      }
      if (!name.endsWith('.js')) continue;
      const text = fs.readFileSync(full, 'utf8');
      const next = text.replace(importRe, (all, q, _prefix, rest) => {
        const base = String(rest).replace(/\\/g, '/').split('/').pop();
        const withJs = base.endsWith('.js') ? base : `${base}.js`;
        let rel = path.relative(path.dirname(full), path.join(destDir, withJs)).replace(/\\/g, '/');
        if (!rel.startsWith('.')) rel = `./${rel}`;
        if (!String(rest).endsWith('.js') && rel.endsWith('.js')) rel = rel.slice(0, -3);
        return `${q}${rel}${q}`;
      });
      if (next !== text) {
        writeUtf8(full, next);
        changed += 1;
      }
    }
  }
  roots.forEach(walk);
  if (changed) console.log(`[vendorUpholsterySrcUtils] rewrote src imports in ${changed} files`);
}

function main() {
  vendorFromRepo();
  const mattress = path.join(destDir, 'isMattressCatalogProductName.js');
  if (!fs.existsSync(mattress)) {
    console.error('[vendorUpholsterySrcUtils] missing lib/_repoUtils/isMattressCatalogProductName.js');
    process.exit(1);
  }
  rewriteAppImports();
}

if (require.main === module) {
  main();
}

module.exports = { main, destDir };
