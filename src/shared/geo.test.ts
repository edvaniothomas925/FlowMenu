import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerPinMapsUrl,
  buildGoogleMapsDirectionsUrl,
  calculateDistanceKm,
  formatDistancePt,
  parseRepeatOrderItemsParam,
  serializeRepeatOrderItemsParam,
} from './geo.ts';

test('calculateDistanceKm computes Haversine distance accurately in Angola and rejects invalid coords', () => {
  // Luanda center (-8.8383, 13.2344) to Talatona (-8.9186, 13.1955) ~ 9.9 km
  const km = calculateDistanceKm(-8.8383, 13.2344, -8.9186, 13.1955);
  assert.ok(km !== null && km > 8 && km < 12);
  assert.equal(calculateDistanceKm(-8.8383, 13.2344, -8.8383, 13.2344), 0);
  assert.equal(calculateDistanceKm(120, 13.2, -8.8, 13.2), null);
});

test('formatDistancePt formats meters and kilometers in Portuguese notation', () => {
  assert.equal(formatDistancePt(0.43), '450 m');
  assert.equal(formatDistancePt(1.37), '1,4 km');
  assert.equal(formatDistancePt(14.8), '15 km');
});

test('buildGoogleMapsDirectionsUrl prioritizes safe custom URLs, then GPS, then address query', () => {
  assert.equal(
    buildGoogleMapsDirectionsUrl({
      googleMapsUrl: 'javascript:alert(1)',
      latitude: -8.8383,
      longitude: 13.2344,
    }),
    'https://www.google.com/maps/search/?api=1&query=-8.838300,13.234400',
  );
  assert.equal(
    buildGoogleMapsDirectionsUrl({
      googleMapsUrl: 'https://maps.google.com/?q=Talatona',
      latitude: -8.8383,
      longitude: 13.2344,
    }),
    'https://maps.google.com/?q=Talatona',
  );
  assert.equal(
    buildGoogleMapsDirectionsUrl({
      name: 'Cantina Baía',
      neighborhood: 'Maianga',
      city: 'Luanda',
    }),
    'https://www.google.com/maps/search/?api=1&query=Cantina%20Ba%C3%ADa%2C%20Maianga%2C%20Luanda',
  );
  assert.equal(buildCustomerPinMapsUrl(-95, 13), null);
});

test('parseRepeatOrderItemsParam and serializeRepeatOrderItemsParam round-trip valid UUID items safely', () => {
  const id1 = '2fea7ea4-56c8-42fa-a0d0-ca15a4963231';
  const id2 = '4b86bb90-3a5d-486a-b429-1df398ca1775';
  const serialized = serializeRepeatOrderItemsParam([
    { productId: id1, quantity: 2 },
    { productId: null, quantity: 1 },
    { productId: id2, quantity: 150 },
  ]);
  assert.equal(serialized, `${id1}:2,${id2}:99`);
  assert.deepEqual(parseRepeatOrderItemsParam(`${serialized},invalid:3,${id1}:5`), [
    { productId: id1, quantity: 2 },
    { productId: id2, quantity: 99 },
  ]);
});

test('parseRepeatOrderItemsParam and serializeRepeatOrderItemsParam preserve selectedOptionIds', () => {
  const id1 = '2fea7ea4-56c8-42fa-a0d0-ca15a4963231';
  const serialized = serializeRepeatOrderItemsParam([
    { productId: id1, quantity: 2, selectedOptionIds: ['opt_b', 'opt_a'] },
    { productId: id1, quantity: 1, selectedOptionIds: ['opt_c'] },
  ]);
  assert.equal(serialized, `${id1}:2:opt_a+opt_b,${id1}:1:opt_c`);
  assert.deepEqual(parseRepeatOrderItemsParam(serialized), [
    { productId: id1, quantity: 2, selectedOptionIds: ['opt_a', 'opt_b'] },
    { productId: id1, quantity: 1, selectedOptionIds: ['opt_c'] },
  ]);
});

