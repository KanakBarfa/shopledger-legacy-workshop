'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const tax = require('../lib/tax');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

test('CURRENT BEHAVIOUR: order pricing applies HSN slabs and discount before GST', () => {
  const items = [
    { id: 1, name: 'Rice', hsn: '1006', price: 640, qty: 1 },
    { id: 8, name: 'Tea', hsn: '0902', price: 140, qty: 1 }
  ];

  assert.deepEqual(pricing.computeTotals(items, 'SAVE10'), {
    subtotal: 780,
    discount: 78,
    taxable: 702,
    tax: 51.48,
    cgst: 25.74,
    sgst: 25.74,
    total: 753.48,
    lines: [
      { id: 1, name: 'Rice', hsn: '1006', gstPercent: 5, gross: 640, discount: 64, taxable: 576, tax: 28.8, net: 604.8 },
      { id: 8, name: 'Tea', hsn: '0902', gstPercent: 18, gross: 140, discount: 14, taxable: 126, tax: 22.68, net: 148.68 }
    ]
  });
});

test('invoice matches the GST breakdown and total used to bill an order', () => {
  const items = [
    { id: 1, name: 'Rice', sku: 'GRN-001', hsn: '1006', price: 640, qty: 1 },
    { id: 8, name: 'Tea', sku: 'BEV-001', hsn: '0902', price: 140, qty: 1 }
  ];
  const billed = pricing.computeTotals(items, 'SAVE10');
  const calculatedInvoice = invoice.computeInvoiceFigures({ items, coupon: 'SAVE10' });

  assert.equal(calculatedInvoice.subtotal, billed.subtotal);
  assert.equal(calculatedInvoice.discount, billed.discount);
  assert.equal(calculatedInvoice.tax, billed.tax);
  assert.equal(calculatedInvoice.cgst, billed.cgst);
  assert.equal(calculatedInvoice.sgst, billed.sgst);
  assert.equal(calculatedInvoice.total, billed.total);
  assert.deepEqual(calculatedInvoice.rows.map(row => ({
    gstPercent: row.gstPercent,
    lineTax: row.lineTax
  })), billed.lines.map(line => ({
    gstPercent: line.gstPercent,
    lineTax: line.tax
  })));
  const html = invoice.render({ id: 1001, items, coupon: 'SAVE10', total: billed.total });
  assert.match(html, /<tr><td>CGST<\/td><td class="r">₹25\.74<\/td><\/tr>/);
  assert.match(html, /<tr><td>SGST<\/td><td class="r">₹25\.74<\/td><\/tr>/);
});

test('invoice uses the order pricing HSN slabs and post-discount GST figures', () => {
  const order = {
    id: 1001,
    subtotal: 780,
    discount: 78,
    tax: 51.48,
    total: 753.48,
    coupon: 'SAVE10',
    items: [
      { name: 'Rice', hsn: '1006', price: 640, qty: 1 },
      { name: 'Tea', hsn: '0902', price: 140, qty: 1 }
    ]
  };

  assert.deepEqual(invoice.computeInvoiceFigures(order), {
    subtotal: 780,
    discount: 78,
    tax: 51.48,
    cgst: 25.74,
    sgst: 25.74,
    total: 753.48,
    rows: [
      { name: 'Rice', sku: '-', hsn: '1006', qty: 1, price: 640, gstPercent: 5, line: 640, lineTax: 28.8 },
      { name: 'Tea', sku: '-', hsn: '0902', qty: 1, price: 140, gstPercent: 18, line: 140, lineTax: 22.68 }
    ]
  });
});

test('invoice follows pricing coupon minimums', () => {
  const order = {
    coupon: 'FLAT50',
    items: [{ name: 'Small item', price: 20, qty: 1 }]
  };

  assert.equal(invoice.computeInvoiceFigures(order).discount, 0);
  assert.equal(invoice.computeInvoiceFigures(order).total, 23.6);
});

test('invoice interprets decimal gstRate the same way as order pricing', () => {
  const item = { name: 'Item', hsn: '1006', gstRate: 0.05, price: 100, qty: 1 };

  assert.equal(tax.getRateForItem(item), 0.05);
  const figures = invoice.computeInvoiceFigures({ items: [item] });
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.tax, 5);
  assert.equal(figures.total, 105);
});

test('GST reconciliation matches when invoice uses the billed pricing calculation', () => {
  const db = {
    orders: [{
      id: 1001,
      date: '28/11/2026',
      customer: 'In-memory customer',
      coupon: 'SAVE10',
      status: 'completed',
      subtotal: 780,
      discount: 78,
      tax: 51.48,
      total: 753.48,
      items: [
        { name: 'Rice', hsn: '1006', price: 640, qty: 1 },
        { name: 'Tea', hsn: '0902', price: 140, qty: 1 }
      ]
    }]
  };

  const reconciliation = reports.getGstReconciliation(db);
  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.totalDelta, 0);
  assert.equal(reconciliation.rows[0].invoiceTax, 51.48);
  assert.equal(reconciliation.rows[0].invoiceTotal, 753.48);
  assert.equal(reconciliation.rows[0].delta, 0);
  assert.equal(reconciliation.rows[0].matched, true);
});
