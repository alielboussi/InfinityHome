/**
 * Zambia mobile numbers: 9 digits after country code (+260).
 * Congo (+243) is not validated here.
 */

export const ZAMBIA_NATIONAL_PHONE_DIGITS = 9;

export function stripPhoneToDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function stripLeadingTrunkZeros(digits) {
  let out = String(digits || '');
  while (out.length > ZAMBIA_NATIONAL_PHONE_DIGITS && out.startsWith('0')) {
    out = out.slice(1);
  }
  if (out.length === 10 && out.startsWith('0')) out = out.slice(1);
  return out;
}

function extractZambiaNineDigitNational(digits) {
  const raw = String(digits || '');
  if (raw.length === ZAMBIA_NATIONAL_PHONE_DIGITS) return raw;
  if (raw.length < ZAMBIA_NATIONAL_PHONE_DIGITS) return raw;
  for (let i = 0; i <= raw.length - ZAMBIA_NATIONAL_PHONE_DIGITS; i += 1) {
    const slice = raw.slice(i, i + ZAMBIA_NATIONAL_PHONE_DIGITS);
    if (/^[79]\d{8}$/.test(slice)) return slice;
  }
  return raw.slice(-ZAMBIA_NATIONAL_PHONE_DIGITS);
}

export function zambiaNationalDigits(raw, prefix = '') {
  let digits = stripPhoneToDigits(raw);
  if (digits.startsWith('00')) digits = digits.slice(2);
  const prefixDigits = stripPhoneToDigits(prefix);
  if (prefixDigits === '243' || digits.startsWith('243')) {
    if (prefixDigits && digits.startsWith(prefixDigits)) {
      digits = digits.slice(prefixDigits.length);
    }
    return digits;
  }
  while (digits.startsWith('260')) {
    digits = digits.slice(3);
  }
  digits = stripLeadingTrunkZeros(digits);
  return extractZambiaNineDigitNational(digits);
}

export function isZambiaPhonePrefix(prefix, raw = '') {
  const p = String(prefix || '').trim();
  if (p.includes('243')) return false;
  if (p.includes('260') || p === '+260') return true;
  const digits = stripPhoneToDigits(raw);
  if (digits.startsWith('243')) return false;
  if (digits.startsWith('260')) return true;
  return !p || p === '+' || p.includes('260');
}

export function zambiaPhoneErrorMessage() {
  return 'A Zambian phone number has 9 digits excluding the country code.';
}

/** Best-effort 9-digit ZM national number; never throws. */
export function coerceZambiaNationalPhone(raw, prefix = '+260') {
  if (!isZambiaPhonePrefix(prefix, raw)) return zambiaNationalDigits(raw, prefix);
  return zambiaNationalDigits(raw, prefix);
}

/** Throws if Zambia national number cannot be read as 9 digits. */
export function assertZambiaNationalPhone(raw, prefix = '+260') {
  if (!isZambiaPhonePrefix(prefix, raw)) return zambiaNationalDigits(raw, prefix);
  const national = coerceZambiaNationalPhone(raw, prefix);
  if (national.length !== ZAMBIA_NATIONAL_PHONE_DIGITS) {
    const err = new Error(zambiaPhoneErrorMessage());
    err.code = 'zambia_phone_digits';
    throw err;
  }
  return national;
}
