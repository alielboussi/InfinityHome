#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const re = /from\s+['"]([^'"]+)['"]/g;
const seen = new Set();
const queue = ['server/handlers/warehouse-mobile.js'];
const extless = [];
const missing = [];

while (queue.length) {
  const rel = queue.pop();
  if (seen.has(rel)) continue;
  seen.add(rel);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    missing.push(rel);
    continue;
  }
  const text = fs.readFileSync(abs, 'utf8');
  let m;
  const local = new RegExp(re);
  while ((m = local.exec(text))) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const dir = path.dirname(abs);
    let resolved = path.normalize(path.join(dir, spec));
    if (!resolved.endsWith('.js') && !resolved.endsWith('.json') && !resolved.endsWith('.mjs')) {
      extless.push(`${rel} -> ${spec}`);
      if (fs.existsSync(`${resolved}.js`)) resolved = `${resolved}.js`;
    }
    const nextRel = path.relative(root, resolved).split(path.sep).join('/');
    if (nextRel.startsWith('server/') || nextRel.startsWith('src/')) queue.push(nextRel);
  }
}

console.log('files', seen.size);
console.log('extless', extless.length);
for (const line of extless) console.log(' ', line);
console.log('missing', missing.length);
for (const line of missing.slice(0, 30)) console.log(' ', line);
