export const readPinnedThreadIds = (storageKey, storage = window.localStorage) => {
  try {
    const parsed = JSON.parse(storage.getItem(storageKey) || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

export const savePinnedThreadIds = (storageKey, threadIds, storage = window.localStorage) => {
  storage.setItem(storageKey, JSON.stringify(threadIds));
};
