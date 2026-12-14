const CART_STORAGE_PREFIX = 'ebaligya-cart-v1:';
const LEGACY_CART_KEY = 'ebaligya-cart';

export const getCartStorageKey = (userId) => `${CART_STORAGE_PREFIX}${userId || 'guest'}`;

const parseCart = (serialized) => {
  try {
    const parsed = JSON.parse(serialized || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && item.id != null && Number(item.quantity) > 0)
      : [];
  } catch {
    return [];
  }
};

export const readCart = (userId, storage = {}) => {
  try {
    const localStorage = storage.localStorage || window.localStorage;
    const savedCart = localStorage.getItem(getCartStorageKey(userId));
    if (savedCart !== null) return parseCart(savedCart);
    if (!userId) {
      const sessionStorage = storage.sessionStorage || window.sessionStorage;
      return parseCart(sessionStorage.getItem(LEGACY_CART_KEY));
    }
  } catch {
    return [];
  }

  return [];
};

export const saveCart = (userId, cart, storage = window.localStorage) => {
  storage.setItem(getCartStorageKey(userId), JSON.stringify(cart));
};

export const clearLegacyCart = (storage = window.sessionStorage) => {
  storage.removeItem(LEGACY_CART_KEY);
};

export const mergeCarts = (accountCart, guestCart) => {
  const merged = accountCart.map((item) => ({ ...item }));

  guestCart.forEach((guestItem) => {
    const existing = merged.find((item) => String(item.id) === String(guestItem.id));
    if (existing) {
      existing.quantity = Number(existing.quantity) + Number(guestItem.quantity);
    } else {
      merged.push({ ...guestItem });
    }
  });

  return merged;
};
