import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register(new URL('./esmResolveJsOnly.mjs', import.meta.url).href, pathToFileURL('./'));
