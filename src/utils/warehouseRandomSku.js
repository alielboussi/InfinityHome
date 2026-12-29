/** Random warehouse SKU helpers (web + server). */

export const WAREHOUSE_RANDOM_SKU_LENGTH = 16;

export const VARIANT_NUMERIC_SKU_PATTERN = /^[0-9]{16}$/;

const RANDOM_SKU_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomBytes(length) {
  const cryptoObj = (typeof window !== 'undefined' && window.crypto)
    || (typeof global !== 'undefined' && global.crypto)
    || null;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(length);
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

/** 16-digit numeric SKU for new product variants only. Stored as a string (leading zeros kept). */
export function generateNumericWarehouseSku16() {
  const bytes = randomBytes(WAREHOUSE_RANDOM_SKU_LENGTH);
  let out = '';
  for (let i = 0; i < WAREHOUSE_RANDOM_SKU_LENGTH; i += 1) {
    out += String(bytes[i] % 10);
  }
  return out;
}

export function isNumericWarehouseVariantSku(value) {
  return VARIANT_NUMERIC_SKU_PATTERN.test(String(value || ''));
}

/** 16-character SKU using uppercase letters and digits. */
export function generateRandomWarehouseSku16() {
  const bytes = randomBytes(WAREHOUSE_RANDOM_SKU_LENGTH);
  let out = '';
  for (let i = 0; i < WAREHOUSE_RANDOM_SKU_LENGTH; i += 1) {
    out += RANDOM_SKU_CHARS[bytes[i] % RANDOM_SKU_CHARS.length];
  }
  return out;
}
