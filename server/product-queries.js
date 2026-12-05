// A product stores only its province; region and island are looked up from it.
export const productsWithLocation = (knex) => knex('products')
  .leftJoin('provinces', 'products.province', 'provinces.name')
  .leftJoin('regions', 'provinces.region_code', 'regions.code')
  .select('products.*', { region: 'regions.code', island: 'regions.island' });
