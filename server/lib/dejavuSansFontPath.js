import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function bundledFontFromImportMeta() {
  try {
    const meta = typeof import.meta?.url === 'string' ? import.meta.url.trim() : '';
    if (!meta) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(meta)) {
      return fileURLToPath(new URL('./fonts/DejaVuSans.ttf', meta));
    }
    return path.join(path.dirname(meta), 'fonts', 'DejaVuSans.ttf');
  } catch {
    return '';
  }
}

/** DejaVu Sans for label PNG previews. Never throws — Vercel import.meta.url is often not a file URL. */
export function dejavuSansFontPath() {
  const candidates = [
    bundledFontFromImportMeta(),
    typeof __dirname === 'string' ? path.join(__dirname, 'fonts', 'DejaVuSans.ttf') : '',
    path.join(process.cwd(), 'server', 'lib', 'fonts', 'DejaVuSans.ttf'),
    path.join(process.cwd(), 'node_modules', 'dejavu-fonts-ttf', 'ttf', 'DejaVuSans.ttf'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return file;
    } catch {
      /* skip */
    }
  }
  return candidates[0] || '';
}
