import { readLocationSnapshot } from './locations.js';

const PLACE_TABLES = ['seller_profiles', 'products', 'customer_addresses'];

const cityKey = (name) => String(name || '')
  .toLowerCase()
  .replace(/\(pob\.\)/g, ' ')
  .replace(/\bcity of\b|\bcity\b/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

async function loadCitiesByProvince(knex) {
  const cities = new Map();
  for (const city of await knex('cities').select('province_name', 'name')) {
    if (!cities.has(city.province_name)) cities.set(city.province_name, []);
    cities.get(city.province_name).push(city.name);
  }
  return cities;
}

const officialCity = (names, saved) => {
  if (!saved || names.includes(saved)) return null;
  const matches = names.filter((name) => cityKey(name) === cityKey(saved));
  return matches.length === 1 ? matches[0] : null;
};

async function renameMaguindanao(knex, cities) {
  const merged = cities.get('Maguindanao') || [];
  const northern = cities.get('Maguindanao del Norte') || [];
  for (const table of PLACE_TABLES) {
    await knex(table).where({ province: 'Maguindanao del Sur' }).update({ province: 'Maguindanao' });
    const saved = await knex(table).where({ province: 'Maguindanao del Norte' }).distinct('city').pluck('city');
    for (const city of saved) {
      const stays = northern.some((name) => cityKey(name) === cityKey(city));
      if (!stays && merged.some((name) => cityKey(name) === cityKey(city))) {
        await knex(table).where({ province: 'Maguindanao del Norte', city }).update({ province: 'Maguindanao' });
      }
    }
  }
}

async function useOfficialCitySpellings(knex, cities) {
  for (const table of PLACE_TABLES) {
    for (const { province, city } of await knex(table).distinct('province', 'city')) {
      const name = officialCity(cities.get(province) || [], city);
      if (name) await knex(table).where({ province, city }).update({ city: name });
    }
  }
}

async function fillSampleProducts(knex, catalog, provinces) {
  const samples = new Map(catalog.map((product) => [product.id, product]));
  for (const product of await knex('products').whereIn('id', [...samples.keys()])) {
    const sample = samples.get(product.id);
    const changes = {};
    if (!provinces.has(product.province)) {
      changes.province = sample.province;
    }
    // Only the placeholder is replaced, so a description someone wrote is kept.
    if (product.description === `${product.name} from ${product.province}.`) {
      changes.description = sample.description;
    }
    if (!product.image) changes.image = sample.image;
    if (Object.keys(changes).length) await knex('products').where({ id: product.id }).update(changes);
  }
}

async function dropProductRegionColumns(knex, provinces) {
  if (!(await knex.schema.hasColumn('products', 'region'))) return;

  const { regions } = readLocationSnapshot();
  const hubProvinces = new Map(regions.map((region) => [region.code, region.hubProvince]));
  for (const product of await knex('products').select('id', 'name', 'region', 'province')) {
    if (provinces.has(product.province)) continue;
    const province = hubProvinces.get(product.region);
    if (!province) {
      console.warn(`Product ${product.id} has no recognised province or region ("${product.province}", "${product.region}").`);
      continue;
    }
    await knex('products').where({ id: product.id }).update({ province });
    console.warn(`Product ${product.id} (${product.name}): province "${product.province}" is not official, set to ${province}.`);
  }

  // Dropping the columns in place keeps the rows that reference products; rebuilding the table would not.
  await knex.raw('DROP INDEX IF EXISTS products_status_region_index');
  await knex.raw('ALTER TABLE products DROP COLUMN region');
  await knex.raw('ALTER TABLE products DROP COLUMN island');
  await knex.schema.alterTable('products', (table) => table.index(['status', 'province']));
}

export async function upgradeDatabase(knex, catalog) {
  await knex.transaction(async (trx) => {
    const cities = await loadCitiesByProvince(trx);
    const provinces = new Set(await trx('provinces').pluck('name'));
    await renameMaguindanao(trx, cities);
    await useOfficialCitySpellings(trx, cities);
    await fillSampleProducts(trx, catalog, provinces);
    await dropProductRegionColumns(trx, provinces);
  });
}
