/**
 * EAS CLI on Windows cannot pack directory junctions. Replace shared/ with a real copy before upload.
 * Local npm install can recreate the junction via ensureSharedLink.js.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const catalogRoot = path.resolve(__dirname, '..');
const sharedPath = path.join(catalogRoot, 'shared');
const sharedSource = path.resolve(catalogRoot, '..', 'shared');
const repoRoot = path.resolve(catalogRoot, '../..');
const portalSrcRoot = path.join(repoRoot, 'src');
const repoSrcVendorRoot = path.join(sharedPath, 'repoSrc');

/**
 * EAS workers already have git-uploaded warehouse-catalog/shared/repoSrc.
 * Copying mobile-apps/shared over that folder deletes isMattressCatalogProductName
 * and Metro then fails. Never rewrite shared/ on the worker.
 */
if (
  String(process.env.EAS_BUILD || '').toLowerCase() === 'true'
  || String(process.env.EAS_BUILD_ID || '').trim()
) {
  const mattress = path.join(repoSrcVendorRoot, 'utils', 'isMattressCatalogProductName.js');
  if (!fs.existsSync(mattress)) {
    console.error('[materializeSharedForEas] EAS_BUILD but missing', mattress);
    process.exit(1);
  }
  console.log('[materializeSharedForEas] skip on EAS_BUILD; keep uploaded shared/repoSrc');
  process.exit(0);
}
/** Tarball shared/ snapshot — EAS preview sets EAS_NO_VCS so git merge cannot run. */
const catalogSharedUploadSnapshot = path.join(catalogRoot, '.catalog-shared-upload-snapshot');

function repoSrcLooksVendored() {
  return (
    fs.existsSync(path.join(repoSrcVendorRoot, 'utils', 'warehouseSetMath.js'))
    && fs.existsSync(path.join(repoSrcVendorRoot, 'utils', 'isMattressCatalogProductName.js'))
  );
}

function filesAreIdentical(src, dest) {
  try {
    const a = fs.statSync(src);
    const b = fs.statSync(dest);
    if (a.size !== b.size) return false;
    return fs.readFileSync(src).equals(fs.readFileSync(dest));
  } catch {
    return false;
  }
}

const RETRYABLE_COPY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN', 'EEXIST']);

function sleep(ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { /* sync wait — postinstall only */ }
}

function isRetryableCopyError(err) {
  const code = String(err?.code || '').toUpperCase();
  if (RETRYABLE_COPY_CODES.has(code)) return true;
  if (Number(err?.errno) === 1224) return true;
  return /user-mapped section/i.test(String(err?.message || ''));
}

