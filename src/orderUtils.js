const DELIVERY_DAYS = { earliest: 3, latest: 5 };

const shortDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' });

const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const isFinalOrderStatus = (status) => status === 'Delivered' || status === 'Cancelled';

const withoutCitySuffix = (name) => String(name || '').trim().replace(/ city$/i, '');
const placeKey = (name) => withoutCitySuffix(name).toLowerCase();

// The geocoder knows some cities only without the "City" suffix used in saved addresses.
export const placeSearchNames = (name) => [...new Set([String(name || '').trim(), withoutCitySuffix(name)])];

export const isSamePlaceName = (first, second) => placeKey(first) !== '' && placeKey(first) === placeKey(second);

export function toCsvCell(value) {
  let text = String(value ?? '');
  // Spreadsheets run text cells that start with these characters as formulas.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function estimatedArrival(createdAt, status, now = new Date()) {
  if (isFinalOrderStatus(status) || !createdAt) return null;
  const placed = new Date(createdAt);
  if (Number.isNaN(placed.getTime())) return null;
  const start = addDays(placed, DELIVERY_DAYS.earliest);
  const end = addDays(placed, DELIVERY_DAYS.latest);
  if (end < addDays(now, 0)) return null;
  const endText = start.getMonth() === end.getMonth() ? String(end.getDate()) : shortDate.format(end);
  return `${shortDate.format(start)} – ${endText}`;
}
