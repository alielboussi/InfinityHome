import fs from 'fs';
import path from 'path';

// The photo handler loads this module through the CommonJS admin dispatcher.
export function dejavuSansFontPath() {
  const candidates = [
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
  return '';
}
