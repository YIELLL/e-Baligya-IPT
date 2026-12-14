import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sqlitePath = path.join(tmpdir(), `e-baligya-upgrade-${randomUUID()}.sqlite`);
process.env.SQLITE_PATH = sqlitePath;

const [{ db, initializeDatabase }, { productsWithLocation }] = await Promise.all([
  import('../server/database.js'),
  import('../server/product-queries.js')
]);

const now = new Date().toISOString();
const stamps = { created_at: now, updated_at: now };
const southSeller = randomUUID();
const northSeller = randomUUID();
const customerId = randomUUID();
const messageId = randomUUID();
const addressId = randomUUID();

const oldProduct = (id, overrides) => ({
  id,
  name: id,
  region: 'NCR',
  island: 'Luzon',
  province: 'Metro Manila',
  city: '',
  description: '',
  image: '',
  price: 100,
  stock: 5,
  ...stamps,
  ...overrides
});

async function createOldDatabase() {
  await db.schema.createTable('users', (table) => {
    table.string('id', 36).primary();
    table.string('email', 254).notNullable().unique();
    table.string('name', 160).notNullable();
    table.string('phone', 40).notNullable().defaultTo('');
    table.string('password_hash', 100).notNullable();
    table.string('role', 20).notNullable().defaultTo('customer');
    table.string('created_at', 40).notNullable();
    table.string('updated_at', 40).notNullable();
  });
  await db.schema.createTable('seller_profiles', (table) => {
    table.string('user_id', 36).primary().references('users.id').onDelete('CASCADE');
    table.string('store_name', 160).notNullable();
    table.string('business_name', 160).notNullable().defaultTo('');
    table.string('province', 100).notNullable();
    table.string('city', 100).notNullable().defaultTo('');
    table.string('barangay', 100).notNullable().defaultTo('');
    table.string('status', 20).notNullable().defaultTo('pending');
    table.string('created_at', 40).notNullable();
    table.string('updated_at', 40).notNullable();
  });
  await db.schema.createTable('customer_addresses', (table) => {
    table.string('id', 36).primary();
    table.string('customer_user_id', 36).notNullable();
    table.string('label', 80).notNullable().defaultTo('Address');
    table.string('name', 160).notNullable();
    table.string('phone', 40).notNullable();
    table.string('email', 254).notNullable().defaultTo('');
    table.string('address', 240).notNullable();
    table.string('barangay', 100).notNullable().defaultTo('');
    table.string('city', 100).notNullable();
    table.string('province', 100).notNullable();
    table.boolean('is_default').notNullable().defaultTo(false);
    table.string('created_at', 40).notNullable();
    table.string('updated_at', 40).notNullable();
  });
  await db.schema.createTable('products', (table) => {
    table.string('id', 80).primary();
    table.string('name', 180).notNullable();
    table.string('maker', 160).notNullable().defaultTo('');
    table.string('region', 100).notNullable();
    table.string('island', 40).notNullable();
    table.string('province', 100).notNullable();
    table.string('city', 100).notNullable().defaultTo('');
    table.string('barangay', 100).notNullable().defaultTo('');
    table.integer('price').notNullable();
    table.integer('stock').notNullable().defaultTo(0);
    table.string('badge', 80).notNullable().defaultTo('');
    table.text('description').notNullable().defaultTo('');
    table.text('image').notNullable().defaultTo('');
    table.string('status', 20).notNullable().defaultTo('active');
    table.string('seller_user_id', 36).nullable().references('users.id').onDelete('SET NULL');
    table.string('created_at', 40).notNullable();
    table.string('updated_at', 40).notNullable();
    table.index(['status', 'region']);
  });
  await db.schema.createTable('seller_messages', (table) => {
    table.string('id', 36).primary();
    table.string('thread_id', 36).notNullable();
    table.string('seller_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
    table.string('customer_user_id', 36).notNullable().references('users.id').onDelete('CASCADE');
    table.string('product_id', 80).nullable().references('products.id').onDelete('SET NULL');
    table.string('product_name', 180).notNullable();
    table.string('sender_role', 20).notNullable();
    table.string('sender_name', 160).notNullable();
    table.string('sender_email', 254).notNullable();
    table.text('message').notNullable();
    table.string('read_at', 40).nullable();
    table.string('created_at', 40).notNullable();
  });

  await db('users').insert([
    [southSeller, 'seller'], [northSeller, 'seller'], [customerId, 'customer']
  ].map(([id, role]) => ({ id, email: `${id}@example.test`, name: 'Old User', password_hash: 'x', role, ...stamps })));
  await db('seller_profiles').insert([
    { user_id: southSeller, store_name: 'South', province: 'Maguindanao del Sur', city: 'Shariff Aguak', ...stamps },
    { user_id: northSeller, store_name: 'North', province: 'Maguindanao del Norte', city: 'Parang', ...stamps }
  ]);
  await db('customer_addresses').insert({
    id: addressId, customer_user_id: customerId, name: 'Old User', phone: '09171234567', address: '1 Old Street',
    city: 'Cabadbaran City', province: 'Agusan del Norte', ...stamps
  });
  await db('products').insert([
    oldProduct('car-1', {
      name: 'Baguio Country Club Raisin Bread', region: 'CAR', province: 'Cordillera Administrative Region',
      description: 'Baguio Country Club Raisin Bread from Cordillera Administrative Region.'
    }),
    oldProduct('ncr-1', { image: '/api/product-images/custom.png', description: 'Written by the seller.' }),
    oldProduct('south-product', { region: 'BARMM', province: 'Maguindanao del Sur', city: 'Shariff Aguak' }),
    oldProduct('north-product', { region: 'BARMM', province: 'Maguindanao del Norte', city: 'Parang' }),
    oldProduct('city-product', { region: 'BARMM', province: 'Maguindanao del Norte', city: 'Cotabato City' }),
    oldProduct('unknown-product', { region: 'Region XI', province: 'Nowhere' })
  ]);
  await db('seller_messages').insert({
    id: messageId, thread_id: messageId, seller_user_id: southSeller, customer_user_id: customerId,
    product_id: 'car-1', product_name: 'Raisin Bread', sender_role: 'customer', sender_name: 'Old User',
    sender_email: 'old@example.test', message: 'Hello', created_at: now
  });
}

before(async () => {
  await createOldDatabase();
  await initializeDatabase();
  await initializeDatabase();
});

after(async () => {
  await db.destroy();
  for (const suffix of ['', '-shm', '-wal']) rmSync(`${sqlitePath}${suffix}`, { force: true });
});

const product = (id) => db('products').where({ id }).first();

test('sample products get their real province, photo and description', async () => {
  const bread = await product('car-1');
  assert.equal(bread.province, 'Benguet');
  const { description } = JSON.parse(readFileSync(new URL('../server/catalog.json', import.meta.url), 'utf8'))
    .find(({ id }) => id === 'car-1');
  assert.notEqual(description, 'Baguio Country Club Raisin Bread from Benguet.');
  assert.equal(bread.description, description);
  assert.equal(bread.image, '/catalog-photos/car-1.jpg');
});

test('details someone already changed are left alone', async () => {
  const edited = await product('ncr-1');
  assert.equal(edited.image, '/api/product-images/custom.png');
  assert.equal(edited.description, 'Written by the seller.');
});

test('saved Maguindanao records follow the official province names', async () => {
  const profiles = await db('seller_profiles').orderBy('store_name').pluck('province');
  assert.deepEqual(profiles, ['Maguindanao', 'Maguindanao']);
  assert.equal((await product('south-product')).province, 'Maguindanao');
  assert.equal((await product('north-product')).province, 'Maguindanao');
  assert.equal((await product('city-product')).province, 'Maguindanao del Norte');
});

test('a city saved with a different spelling gets the official one', async () => {
  assert.equal((await db('customer_addresses').where({ id: addressId }).first()).city, 'Cabadbaran');
});

test('products look their region up from the province', async () => {
  assert.equal(await db.schema.hasColumn('products', 'region'), false);
  assert.equal(await db.schema.hasColumn('products', 'island'), false);
  assert.equal((await product('unknown-product')).province, 'Davao del Sur');
  const bread = await productsWithLocation(db).where({ 'products.id': 'car-1' }).first();
  assert.equal(bread.region, 'CAR');
  assert.equal(bread.island, 'Luzon');
});

test('messages keep pointing at their product through the upgrade', async () => {
  assert.equal((await db('seller_messages').where({ id: messageId }).first()).product_id, 'car-1');
});
