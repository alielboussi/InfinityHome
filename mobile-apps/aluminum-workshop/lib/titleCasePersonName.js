/** Force First Last (and extra given names) to Title Case as the user types. */
export function titleCasePersonName(raw) {
  return String(raw || '')
    .replace(/[^\p{L}\p{M}\s'-]/gu, '')
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => {
      if (!word) return '';
      const lower = word.toLocaleLowerCase();
      return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
    })
    .join(' ')
    .replace(/^\s+/, '');
}

export function isFullPersonName(raw) {
  const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
  return parts.length >= 2 && parts.every((p) => p.length >= 2);
}
