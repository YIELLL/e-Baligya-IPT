import assert from 'node:assert/strict';
import test from 'node:test';
import knexFactory from 'knex';
import { assignUnownedRegionalProducts } from '../server/regional-products.js';

test('assigns only unowned existing products from the matching region', async () => {
  const db = knexFactory({
    client: 'better-sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true
  });

  try {
    await db.schema.createTable('provinces', (table) => {
      table.string('name').primary();
      table.string('region_code').notNullable();
    });
    await db.schema.createTable('products', (table) => {
      table.string('id').primary();
      table.string('name').notNullable();
      table.string('province').notNullable();
      table.string('seller_user_id');
    });
    await db('provinces').insert([
      { name: 'Leyte', region_code: 'Region VIII' },
      { name: 'Samar', region_code: 'Region VIII' },
      { name: 'Cebu', region_code: 'Region VII' }
    ]);
    await db('products').insert([
      { id: 'region-viii-1', name: 'Binagol', province: 'Leyte', seller_user_id: null },
      { id: 'region-viii-2', name: 'Chocolate Moron', province: 'Samar', seller_user_id: null },
      { id: 'region-viii-owned', name: 'Owned listing', province: 'Leyte', seller_user_id: 'other-seller' },
      { id: 'region-vii-1', name: 'Otap', province: 'Cebu', seller_user_id: null },
      { id: 'demo-product-viii', name: 'Temporary listing', province: 'Leyte', seller_user_id: null }
    ]);

    const assigned = await assignUnownedRegionalProducts(db, 'Region VIII', 'region8-seller');
    const products = await db('products').whereIn('province', ['Leyte', 'Samar']).orderBy('id');

    assert.deepEqual(assigned.map(({ id }) => id), ['region-viii-1', 'region-viii-2']);
    assert.deepEqual(
      products.map(({ id, seller_user_id }) => [id, seller_user_id]),
      [
        ['demo-product-viii', null],
        ['region-viii-1', 'region8-seller'],
        ['region-viii-2', 'region8-seller'],
        ['region-viii-owned', 'other-seller']
      ]
    );
    assert.equal(await db('products').count({ count: '*' }).first().then(({ count }) => Number(count)), 5);
  } finally {
    await db.destroy();
  }
});
