import test from 'node:test';
import assert from 'node:assert/strict';
import { PH_PROVINCES, validateDeliveryAddress } from '../src/addressUtils.js';

const check = (address, city, province, overrides = {}) => validateDeliveryAddress({
  name: 'Juan Dela Cruz',
  phone: '0917 123 4567',
  email: 'juan@example.test',
  barangay: 'Poblacion',
  address,
  city,
  province,
  ...overrides
});

test('streets named after a city or province are accepted', () => {
  assert.equal(check('12 Rizal Street', 'Malolos City', 'Bulacan'), '');
  assert.equal(check('45 Quezon Avenue', 'Quezon City', 'Metro Manila'), '');
  assert.equal(check('7 Mabini St', 'Lipa City', 'Batangas'), '');
  assert.equal(check('88 Roxas Boulevard', 'Manila', 'Metro Manila'), '');
});

test('the selected city can be repeated in the street address', () => {
  assert.equal(check('5 Kalayaan Road, Quezon City', 'Quezon City', 'Metro Manila'), '');
  assert.equal(check('Purok 2, Isabela City', 'Isabela City', 'Basilan'), '');
  assert.equal(check('Purok 2, Cebu City 6000', 'Cebu City', 'Cebu'), '');
});

test('a barangay that shares its name with another city is accepted', () => {
  assert.equal(check('Blk 3, San Jose, Malolos', 'Malolos City', 'Bulacan', { barangay: 'San Jose' }), '');
});

test('an address naming another province is rejected', () => {
  assert.match(check('12 Sampaguita St, Cebu City', 'Malolos City', 'Bulacan'), /mentions Cebu/);
  assert.match(check('Poblacion Proper, Province of Batangas 4200', 'Malolos City', 'Bulacan'), /mentions Batangas/);
});

test('an address naming a city outside the selected province is rejected', () => {
  assert.match(check('22 Ayala Ave, Makati', 'Malolos City', 'Bulacan'), /mentions Makati/);
  assert.match(check('22 Ayala Ave, City of Makati 1200', 'Malolos City', 'Bulacan'), /mentions Makati/);
});

test('missing details and bad contact information are reported', () => {
  assert.match(check('', 'Malolos City', 'Bulacan'), /^Complete the recipient name/);
  assert.match(check('1 Main St', 'Malolos City', 'Bulacan', { phone: '12345' }), /Philippine mobile number/);
  assert.match(check('1 Main St', 'Malolos City', 'Bulacan', { email: 'juan@' }), /valid email address/);
});

test('no city is listed twice within a province', () => {
  const key = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ city$/i, '').toLowerCase();
  for (const [province, cities] of Object.entries(PH_PROVINCES)) {
    const keys = cities.map(key);
    assert.deepEqual(keys.filter((name, index) => keys.indexOf(name) !== index), [], province);
  }
});

test('cities and municipalities are listed under their own province', () => {
  const misplaced = {
    Rizal: ['Pasig'],
    'Davao del Norte': ['Davao del Norte'],
    'Misamis Occidental': ['Misamis Occidental'],
    'Misamis Oriental': ['Lagonlong'],
    'Maguindanao del Sur': ['General Santos City'],
    Palawan: ['Tropical'],
    Leyte: ['Maasin City'],
    Samar: ['Allen', 'Borongan'],
    'Nueva Vizcaya': ['Magdiwang'],
    Pampanga: ['Minantok'],
    'Lanao del Sur': ['Mansaka'],
    'Sultan Kudarat': ['Gulani'],
    Quirino: ['Madela']
  };
  for (const [province, names] of Object.entries(misplaced)) {
    assert.deepEqual(names.filter((name) => PH_PROVINCES[province].includes(name)), [], province);
  }
});
