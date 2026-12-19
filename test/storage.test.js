const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'shop-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'fixture.json');
  fs.writeFileSync(file,'{}');
  const store = {};
  const source = fs.readFileSync(require.resolve('../lib/store'),'utf8');
  const fakePath = {...path,join:()=>file};
  vm.runInNewContext(source,{exports:store,__dirname:dir,require:id=>id==='path'?fakePath:require(id)});
  return {store,file};
}

test('two readers saving competing updates', t => {
  const {store,file} = fixture(t);
  const a=store.read(), b=store.read();
  a.nextOrderId=2000;
  store.write(a);
  assert.throws(()=>store.write(b),/Records changed/);
  assert.equal(JSON.parse(fs.readFileSync(file)).nextOrderId,2000);
});

test('failed rename and an occupied writer lock preserve the original', t => {
  const {store,file} = fixture(t);
  const db = store.read();
  t.mock.method(fs,'renameSync',()=>{throw Error('disk failure');});
  assert.throws(()=>store.write(db),/disk failure/);
  assert.equal(fs.existsSync(file+'.pending'),false);
  fs.writeFileSync(file+'.pending','busy');
  assert.throws(()=>store.write(db),/pending/);
  assert.equal(fs.readFileSync(file,'utf8'),'{}');
  assert.equal(fs.readFileSync(file+'.pending','utf8'),'busy');
});
