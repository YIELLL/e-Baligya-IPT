export async function assignUnownedRegionalProducts(trx, region, sellerUserId) {
  const products = await trx('products')
    .where({ region })
    .whereNull('seller_user_id')
    .whereNot('id', 'like', 'demo-product-%')
    .orderBy('name');

  for (const product of products) {
    await trx('products')
      .where({ id: product.id })
      .whereNull('seller_user_id')
      .update({ seller_user_id: sellerUserId });
  }

  return products;
}
