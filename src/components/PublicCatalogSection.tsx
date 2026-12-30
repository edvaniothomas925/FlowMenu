import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Check,
  Clock,
  Crosshair,
  ExternalLink,
  Heart,
  MapPin,
  QrCode,
  Search,
  Share2,
  Star,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  deleteFavoriteRestaurant,
  fetchCustomerFavorites,
  fetchPublicMenusDirectory,
  postAddFavoriteRestaurant,
} from '../services/api.ts';
import {
  collectDirectoryImageUrls,
  prewarmOfflineImages,
} from '../services/offlineMediaCache.ts';
import {
  buildGoogleMapsDirectionsUrl,
  formatDistancePt,
} from '../shared/geo.ts';
import { formatKz } from '../shared/health.ts';
import { optimizeImageUrl } from '../shared/media.ts';
import { hasActiveProductPromo } from '../shared/productOptions.ts';
import type { PublicDirectoryRestaurant } from '../types/menu.ts';

const OFFLINE_DIRECTORY_CACHE_KEY = 'flowmenu:cached-directory:v1';

function readCachedDirectory(): {
  restaurants: PublicDirectoryRestaurant[];
  facets: { cities: string[]; neighborhoods: string[] };
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_DIRECTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      restaurants?: PublicDirectoryRestaurant[];
      facets?: { cities: string[]; neighborhoods: string[] };
    };
    if (!Array.isArray(parsed.restaurants)) return null;
    return {
      restaurants: parsed.restaurants,
      facets: parsed.facets ?? { cities: [], neighborhoods: [] },
    };
  } catch {
    return null;
  }
}

