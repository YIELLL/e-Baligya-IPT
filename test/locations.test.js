import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sqlitePath = path.join(tmpdir(), `e-baligya-locations-${randomUUID()}.sqlite`);
process.env.SQLITE_PATH = sqlitePath;

const [{ db, initializeDatabase }, locations] = await Promise.all([
  import('../server/database.js'),
  import('../server/locations.js')
]);

before(async () => {
  await initializeDatabase();
  await initializeDatabase();
});

after(async () => {
  await db.destroy();
  for (const suffix of ['', '-shm', '-wal']) rmSync(`${sqlitePath}${suffix}`, { force: true });
});

const count = async (table) => Number((await db(table).count({ count: '*' }).first()).count);

test('the location tables are filled once from the official snapshot', async () => {
  assert.equal(await count('regions'), 17);
  assert.equal(await count('provinces'), 83);
  assert.equal(await count('cities'), 1634);
  assert.equal(await count('barangays'), 42029);
  assert.ok((await locations.listCityNames(db, 'Quirino')).includes('Nagtipunan'));
});

test('a province knows its region, island and hub city', async () => {
  assert.deepEqual(await locations.findProvince(db, 'Leyte'), {
    name: 'Leyte',
    region: 'Region VIII',
    island: 'Visayas',
    hubCity: 'Tacloban City'
  });
  assert.equal((await locations.findProvince(db, 'Maguindanao')).region, 'BARMM');
  assert.equal(await locations.findProvince(db, 'Maguindanao del Sur'), null);
});

test('every province has a hub city that belongs to it', async () => {
  const { regions } = await locations.listRegionTree(db);
  const provinces = regions.flatMap((region) => region.provinces);
  assert.equal(provinces.length, 83);
  for (const { name, hubCity } of provinces) {
    assert.ok((await locations.listCityNames(db, name)).includes(hubCity), `${name}: ${hubCity}`);
  }
});

test('regions keep their order and saved map coordinates', async () => {
  const { regions, coordinates } = await locations.listRegionTree(db);
  assert.deepEqual(regions.map((region) => region.code).slice(0, 3), ['NCR', 'CAR', 'Region I']);
  assert.equal(regions.at(-1).code, 'BARMM');
  assert.equal(coordinates.length, 5);
  assert.deepEqual(coordinates.find((entry) => entry.city === 'Manila'), {
    province: 'Metro Manila',
    city: 'Manila',
    latitude: 14.6042,
    longitude: 120.9822
  });
});

test('every sample product names an official province and has its photo', async () => {
  const products = await db('products');
  assert.equal(products.length, 50);
  const provinces = new Set(await locations.listProvinceNames(db));
  for (const product of products) {
    assert.ok(provinces.has(product.province), `${product.id}: ${product.province}`);
    assert.ok(existsSync(new URL(`../public${product.image}`, import.meta.url)), `${product.id}: ${product.image}`);
    assert.notEqual(product.description, `${product.name} from ${product.province}.`, product.id);
    assert.ok(product.description.length > 40, product.id);
  }
});

test('unknown places have no list and are not official', async () => {
  assert.equal(await locations.listCityNames(db, 'Nowhere'), null);
  assert.equal(await locations.listBarangayNames(db, 'Cebu', 'Nowhere'), null);
  assert.equal(await locations.isOfficialLocation(db, { province: 'Cebu', city: 'Cebu City', barangay: 'lahug' }), true);
  assert.equal(await locations.isOfficialLocation(db, { province: 'Cebu', city: 'Cebu City', barangay: 'Nowhere' }), false);
  assert.equal(await locations.isOfficialLocation(db, { province: 'Leyte', city: 'Cebu City', barangay: 'Lahug' }), false);
});
