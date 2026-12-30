import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register(new URL('./esmResolveJsHook.mjs', import.meta.url).href, pathToFileURL('./'));
