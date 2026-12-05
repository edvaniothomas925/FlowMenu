import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acquireScrollLockState,
  computeScrollbarGap,
  createInitialScrollLockState,
  parsePixelPadding,
  releaseScrollLockState,
} from './scrollLock.ts';
import type { ScrollLockSnapshot } from './scrollLock.ts';

function makeSnapshot(scrollY: number, scrollbarGap = 15): ScrollLockSnapshot {
  return {
    scrollX: 0,
    scrollY,
    scrollbarCompensationPx: scrollbarGap,
    styles: {
      htmlOverflow: '',
      htmlOverscrollBehavior: '',
      htmlScrollBehavior: '',
      bodyOverflow: '',
      bodyOverscrollBehavior: '',
      bodyPosition: '',
      bodyTop: '',
      bodyLeft: '',
      bodyRight: '',
      bodyWidth: '',
      bodyPaddingRight: '',
    },
  };
}

test('computeScrollbarGap calculates non-negative viewport scrollbar gap', () => {
  assert.equal(computeScrollbarGap(1440, 1425), 15);
  assert.equal(computeScrollbarGap(390, 390), 0);
  assert.equal(computeScrollbarGap(1000, 1010), 0);
});

test('parsePixelPadding handles pixel strings and empty values safely', () => {
  assert.equal(parsePixelPadding('16px'), 16);
  assert.equal(parsePixelPadding(''), 0);
  assert.equal(parsePixelPadding('auto'), 0);
});

test('acquire and release handle single modal lifecycle preserving scrollY', () => {
  const initial = createInitialScrollLockState();
  const acquired = acquireScrollLockState(initial, 'product-edit', () => makeSnapshot(740, 15));

  assert.equal(acquired.shouldApplyDomLock, true);
  assert.equal(acquired.snapshot.scrollY, 740);
  assert.deepEqual(acquired.nextState.activeTokens, ['product-edit']);

  const released = releaseScrollLockState(acquired.nextState, 'product-edit');
  assert.equal(released.shouldRestoreDom, true);
  assert.equal(released.snapshotToRestore?.scrollY, 740);
  assert.deepEqual(released.nextState.activeTokens, []);
  assert.equal(released.nextState.snapshot, null);
});

test('stacked modals keep original scrollY locked until the final modal closes', () => {
  const s0 = createInitialScrollLockState();
  const a1 = acquireScrollLockState(s0, 'drawer', () => makeSnapshot(620, 15));
  assert.equal(a1.shouldApplyDomLock, true);

  // Second modal opens while body is fixed (window.scrollY would read 0 if recaptured!)
  let secondCaptureCalled = false;
  const a2 = acquireScrollLockState(a1.nextState, 'confirm', () => {
    secondCaptureCalled = true;
    return makeSnapshot(0, 0);
  });
  assert.equal(secondCaptureCalled, false);
  assert.equal(a2.shouldApplyDomLock, false);
  assert.equal(a2.snapshot.scrollY, 620);

  // Closing second modal must NOT unlock document scroll yet
  const r1 = releaseScrollLockState(a2.nextState, 'confirm');
  assert.equal(r1.shouldRestoreDom, false);
  assert.equal(r1.snapshotToRestore, null);
  assert.deepEqual(r1.nextState.activeTokens, ['drawer']);

  // Closing first modal restores original 620px scrollY
  const r2 = releaseScrollLockState(r1.nextState, 'drawer');
  assert.equal(r2.shouldRestoreDom, true);
  assert.equal(r2.snapshotToRestore?.scrollY, 620);
  assert.deepEqual(r2.nextState.activeTokens, []);
});

test('duplicate acquire or releasing unknown token is a safe no-op', () => {
  const s0 = createInitialScrollLockState();
  const a1 = acquireScrollLockState(s0, 'modal-a', () => makeSnapshot(120, 0));
  const aDup = acquireScrollLockState(a1.nextState, 'modal-a', () => makeSnapshot(0, 0));

  assert.equal(aDup.shouldApplyDomLock, false);
  assert.deepEqual(aDup.nextState.activeTokens, ['modal-a']);

  const rUnknown = releaseScrollLockState(aDup.nextState, 'modal-b');
  assert.equal(rUnknown.shouldRestoreDom, false);
  assert.deepEqual(rUnknown.nextState.activeTokens, ['modal-a']);
});
