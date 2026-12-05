const STREET_WORDS = new Set([
  'st', 'street', 'rd', 'road', 'ave', 'avenue', 'blvd', 'boulevard', 'drive', 'dr', 'lane', 'highway', 'hwy',
  'extension', 'ext'
]);
// A place name followed by one of these is part of a street, village or building name.
const NAME_SUFFIX_WORDS = new Set([
  ...STREET_WORDS,
  'village', 'subdivision', 'subd', 'compound', 'building', 'bldg', 'tower', 'residences', 'heights', 'homes',
  'phase', 'hall'
]);

const words = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/\(pob\.\)/g, ' ')
  .split(/[^a-z0-9]+/)
  .filter(Boolean);

const normalize = (value) => words(value).join(' ');
const baseName = (value) => normalize(value).replace(/^city of | city$/g, '');

function groupByBaseName(places) {
  const groups = new Map();
  for (const place of places) {
    const base = baseName(place.name);
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(place);
  }
  return groups;
}

// "Quezon City" prefers the city officially called that over towns named just "Quezon".
function citiesWrittenAs(cities, base) {
  const matches = cities.get(base) || [];
  const exact = matches.filter((city) => normalize(city.name) === `${base} city`);
  return exact.length ? exact : matches;
}

// The places a run of words can refer to, given where it sits in its part of the address.
function placesNamedBy(phrase, { wholePart, afterStreet }, { provinces, cities }) {
  const city = /^city of (.+)$/.exec(phrase)?.[1] ?? /^(.+) city$/.exec(phrase)?.[1];
  if (city) return { places: citiesWrittenAs(cities, city), bare: false };

  const province = /^province of (.+)$/.exec(phrase)?.[1] ?? /^(.+) province$/.exec(phrase)?.[1];
  if (province) return { places: provinces.get(province) || [], bare: false };

  const town = wholePart && (/^(?:municipality|town) of (.+)$/.exec(phrase)?.[1] ?? /^(.+) (?:municipality|town)$/.exec(phrase)?.[1]);
  if (town) return { places: cities.get(town) || [], bare: false };

  if (!wholePart && !afterStreet) return { places: [], bare: true };
  return { places: [...(provinces.get(phrase) || []), ...(cities.get(phrase) || [])], bare: true };
}

function mentionsIn(part, index) {
  const tokens = words(part);
  if (/^\d{4}$/.test(tokens.at(-1))) tokens.pop();

  const mentions = [];
  for (let start = 0; start < tokens.length; start += 1) {
    for (let end = start + 1; end <= tokens.length; end += 1) {
      if (NAME_SUFFIX_WORDS.has(tokens[end])) continue;
      const position = {
        wholePart: start === 0 && end === tokens.length,
        afterStreet: end === tokens.length && STREET_WORDS.has(tokens[start - 1])
      };
      const found = placesNamedBy(tokens.slice(start, end).join(' '), position, index);
      if (found.places.length) mentions.push({ start, end, ...found });
    }
  }

  // "San Jose del Monte" must not also count as a mention of "San Jose".
  return mentions.filter((mention) => !mentions.some((other) =>
    other !== mention && other.start <= mention.start && other.end >= mention.end));
}

export function findAddressLocationMismatch({ address, barangay, city, province }, { provinces, cities }) {
  const index = {
    provinces: groupByBaseName(provinces.map((name) => ({ name, isProvince: true }))),
    cities: groupByBaseName(cities)
  };
  const ownBarangay = baseName(barangay);
  const isExpected = (place) => (place.isProvince ? place.name : place.province) === province;

  for (const part of String(address || '').split(/[,;\n]/)) {
    for (const { places, bare } of mentionsIn(part, index)) {
      if (places.some((place) => isExpected(place) || (bare && baseName(place.name) === ownBarangay))) continue;
      const [place] = places;
      return place.isProvince
        ? `The delivery address mentions ${place.name}, but the selected province is ${province}. Please correct the address or province.`
        : `The delivery address mentions ${place.name}, but the selected city is ${city}. Please correct the address or city.`;
    }
  }
  return '';
}
