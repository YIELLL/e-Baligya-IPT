const PRODUCT_HASH = /^#product\/(.+)$/;

export const productHash = (id) => `#product/${encodeURIComponent(id)}`;

export function productIdFromHash(hash) {
  const match = PRODUCT_HASH.exec(String(hash || ''));
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return '';
  }
}

export const purchasableQuantity = (stock, inCart) => Math.max(0, stock - inCart);

export function clampQuantity(value, max) {
  if (max <= 0) return 0;
  const quantity = Math.floor(Number(value));
  return Number.isFinite(quantity) && quantity >= 1 ? Math.min(quantity, max) : 1;
}
