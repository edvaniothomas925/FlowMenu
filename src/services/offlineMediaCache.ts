import { optimizeImageUrl } from '../shared/media.ts';
import { isSafeMediaUrl } from '../shared/validation.ts';
import type {
  PublicDirectoryRestaurant,
  PublicMenuResponse,
} from '../types/menu.ts';

export const OFFLINE_IMAGES_CACHE_NAME = 'flowmenu-images-v2';
const MAX_PREWARM_IMAGES_PER_BATCH = 40;
const prewarmedUrlsInSession = new Set<string>();

function addSafeUrl(target: Set<string>, rawUrl: string | null | undefined, width: number, quality?: 'auto:eco' | 'auto:good') {
  if (!rawUrl || !isSafeMediaUrl(rawUrl)) return;
  const optimized = optimizeImageUrl(rawUrl, quality ? { width, quality } : { width });
  if (optimized) {
    target.add(optimized);
  }
}

export function collectPublicMenuImageUrls(menu: PublicMenuResponse): string[] {
  const urls = new Set<string>();
  addSafeUrl(urls, menu.restaurant.coverUrl, 1200, 'auto:good');
  addSafeUrl(urls, menu.restaurant.logoUrl, 160);

  for (const category of menu.categories) {
    for (const product of category.products) {
      addSafeUrl(urls, product.imageUrl, 480);
    }
  }
  return Array.from(urls);
}

export function collectDirectoryImageUrls(
  restaurants: readonly PublicDirectoryRestaurant[],
): string[] {
  const urls = new Set<string>();
  for (const rest of restaurants) {
    addSafeUrl(urls, rest.coverUrl, 640);
    addSafeUrl(urls, rest.logoUrl, 128);
  }
  return Array.from(urls);
}

export function collectDashboardImageUrls(
  restaurants: readonly { logoUrl?: string | null; coverUrl?: string | null }[],
  products: readonly { imageUrl?: string | null }[] = [],
): string[] {
  const urls = new Set<string>();
  for (const rest of restaurants) {
    addSafeUrl(urls, rest.logoUrl, 160);
    addSafeUrl(urls, rest.coverUrl, 640);
  }
  for (const prod of products) {
    addSafeUrl(urls, prod.imageUrl, 160);
  }
  return Array.from(urls);
}

export function resetOfflineImagePrewarmMemory(): void {
  prewarmedUrlsInSession.clear();
}

export async function prewarmOfflineImages(
  rawUrls: readonly string[],
  deps?: {
    cachesObj?: CacheStorage;
    fetchFn?: typeof fetch;
    origin?: string;
    isOnline?: boolean;
  },
): Promise<number> {
  const isOnline =
    deps?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  if (!isOnline) return 0;

  const cachesApi =
    deps?.cachesObj ?? (typeof window !== 'undefined' && 'caches' in window ? window.caches : undefined);
  const fetchApi =
    deps?.fetchFn ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  const origin =
    deps?.origin ?? (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');

  if (!cachesApi || !fetchApi) return 0;

  const uniquePending = Array.from(
    new Set(
      rawUrls
        .map((url) => url.trim())
        .filter((url) => url.length > 0 && isSafeMediaUrl(url) && !prewarmedUrlsInSession.has(url)),
    ),
  ).slice(0, MAX_PREWARM_IMAGES_PER_BATCH);

  if (uniquePending.length === 0) return 0;

  let cachedCount = 0;
  try {
    const cache = await cachesApi.open(OFFLINE_IMAGES_CACHE_NAME);

    await Promise.all(
      uniquePending.map(async (rawUrl) => {
        try {
          const resolvedUrl = new URL(rawUrl, origin).toString();
          const alreadyCached = await cache.match(resolvedUrl);
          if (alreadyCached) {
            prewarmedUrlsInSession.add(rawUrl);
            return;
          }

          const isSameOrigin = new URL(resolvedUrl).origin === origin;
          let response: Response | null = null;
          try {
            response = await fetchApi(resolvedUrl, {
              mode: isSameOrigin ? 'same-origin' : 'cors',
              credentials: 'omit',
            });
          } catch {
            if (!isSameOrigin) {
              response = await fetchApi(resolvedUrl, {
                mode: 'no-cors',
                credentials: 'omit',
              });
            }
          }

          if (response && (response.ok || response.type === 'opaque')) {
            await cache.put(resolvedUrl, response.clone());
            prewarmedUrlsInSession.add(rawUrl);
            cachedCount += 1;
          }
        } catch {
          // Ignore single-image fetch/quota failures gracefully
        }
      }),
    );
  } catch {
    return cachedCount;
  }

  return cachedCount;
}
