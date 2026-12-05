export async function assignUnownedRegionalProducts(trx, region, sellerUserId, storeName) {
  const products = await trx('products')
    .whereIn('province', trx('provinces').where({ region_code: region }).select('name'))
    .whereNull('seller_user_id')
    .whereNot('id', 'like', 'demo-product-%')
    .orderBy('name');

  for (const product of products) {
    const changes = { seller_user_id: sellerUserId };
    if (storeName && !product.maker) changes.maker = product.maker = storeName;
    await trx('products')
      .where({ id: product.id })
      .whereNull('seller_user_id')
      .update(changes);
  }

  return products;
}
