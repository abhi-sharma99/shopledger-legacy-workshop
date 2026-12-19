var tax = require('./tax');
var coupons = require('./coupons');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.round2 = round2;

exports.subtotal = function (items) {
  var s = 0;
  for (var i = 0; i < items.length; i++) {
    s += Number(items[i].price) * Number(items[i].qty);
  }
  return round2(s);
};

exports.discount = function (subtotal, code) {
  return coupons.calculateDiscount(subtotal, code);
};

// Snapshot the rate at checkout, including explicit overrides and zero rates.
exports.resolveItems = function (products, lines) {
  if (!Array.isArray(lines) || !lines.length) return { error: 'Pick at least one item' };
  var items = [];
  for (var line of lines) {
    if (!line || !/^[0-9]+$/.test(String(line.qty)) ||
        !['string', 'number'].includes(typeof line.qty) ||
        !Number.isSafeInteger(Number(line.qty)) || Number(line.qty) < 1) {
      return { error: 'Quantity must be a positive whole number' };
    }
    var p = products.find(function (product) { return String(product.id) === String(line.id); });
    if (!p) return { error: 'Unknown product ID' };
    items.push({
      id: p.id, sku: p.sku, name: p.name, hsn: p.hsn, price: p.price,
      gstRate: tax.getRateForItem(p), qty: Number(line.qty)
    });
  }
  return { items: items };
};

// Updated Jul 2021 (Vikram):
// 1. Apportion cart-level coupon discount across line items proportionally
// 2. Apply item-specific HSN GST slab (5%, 12%, 18%) on post-discount taxable value
exports.computeTotals = function (items, code) {
  var sub = exports.subtotal(items);
  var disc = exports.discount(sub, code);
  // Round cumulative shares so each paisa is allocated exactly once.
  var grossSoFar = 0;
  var allocated = 0;

  var totalTax = 0;
  var lineBreakdowns = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var lineGross = round2(Number(it.price) * Number(it.qty));
    grossSoFar = round2(grossSoFar + lineGross);
    var share = sub > 0 ? round2(disc * grossSoFar / sub) : 0;
    var lineDiscount = round2(share - allocated);
    allocated = share;
    var lineTaxable = round2(lineGross - lineDiscount);
    var rate = tax.getRateForItem(it);
    var lineTax = round2(lineTaxable * rate);

    totalTax = round2(totalTax + lineTax);
    lineBreakdowns.push({
      id: it.id,
      name: it.name,
      hsn: it.hsn || '',
      gstPercent: Math.round(rate * 100),
      gross: lineGross,
      discount: lineDiscount,
      taxable: lineTaxable,
      tax: lineTax,
      net: round2(lineTaxable + lineTax)
    });
  }

  var taxable = round2(sub - disc);
  var split = tax.splitCgstSgst(totalTax);

  return {
    subtotal: round2(sub),
    discount: round2(disc),
    taxable: taxable,
    tax: round2(totalTax),
    cgst: split.cgst,
    sgst: split.sgst,
    total: round2(taxable + totalTax),
    lines: lineBreakdowns
  };
};
