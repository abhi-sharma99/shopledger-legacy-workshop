const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function browser() {
  const nodes = {};
  const requests = [];
  const el = id => nodes[id] ||= {value:'',style:{}};
  const context = {
    document:{getElementById:el,querySelector:el,querySelectorAll:()=>[]},
    crypto:require('node:crypto').webcrypto,
    XMLHttpRequest:class {
      open(method,url){this.url=url;}
      setRequestHeader(name,value){this[name]=value;}
      send(body){this.body=body;requests.push(this);}
      reply(total){this.status=200;this.responseText=JSON.stringify({totals:{total}});this.onload();}
    }
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/app.js'),'utf8'),context);
  context.allProducts = [{id:1,price:100}];
  requests.length=0;
  return {el,requests,context};
}

test('delayed preview and clearing cart', () => {
  const {el,requests,context} = browser();
  context.stepQty(1,1);
  context.stepQty(1,1);
  requests[1].reply(210);
  requests[0].reply(105);
  assert.equal(el('preview-total').textContent,'\u20b9210.00');
  context.stepQty(1,1);
  el('clear-cart').onclick();
  requests[2].reply(315);
  assert.equal(el('preview-total').textContent,'\u20b90.00');
});

test('double click checkout and settlement', () => {
  for (const id of ['place','btn-record-settlement']) {
    const {el,requests,context} = browser();
    context.cartQuantities[1]=1;
    el(id).onclick();
    el(id).onclick();
    assert.equal(requests.length,1);
    assert.equal(el(id).disabled,true);
    requests[0].ontimeout();
    assert.equal(el(id).disabled,false);
    assert.match(el(id==='place'?'msg':'khata-msg').textContent,/No response/);
    el(id).onclick();
    assert.ok(requests[0]['Idempotency-Key']);
    assert.equal(requests[1]['Idempotency-Key'],requests[0]['Idempotency-Key']);
    requests[1].onerror();
    assert.equal(el(id).disabled,false);
  }
});

test('coupon buttons are keyboard accessible and stale coupon responses are ignored', () => {
  const html = fs.readFileSync(require.resolve('../public/index.html'),'utf8');
  assert.equal((html.match(/<button type="button" class="promo-chip"/g)||[]).length,4);
  const {el,requests,context}=browser();
  context.stepQty(1,1);
  el('coupon').value='WELCOME';
  el('coupon').oninput();
  requests[1].reply(99.75);
  requests[0].reply(105);
  assert.match(el('preview-total').textContent,/99\.75$/);
});
