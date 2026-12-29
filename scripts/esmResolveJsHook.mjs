const stubFirebase = new URL('./firebaseTestStub.mjs', import.meta.url).href;
const stubData = new URL('./dataClientTestStub.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  const parent = String(context.parentURL || '');
  if (
    specifier === '../firebase'
    || specifier === '../firebase.js'
    || specifier.endsWith('/src/firebase')
    || specifier.endsWith('/src/firebase.js')
  ) {
    return { url: stubFirebase, shortCircuit: true };
  }
  if (
    specifier === '../dataClient'
    || specifier === '../dataClient.js'
    || specifier.endsWith('/src/dataClient')
    || specifier.endsWith('/src/dataClient.js')
  ) {
    return { url: stubData, shortCircuit: true };
  }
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
