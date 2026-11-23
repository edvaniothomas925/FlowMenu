import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloudinarySignature, getCloudinaryConfig } from './cloudinary.ts';

test('getCloudinaryConfig detects missing vs complete credentials', () => {
  const missing = getCloudinaryConfig({
    CLOUDINARY_CLOUD_NAME: 'flowmenu',
    CLOUDINARY_API_KEY: '',
  });
  assert.equal(missing.configured, false);

  const ready = getCloudinaryConfig({
    CLOUDINARY_CLOUD_NAME: 'flowmenu-ao',
    CLOUDINARY_API_KEY: '123456',
    CLOUDINARY_API_SECRET: 'supersecret',
  });
  assert.equal(ready.configured, true);
  assert.equal(ready.cloudName, 'flowmenu-ao');
});

test('buildCloudinarySignature sorts parameters and produces deterministic 40-char SHA-1 hex', () => {
  const sigA = buildCloudinarySignature(
    { timestamp: 1700000000, folder: 'flowmenu/rest-1/product' },
    'my-secret',
  );
  const sigB = buildCloudinarySignature(
    { folder: 'flowmenu/rest-1/product', timestamp: 1700000000 },
    'my-secret',
  );

  assert.equal(sigA, sigB);
  assert.match(sigA, /^[0-9a-f]{40}$/);
});
