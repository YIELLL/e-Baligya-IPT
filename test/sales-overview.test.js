import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSalesOverview, buildSellerSalesReport } from '../src/salesOverview.js';

test('builds a 31-calendar-day demo sales window and excludes cancelled, paid, and out-of-range orders', () => {
  const orders = [
    {
      createdAt: '2026-11-05T12:00:00.000Z',
      status: 'delivered',
      paymentStatus: 'demo',
      items: [{ unitPrice: 200, quantity: 2 }]
    },
    {
      createdAt: '2026-12-05T12:00:00.000Z',
      status: 'Pending',
      paymentStatus: 'demo',
      products: [{ price: 150, quantity: 1 }]
    },
    {
      createdAt: '2026-12-05T12:00:00.000Z',
      status: 'cancelled',
      paymentStatus: 'demo',
      items: [{ unitPrice: 500, quantity: 1 }]
    },
    {
      createdAt: '2026-12-04T12:00:00.000Z',
      status: 'delivered',
      paymentStatus: 'paid',
      items: [{ unitPrice: 500, quantity: 1 }]
    },
    {
      createdAt: '2026-11-04T12:00:00.000Z',
      status: 'delivered',
      paymentStatus: 'demo',
      items: [{ unitPrice: 500, quantity: 1 }]
    }
  ];

  const overview = buildSalesOverview(orders, new Date('2026-12-05T12:00:00.000Z'));

  assert.equal(overview.days.length, 31);
  assert.equal(overview.days[0].key, '2026-11-05');
  assert.equal(overview.days[30].key, '2026-12-05');
  assert.equal(overview.totalOrders, 2);
  assert.equal(overview.totalUnits, 3);
  assert.equal(overview.totalValue, 550);
});

test('seller sales report supports 15-day, 30-day, and specific-date filters using seller item values', () => {
  const orders = [
    { id: 'old', orderNumber: 'OLD', createdAt: '2026-11-05T12:00:00.000Z', paymentStatus: 'demo', status: 'delivered', items: [{ name: 'Old', unitPrice: 20, quantity: 1 }] },
    { id: 'fifteen', orderNumber: '15D', createdAt: '2026-11-21T12:00:00.000Z', paymentStatus: 'demo', status: 'processing', items: [{ name: 'Snack', unitPrice: 30, quantity: 2 }] },
    { id: 'thirty', orderNumber: '30D', createdAt: '2026-11-10T12:00:00.000Z', paymentStatus: 'demo', status: 'shipped', items: [{ name: 'Gift', unitPrice: 50, quantity: 1 }] },
    { id: 'cancelled', orderNumber: 'CANCEL', createdAt: '2026-11-21T12:00:00.000Z', paymentStatus: 'demo', status: 'cancelled', items: [{ name: 'Snack', unitPrice: 30, quantity: 1 }] },
    { id: 'paid', orderNumber: 'PAID', createdAt: '2026-11-21T12:00:00.000Z', paymentStatus: 'paid', status: 'delivered', items: [{ name: 'Snack', unitPrice: 30, quantity: 1 }] }
  ];
  const now = new Date('2026-12-05T12:00:00.000Z');

  const fifteenDayReport = buildSellerSalesReport(orders, { period: '15', now });
  assert.deepEqual(fifteenDayReport.orders.map((order) => order.orderNumber), ['15D']);
  assert.equal(fifteenDayReport.totalValue, 60);
  assert.equal(fifteenDayReport.totalUnits, 2);

  const thirtyDayReport = buildSellerSalesReport(orders, { period: '30', now });
  assert.deepEqual(thirtyDayReport.orders.map((order) => order.orderNumber), ['15D', '30D']);
  assert.equal(thirtyDayReport.totalValue, 110);
  assert.equal(thirtyDayReport.totalOrders, 2);

  const specificDateReport = buildSellerSalesReport(orders, { period: 'date', specificDate: '2026-11-21', now });
  assert.deepEqual(specificDateReport.orders.map((order) => order.orderNumber), ['15D']);
  assert.equal(specificDateReport.totalValue, 60);
});
