const BALANCE_THRESHOLD = 1;

function normalizeCurrencyCode(raw) {
  const val = String(raw || '').trim().toUpperCase();
  if (val === '$' || val === 'USD') return 'USD';
  if (val === 'K' || val === 'ZMW') return 'K';
  return val || 'K';
}

/** Open Kitwe layby remaining due only — never POS/completed contracts. */
export function rollupOpenLaybyOutstanding(sales = [], finMap = new Map()) {
  const totals = {};
  (sales || []).forEach((sale) => {
    const customerId = String(sale?.customer_id || '');
    if (!customerId) return;
    if (sale?._closedLayby) return;
    const fin = finMap.get(String(sale.id)) || {};
    const outstanding = Math.max(0, Number(fin.outstanding_amount || 0));
    if (outstanding < 0.009) return;
    const code = normalizeCurrencyCode(fin.currency || sale?.currency || 'K');
    if (!totals[customerId]) totals[customerId] = {};
    if (!totals[customerId][code]) totals[customerId][code] = { outstanding: 0 };
    totals[customerId][code].outstanding += outstanding;
  });
  return totals;
}

export { BALANCE_THRESHOLD };
