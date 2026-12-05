import { readFileSync } from 'node:fs';

const snapshotUrl = new URL('./philippine-locations.json', import.meta.url);

export const readLocationSnapshot = () => JSON.parse(readFileSync(snapshotUrl, 'utf8'));

const barangayKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+\(pob\.\)$/, '');

async function createLocationTables(knex) {
  if (!(await knex.schema.hasTable('regions'))) {
    await knex.schema.createTable('regions', (table) => {
      table.string('code', 20).primary();
      table.string('name', 100).notNullable();
      table.string('island', 40).notNullable();
      table.integer('sort_order').notNullable();
    });
  }
  if (!(await knex.schema.hasTable('provinces'))) {
    await knex.schema.createTable('provinces', (table) => {
      table.string('name', 100).primary();
      table.string('region_code', 20).notNullable().references('regions.code');
      table.string('hub_city', 100).notNullable();
      table.string('psgc_code', 20).nullable();
    });
  }
  if (!(await knex.schema.hasTable('cities'))) {
    await knex.schema.createTable('cities', (table) => {
      table.integer('id').primary();
      table.string('province_name', 100).notNullable().references('provinces.name');
      table.string('name', 100).notNullable();
      table.string('psgc_code', 20).nullable();
      table.specificType('latitude', 'double precision').nullable();
      table.specificType('longitude', 'double precision').nullable();
      table.unique(['province_name', 'name']);
    });
  }
  if (!(await knex.schema.hasTable('barangays'))) {
    await knex.schema.createTable('barangays', (table) => {
      table.integer('id').primary();
      table.integer('city_id').notNullable().references('cities.id').onDelete('CASCADE');
      table.string('name', 100).notNullable();
      table.index(['city_id']);
    });
  }
}

export async function initializeLocations(knex) {
  await createLocationTables(knex);
  if (await knex('regions').first()) return;

  const snapshot = readLocationSnapshot();
  const provinces = [];
  const cities = [];
  const barangays = [];
  for (const province of snapshot.provinces) {
    provinces.push({ name: province.name, region_code: province.region, hub_city: province.hubCity, psgc_code: province.code });
    for (const city of province.municipalities) {
      const cityId = cities.length + 1;
      cities.push({
        id: cityId,
        province_name: province.name,
        name: city.name,
        psgc_code: city.code,
        latitude: city.latitude ?? null,
        longitude: city.longitude ?? null
      });
      for (const name of city.barangays) barangays.push({ id: barangays.length + 1, city_id: cityId, name });
    }
  }

  await knex.transaction(async (trx) => {
    await trx('regions').insert(snapshot.regions.map((region, index) => ({
      code: region.code,
      name: region.name,
      island: region.island,
      sort_order: index + 1
    })));
    for (const [table, rows] of [['provinces', provinces], ['cities', cities], ['barangays', barangays]]) {
      await trx.batchInsert(table, rows, 100);
    }
  });
}

export async function findProvince(knex, name) {
  if (!name) return null;
  const province = await knex('provinces')
    .join('regions', 'provinces.region_code', 'regions.code')
    .where({ 'provinces.name': name })
    .select({
      name: 'provinces.name',
      region: 'regions.code',
      island: 'regions.island',
      hubCity: 'provinces.hub_city'
    })
    .first();
  return province || null;
}

export const listProvinceNames = (knex) => knex('provinces').orderBy('name').pluck('name');

export async function listCityNames(knex, province) {
  const names = await knex('cities').where({ province_name: province }).orderBy('id').pluck('name');
  return names.length ? names : null;
}

export async function listBarangayNames(knex, province, city) {
  const record = await knex('cities').where({ province_name: province, name: city }).first('id');
  if (!record) return null;
  return knex('barangays').where({ city_id: record.id }).orderBy('id').pluck('name');
}

export async function isOfficialLocation(knex, { province, city, barangay }) {
  const names = await listBarangayNames(knex, province || '', city || '');
  return Boolean(names?.some((name) => barangayKey(name) === barangayKey(barangay)));
}

export async function listRegionTree(knex) {
  const [regions, provinces, coordinates] = await Promise.all([
    knex('regions').orderBy('sort_order'),
    knex('provinces').orderBy('name'),
    knex('cities')
      .whereNotNull('latitude')
      .select({ province: 'province_name', city: 'name', latitude: 'latitude', longitude: 'longitude' })
  ]);
  return {
    regions: regions.map((region) => ({
      code: region.code,
      name: region.name,
      island: region.island,
      provinces: provinces
        .filter((province) => province.region_code === region.code)
        .map((province) => ({ name: province.name, hubCity: province.hub_city }))
    })),
    coordinates
  };
}
