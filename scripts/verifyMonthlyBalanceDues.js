/**
 * Monthly Lay-Buys WhatsApp must list open Kitwe layby due only.
 * Run: node scripts/verifyMonthlyBalanceDues.js
 */
import { rollupOpenLaybyOutstanding } from '../src/utils/openLaybyOutstanding.js';

const finMap = new Map([
  ['open-sale', { outstanding_amount: 20000, currency: 'K' }],
  ['closed-sale', { outstanding_amount: 5000, currency: 'K' }],
  ['zero-sale', { outstanding_amount: 0, currency: 'K' }],
]);

const rolled = rollupOpenLaybyOutstanding(
  [
    { id: 'open-sale', customer_id: 'c-open', currency: 'K' },
    { id: 'closed-sale', customer_id: 'c-closed', currency: 'K', _closedLayby: true },
    { id: 'zero-sale', customer_id: 'c-zero', currency: 'K' },
  ],
  finMap,
);

if (rolled['c-closed']) {
  throw new Error('closed layby contracts must not appear in monthly WhatsApp totals');
}
if (!rolled['c-open']?.K || Math.round(rolled['c-open'].K.outstanding) !== 20000) {
  throw new Error(`open layby due expected 20000, got ${JSON.stringify(rolled['c-open'])}`);
}
if (rolled['c-zero']) {
  throw new Error('zero-due customers must not appear');
}

console.log('verifyMonthlyBalanceDues: OK');
