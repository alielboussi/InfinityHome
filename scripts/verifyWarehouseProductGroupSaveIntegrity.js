import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

register(new URL('./esmResolveJsHook.mjs', import.meta.url).href, pathToFileURL('./'));

const { runWarehouseProductGroupSaveIntegrity } = await import('./verifyWarehouseProductGroupSaveIntegrity.impl.js');
export { runWarehouseProductGroupSaveIntegrity };

const thisFile = fileURLToPath(import.meta.url);
const invoked = process.argv[1] ? resolve(process.argv[1]) : '';
if (invoked && resolve(invoked) === resolve(thisFile)) {
  await runWarehouseProductGroupSaveIntegrity();
}