function sameRealPath(a, b) {
  try {
    return fs.existsSync(a) && fs.existsSync(b) && fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

/** Overlay a tree without Node cpSync (Windows ERROR_USER_MAPPED_FILE / 1224). */
function copyDirMerge(src, dest) {
  if (!fs.existsSync(src) || sameRealPath(src, dest)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (name === '.' || name === '..' || name === 'node_modules') continue;
    const from = path.join(src, name);
    const to = path.join(dest, name);
    let st;
    try {
      st = fs.lstatSync(from);
    } catch {
      continue;
    }
    if (st.isDirectory()) copyDirMerge(from, to);
    else if (st.isFile()) copyFileOverwrite(from, to);
  }
}

/** Windows-safe overwrite (AV/indexer/junctions break copyFileSync). */
function copyFileOverwrite(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    if (fs.realpathSync(src) === fs.realpathSync(dest)) return;
  } catch {
    /* dest may not exist */
  }
  if (fs.existsSync(dest) && filesAreIdentical(src, dest)) return;

  const body = fs.readFileSync(src);
  const tmp = `${dest}.materialize-${process.pid}-${Date.now()}.tmp`;
  const attempt = () => {
    fs.writeFileSync(tmp, body);
    if (fs.existsSync(dest)) {
      try {
        fs.chmodSync(dest, 0o666);
      } catch { /* ignore */ }
      try {
        fs.unlinkSync(dest);
      } catch {
        fs.rmSync(dest, { force: true });
      }
    }
    fs.renameSync(tmp, dest);
  };

  let lastErr;
  for (let i = 0; i < 6; i += 1) {
    try {
      attempt();
      return;
    } catch (err) {
      lastErr = err;
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch { /* ignore */ }
      if (!isRetryableCopyError(err) || i >= 5) break;
      sleep(80 * (i + 1));
    }
  }
  throw lastErr;
}

function rmDeep(targetPath) {
  if (!fs.existsSync(targetPath)) return;
  try {
    fs.rmSync(targetPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch (err) {
  console.warn('[materializeSharedForEas] rm retry', targetPath, err?.message || err);
    fs.rmSync(targetPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

function keepUploadedMaterializedShared() {
  if (!fs.existsSync(sharedPath) || !repoSrcLooksVendored()) return false;
  const catalogFiles = listCatalogJsFiles();
  assertNoExternalSrcImports(catalogFiles);
  console.log('[materializeSharedForEas] keep uploaded shared/ (template shared unavailable on worker)');
  mergeCatalogSharedFromGit();
  vendorCatalogRepoSrc();
  return true;
}

/** Catalog-only / catalog-pinned modules live in git under warehouse-catalog/shared (not in mobile-apps/shared). */
function mergeCatalogSharedFromGit() {
  let tracked = [];
  try {
    tracked = execSync('git ls-files mobile-apps/warehouse-catalog/shared/', {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (err) {
    console.warn('[materializeSharedForEas] git ls-files skipped:', err?.message || err);
    return;
  }
  let copied = 0;
  for (const rel of tracked) {
    const suffix = rel.replace(/^mobile-apps\/warehouse-catalog\/shared\/?/, '');
    if (!suffix) continue;
    const src = path.join(repoRoot, rel);
    const dest = path.join(sharedPath, suffix);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(src)) {
      copyFileOverwrite(src, dest);
      copied += 1;
      continue;
    }
    try {
      const gitRel = rel.replace(/\\/g, '/');
      const data = execSync(`git show HEAD:${gitRel}`, {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      });
      fs.writeFileSync(dest, data, 'utf8');
      copied += 1;
    } catch {
      /* skip missing blob */
    }
  }
  if (copied) {
    console.log('[materializeSharedForEas] merged', copied, 'catalog shared file(s) from git');
  }
}

function snapshotCatalogSharedFromUpload() {
  if (!fs.existsSync(sharedPath)) return;
  rmDeep(catalogSharedUploadSnapshot);
  copyDirMerge(sharedPath, catalogSharedUploadSnapshot);
}

/** When git is unavailable on EAS (EAS_NO_VCS), overlay catalog-only modules from the uploaded tarball. */
function mergeCatalogSharedFromUploadSnapshot() {
  if (!fs.existsSync(catalogSharedUploadSnapshot)) return;
  let merged = 0;
  const stack = [catalogSharedUploadSnapshot];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const src = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue;
        stack.push(src);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = path.relative(catalogSharedUploadSnapshot, src);
      const dest = path.join(sharedPath, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (!fs.existsSync(dest) || fs.readFileSync(dest).compare(fs.readFileSync(src)) !== 0) {
        copyFileOverwrite(src, dest);
        merged += 1;
      }
    }
  }
  if (merged) {
    console.log('[materializeSharedForEas] merged', merged, 'catalog shared file(s) from upload snapshot');
  }
}

const REPO_IMPORT_RE = /from\s+['"](?:\.\.\/)+src\/(utils|constants)\/([^'"]+)['"]/g;
const REPO_VENDORED_IMPORT_RE =
  /from\s+['"](?:\.\.\/|\.\/)?(?:shared\/)?repoSrc\/(utils|constants)\/([^'"]+)['"]/g;
const LEGACY_REPO_VENDOR_RE = /from\s+['"]\.\.\/_repoSrc\/(utils|constants)\/([^'"]+)['"]/g;
const RELATIVE_SRC_IMPORT_RE = /from\s+['"](\.\.?\/[^'"]+)['"]/g;

function resolveRepoSrcModule(baseFile, spec) {
  if (!spec.startsWith('.')) return null;
  let target = path.normalize(path.join(path.dirname(baseFile), spec));
  if (!target.endsWith('.js') && fs.existsSync(`${target}.js`)) target = `${target}.js`;
  const utilsRoot = path.join(repoRoot, 'src', 'utils');
  const constantsRoot = path.join(repoRoot, 'src', 'constants');
  if (
    (target.startsWith(utilsRoot) || target.startsWith(constantsRoot))
    && fs.existsSync(target)
  ) {
    return target;
  }
  return null;
}

function listCatalogJsFiles() {
  const out = [];
  const appJs = path.join(catalogRoot, 'App.js');
  if (fs.existsSync(appJs)) out.push(appJs);
  for (const sub of ['screens', 'shared']) {
    const dir = path.join(catalogRoot, sub);
    if (!fs.existsSync(dir)) continue;
    const stack = [dir];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '_repoSrc' || entry.name === 'repoSrc' || entry.name === 'node_modules') continue;
          stack.push(full);
        } else if (entry.isFile() && /\.(js|jsx)$/.test(entry.name)) {
          out.push(full);
        }
      }
    }
  }
  return out;
}

function rewritePortalSrcImports(filePath, text) {
  const norm = filePath.replace(/\\/g, '/');
  const inShared =
    norm.includes('/warehouse-catalog/shared/')
    && !norm.includes('/warehouse-catalog/shared/repoSrc/');
  const repl = inShared
    ? "from './repoSrc/$1/$2'"
    : "from '../shared/repoSrc/$1/$2'";
  let next = text.replace(REPO_IMPORT_RE, repl);
  next = next.replace(LEGACY_REPO_VENDOR_RE, repl);
  next = next.replace(REPO_VENDORED_IMPORT_RE, repl);
  return next;
}

/** EAS tarball is app-only — vendor ../../../src/* into shared/repoSrc (inside materialized shared/). */
function vendorCatalogRepoSrc() {
  if (!fs.existsSync(portalSrcRoot)) {
    if (repoSrcLooksVendored()) {
      console.log('[materializeSharedForEas] keep shared/repoSrc (portal src not in archive)');
      assertNoExternalSrcImports(listCatalogJsFiles());
      return;
    }
    console.error('[materializeSharedForEas] missing portal src and vendored shared/repoSrc');
    process.exit(1);
  }
  const repoSrc = portalSrcRoot;
  const vendorRoot = repoSrcVendorRoot;
  rmDeep(path.join(catalogRoot, '_repoSrc'));
  fs.mkdirSync(vendorRoot, { recursive: true });

  const catalogFiles = listCatalogJsFiles().filter((p) => fs.existsSync(p));
  const queue = [];
  const copied = new Set();

  function enqueueRepoImport(subdir, rel) {
    let srcFile = path.join(repoSrc, subdir, rel);
    if (!srcFile.endsWith('.js')) srcFile = `${srcFile}.js`;
    if (fs.existsSync(srcFile)) queue.push(srcFile);
  }

  for (const filePath of catalogFiles) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    for (const re of [REPO_IMPORT_RE, REPO_VENDORED_IMPORT_RE, LEGACY_REPO_VENDOR_RE]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text))) {
        enqueueRepoImport(match[1], match[2]);
      }
    }
  }

  while (queue.length) {
    const srcFile = queue.shift();
    if (!fs.existsSync(srcFile) || copied.has(srcFile)) continue;
    copied.add(srcFile);
    const rel = path.relative(repoSrc, srcFile);
    const dest = path.join(vendorRoot, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    copyFileOverwrite(srcFile, dest);

    const text = fs.readFileSync(srcFile, 'utf8');
    RELATIVE_SRC_IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = RELATIVE_SRC_IMPORT_RE.exec(text))) {
      const resolved = resolveRepoSrcModule(srcFile, match[1]);
      if (resolved) queue.push(resolved);
    }
  }

  const constantsSrc = path.join(repoSrc, 'constants');
  const constantsDest = path.join(vendorRoot, 'constants');
  if (fs.existsSync(constantsSrc)) {
    copyDirMerge(constantsSrc, constantsDest);
    for (const name of fs.readdirSync(constantsSrc)) {
      if (name.endsWith('.js')) copied.add(path.join(constantsSrc, name));
    }
  }

  for (const filePath of catalogFiles) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    const next = rewritePortalSrcImports(filePath, text);
    if (next !== text) fs.writeFileSync(filePath, next, 'utf8');
  }

  fixVendoredRelativeImports(vendorRoot);

  assertNoExternalSrcImports(catalogFiles);

  if (copied.size) {
    console.log('[materializeSharedForEas] vendored', copied.size, 'repo src file(s) -> shared/repoSrc/');
  }
  copyPinnedVendorRepoSrc();
  fixVendoredRelativeImports(vendorRoot);
}

