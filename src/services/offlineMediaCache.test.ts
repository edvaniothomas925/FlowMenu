import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectDashboardImageUrls,
  collectDirectoryImageUrls,
  collectPublicMenuImageUrls,
  OFFLINE_IMAGES_CACHE_NAME,
  prewarmOfflineImages,
  resetOfflineImagePrewarmMemory,
} from './offlineMediaCache.ts';
import type { PublicMenuResponse } from '../types/menu.ts';

test('collectPublicMenuImageUrls collects cover, logo, and dish URLs with rendered optimize widths', () => {
  const sampleMenu = {
    restaurant: {
      id: 'r1',
      name: 'Kwanza Grill',
      slug: 'kwanza-grill',
      description: null,
      logoUrl: '/demo/kwanza-grill-logo.jpg',
      coverUrl: 'https://res.cloudinary.com/demo/image/upload/v1/flowmenu/cover.jpg',
    },
    categories: [
      {
        id: 'c1',
        name: 'Pratos',
        description: null,
        sortOrder: 0,
        products: [
          {
            id: 'p1',
            categoryId: 'c1',
            name: 'Mufete',
            description: null,
            priceKz: 8500,
            promoPriceKz: null,
            promoLabel: null,
            optionsJson: [],
            imageUrl: '/demo/mufete-cacusso.jpg',
            isAvailable: true,
            isFeatured: true,
            sortOrder: 0,
          },
          {
            id: 'p2',
            categoryId: 'c1',
            name: 'Unsafe',
            description: null,
            priceKz: 1000,
            promoPriceKz: null,
            promoLabel: null,
            optionsJson: [],
            imageUrl: 'javascript:alert(1)',
            isAvailable: true,
            isFeatured: false,
            sortOrder: 1,
          },
        ],
      },
    ],
  } as unknown as PublicMenuResponse;

  const urls = collectPublicMenuImageUrls(sampleMenu);
  assert.deepEqual(urls, [
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:good,w_1200,c_limit/v1/flowmenu/cover.jpg',
    '/demo/kwanza-grill-logo.jpg',
    '/demo/mufete-cacusso.jpg',
  ]);
});

test('collectDirectoryImageUrls and collectDashboardImageUrls deduplicate valid image URLs', () => {
  const dirUrls = collectDirectoryImageUrls([
    {
      id: 'r1',
      name: 'Café Baía',
      slug: 'cafe-baia',
      description: null,
      logoUrl: '/demo/cafe-baia-logo.jpg',
      coverUrl: '/demo/cafe-baia-cover.jpg',
      distanceKm: null,
      isSponsored: false,
      ratingAvg: null,
      reviewCount: 0,
      theme: { primaryColor: '#0B3B2B', accentColor: '#16A34A' },
      settings: {
        city: 'Luanda',
        neighborhood: 'Ingombota',
        address: null,
        latitude: null,
        longitude: null,
        googleMapsUrl: null,
        openingHours: null,
        estimatedPrepMinutes: null,
        deliveryFeeKz: null,
        isOpenNow: true,
        acceptsDelivery: false,
        loyaltyEnabled: false,
      },
      publishedProductCount: 4,
      featuredProducts: [],
    },
  ]);
  assert.deepEqual(dirUrls, ['/demo/cafe-baia-cover.jpg', '/demo/cafe-baia-logo.jpg']);

  const dashUrls = collectDashboardImageUrls(
    [
      {
        logoUrl: '/demo/cafe-baia-logo.jpg',
        coverUrl: '/demo/cafe-baia-cover.jpg',
      },
    ],
    [
      {
        imageUrl: '/demo/cafe-baia-logo.jpg', // Duplicate intentionally
      },
    ],
  );
  assert.deepEqual(dashUrls, ['/demo/cafe-baia-logo.jpg', '/demo/cafe-baia-cover.jpg']);
});

test('prewarmOfflineImages caches uncached images into CacheStorage and skips duplicates', async () => {
  resetOfflineImagePrewarmMemory();
  const stored = new Map<string, Response>();
  let fetchCalls = 0;

  const mockCache = {
    match: async (req: RequestInfo | URL) => stored.get(String(req)),
    put: async (req: RequestInfo | URL, res: Response) => {
      stored.set(String(req), res);
    },
  } as unknown as Cache;

  const mockCaches = {
    open: async (name: string) => {
      assert.equal(name, OFFLINE_IMAGES_CACHE_NAME);
      return mockCache;
    },
  } as unknown as CacheStorage;

  const mockFetch = (async () => {
    fetchCalls += 1;
    return new Response('img-bytes', { status: 200 });
  }) as unknown as typeof fetch;

  const firstCount = await prewarmOfflineImages(
    ['/demo/mufete-cacusso.jpg', '/demo/mufete-cacusso.jpg', '/demo/kwanza-grill-logo.jpg'],
    {
      cachesObj: mockCaches,
      fetchFn: mockFetch,
      origin: 'http://localhost:3000',
      isOnline: true,
    },
  );
  assert.equal(firstCount, 2);
  assert.equal(fetchCalls, 2);
  assert.equal(stored.has('http://localhost:3000/demo/mufete-cacusso.jpg'), true);

  // Second call for same URLs should skip due to in-memory deduplication
  const secondCount = await prewarmOfflineImages(['/demo/mufete-cacusso.jpg'], {
    cachesObj: mockCaches,
    fetchFn: mockFetch,
    origin: 'http://localhost:3000',
    isOnline: true,
  });
  assert.equal(secondCount, 0);
  assert.equal(fetchCalls, 2);
});

test('prewarmOfflineImages does nothing when offline', async () => {
  resetOfflineImagePrewarmMemory();
  let opened = false;
  const count = await prewarmOfflineImages(['/demo/mufete-cacusso.jpg'], {
    cachesObj: {
      open: async () => {
        opened = true;
        throw new Error('should not open');
      },
    } as unknown as CacheStorage,
    isOnline: false,
  });
  assert.equal(count, 0);
  assert.equal(opened, false);
});
