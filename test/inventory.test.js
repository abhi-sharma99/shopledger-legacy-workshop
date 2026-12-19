var test = require('node:test');
var assert = require('node:assert/strict');
var inventory = require('../lib/inventory');
var orders = require('../lib/orders');

test('stock checks exclude wholesale reservations and reject unknown products', function () {
  var products = [{ id: 1, name: 'Oil', stock: 5, reserved: 3 }];
  assert.deepEqual(inventory.check(products, [{ id: 1, qty: 1 }]), { ok: true });
  assert.deepEqual(inventory.check(products, [{ id: 1, qty: 3 }]), {
    ok: false, msg: 'Oil is out of stock (2 sellable available)'
  });
  assert.equal(inventory.check(products, [{ id: 2, qty: 1 }]).ok, false);
});

test('exact sellable quantities', function () {
  for (var product of [
    { id: 1, stock: 1, reserved: 0 },
    { id: 2, stock: 4, reserved: 3 },
    { id: 3, stock: 6, reserved: 2 }
  ]) {
    var items = [{ id: product.id, qty: product.stock - product.reserved }];
    assert.equal(inventory.check([product], items).ok, true);
    inventory.reserve([product], items);
    assert.equal(product.stock, product.reserved);
    assert.equal(inventory.check([product], items).ok, false);
  }
});

test('pending order cancellation and repeat cancellation', function () {
  var products = [{ id: 1, stock: 4, reserved: 1 }, { id: 2, stock: 5, reserved: 0 }];
  var items = [{ id: 1, qty: 2 }, { id: 2, qty: 2 }];
  var db = { products: products, orders: [{ id: 1007, status: 'pending', items: items }] };
  inventory.reserve(products, items);
  assert.deepEqual(products.map(inventory.getSellableStock), [1, 3]);
  assert.equal(orders.cancel(db, 1007).ok, true);
  assert.equal(orders.cancel(db, 1007).ok, false);
  assert.deepEqual(products, [{ id: 1, stock: 4, reserved: 1 }, { id: 2, stock: 5, reserved: 0 }]);
});

test('repeated lines cannot sell the last unit twice', function () {
  var products = [{ id: 1, stock: 4, reserved: 3 }];
  var items = [{ id: 1, qty: 1 }, { id: 1, qty: 1 }];
  assert.equal(inventory.check(products, items).ok, false);
});
