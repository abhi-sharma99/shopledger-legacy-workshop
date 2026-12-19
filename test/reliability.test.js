const test = require('node:test');
const assert = require('node:assert/strict');
const ledger = require('../lib/ledger');
const pricing = require('../lib/pricing');
const store = require('../lib/store');
const routers = ['orders','reports','customers'].map(name=>require('../routes/'+name));

function fixture() {
  return {products:[{id:1,name:'Rice',price:100,hsn:'1006',gstRate:12,stock:10}],
    customers:[{id:1,totalBilled:0,totalSettled:0,creditLimit:0}],
    orders:[],settlements:[],nextSettlementId:1,nextOrderId:1};
}

test('zero credit limit and sub-paisa settlement', () => {
  const db = fixture();
  assert.equal(ledger.listCustomers(db)[0].creditLimit,0);
  assert.equal(ledger.chargeOrderToKhata(db,1,6000).ok,false);
  assert.equal(ledger.recordSettlement(db,1,0.004).ok,false);
});

test('split discount', () => {
  const totals = pricing.computeTotals(Array(2).fill({price:50.05,qty:1}),'WELCOME');
  assert.equal(totals.discount,5.01);
  assert.equal(totals.lines.reduce((sum,l)=>sum+l.discount,0),5.01);
});

async function api(t) {
  const db = fixture();
  t.mock.method(store,'read',()=>db);
  t.mock.method(store,'write',()=>{});
  function post(path,body,key) {
    const router = routers[path.startsWith('orders') ? 0 : path.startsWith('pricing') ? 1 : 2];
    return new Promise((resolve,reject)=>{
      router.handle({method:'POST',url:'/'+path,body:structuredClone(body),headers:{'idempotency-key':key}},{
        statusCode:200,
        status(code){this.statusCode=code;return this;},
        json(data){resolve({status:this.statusCode,data:structuredClone(data)});}
      },err=>reject(err || Error('No matching route')));
    });
  }
  return {db,post};
}

test('preview and checkout reject invalid lines without side effects', async t => {
  const {db,post} = await api(t);
  const original = structuredClone(db);
  const invalid = [0,-1,1.5,'2e3','1x',true,null,[],{},Number.MAX_SAFE_INTEGER+1];
  for (const qty of invalid) {
    for (const path of ['pricing/preview','orders']) {
      assert.equal((await post(path,{items:[{id:1,qty}]})).status,400);
    }
  }
  for (const status of ['cancelled','',null,'dispatched']) {
    assert.equal((await post('orders',{items:[{id:1,qty:1}],status})).status,400);
  }
  assert.deepEqual(db,original);
});

test('checkout retries charge once, snapshot GST and dispatch only once', async t => {
  const {db,post} = await api(t);
  db.customers[0].creditLimit=112;
  const body = {items:[{id:1,qty:1}],paymentMode:'khata',customerId:1,status:'pending'};
  assert.equal((await post('pricing/preview',body)).data.totals.total,112);
  const replies = await Promise.all(Array.from({length:100},()=>post('orders',body,'sale')));
  assert.ok(replies.every(r=>r.status===201 && r.data.total===112));
  assert.equal(db.orders.length,1);
  assert.equal(db.products[0].stock,9);
  assert.equal(db.customers[0].balance,112);
  assert.equal((await post('orders',{...body,status:'completed'},'sale')).status,409);
  const invoice = require('../lib/invoice');
  assert.equal(invoice.computeInvoiceFigures(db.orders[0]).total,112);
  assert.equal((await post('orders/1/dispatch',{})).status,200);
  assert.equal(db.orders[0].status,'completed');
  assert.equal((await post('orders/1/dispatch',{})).status,409);
  assert.equal((await post('orders/1/cancel',{})).status,200);
  assert.equal((await post('orders/1/dispatch',{})).status,409);
  assert.equal(db.customers[0].balance,0);
  assert.equal(db.products[0].stock,10);
});

test('HSN configuration changes cannot reprice a saved sale', async t => {
  const {db,post} = await api(t);
  delete db.products[0].gstRate;
  const order = (await post('orders',{items:[{id:1,qty:1}]})).data;
  const slabs = require('../config').tax.hsnSlabs;
  const previous = slabs['1006'];
  t.after(()=>{slabs['1006']=previous;});
  slabs['1006']=18;
  assert.equal(require('../lib/invoice').computeInvoiceFigures(order).total,105);
});

test('settlement retries, invalid precision and independent payments', async t => {
  const {db,post} = await api(t);
  const path = 'customers/1/settle';
  for (const amount of ['0.004',0,-1,'Infinity','1e3',null,true,1e25]) {
    assert.equal((await post(path,{amount})).status,400);
  }
  for (let i=0;i<100;i++) {
    const r = await post(path,{amount:'0.01'},'receipt');
    assert.equal(r.data.settlement.amount,0.01);
  }
  assert.equal((await post(path,{amount:2},'receipt')).status,409);
  assert.equal((await post(path,{amount:'0.01'},'second')).status,201);
  assert.equal(db.settlements.length,2);
  assert.equal(db.customers[0].totalSettled,0.02);
});

test('10000 mixed-rate lines conserve discount, tax and net to the paisa', () => {
  const items = Array.from({length:10000},(_,i)=>({
    price:(i%101+1)/100, qty:i%5+1, gstRate:[0,5,12,18][i%4]
  }));
  for (const code of ['WELCOME','SAVE10','FLAT50','WHOLESALE15']) {
    const totals=pricing.computeTotals(items,code);
    const sum = field => totals.lines.reduce((n,l)=>n+Math.round(l[field]*100),0);
    assert.equal(sum('discount'),Math.round(totals.discount*100));
    assert.equal(sum('tax'),Math.round(totals.tax*100));
    assert.equal(sum('net'),Math.round(totals.total*100));
    assert.ok(totals.lines.every(l=>l.discount>=0 && l.taxable>=0));
  }
});

test('missing limit defaults to 5000 and blocks one paisa over', () => {
  const db=fixture();
  delete db.customers[0].creditLimit;
  assert.equal(ledger.listCustomers(db)[0].creditLimit,5000);
  assert.equal(ledger.chargeOrderToKhata(db,1,5000).ok,true);
  assert.equal(ledger.chargeOrderToKhata(db,1,0.01).ok,false);
  assert.equal(db.customers[0].balance,5000);
});
