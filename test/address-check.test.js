import test from 'node:test';
import assert from 'node:assert/strict';
import { findAddressLocationMismatch } from '../server/address-check.js';
import { readLocationSnapshot } from '../server/locations.js';

const snapshot = readLocationSnapshot();
const places = {
  provinces: snapshot.provinces.map((province) => province.name),
  cities: snapshot.provinces.flatMap((province) =>
    province.municipalities.map((city) => ({ name: city.name, province: province.name })))
};

const check = (address, city, province, barangay = 'Poblacion') =>
  findAddressLocationMismatch({ address, barangay, city, province }, places);

const inMalolos = (address, barangay) => check(address, 'Malolos City', 'Bulacan', barangay);

test('streets, villages and buildings named after places are accepted', () => {
  assert.equal(inMalolos('12 Rizal Street'), '');
  assert.equal(check('45 Quezon Avenue', 'Quezon City', 'Metro Manila'), '');
  assert.equal(check('7 Mabini St', 'Lipa City', 'Batangas'), '');
  assert.equal(check('88 Roxas Boulevard', 'Manila', 'Metro Manila'), '');
  assert.equal(inMalolos('12 Quezon City Road'), '');
  assert.equal(inMalolos('3 Villa Aurora'), '');
});

test('the selected places and other cities of the province can be written in the street address', () => {
  assert.equal(check('5 Kalayaan Road, Quezon City', 'Quezon City', 'Metro Manila'), '');
  assert.equal(check('Purok 2, Isabela City', 'Isabela City', 'Basilan'), '');
  assert.equal(check('Purok 2, Cebu City 6000', 'Cebu City', 'Cebu'), '');
  assert.equal(check('Unit 8 Ayala Ave Makati', 'Pasig', 'Metro Manila'), '');
  assert.equal(inMalolos('14 Rizal St Malolos City, Province of Bulacan'), '');
});

test('a barangay that shares its name with another city is accepted', () => {
  assert.equal(inMalolos('Blk 3, San Jose, Malolos', 'San Jose'), '');
});

test('a part naming another province is reported', () => {
  assert.match(inMalolos('12 Sampaguita St, Cebu City'), /mentions Cebu/);
  assert.match(inMalolos('Poblacion Proper, Province of Batangas 4200'), /mentions Batangas, but the selected province is Bulacan/);
  assert.match(inMalolos('Poblacion Proper, Batangas'), /mentions Batangas/);
});

test('a part naming a city outside the selected province is reported', () => {
  assert.match(inMalolos('22 Ayala Ave, Makati'), /mentions Makati, but the selected city is Malolos City/);
  assert.match(inMalolos('22 Ayala Ave, City of Makati 1200'), /mentions Makati/);
  assert.match(inMalolos('PARAÑAQUE CITY'), /mentions Parañaque/);
});

test('a city written inside a longer part is reported', () => {
  assert.match(inMalolos('22 Ayala Ave Makati'), /mentions Makati/);
  assert.match(inMalolos('Unit 4 Makati City near the market'), /mentions Makati/);
  assert.match(inMalolos('5 Mabini St Quezon City'), /mentions Quezon City/);
});

test('"City" tells a city apart from a province with the same name', () => {
  assert.match(check('Quezon City', 'Lucena City', 'Quezon'), /mentions Quezon City/);
  assert.equal(check('Lucena City, Quezon', 'Lucena City', 'Quezon'), '');
});

test('the longest place name in the address is the one compared', () => {
  assert.equal(inMalolos('City of San Jose del Monte'), '');
  assert.match(check('12 Mabini St San Jose del Monte', 'Cebu City', 'Cebu'), /mentions San Jose del Monte City/);
});
