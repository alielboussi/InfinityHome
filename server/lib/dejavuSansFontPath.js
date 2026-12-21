import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/** Bundled next to this module so Vercel traces the TTF into warehouse-mobile. */
const BUNDLED_FONT = fileURLToPath(new URL('./fonts/DejaVuSans.ttf', import.meta.url));

export function dejavuSansFontPath() {
  const candidates = [
    BUNDLED_FONT,
    path.join(process.cwd(), 'server', 'lib', 'fonts', 'DejaVuSans.ttf'),
    path.join(process.cwd(), 'node_modules', 'dejavu-fonts-ttf', 'ttf', 'DejaVuSans.ttf'),
  ];
  for (const file of candidates) {
    if (file && fs.existsSync(file)) return file;
  }
  return BUNDLED_FONT;
}
