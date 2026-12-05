export function normalizeHashId(hash: string): string | null {
  const trimmed = hash.trim();
  if (!trimmed) return null;
  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  return withoutHash.length > 0 ? withoutHash : null;
}

export interface ParsedNavigationTarget {
  pathname: string;
  hashId: string | null;
}

export function resolveNavigationTarget(target: string): ParsedNavigationTarget {
  const trimmed = target.trim();
  if (!trimmed) {
    return { pathname: '/', hashId: null };
  }
  const hashIndex = trimmed.indexOf('#');
  if (hashIndex === -1) {
    return {
      pathname: trimmed.startsWith('/') ? trimmed : `/${trimmed}`,
      hashId: null,
    };
  }
  const rawPath = trimmed.slice(0, hashIndex);
  const rawHash = trimmed.slice(hashIndex);
  return {
    pathname: rawPath.length > 0 ? rawPath : '/',
    hashId: normalizeHashId(rawHash),
  };
}

export function isNavLinkActive(
  linkTo: string,
  currentPathname: string,
  currentHash: string,
): boolean {
  const target = resolveNavigationTarget(linkTo);
  if (target.hashId) {
    return (
      currentPathname === target.pathname &&
      normalizeHashId(currentHash) === target.hashId
    );
  }
  return currentPathname === target.pathname;
}
