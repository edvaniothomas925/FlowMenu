import { useEffect, useId } from 'react';
import {
  acquireScrollLockState,
  computeScrollbarGap,
  createInitialScrollLockState,
  parsePixelPadding,
  releaseScrollLockState,
} from '../shared/scrollLock.ts';
import type { ScrollLockManagerState, ScrollLockSnapshot } from '../shared/scrollLock.ts';

let globalScrollLockState: ScrollLockManagerState = createInitialScrollLockState();

function captureDocumentSnapshot(): ScrollLockSnapshot {
  const html = document.documentElement;
  const body = document.body;
  const computedBodyPadding = window.getComputedStyle(body).paddingRight;
  const basePaddingPx = parsePixelPadding(computedBodyPadding);
  const gapPx = computeScrollbarGap(window.innerWidth, html.clientWidth);

  return {
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    scrollbarCompensationPx: gapPx > 0 ? basePaddingPx + gapPx : 0,
    styles: {
      htmlOverflow: html.style.overflow,
      htmlOverscrollBehavior: html.style.overscrollBehavior,
      htmlScrollBehavior: html.style.scrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    },
  };
}

function applyDocumentLock(snapshot: ScrollLockSnapshot): void {
  const html = document.documentElement;
  const body = document.body;

  html.style.overflow = 'hidden';
  html.style.overscrollBehavior = 'none';

  body.style.overflow = 'hidden';
  body.style.overscrollBehavior = 'none';
  body.style.position = 'fixed';
  body.style.top = snapshot.scrollY === 0 ? '0px' : `-${snapshot.scrollY}px`;
  body.style.left = snapshot.scrollX === 0 ? '0px' : `-${snapshot.scrollX}px`;
  body.style.right = '0';
  body.style.width = '100%';

  if (snapshot.scrollbarCompensationPx > 0) {
    body.style.paddingRight = `${snapshot.scrollbarCompensationPx}px`;
  }
}

function restoreDocumentLock(snapshot: ScrollLockSnapshot | null): void {
  if (!snapshot) return;
  const html = document.documentElement;
  const body = document.body;
  const { styles } = snapshot;

  html.style.overflow = styles.htmlOverflow;
  html.style.overscrollBehavior = styles.htmlOverscrollBehavior;

  body.style.overflow = styles.bodyOverflow;
  body.style.overscrollBehavior = styles.bodyOverscrollBehavior;
  body.style.position = styles.bodyPosition;
  body.style.top = styles.bodyTop;
  body.style.left = styles.bodyLeft;
  body.style.right = styles.bodyRight;
  body.style.width = styles.bodyWidth;
  body.style.paddingRight = styles.bodyPaddingRight;

  // Temporarily bypass CSS `scroll-behavior: smooth` so scroll restoration is instantaneous
  html.style.scrollBehavior = 'auto';
  window.scrollTo({
    top: snapshot.scrollY,
    left: snapshot.scrollX,
    behavior: 'auto',
  });
  html.style.scrollBehavior = styles.htmlScrollBehavior;
}

export function useBodyScrollLock(locked: boolean): void {
  const token = useId();

  useEffect(() => {
    if (!locked || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const acquired = acquireScrollLockState(
      globalScrollLockState,
      token,
      captureDocumentSnapshot,
    );
    globalScrollLockState = acquired.nextState;
    if (acquired.shouldApplyDomLock) {
      applyDocumentLock(acquired.snapshot);
    }

    return () => {
      const released = releaseScrollLockState(globalScrollLockState, token);
      globalScrollLockState = released.nextState;
      if (released.shouldRestoreDom) {
        restoreDocumentLock(released.snapshotToRestore);
      }
    };
  }, [locked, token]);
}