function copyPinnedVendorRepoSrc() {
  const pinned = path.join(catalogRoot, 'vendor', 'repoSrc');
  if (!fs.existsSync(pinned)) return;
  fs.mkdirSync(repoSrcVendorRoot, { recursive: true });
  copyDirMerge(pinned, repoSrcVendorRoot);
  console.log('[materializeSharedForEas] merged vendor/repoSrc -> shared/repoSrc');
}

function assertNoExternalSrcImports(catalogFiles) {
  const stray = /from\s+['"](?:\.\.\/)+src\//;
  for (const filePath of catalogFiles) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    if (stray.test(text)) {
      console.error('[materializeSharedForEas] unresolved portal src import in', path.relative(catalogRoot, filePath));
      process.exit(1);
    }
  }
}

/** Metro on EAS (Linux) needs explicit .js on relative imports in vendored repo src. */
function fixVendoredRelativeImports(vendorRoot) {
  if (!fs.existsSync(vendorRoot)) return;
  const stack = [vendorRoot];
  const REL_IMPORT = /from\s+['"](\.\.?\/[^'"]+)['"]/g;
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
      let text = fs.readFileSync(full, 'utf8');
      const next = text.replace(REL_IMPORT, (fullMatch, spec) => {
        if (spec.endsWith('.js') || spec.endsWith('.json')) return fullMatch;
        const resolved = path.normalize(path.join(path.dirname(full), spec));
        if (fs.existsSync(resolved) || fs.existsSync(`${resolved}.js`)) {
          return `from '${spec}.js'`;
        }
        return fullMatch;
      });
      if (next !== text) fs.writeFileSync(full, next, 'utf8');
    }
  }
}

