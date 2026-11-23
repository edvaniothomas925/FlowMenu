import test from 'node:test';
import assert from 'node:assert/strict';
import { parseServerEnv } from './env.ts';

test('parseServerEnv flags missing DATABASE_URL without throwing', () => {
  const config = parseServerEnv({
    NODE_ENV: 'development',
    PORT: '3000',
  });

  assert.equal(config.port, 3000);
  assert.equal(config.databaseConfigured, false);
  assert.equal(config.databaseUrl, null);
  assert.match(config.databaseValidationMessage ?? '', /DATABASE_URL/);
});

test('parseServerEnv rejects placeholder DATABASE_URL from .env.example', () => {
  const config = parseServerEnv({
    DATABASE_URL: 'postgresql://USER:PASSWORD@HOST-pooler.region.aws.neon.tech/flowmenu?sslmode=require',
  });

  assert.equal(config.databaseConfigured, false);
  assert.match(config.databaseValidationMessage ?? '', /exemplo/);
});

test('parseServerEnv accepts valid Neon PostgreSQL URL', () => {
  const config = parseServerEnv({
    NODE_ENV: 'production',
    PORT: '4000',
    APP_URL: 'https://flowmenu.vercel.app',
    DATABASE_URL: 'postgresql://neondb_owner:secret@ep-demo.eu-west-2.aws.neon.tech/flowmenu?sslmode=require',
  });

  assert.equal(config.nodeEnv, 'production');
  assert.equal(config.port, 4000);
  assert.equal(config.databaseConfigured, true);
  assert.equal(config.databaseValidationMessage, null);
});
