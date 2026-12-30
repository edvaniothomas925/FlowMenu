import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isNavLinkActive,
  normalizeHashId,
  resolveNavigationTarget,
} from './navigation.ts';

test('normalizeHashId extracts section identifier cleanly', () => {
  assert.equal(normalizeHashId('#planos'), 'planos');
  assert.equal(normalizeHashId('como-funciona'), 'como-funciona');
  assert.equal(normalizeHashId('#'), null);
  assert.equal(normalizeHashId('   '), null);
});

test('resolveNavigationTarget parses route paths and hash targets', () => {
  assert.deepEqual(resolveNavigationTarget('/explorar'), {
    pathname: '/explorar',
    hashId: null,
  });
  assert.deepEqual(resolveNavigationTarget('/#planos'), {
    pathname: '/',
    hashId: 'planos',
  });
  assert.deepEqual(resolveNavigationTarget('#como-funciona'), {
    pathname: '/',
    hashId: 'como-funciona',
  });
  assert.deepEqual(resolveNavigationTarget('/'), {
    pathname: '/',
    hashId: null,
  });
});

test('isNavLinkActive accurately matches route and hash links', () => {
  assert.equal(isNavLinkActive('/explorar', '/explorar', ''), true);
  assert.equal(isNavLinkActive('/explorar', '/', ''), false);
  assert.equal(isNavLinkActive('/#planos', '/', '#planos'), true);
  assert.equal(isNavLinkActive('/#planos', '/explorar', '#planos'), false);
  assert.equal(isNavLinkActive('/#como-funciona', '/', ''), false);
});