const onEasWorker = !fs.existsSync(portalSrcRoot);
if (onEasWorker) {
  mergeCatalogSharedFromUploadSnapshot();
  if (repoSrcLooksVendored()) {
    assertNoExternalSrcImports(listCatalogJsFiles());
    console.log('[materializeSharedForEas] EAS worker: keep uploaded shared/repoSrc');
    process.exit(0);
  }
  console.error('[materializeSharedForEas] EAS archive missing shared/repoSrc/utils/isMattressCatalogProductName.js');
  process.exit(1);
}

if (!fs.existsSync(sharedSource)) {
  if (keepUploadedMaterializedShared()) {
    process.exit(0);
  }
  console.error('[materializeSharedForEas] missing', sharedSource);
  process.exit(1);
}

snapshotCatalogSharedFromUpload();

// Overlay copy — never wipe shared/ while Metro is watching (rmDeep causes SHA-1 / ENOENT).
fs.mkdirSync(sharedPath, { recursive: true });
copyDirMerge(sharedSource, sharedPath);
const overlayPath = path.join(catalogRoot, 'catalog-shared-overlay');
if (fs.existsSync(overlayPath)) {
  copyDirMerge(overlayPath, sharedPath);
}
mergeCatalogSharedFromGit();
mergeCatalogSharedFromUploadSnapshot();
vendorCatalogRepoSrc();
copyPinnedVendorRepoSrc();
fixVendoredRelativeImports(repoSrcVendorRoot);
console.log('[materializeSharedForEas] copied', sharedSource, '->', sharedPath);
