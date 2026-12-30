export interface SavedDocumentStyles {
  htmlOverflow: string;
  htmlOverscrollBehavior: string;
  htmlScrollBehavior: string;
  bodyOverflow: string;
  bodyOverscrollBehavior: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
}

export interface ScrollLockSnapshot {
  scrollX: number;
  scrollY: number;
  scrollbarCompensationPx: number;
  styles: SavedDocumentStyles;
}

export interface ScrollLockManagerState {
  activeTokens: string[];
  snapshot: ScrollLockSnapshot | null;
}

export function createInitialScrollLockState(): ScrollLockManagerState {
  return {
    activeTokens: [],
    snapshot: null,
  };
}

export function computeScrollbarGap(innerWidth: number, clientWidth: number): number {
  if (!Number.isFinite(innerWidth) || !Number.isFinite(clientWidth)) {
    return 0;
  }
  return Math.max(0, Math.round(innerWidth - clientWidth));
}

export function parsePixelPadding(rawPadding: string): number {
  const parsed = Number.parseFloat(rawPadding);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function acquireScrollLockState(
  state: ScrollLockManagerState,
  token: string,
  captureSnapshot: () => ScrollLockSnapshot,
): { nextState: ScrollLockManagerState; shouldApplyDomLock: boolean; snapshot: ScrollLockSnapshot } {
  if (state.activeTokens.includes(token)) {
    const existing = state.snapshot ?? captureSnapshot();
    return {
      nextState: {
        activeTokens: state.activeTokens,
        snapshot: existing,
      },
      shouldApplyDomLock: false,
      snapshot: existing,
    };
  }

  const isFirstLock = state.activeTokens.length === 0;
  const snapshot = isFirstLock
    ? captureSnapshot()
    : (state.snapshot ?? captureSnapshot());

  return {
    nextState: {
      activeTokens: [...state.activeTokens, token],
      snapshot,
    },
    shouldApplyDomLock: isFirstLock,
    snapshot,
  };
}

export function releaseScrollLockState(
  state: ScrollLockManagerState,
  token: string,
): {
  nextState: ScrollLockManagerState;
  shouldRestoreDom: boolean;
  snapshotToRestore: ScrollLockSnapshot | null;
} {
  if (!state.activeTokens.includes(token)) {
    return {
      nextState: state,
      shouldRestoreDom: false,
      snapshotToRestore: null,
    };
  }

  const remaining = state.activeTokens.filter((item) => item !== token);
  if (remaining.length > 0) {
    return {
      nextState: {
        activeTokens: remaining,
        snapshot: state.snapshot,
      },
      shouldRestoreDom: false,
      snapshotToRestore: null,
    };
  }

  return {
    nextState: {
      activeTokens: [],
      snapshot: null,
    },
    shouldRestoreDom: true,
    snapshotToRestore: state.snapshot,
  };
}
