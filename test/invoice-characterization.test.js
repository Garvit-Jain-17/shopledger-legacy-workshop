var test = require('node:test');
var assert = require('node:assert/strict');

var pricing = require('../lib/pricing');
var tax = require('../lib/tax');
var invoice = require('../lib/invoice');
var reports = require('../lib/reports');

function makeOrder(overrides) {
  var defaults = {
    id: 1001,
    date: '05/12/2026',
    customer: 'In-memory customer',
    status: 'completed',
    paymentMode: 'cash',
    coupon: 'SAVE10',
    items: [{
      id: 1,
      sku: 'RICE-001',
      name: 'Rice',
      hsn: '1006',
      price: 3000,
      qty: 1
    }]
  };
  return Object.assign(defaults, overrides || {});
}

test('order pricing applies HSN GST after capped coupon discount', function () {
  var order = makeOrder();
  var totals = pricing.computeTotals(order.items, order.coupon);

  assert.equal(tax.getSlabPercent(order.items[0]), 5);
  assert.deepEqual({
    subtotal: totals.subtotal,
    discount: totals.discount,
    taxable: totals.taxable,
    tax: totals.tax,
    cgst: totals.cgst,
    sgst: totals.sgst,
    total: totals.total
  }, {
    subtotal: 3000,
    discount: 150,
    taxable: 2850,
    tax: 142.5,
    cgst: 71.25,
    sgst: 71.25,
    total: 2992.5
  });
});

test('invoice matches the billed HSN GST and coupon figures', function () {
  var order = makeOrder();
  var billed = pricing.computeTotals(order.items, order.coupon);
  var figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual({
    subtotal: figures.subtotal,
    discount: figures.discount,
    tax: figures.tax,
    cgst: figures.cgst,
    sgst: figures.sgst,
    total: figures.total
  }, {
    subtotal: billed.subtotal,
    discount: billed.discount,
    tax: billed.tax,
    cgst: billed.cgst,
    sgst: billed.sgst,
    total: billed.total
  });
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.rows[0].lineTax, 142.5);
  assert.equal(figures.rows[0].line, 3000);
});

test('invoice applies capped discount before calculating line GST', function () {
  var order = makeOrder();
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(figures.discount, 150);
  assert.equal(figures.tax, 142.5);
  assert.equal(figures.total, 2992.5);
  assert.equal(figures.rows[0].lineTax, 142.5);
});

test('invoice uses the same normalized fractional GST rate as pricing', function () {
  var item = { id: 2, name: 'Rated item', price: 100, qty: 1, gstRate: 0.05 };
  var figures = invoice.computeInvoiceFigures({ items: [item], coupon: '' });

  assert.equal(tax.getRateForItem(item), 0.05);
  assert.equal(pricing.computeTotals([item], '').tax, 5);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.tax, 5);
});

test('GST reconciliation reports no mismatch for billed order figures', function () {
  var order = makeOrder();
  var billed = pricing.computeTotals(order.items, order.coupon);
  order.subtotal = billed.subtotal;
  order.discount = billed.discount;
  order.tax = billed.tax;
  order.total = billed.total;

  // The report fixture is passed in memory; no store or data/db.json is loaded.
  var result = reports.getGstReconciliation({ orders: [order] });

  assert.equal(result.totalChecked, 1);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.rows[0].matched, true);
  assert.equal(result.rows[0].delta, 0);
});
