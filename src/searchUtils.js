const REGION_NUMBERS = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
  XIII: 13
};

export function normalizeRegionSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\bregion\s+(xiii|xii|xi|ix|viii|vii|vi|iv|v|iii|ii|i|x)(?:\s*-\s*([ab]))?\b/gi, (_, roman, suffix = '') => (
      `region ${REGION_NUMBERS[roman.toUpperCase()]}${suffix}`
    ))
    .replace(/\bregion\s+(0*\d{1,2})\s*-\s*([ab])\b/gi, (_, number, suffix) => (
      `region ${Number(number)}${suffix.toLowerCase()}`
    ));
}
