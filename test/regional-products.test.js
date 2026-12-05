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
    await db.schema.createTable('products', (table) => {
      table.string('id').primary();
      table.string('name').notNullable();
      table.string('region').notNullable();
      table.string('seller_user_id');
    });
    await db('products').insert([
      { id: 'region-viii-1', name: 'Binagol', region: 'Region VIII', seller_user_id: null },
      { id: 'region-viii-2', name: 'Chocolate Moron', region: 'Region VIII', seller_user_id: null },
      { id: 'region-viii-owned', name: 'Owned listing', region: 'Region VIII', seller_user_id: 'other-seller' },
      { id: 'region-vii-1', name: 'Otap', region: 'Region VII', seller_user_id: null },
      { id: 'demo-product-viii', name: 'Temporary listing', region: 'Region VIII', seller_user_id: null }
    ]);

    const assigned = await assignUnownedRegionalProducts(db, 'Region VIII', 'region8-seller');
    const regionEightProducts = await db('products').where({ region: 'Region VIII' }).orderBy('id');

    assert.deepEqual(assigned.map(({ id }) => id), ['region-viii-1', 'region-viii-2']);
    assert.deepEqual(
      regionEightProducts.map(({ id, seller_user_id }) => [id, seller_user_id]),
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
