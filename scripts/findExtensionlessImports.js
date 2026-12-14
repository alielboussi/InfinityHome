#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

const roots = ['server/lib', 'server/handlers', 'src/utils', 'src/constants'];
const bad = [];
const re = /from\s+['"](\.\.?\/[^'"]+)['"]/g;

for (const root of roots) {
  for (const file of walk(root)) {
    const text = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(text))) {
      const spec = m[1];
      if (!spec.endsWith('.js') && !spec.endsWith('.json') && !spec.endsWith('.mjs')) {
        bad.push(`${file} -> ${spec}`);
      }
    }
  }
}

for (const line of bad) console.log(line);
console.log(`total extensionless: ${bad.length}`);
process.exit(bad.length ? 1 : 0);