import assert from 'node:assert/strict';
import test from 'node:test';
import { optimizeImageUrl } from './media.ts';

test('optimizeImageUrl adds f_auto,q_auto:eco,w_<width>,c_limit to Cloudinary upload URLs', () => {
  const input = 'https://res.cloudinary.com/demo/image/upload/v1700000000/flowmenu/dish.jpg';
  const result = optimizeImageUrl(input, { width: 480 });
  assert.equal(
    result,
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:eco,w_480,c_limit/v1700000000/flowmenu/dish.jpg',
  );
});

test('optimizeImageUrl preserves existing Cloudinary transforms without duplicating', () => {
  const input = 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_800/v1/dish.jpg';
  assert.equal(optimizeImageUrl(input, { width: 480 }), input);
});

test('optimizeImageUrl leaves non-Cloudinary or invalid URLs untouched', () => {
  const external = 'https://images.example.com/menu/dish.png';
  assert.equal(optimizeImageUrl(external, { width: 480 }), external);
  assert.equal(optimizeImageUrl('', { width: 480 }), undefined);
  assert.equal(optimizeImageUrl(null, { width: 480 }), undefined);
});

test('optimizeImageUrl clamps width and supports quality preset', () => {
  const input = 'https://res.cloudinary.com/demo/image/upload/flowmenu/cover.png';
  const result = optimizeImageUrl(input, { width: 99999, quality: 'auto:good' });
  assert.equal(
    result,
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:good,w_2000,c_limit/flowmenu/cover.png',
  );
});
