import fs from 'node:fs';
import path from 'node:path';
import { classicStoreroomTemplate, exportTemplateJson, testOffsetTemplate } from '../src/utils/labelTemplateContract.js';

const dir = path.join(process.cwd(), 'docs', 'labels');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'Storeroom-Classic-80x68.json'), exportTemplateJson(classicStoreroomTemplate()));
fs.writeFileSync(path.join(dir, 'TEST-ONLY-Offset-80x68.json'), exportTemplateJson(testOffsetTemplate()));
console.log('wrote Classic and TEST-ONLY templates');
