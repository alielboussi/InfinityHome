/** Resolve extensionless relative imports. Does not stub Firebase. */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      err?.code === 'ERR_MODULE_NOT_FOUND'
      && specifier.startsWith('.')
      && !specifier.endsWith('.js')
      && !specifier.endsWith('.json')
      && !specifier.endsWith('.mjs')
      && !specifier.endsWith('.cjs')
    ) {
      return nextResolve(`${specifier}.js`, context);
    }
    throw err;
  }
}