function writeCachedDirectory(
  restaurants: PublicDirectoryRestaurant[],
  facets: { cities: string[]; neighborhoods: string[] },
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      OFFLINE_DIRECTORY_CACHE_KEY,
      JSON.stringify({ restaurants, facets }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

interface PublicCatalogSectionProps {
  onOpenQrScanner: () => void;
  hideHeading?: boolean;
}

type SortOption = 'distance' | 'recent' | 'fee';

export function PublicCatalogSection({
  onOpenQrScanner,
  hideHeading = false,
}: PublicCatalogSectionProps) {
  const { token, isAuthenticated } = useAuth();
  const [restaurants, setRestaurants] = useState<PublicDirectoryRestaurant[]>([]);
  const [facets, setFacets] = useState<{ cities: string[]; neighborhoods: string[] }>({
    cities: [],
    neighborhoods: [],
  });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sort, setSort] = useState<SortOption>('recent');

  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [maxDistanceKm, setMaxDistanceKm] = useState<number | ''>('');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setFavoriteIds(new Set());
      setFavoritesOnly(false);
      return;
    }
    let active = true;
    fetchCustomerFavorites(token)
      .then((res) => {
        if (active) {
          setFavoriteIds(new Set(res.favorites.map((f) => f.restaurantId)));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, token]);

  useEffect(() => {
    const handleOnline = () => {
      setFailedImageUrls(new Set());
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    const hasQueryFilters = Boolean(
      search.trim() || city || neighborhood || deliveryOnly || openOnly || userCoords,
    );
    try {
      const res = await fetchPublicMenusDirectory({
        search: search.trim() || undefined,
        city: city || undefined,
        neighborhood: neighborhood || undefined,
        deliveryOnly,
        openOnly,
        lat: userCoords?.lat,
        lng: userCoords?.lng,
        maxDistanceKm: userCoords && typeof maxDistanceKm === 'number' ? maxDistanceKm : undefined,
        sort: userCoords ? sort : sort === 'distance' ? 'recent' : sort,
      });
      setRestaurants(res.restaurants);
      const nextFacets = res.facets ?? { cities: [], neighborhoods: [] };
      if (res.facets) {
        setFacets(res.facets);
      }
      if (!hasQueryFilters) {
        writeCachedDirectory(res.restaurants, nextFacets);
      }
      void prewarmOfflineImages(collectDirectoryImageUrls(res.restaurants));
    } catch {
      const cached = readCachedDirectory();
      if (cached) {
        const searchLower = search.trim().toLowerCase();
        const filteredCached = cached.restaurants.filter((r) => {
          if (city && r.settings.city !== city) return false;
          if (neighborhood && r.settings.neighborhood !== neighborhood) return false;
          if (deliveryOnly && !r.settings.acceptsDelivery) return false;
          if (openOnly && !r.settings.isOpenNow) return false;
          if (searchLower) {
            const hay = `${r.name} ${r.description ?? ''} ${r.settings.city} ${r.settings.neighborhood ?? ''}`.toLowerCase();
            if (!hay.includes(searchLower)) return false;
          }
          return true;
        });
        setRestaurants(filteredCached);
        setFacets(cached.facets);
      } else {
        setRestaurants([]);
      }
    } finally {
      setLoading(false);
    }
  }, [search, city, neighborhood, deliveryOnly, openOnly, userCoords, maxDistanceKm, sort]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDirectory();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadDirectory]);

  function handleToggleNearMe(): void {
    setGpsError(null);
    if (userCoords) {
      setUserCoords(null);
      setMaxDistanceKm('');
      if (sort === 'distance') {
        setSort('recent');
      }
      return;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsError(
        'O seu navegador não suporta localização GPS. Utilize os filtros de cidade e bairro.',
      );
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setUserCoords({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
        });
        setSort('distance');
        setGpsLoading(false);
      },
      () => {
        setGpsError(
          'Não foi possível obter a sua localização GPS. Seleccione a cidade ou bairro manualmente.',
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  function clearAllFilters(): void {
    setSearch('');
    setCity('');
    setNeighborhood('');
    setDeliveryOnly(false);
    setOpenOnly(false);
    setFavoritesOnly(false);
    setUserCoords(null);
    setMaxDistanceKm('');
    setSort('recent');
    setGpsError(null);
  }

  async function handleToggleFavorite(restaurantId: string): Promise<void> {
    if (!token) return;
    const currentlyFav = favoriteIds.has(restaurantId);
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (currentlyFav) next.delete(restaurantId);
      else next.add(restaurantId);
      return next;
    });
    try {
      if (currentlyFav) {
        await deleteFavoriteRestaurant(token, restaurantId);
      } else {
        await postAddFavoriteRestaurant(token, restaurantId);
      }
    } catch {
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (currentlyFav) next.add(restaurantId);
        else next.delete(restaurantId);
        return next;
      });
    }
  }

  const displayedRestaurants = useMemo(() => {
    if (!favoritesOnly) return restaurants;
    return restaurants.filter((r) => favoriteIds.has(r.id));
  }, [restaurants, favoritesOnly, favoriteIds]);

  const hasActiveFilters = Boolean(
    search ||
      city ||
      neighborhood ||
      deliveryOnly ||
      openOnly ||
      favoritesOnly ||
      userCoords ||
      maxDistanceKm,
  );

  async function handleShareMenu(restaurant: PublicDirectoryRestaurant): Promise<void> {
    const url = `${window.location.origin}/menu/${restaurant.slug}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${restaurant.name} — Cardápio Digital`,
          text: `Veja o cardápio e faça o seu pedido em ${restaurant.name} no FlowMenu.`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard if user cancels or share fails
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(restaurant.slug);
      window.setTimeout(() => {
        setCopiedSlug((prev) => (prev === restaurant.slug ? null : prev));
      }, 2200);
    } catch {
      setCopiedSlug(null);
    }
  }

  return (
    <section
      id="cardapios"
      aria-labelledby={hideHeading ? undefined : 'heading-public-catalog'}
      aria-label={hideHeading ? 'Directório de cardápios publicados' : undefined}
      className="scroll-mt-24 space-y-5"
    >
      {!hideHeading && (
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#16A34A]">
              Descoberta e Proximidade
            </p>
            <h2
              id="heading-public-catalog"
              className="text-2xl sm:text-3xl font-extrabold text-[#0F1F18] tracking-tight"
            >
              Cardápios Publicados em Angola
            </h2>
            <p className="text-sm text-[#475850] max-w-2xl">
              Encontre restaurantes perto de si por GPS, cidade ou bairro e peça directamente — com alertas na sua conta ou de forma rápida sem registo.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenQrScanner}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#EFF3F1] rounded-xl cursor-pointer self-start md:self-auto shrink-0"
          >
            <QrCode className="w-4 h-4 text-[#16A34A]" />
            <span>Ler / Carregar QR Code</span>
          </button>
        </div>
      )}

      <div className="bg-white border border-[#DDE4E0] rounded-2xl p-3.5 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <label htmlFor="catalog-search" className="sr-only">
              Pesquisar restaurantes, pratos, bairros ou cidades
            </label>
            <Search className="w-4 h-4 text-[#556960] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="catalog-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar restaurante, prato, bairro..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl focus:outline-2 focus:outline-[#16A34A]"
            />
          </div>

          <div className="flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto scrollbar-none pb-0.5 sm:pb-0">
            <button
              type="button"
              onClick={handleToggleNearMe}
              disabled={gpsLoading}
              aria-pressed={Boolean(userCoords)}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap active:scale-[0.98] ${
                userCoords
                  ? 'bg-[#16A34A] text-white border-[#16A34A]'
                  : 'bg-white text-[#0B3B2B] border-[#DDE4E0] hover:bg-[#F4F6F5]'
              }`}
            >
              <Crosshair className="w-4 h-4" />
              <span>
                {gpsLoading
                  ? 'A localizar...'
                  : userCoords
                    ? 'Perto de Mim (Activo)'
                    : 'Perto de Mim'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpenOnly((prev) => !prev)}
              aria-pressed={openOnly}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap active:scale-[0.98] ${
                openOnly
                  ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                  : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Abertos Agora</span>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryOnly((prev) => !prev)}
              aria-pressed={deliveryOnly}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap active:scale-[0.98] ${
                deliveryOnly
                  ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                  : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>Com Entrega</span>
            </button>

            {isAuthenticated && favoriteIds.size > 0 && (
              <button
                type="button"
                onClick={() => setFavoritesOnly((prev) => !prev)}
                aria-pressed={favoritesOnly}
                className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap active:scale-[0.98] ${
                  favoritesOnly
                    ? 'bg-[#DC2626] text-white border-[#DC2626]'
                    : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
                }`}
              >
                <Heart className="w-4 h-4" />
                <span>Favoritos ({favoriteIds.size})</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 pt-2 border-t border-[#EEF2F0]">
          <div>
            <label htmlFor="filter-city" className="sr-only">
              Filtrar por cidade ou província
            </label>
            <select
              id="filter-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-xs font-medium bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl text-[#2A3B33]"
            >
              <option value="">Todas as Cidades</option>
              {facets.cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-neighborhood" className="sr-only">
              Filtrar por bairro ou zona
            </label>
            <select
              id="filter-neighborhood"
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-xs font-medium bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl text-[#2A3B33]"
            >
              <option value="">Todos os Bairros / Zonas</option>
              {facets.neighborhoods.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className={userCoords ? '' : 'hidden sm:block'}>
            <label htmlFor="filter-radius" className="sr-only">
              Raio máximo de distância
            </label>
            <select
              id="filter-radius"
              disabled={!userCoords}
              value={maxDistanceKm === '' ? '' : String(maxDistanceKm)}
              onChange={(e) =>
                setMaxDistanceKm(e.target.value ? Number(e.target.value) : '')
              }
              className="w-full min-h-[42px] px-3 py-2 text-xs font-medium bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl text-[#2A3B33] disabled:opacity-50"
            >
              <option value="">
                {userCoords ? 'Qualquer distância' : 'Raio (active Perto de Mim)'}
              </option>
              <option value="2">Até 2 km</option>
              <option value="5">Até 5 km</option>
              <option value="15">Até 15 km</option>
              <option value="30">Até 30 km</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort" className="sr-only">
              Ordenar restaurantes
            </label>
            <select
              id="filter-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOption)}
              className="w-full min-h-[42px] px-3 py-2 text-xs font-medium bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl text-[#2A3B33]"
            >
              <option value="distance" disabled={!userCoords}>
                Ordenar: Mais Próximos {!userCoords ? '(GPS)' : ''}
              </option>
              <option value="recent">Ordenar: Mais Recentes</option>
              <option value="fee">Ordenar: Menor Taxa de Entrega</option>
            </select>
          </div>
        </div>

        {gpsError && (
          <p role="alert" className="text-xs font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
            {gpsError}
          </p>
        )}
      </div>

      {loading ? (
        <div className="bg-white border border-[#DDE4E0] rounded-2xl p-8 text-sm text-[#556960]">
          A carregar cardápios publicados...
        </div>
      ) : displayedRestaurants.length === 0 ? (
        <div className="bg-white border border-[#DDE4E0] rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F4F6F5] text-[#0B3B2B] flex items-center justify-center">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-bold text-[#0F1F18]">
              {hasActiveFilters
                ? 'Nenhum restaurante encontrado com estes filtros'
                : 'Ainda não existem cardápios publicados'}
            </h3>
            <p className="text-sm text-[#556960] max-w-lg mx-auto">
              {hasActiveFilters
                ? 'Limpe os filtros ou aumente o raio de distância para ver todos os cardápios disponíveis.'
                : 'Assim que os estabelecimentos publicarem os seus cardápios no painel, aparecem automaticamente aqui para os clientes explorarem e partilharem.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
            <button
              type="button"
              onClick={onOpenQrScanner}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Abrir por QR Code</span>
            </button>
            <Link
              to="/entrar?modo=registar"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#16A34A] border border-[#BBF7D0] bg-[#F0FDF4] rounded-lg"
            >
              <span>Publicar o meu restaurante</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedRestaurants.map((rest) => {
            const directionsUrl = buildGoogleMapsDirectionsUrl({
              googleMapsUrl: rest.settings.googleMapsUrl,
              latitude: rest.settings.latitude,
              longitude: rest.settings.longitude,
              address: rest.settings.address,
              neighborhood: rest.settings.neighborhood,
              city: rest.settings.city,
              name: rest.name,
            });

            const locationLabel = rest.settings.neighborhood
              ? `${rest.settings.neighborhood} · ${rest.settings.city}`
              : rest.settings.city;
            const isFav = favoriteIds.has(rest.id);

            return (
              <article
                key={rest.id}
                className={`bg-white border rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 ${
                  rest.isSponsored ? 'border-[#D97706]' : 'border-[#DDE4E0]'
                }`}
              >
                <div>
                  <div
                    className="h-28 w-full relative overflow-hidden"
                    style={{ backgroundColor: rest.theme.primaryColor }}
                  >
                    {rest.coverUrl && !failedImageUrls.has(rest.coverUrl) && (
                      <img
                        src={optimizeImageUrl(rest.coverUrl, { width: 640 })}
                        alt={`Capa de ${rest.name}`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          const url = rest.coverUrl;
                          if (url) {
                            setFailedImageUrls((prev) => new Set(prev).add(url));
                          }
                        }}
                        className="w-full h-full object-cover opacity-85"
                      />
                    )}
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(rest.id)}
                        aria-label={
                          isFav
                            ? `Remover ${rest.name} dos favoritos`
                            : `Guardar ${rest.name} nos favoritos`
                        }
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-white/90 hover:bg-white flex items-center justify-center shadow-xs cursor-pointer"
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            isFav ? 'fill-[#DC2626] text-[#DC2626]' : 'text-[#475850]'
                          }`}
                        />
                      </button>
                    )}
                  </div>

                  <div className="px-5 pb-4 -mt-7 relative space-y-3">
                    <div className="flex items-end justify-between gap-2">
                      {rest.logoUrl && !failedImageUrls.has(rest.logoUrl) ? (
                        <img
                          src={optimizeImageUrl(rest.logoUrl, { width: 128 })}
                          alt={rest.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            const url = rest.logoUrl;
                            if (url) {
                              setFailedImageUrls((prev) => new Set(prev).add(url));
                            }
                          }}
                          className="w-14 h-14 rounded-xl border-2 border-white bg-white object-cover shadow-xs"
                        />
                      ) : (
                        <div
                          className="w-14 h-14 rounded-xl border-2 border-white flex items-center justify-center font-bold text-white shadow-xs"
                          style={{ backgroundColor: rest.theme.primaryColor }}
                        >
                          {rest.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-[11px] font-semibold">
                        {rest.isSponsored && (
                          <span className="text-[#B45309] font-bold">Recomendado ·</span>
                        )}
                        {rest.distanceKm !== null && (
                          <span className="font-mono font-bold text-[#0B3B2B]">
                            A {formatDistancePt(rest.distanceKm)} ·
                          </span>
                        )}
                        <span
                          className={
                            rest.settings.isOpenNow ? 'text-[#15803D]' : 'text-[#B45309]'
                          }
                        >
                          {rest.settings.isOpenNow ? 'Aberto' : 'Em Pausa'}
                        </span>
                        <span className="text-[#788A81]">·</span>
                        <span className="font-mono text-[#556960]">
                          {rest.publishedProductCount}{' '}
                          {rest.publishedProductCount === 1 ? 'item' : 'itens'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-lg font-extrabold text-[#0F1F18] leading-snug">
                          {rest.name}
                        </h3>
                        {rest.ratingAvg !== null && rest.reviewCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#0F1F18] shrink-0 pt-0.5">
                            <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                            <span>{rest.ratingAvg.toFixed(1)}</span>
                            <span className="text-[#556960] font-normal">
                              ({rest.reviewCount})
                            </span>
                          </span>
                        )}
                      </div>
                      {rest.description && (
                        <p className="text-xs text-[#556960] line-clamp-2 leading-relaxed">
                          {rest.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475850]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-[#16A34A]" />
                        <span>{locationLabel}</span>
                      </span>
                      {rest.settings.estimatedPrepMinutes !== null && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#0F1F18]">
                          <Clock className="w-3.5 h-3.5 shrink-0 text-[#556960]" />
                          <span>~{rest.settings.estimatedPrepMinutes} min</span>
                        </span>
                      )}
                      {rest.settings.acceptsDelivery && (
                        <span className="inline-flex items-center gap-1 text-[#166534] font-medium">
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {rest.settings.deliveryFeeKz === 0
                              ? 'Entrega grátis'
                              : rest.settings.deliveryFeeKz !== null
                                ? `Taxa ${formatKz(rest.settings.deliveryFeeKz)}`
                                : 'Entrega'}
                          </span>
                        </span>
                      )}
                      {rest.settings.loyaltyEnabled && (
                        <span className="inline-flex items-center gap-1 text-[#0B3B2B] font-semibold">
                          <Award className="w-3.5 h-3.5 shrink-0 text-[#16A34A]" />
                          <span>Fidelidade</span>
                        </span>
                      )}
                    </div>

                    {rest.featuredProducts.length > 0 && (
                      <div className="pt-2 border-t border-[#EEF2F0] space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#556960]">
                          Destaques do Cardápio
                        </p>
                        <ul className="space-y-1 text-xs">
                          {rest.featuredProducts.map((prod) => {
                            const onPromo = hasActiveProductPromo(
                              prod.priceKz,
                              prod.promoPriceKz,
                            );
                            return (
                              <li key={prod.id} className="flex items-center justify-between gap-2">
                                <span className="text-[#2A3B33] truncate">
                                  {prod.name}
                                  {onPromo && prod.promoLabel ? (
                                    <span className="ml-1.5 text-[10px] font-bold text-[#B45309]">
                                      · {prod.promoLabel}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="font-mono font-bold tabular-nums text-[#0B3B2B] shrink-0">
                                  {onPromo && prod.promoPriceKz !== null ? (
                                    <>
                                      <span className="line-through text-[#86978E] font-normal mr-1.5">
                                        {formatKz(prod.priceKz)}
                                      </span>
                                      <span className="text-[#15803D]">
                                        {formatKz(prod.promoPriceKz)}
                                      </span>
                                    </>
                                  ) : (
                                    formatKz(prod.priceKz)
                                  )}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 pb-5 pt-2 flex items-center gap-2">
                  <Link
                    to={`/menu/${rest.slug}`}
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99]"
                  >
                    <span>Ver Cardápio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>

                  {directionsUrl && (
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Como chegar a ${rest.name}`}
                      title="Abrir direcções no mapa"
                      className="min-w-[44px] min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] inline-flex items-center justify-center gap-1 shrink-0 active:scale-[0.98]"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleShareMenu(rest)}
                    aria-label={`Partilhar cardápio de ${rest.name}`}
                    title="Partilhar cardápio"
                    className="min-w-[44px] min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.98]"
                  >
                    {copiedSlug === rest.slug ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span className="text-[#16A34A] sr-only sm:not-sr-only">Copiado</span>
                      </>
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
