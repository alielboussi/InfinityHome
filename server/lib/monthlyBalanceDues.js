import { fetchLaybyCustomerRows } from '../../src/services/laybyCustomerRows.js';
import { laybyRowsToBalanceDueRows, buildMonthlyBalanceDueMessages } from '../../src/utils/monthlyBalanceDuesMessage.js';
import { rollupOpenLaybyOutstanding } from '../../src/utils/openLaybyOutstanding.js';

const LUSAKA_TZ = 'Africa/Lusaka';

/** Same open Kitwe dues as Layby Management — not all-sales leftover. */
export async function fetchCustomersWithBalanceDue(db) {
  const laybyRows = await fetchLaybyCustomerRows(db);
  return laybyRowsToBalanceDueRows(laybyRows);
}

export async function enrichBalanceDueRowsWithStoredPdfs(rows = []) {
  return (rows || []).slice();
}

export { buildMonthlyBalanceDueMessages, rollupOpenLaybyOutstanding };

export function isScheduledMonthlyRunDay(date = new Date()) {
  try {
    const day = Number(new Intl.DateTimeFormat('en-GB', {
      timeZone: LUSAKA_TZ,
      day: 'numeric',
    }).format(date));
    return day === 30;
  } catch {
    return date.getUTCDate() === 30;
  }
}
