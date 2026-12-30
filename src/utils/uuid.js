/** Generate a UUID in the browser or Node with a safe fallback. */
export function newUuid() {
  try {
    const root = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});
    const cryptoRef = root.crypto;
    if (cryptoRef && typeof cryptoRef.randomUUID === 'function') {
      return cryptoRef.randomUUID();
    }
  } catch {}
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
