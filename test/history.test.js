const test = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../lib/orders');
const ledger = require('../lib/ledger');

test('January across years and month boundaries', () => {
  const db = {orders: ['28/12/2021','30/01/2022','15/03/2022','01/01/2022'].map((date,id)=>({id,date}))};
  assert.deepEqual(orders.list(db).map(o=>o.id), [2,1,3,0]);
  assert.deepEqual(orders.list(db,{from:'2022-01-01',to:'2022-01-31'}).map(o=>o.id), [1,3]);
});

test('string settlement from browser', () => {
  const db = {customers:[{id:1,openingBalance:450,totalBilled:1982.01,totalSettled:1200}], nextSettlementId:1};
  const result = ledger.recordSettlement(db,1,'500');
  assert.equal(result.customer.totalSettled,1700);
  assert.equal(result.customer.balance,732.01);
});

test('leap day, same-day ordering and fiscal year boundary', () => {
  const dates = require('../lib/dates');
  const db = {orders: ['29/02/2024','2024-02-29','01/03/2024'].map((date,id)=>({id,date}))};
  assert.deepEqual(orders.list(db,{from:'2024-02-29',to:'29/02/2024'}).map(o=>o.id), [1,0]);
  assert.equal(dates.getFiscalYear('31/03/2024'),'FY23-24');
  assert.equal(dates.getFiscalYear('2024-04-01'),'FY24-25');
});
