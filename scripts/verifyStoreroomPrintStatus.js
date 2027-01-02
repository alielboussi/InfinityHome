import assert from 'node:assert/strict';
import { dispatchStoreroomRows, labelErrorText } from '../src/utils/storeroomPrintStatus.js';
import { readCountryOfOrigin, countryOfOriginName } from '../src/utils/countryOfOrigin.js';

assert.equal(countryOfOriginName(readCountryOfOrigin({ metadata: { country_of_origin: 'CN' } })), 'China');
assert.equal(countryOfOriginName(readCountryOfOrigin({})), '');
assert.equal(labelErrorText({error:{message:'Gateway timed out'}}), 'Gateway timed out');
assert.equal(labelErrorText({error:{code:'TIMEOUT'}}), 'TIMEOUT');
assert.equal(labelErrorText(new Error('[object Object]')), 'No confirmation received.');
const rows = [100,100,18,6].map((copies,i)=>({assembly_id:String(i), copies}));
const calls = [];
const progress = [];
const partial = await dispatchStoreroomRows(rows, async row => {
  calls.push(row.copies);
  if (calls.length === 3) throw new Error('[object Object]');
  return {results:[{...row, status:calls.length === 1 ? 'sent' : 'queued'}]};
}, result => progress.push(result));
assert.deepEqual(calls,[100,100,18]);
assert.deepEqual(partial.map(r=>r.status),['sent','queued','unknown','unsent']);
assert.equal(progress.length,3);
assert.equal((await dispatchStoreroomRows(rows,async()=>({}),()=>{}))[0].status,'unknown');
const complete = await dispatchStoreroomRows(rows,async row=>({results:[{...row,status:'sent'}]}),()=>{});
assert.equal(complete.reduce((sum,row)=>sum+row.copies,0),224);
console.log('Storeroom print status checks passed');
