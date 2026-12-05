import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSalesOverview } from '../src/salesOverview.js';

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
