import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crosshair,
  ExternalLink,
  Heart,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Truck,
  UserCheck,
  Users,
  Utensils,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { LazyQrScannerModal } from '../components/LazyQrScannerModal.tsx';
import { Modal } from '../components/Modal.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  ApiError,
  deleteFavoriteProduct,
  deleteFavoriteRestaurant,
  fetchPublicMenu,
  fetchPublicTableCallStatus,
  postAddFavoriteProduct,
  postAddFavoriteRestaurant,
  postPublicOrder,
  postPublicTableCall,
  subscribePublicTableCallStatus,
} from '../services/api.ts';
import {
  CUSTOMER_PAYMENT_LABELS,
  formatSplitBillShareMessage,
} from '../shared/customerExperience.ts';
import type { CustomerPreferredPaymentMethod } from '../shared/customerExperience.ts';
import {
  buildGoogleMapsDirectionsUrl,
  parseRepeatOrderItemsParam,
} from '../shared/geo.ts';
import { formatKz } from '../shared/health.ts';
import { optimizeImageUrl } from '../shared/media.ts';
import {
  collectPublicMenuImageUrls,
  prewarmOfflineImages,
} from '../services/offlineMediaCache.ts';
import { buildTableCallResolvedCopy } from '../shared/notifications.ts';
import {
  FULFILLMENT_LABELS,
  buildWhatsappClickToChatUrl,
  getContrastTextColor,
} from '../shared/order.ts';
import type { FulfillmentType } from '../shared/order.ts';
import {
  getEffectiveProductPriceKz,
  hasActiveProductPromo,
  validateAndComputeProductSelection,
} from '../shared/productOptions.ts';
import type { ProductOptionGroup } from '../shared/productOptions.ts';
import {
  createPublicOrderSchema,
  isSafeHttpUrl,
  loginSchema,
  registerSchema,
} from '../shared/validation.ts';
import type {
  CreatePublicOrderResponse,
  CustomerAddressRecord,
  PublicMenuProduct,
  PublicMenuResponse,
  TableCallRecord,
  TableCallType,
} from '../types/menu.ts';

interface CartEntry {
  key: string;
  product: PublicMenuProduct;
  quantity: number;
  selectedOptionIds: string[];
  selectedOptionsSummary: string | null;
  unitPriceKz: number;
}

function buildCartEntryKey(productId: string, optionIds: readonly string[]): string {
  if (optionIds.length === 0) return productId;
  return `${productId}::${[...optionIds].sort().join('|')}`;
}

const OFFLINE_MENU_CACHE_PREFIX = 'flowmenu:cached-menu:';

function readCachedPublicMenu(slug: string): PublicMenuResponse | null {
  if (typeof window === 'undefined' || !slug) return null;
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_MENU_CACHE_PREFIX}${slug}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicMenuResponse;
    if (!parsed || !parsed.restaurant || !Array.isArray(parsed.categories)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedPublicMenu(slug: string, data: PublicMenuResponse): void {
  if (typeof window === 'undefined' || !slug) return;
  try {
    const sanitized: PublicMenuResponse = {
      ...data,
      isFavorite: false,
      loyalty: null,
      favoriteProductIds: [],
      customerProfile: null,
      customerHistory: null,
    };
    window.localStorage.setItem(`${OFFLINE_MENU_CACHE_PREFIX}${slug}`, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function PublicMenuPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const {
    token,
    user,
    isAuthenticated,
    unreadNotificationsCount,
    login,
    register,
    refreshNotifications,
  } = useAuth();
  const isOnlineAuthenticated = Boolean(isAuthenticated && token);

  const [menuData, setMenuData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [servingOfflineCache, setServingOfflineCache] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);
  const [repeatLoadedSlug, setRepeatLoadedSlug] = useState<string | null>(null);

  const mesaParam = (searchParams.get('mesa') ?? '').trim().slice(0, 40);
  const [tableLabel, setTableLabel] = useState(mesaParam);
  const [showTableServiceBar, setShowTableServiceBar] = useState(Boolean(mesaParam));
  const [tableCallBusy, setTableCallBusy] = useState(false);
  const [tableCallFeedback, setTableCallFeedback] = useState<string | null>(null);
  const [tableCallError, setTableCallError] = useState<string | null>(null);
  const [activeTableCall, setActiveTableCall] = useState<TableCallRecord | null>(null);

  const [isFavorite, setIsFavorite] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [favoriteProductIds, setFavoriteProductIds] = useState<Set<string>>(new Set());
  const [favoriteProductBusyId, setFavoriteProductBusyId] = useState<string | null>(null);
  const [vipDefaultsAppliedSlug, setVipDefaultsAppliedSlug] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [redeemLoyaltyReward, setRedeemLoyaltyReward] = useState(false);
  const [splitPeopleCount, setSplitPeopleCount] = useState(2);
  const [copiedTabBill, setCopiedTabBill] = useState(false);

  const [optionsModalProduct, setOptionsModalProduct] = useState<PublicMenuProduct | null>(null);
  const [selectedOptionsByGroup, setSelectedOptionsByGroup] = useState<Record<string, string[]>>({});
  const [optionsModalError, setOptionsModalError] = useState<string | null>(null);

  const [checkoutTab, setCheckoutTab] = useState<'guest' | 'account'>('guest');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>(
    mesaParam ? 'MESA' : 'ENTREGA',
  );
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [customerLocation, setCustomerLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderResult, setOrderResult] = useState<CreatePublicOrderResponse | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [failedHeaderImageUrls, setFailedHeaderImageUrls] = useState<Set<string>>(new Set());
  const orderAttemptKeyRef = useRef<string | null>(null);

  useEffect(() => {
    orderAttemptKeyRef.current = null;
  }, [
    slug,
    cart,
    fulfillmentType,
    tableLabel,
    deliveryAddress,
    customerName,
    customerPhone,
    customerLocation,
    notes,
    redeemLoyaltyReward,
  ]);

  useEffect(() => {
    if (mesaParam) {
      setTableLabel(mesaParam);
      setShowTableServiceBar(true);
      setFulfillmentType('MESA');
    }
  }, [mesaParam]);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.name);
      if (user.phone) {
        setCustomerPhone((prev) => prev || user.phone || '');
      }
    }
  }, [user]);

  const loadMenu = useCallback(async () => {
    if (!slug) {
      setLoadError('Cardápio não encontrado.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchPublicMenu(slug, token);
      setMenuData(data);
      setServingOfflineCache(false);
      setFailedHeaderImageUrls(new Set());
      writeCachedPublicMenu(slug, data);
      void prewarmOfflineImages(collectPublicMenuImageUrls(data));
      setIsFavorite(Boolean(data.isFavorite));
      setFavoriteProductIds(new Set(data.favoriteProductIds ?? []));
      if (!data.loyalty?.rewardReady) {
        setRedeemLoyaltyReward(false);
      }
      if (!mesaParam && !data.settings.acceptsDelivery) {
        setFulfillmentType((prev) => (prev === 'ENTREGA' ? 'RETIRADA' : prev));
      }
    } catch (err: unknown) {
      const cached = readCachedPublicMenu(slug);
      if (cached) {
        setMenuData(cached);
        setServingOfflineCache(true);
        setLoadError(null);
      } else {
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar este cardápio digital.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [slug, token, mesaParam]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  useEffect(() => {
    if (!menuData?.restaurant?.name) return;
    const prevTitle = document.title;
    document.title = `${menuData.restaurant.name} — Cardápio Digital | FlowMenu`;
    return () => {
      document.title = prevTitle;
    };
  }, [menuData?.restaurant?.name]);

  useEffect(() => {
    if (!menuData || !activeTableCall || activeTableCall.status !== 'OPEN') {
      return;
    }

    const restaurantSlug = menuData.restaurant.slug;
    const callId = activeTableCall.id;
    let active = true;
    let reconnectTimer: number | undefined;
    let pollTimer: number | undefined;
    let sseHealthy = false;
    let pollingOnlyMode = false;
    let unsubscribe = () => {};

    const syncStatusOnce = () => {
      return fetchPublicTableCallStatus(restaurantSlug, callId)
        .then((res) => {
          if (active) {
            setActiveTableCall(res.tableCall);
          }
        })
        .catch(() => {
          // Ignore transient polling failures
        });
    };

    const scheduleNextPoll = () => {
      if (!active) return;
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
      const delayMs = sseHealthy ? 25000 : 8000;
      pollTimer = window.setTimeout(() => {
        if (!active) return;
        if (document.visibilityState !== 'hidden') {
          void syncStatusOnce().finally(() => {
            scheduleNextPoll();
          });
        } else {
          scheduleNextPoll();
        }
      }, delayMs);
    };

    const connectStream = () => {
      if (!active || pollingOnlyMode || document.visibilityState === 'hidden') return;
      unsubscribe();
      unsubscribe = subscribePublicTableCallStatus(
        restaurantSlug,
        callId,
        (updated) => {
          if (active) {
            sseHealthy = true;
            setActiveTableCall(updated);
          }
        },
        () => {
          if (!active || pollingOnlyMode || document.visibilityState === 'hidden') return;
          if (sseHealthy) {
            sseHealthy = false;
            scheduleNextPoll();
          }
          if (reconnectTimer !== undefined) {
            window.clearTimeout(reconnectTimer);
          }
          reconnectTimer = window.setTimeout(connectStream, 6000);
        },
        () => {
          if (!active) return;
          sseHealthy = true;
          scheduleNextPoll();
        },
        (mode) => {
          if (!active) return;
          if (mode === 'serverless') {
            pollingOnlyMode = true;
            sseHealthy = false;
            scheduleNextPoll();
            return;
          }
          if (reconnectTimer !== undefined) {
            window.clearTimeout(reconnectTimer);
          }
          reconnectTimer = window.setTimeout(connectStream, 1500);
        },
      );
    };

    const handleVisibility = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        void syncStatusOnce();
        connectStream();
        scheduleNextPoll();
      } else {
        sseHealthy = false;
        unsubscribe();
        if (reconnectTimer !== undefined) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        if (pollTimer !== undefined) {
          window.clearTimeout(pollTimer);
          pollTimer = undefined;
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    if (document.visibilityState !== 'hidden') {
      connectStream();
    }
    scheduleNextPoll();

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubscribe();
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
    };
  }, [menuData, activeTableCall?.id, activeTableCall?.status]);

  const hydrateItemsIntoCart = useCallback(
    (
      itemsToHydrate: ReadonlyArray<{
        productId: string | null;
        quantity: number;
        selectedOptionIds?: string[];
      }>,
    ): number => {
      if (!menuData) return 0;
      const availableProducts = new Map<string, PublicMenuProduct>();
      for (const cat of menuData.categories) {
        for (const prod of cat.products) {
          if (prod.isAvailable) {
            availableProducts.set(prod.id, prod);
          }
        }
      }

      const nextCart: Record<string, CartEntry> = {};
      for (const entry of itemsToHydrate) {
        if (!entry.productId) continue;
        const matched = availableProducts.get(entry.productId);
        if (!matched) continue;

        if (matched.optionsJson.length === 0) {
          const unitPriceKz = getEffectiveProductPriceKz(matched.priceKz, matched.promoPriceKz);
          const key = buildCartEntryKey(matched.id, []);
          const currentQty = nextCart[key]?.quantity ?? 0;
          nextCart[key] = {
            key,
            product: matched,
            quantity: Math.min(99, currentQty + entry.quantity),
            selectedOptionIds: [],
            selectedOptionsSummary: null,
            unitPriceKz,
          };
        } else {
          try {
            const evaluated = validateAndComputeProductSelection(
              matched.priceKz,
              matched.promoPriceKz,
              matched.optionsJson,
              entry.selectedOptionIds,
            );
            const key = buildCartEntryKey(matched.id, evaluated.normalizedOptionIds);
            const currentQty = nextCart[key]?.quantity ?? 0;
            nextCart[key] = {
              key,
              product: matched,
              quantity: Math.min(99, currentQty + entry.quantity),
              selectedOptionIds: evaluated.normalizedOptionIds,
              selectedOptionsSummary: evaluated.summaryLabel,
              unitPriceKz: evaluated.unitPriceKz,
            };
          } catch {
            // Skip item if saved options no longer match updated menu structure
          }
        }
      }

      const count = Object.keys(nextCart).length;
      if (count > 0) {
        setOrderResult(null);
        setOrderError(null);
        setCart(nextCart);
        setCartOpen(true);
      }
      return count;
    },
    [menuData],
  );

  useEffect(() => {
    if (!menuData || vipDefaultsAppliedSlug === menuData.restaurant.slug) return;
    const profile = menuData.customerProfile;
    if (!profile) return;

    setVipDefaultsAppliedSlug(menuData.restaurant.slug);
    if (!mesaParam) {
      if (profile.defaultFulfillment === 'ENTREGA' && !menuData.settings.acceptsDelivery) {
        setFulfillmentType('RETIRADA');
      } else {
        setFulfillmentType(profile.defaultFulfillment);
      }
    }
    if (profile.defaultOrderNotes) {
      setNotes((prev) => prev || profile.defaultOrderNotes || '');
    }
    if (profile.savedAddresses.length > 0) {
      const preferred =
        profile.savedAddresses.find((a) => a.isDefault) ?? profile.savedAddresses[0];
      setSelectedAddressId(preferred.id);
      const formattedLine = preferred.referencePoint
        ? `${preferred.addressLine} (Ref.: ${preferred.referencePoint})`
        : preferred.addressLine;
      setDeliveryAddress((prev) => prev || formattedLine);
      if (preferred.latitude != null && preferred.longitude != null) {
        const lat = preferred.latitude;
        const lng = preferred.longitude;
        setCustomerLocation((prev) => prev ?? { latitude: lat, longitude: lng });
      }
    }
  }, [menuData, vipDefaultsAppliedSlug, mesaParam]);

  useEffect(() => {
    if (!menuData || repeatLoadedSlug === menuData.restaurant.slug) return;
    if (menuData.planCapabilities && !menuData.planCapabilities.canOrderOnline) return;
    const rawItemsParam = searchParams.get('itens');
    if (!rawItemsParam) return;
    const parsedItems = parseRepeatOrderItemsParam(rawItemsParam);
    if (parsedItems.length === 0) return;

    hydrateItemsIntoCart(parsedItems);
    setRepeatLoadedSlug(menuData.restaurant.slug);
  }, [menuData, repeatLoadedSlug, searchParams, hydrateItemsIntoCart]);

  const cartItems = useMemo(() => Object.values(cart), [cart]);

  const cartSummary = useMemo(() => {
    let totalItems = 0;
    let totalKz = 0;
    for (const entry of cartItems) {
      totalItems += entry.quantity;
      totalKz += entry.unitPriceKz * entry.quantity;
    }
    return { totalItems, totalKz: Math.round(totalKz * 100) / 100 };
  }, [cartItems]);

  const qtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of cartItems) {
      map.set(entry.product.id, (map.get(entry.product.id) ?? 0) + entry.quantity);
    }
    return map;
  }, [cartItems]);

  const activeDeliveryFeeKz = useMemo(() => {
    if (
      !menuData ||
      fulfillmentType !== 'ENTREGA' ||
      !menuData.settings.acceptsDelivery ||
      menuData.settings.deliveryFeeKz == null
    ) {
      return 0;
    }
    return Math.max(0, menuData.settings.deliveryFeeKz);
  }, [menuData, fulfillmentType]);

  const grandTotalKz = useMemo(
    () => Math.round((cartSummary.totalKz + activeDeliveryFeeKz) * 100) / 100,
    [cartSummary.totalKz, activeDeliveryFeeKz],
  );

  function addEntryToCart(
    product: PublicMenuProduct,
    selectedOptionIds: string[] = [],
    selectedOptionsSummary: string | null = null,
    overrideUnitPriceKz?: number,
  ): void {
    if (!product.isAvailable) return;
    setOrderResult(null);
    setOrderError(null);
    const key = buildCartEntryKey(product.id, selectedOptionIds);
    const unitPriceKz =
      overrideUnitPriceKz ?? getEffectiveProductPriceKz(product.priceKz, product.promoPriceKz);

    setCart((prev) => {
      const existing = prev[key];
      const nextQty = existing ? Math.min(99, existing.quantity + 1) : 1;
      return {
        ...prev,
        [key]: {
          key,
          product,
          quantity: nextQty,
          selectedOptionIds: [...selectedOptionIds].sort(),
          selectedOptionsSummary,
          unitPriceKz,
        },
      };
    });
  }

  function handleProductAddClick(product: PublicMenuProduct): void {
    if (!product.isAvailable) return;
    if (product.optionsJson.length === 0) {
      addEntryToCart(product);
      return;
    }

    const initial: Record<string, string[]> = {};
    for (const group of product.optionsJson) {
      if (group.required && group.choices.length === 1) {
        initial[group.id] = [group.choices[0].id];
      } else {
        initial[group.id] = [];
      }
    }
    setSelectedOptionsByGroup(initial);
    setOptionsModalError(null);
    setOptionsModalProduct(product);
  }

  function handleToggleOptionChoice(group: ProductOptionGroup, choiceId: string): void {
    setOptionsModalError(null);
    setSelectedOptionsByGroup((prev) => {
      const current = prev[group.id] ?? [];
      if (group.maxSelect === 1) {
        if (current.includes(choiceId) && !group.required) {
          return { ...prev, [group.id]: [] };
        }
        return { ...prev, [group.id]: [choiceId] };
      }

      if (current.includes(choiceId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== choiceId) };
      }

      if (current.length >= group.maxSelect) {
        setOptionsModalError(
          `Pode escolher no máximo ${group.maxSelect} opções em "${group.name}".`,
        );
        return prev;
      }

      return { ...prev, [group.id]: [...current, choiceId] };
    });
  }

  function computeModalUnitPrice(product: PublicMenuProduct): number {
    const base = getEffectiveProductPriceKz(product.priceKz, product.promoPriceKz);
    let delta = 0;
    for (const group of product.optionsJson) {
      const picked = selectedOptionsByGroup[group.id] ?? [];
      for (const choice of group.choices) {
        if (picked.includes(choice.id)) {
          delta += choice.priceDeltaKz;
        }
      }
    }
    return Math.round((base + delta) * 100) / 100;
  }

  function handleConfirmOptionsModal(): void {
    if (!optionsModalProduct) return;
    const optionIds: string[] = [];
    const optionNames: string[] = [];

    for (const group of optionsModalProduct.optionsJson) {
      const picked = selectedOptionsByGroup[group.id] ?? [];
      if (group.required && picked.length === 0) {
        setOptionsModalError(`Escolha uma opção obrigatória em "${group.name}".`);
        return;
      }
      for (const choice of group.choices) {
        if (picked.includes(choice.id)) {
          optionIds.push(choice.id);
          optionNames.push(choice.name);
        }
      }
    }

    const unitPriceKz = computeModalUnitPrice(optionsModalProduct);
    addEntryToCart(
      optionsModalProduct,
      optionIds,
      optionNames.length > 0 ? optionNames.join(', ') : null,
      unitPriceKz,
    );
    setOptionsModalProduct(null);
    setOptionsModalError(null);
  }

  function updateQuantity(entryKey: string, delta: number): void {
    setCart((prev) => {
      const existing = prev[entryKey];
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[entryKey];
        return copy;
      }
      return {
        ...prev,
        [entryKey]: { ...existing, quantity: Math.min(99, nextQty) },
      };
    });
  }

  async function handleTableCall(callType: TableCallType): Promise<void> {
    if (!menuData) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setTableCallError('Está sem ligação à internet. Ligue os dados móveis ou Wi-Fi para chamar o empregado.');
      return;
    }
    const trimmedTable = tableLabel.trim();
    if (!trimmedTable) {
      setTableCallError('Indique o número da sua mesa antes de chamar a equipa.');
      return;
    }

    setTableCallBusy(true);
    setTableCallError(null);
    setTableCallFeedback(null);
    try {
      const res = await postPublicTableCall(
        menuData.restaurant.slug,
        {
          tableLabel: trimmedTable,
          callType,
        },
        token,
      );
      setActiveTableCall(res.tableCall);
      setTableCallFeedback(
        callType === 'PEDIR_CONTA'
          ? `Pedido de conta enviado para a Mesa ${trimmedTable}.`
          : `Empregado chamado para a Mesa ${trimmedTable}.`,
      );
    } catch (err: unknown) {
      setTableCallError(
        err instanceof ApiError ? err.message : 'Não foi possível enviar a chamada de mesa.',
      );
    } finally {
      setTableCallBusy(false);
    }
  }

  async function handleToggleFavorite(): Promise<void> {
    if (!menuData || !token || favoriteBusy) return;
    setFavoriteBusy(true);
    const nextState = !isFavorite;
    setIsFavorite(nextState);
    try {
      if (nextState) {
        await postAddFavoriteRestaurant(token, menuData.restaurant.id);
      } else {
        await deleteFavoriteRestaurant(token, menuData.restaurant.id);
      }
    } catch {
      setIsFavorite(!nextState);
    } finally {
      setFavoriteBusy(false);
    }
  }

  async function handleToggleFavoriteProduct(productId: string): Promise<void> {
    if (!token || favoriteProductBusyId) return;
    setFavoriteProductBusyId(productId);
    const currentlyFav = favoriteProductIds.has(productId);
    setFavoriteProductIds((prev) => {
      const next = new Set(prev);
      if (currentlyFav) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
    try {
      if (currentlyFav) {
        await deleteFavoriteProduct(token, productId);
      } else {
        await postAddFavoriteProduct(token, productId);
      }
    } catch {
      setFavoriteProductIds((prev) => {
        const next = new Set(prev);
        if (currentlyFav) {
          next.add(productId);
        } else {
          next.delete(productId);
        }
        return next;
      });
    } finally {
      setFavoriteProductBusyId(null);
    }
  }

  function handleSelectSavedAddress(addr: CustomerAddressRecord): void {
    setSelectedAddressId(addr.id);
    const formattedLine = addr.referencePoint
      ? `${addr.addressLine} (Ref.: ${addr.referencePoint})`
      : addr.addressLine;
    setDeliveryAddress(formattedLine);
    if (addr.latitude != null && addr.longitude != null) {
      setCustomerLocation({ latitude: addr.latitude, longitude: addr.longitude });
    }
  }

  async function handleCopyOpenTableTab(): Promise<void> {
    if (!menuData?.customerHistory?.openTableTab) return;
    const tab = menuData.customerHistory.openTableTab;
    const message = formatSplitBillShareMessage({
      restaurantName: menuData.restaurant.name,
      tableLabel: tab.tableLabel ?? (tableLabel.trim() || null),
      orders: tab.orders,
      totalKz: tab.totalKz,
      splitCount: splitPeopleCount,
      paymentExpressPhone: canShowPaymentCoordinates ? menuData.settings.paymentExpressPhone : null,
      paymentIban: canShowPaymentCoordinates ? menuData.settings.paymentIban : null,
      paymentAccountHolder: canShowPaymentCoordinates ? menuData.settings.paymentAccountHolder : null,
    });
    try {
      await navigator.clipboard.writeText(message);
      setCopiedTabBill(true);
      window.setTimeout(() => setCopiedTabBill(false), 2200);
    } catch {
      setCopiedTabBill(false);
    }
  }

  async function handleInlineAuth(event: FormEvent): Promise<void> {
    event.preventDefault();
    setAuthError(null);

    if (authMode === 'login') {
      const parsed = loginSchema.safeParse({ email: authEmail, password: authPassword });
      if (!parsed.success) {
        setAuthError(parsed.error.issues[0]?.message ?? 'Credenciais inválidas.');
        return;
      }
      setAuthSubmitting(true);
      try {
        const loggedUser = await login({ ...parsed.data, rememberMe: true });
        setCustomerName(loggedUser.name);
        if (loggedUser.phone) setCustomerPhone(loggedUser.phone);
      } catch (err: unknown) {
        setAuthError(err instanceof ApiError ? err.message : 'Erro ao iniciar sessão.');
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    const parsed = registerSchema.safeParse({
      name: authName,
      email: authEmail,
      phone: authPhone.trim() || undefined,
      password: authPassword,
    });
    if (!parsed.success) {
      setAuthError(parsed.error.issues[0]?.message ?? 'Verifique os dados de registo.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const createdUser = await register({ ...parsed.data, rememberMe: true });
      setCustomerName(createdUser.name);
      if (createdUser.phone) setCustomerPhone(createdUser.phone);
    } catch (err: unknown) {
      setAuthError(err instanceof ApiError ? err.message : 'Erro ao criar conta.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  function handleCaptureCustomerGps(): void {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsError('O seu navegador não suporta partilha de GPS.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCustomerLocation({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsLoading(false);
      },
      () => {
        setGpsError('Não foi possível obter a localização GPS. Escreva a morada ou referência.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  }

  async function handleSubmitOrder(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!menuData || cartItems.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setOrderError('Está sem ligação à internet. Ligue os dados móveis ou Wi-Fi para enviar o pedido.');
      return;
    }
    if (!menuData.settings.isOpenNow) {
      setOrderError('Este estabelecimento encontra-se em pausa de pedidos neste momento.');
      return;
    }
    if (fulfillmentType === 'MESA' && !tableLabel.trim()) {
      setOrderError('Indique o número da sua mesa antes de concluir o pedido.');
      return;
    }

    setOrderError(null);
    const parsed = createPublicOrderSchema.safeParse({
      customerName,
      customerPhone: customerPhone.trim() || null,
      fulfillmentType,
      tableLabel: fulfillmentType === 'MESA' ? tableLabel.trim() || null : null,
      deliveryAddress: fulfillmentType === 'MESA' ? null : deliveryAddress.trim() || null,
      customerLocation: fulfillmentType === 'ENTREGA' ? customerLocation : null,
      notes: notes.trim() || null,
      redeemLoyaltyReward: Boolean(
        isOnlineAuthenticated && menuData.loyalty?.rewardReady && redeemLoyaltyReward,
      ),
      items: cartItems.map((entry) => ({
        productId: entry.product.id,
        quantity: entry.quantity,
        ...(entry.selectedOptionIds.length > 0
          ? { selectedOptionIds: entry.selectedOptionIds }
          : {}),
      })),
    });

    if (!parsed.success) {
      setOrderError(parsed.error.issues[0]?.message ?? 'Verifique os dados do pedido.');
      return;
    }

    setSubmittingOrder(true);
    if (!orderAttemptKeyRef.current) {
      orderAttemptKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `fm-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    }
    const idempotencyKey = orderAttemptKeyRef.current;

    try {
      const res = await postPublicOrder(token ?? null, menuData.restaurant.slug, parsed.data, {
        idempotencyKey,
      });
      orderAttemptKeyRef.current = null;
      setOrderResult(res);
      setCart({});
      setRedeemLoyaltyReward(false);
      setNotes(menuData.customerProfile?.defaultOrderNotes ?? '');
      if (token) {
        void refreshNotifications();
        void loadMenu();
      }
    } catch (err: unknown) {
      setOrderError(
        err instanceof ApiError ? err.message : 'Erro ao registar o pedido. Tente novamente.',
      );
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleShareCurrentMenu(): Promise<void> {
    if (!menuData) return;
    const url = `${window.location.origin}/menu/${menuData.restaurant.slug}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${menuData.restaurant.name} — Cardápio Digital`,
          text: `Veja o cardápio de ${menuData.restaurant.name} no FlowMenu.`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setSharedCopied(true);
      window.setTimeout(() => setSharedCopied(false), 2200);
    } catch {
      setSharedCopied(false);
    }
  }

  async function handleCopyWhatsappMessage(): Promise<void> {
    if (!orderResult) return;
    try {
      await navigator.clipboard.writeText(orderResult.whatsappMessage);
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 2000);
    } catch {
      setCopiedMessage(false);
    }
  }

  const filteredCategories = useMemo(() => {
    if (!menuData) return [];
    const term = searchQuery.trim().toLowerCase();
    return menuData.categories
      .filter((cat) => !selectedCategoryId || cat.id === selectedCategoryId)
      .map((cat) => ({
        ...cat,
        products: term
          ? cat.products.filter(
              (p) =>
                p.name.toLowerCase().includes(term) ||
                (p.description?.toLowerCase().includes(term) ?? false),
            )
          : cat.products,
      }))
      .filter((cat) => cat.products.length > 0);
  }, [menuData, searchQuery, selectedCategoryId]);

  const featuredProducts = useMemo(() => {
    if (!menuData || searchQuery.trim() || selectedCategoryId) return [];
    return menuData.categories.flatMap((cat) =>
      cat.products.filter((p) => p.isFeatured && p.isAvailable),
    );
  }, [menuData, searchQuery, selectedCategoryId]);

  const habitualAndFavoriteProducts = useMemo(() => {
    if (!menuData || !isAuthenticated || searchQuery.trim() || selectedCategoryId) return [];
    const habitualSet = new Set(menuData.customerHistory?.habitualProductIds ?? []);
    const matched: PublicMenuProduct[] = [];
    const seen = new Set<string>();
    for (const cat of menuData.categories) {
      for (const prod of cat.products) {
        if (!prod.isAvailable || seen.has(prod.id)) continue;
        if (favoriteProductIds.has(prod.id) || habitualSet.has(prod.id)) {
          seen.add(prod.id);
          matched.push(prod);
        }
      }
    }
    return matched.slice(0, 6);
  }, [menuData, isAuthenticated, searchQuery, selectedCategoryId, favoriteProductIds]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
        <div className="bg-white border border-[#DDE4E0] rounded-xl px-6 py-5 text-sm font-medium text-[#475850]">
          A carregar cardápio digital...
        </div>
      </div>
    );
  }

  if (loadError || !menuData) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#DDE4E0] rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-xl bg-[#F4F6F5] flex items-center justify-center text-[#0B3B2B]">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#0F1F18]">Cardápio indisponível</h1>
          <p className="text-sm text-[#556960]">
            {loadError ?? 'Não foi possível localizar este estabelecimento.'}
          </p>
          <Link
            to="/"
            className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg"
          >
            Voltar ao FlowMenu
          </Link>
        </div>
      </div>
    );
  }

  const { restaurant, theme, settings, categories } = menuData;
  const canOrderOnline = menuData.planCapabilities?.canOrderOnline ?? true;
  const canUseTableCalls = menuData.planCapabilities?.canUseTableCalls ?? true;
  const canUseLoyalty = menuData.planCapabilities?.canUseLoyalty ?? settings.loyaltyEnabled;
  const canShowPaymentCoordinates =
    menuData.planCapabilities?.canShowPaymentCoordinates ?? true;
  const consultativeWhatsappUrl = settings.whatsappNumber
    ? buildWhatsappClickToChatUrl(
        settings.whatsappNumber,
        `Olá ${restaurant.name}, acabei de consultar o cardápio digital no FlowMenu e gostaria de falar com a equipa.`,
      )
    : null;
  const primaryFg = getContrastTextColor(theme.primaryColor);
  const accentFg = getContrastTextColor(theme.accentColor);
  const surfaceFg = getContrastTextColor(theme.surfaceColor);

  const fontClass =
    theme.fontPreset === 'serif-editorial'
      ? 'font-serif'
      : theme.fontPreset === 'dm-sans'
        ? 'font-sans'
        : 'font-sans tracking-tight';

  const safeInstagram =
    settings.instagramUrl && isSafeHttpUrl(settings.instagramUrl) ? settings.instagramUrl : null;
  const safeFacebook =
    settings.facebookUrl && isSafeHttpUrl(settings.facebookUrl) ? settings.facebookUrl : null;
  const directionsUrl = buildGoogleMapsDirectionsUrl({
    googleMapsUrl: settings.googleMapsUrl,
    latitude: settings.latitude,
    longitude: settings.longitude,
    address: settings.address,
    neighborhood: settings.neighborhood,
    city: settings.city,
    name: restaurant.name,
  });

  const fullLocationLabel = [settings.address, settings.neighborhood, settings.city]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ');

  return (
    <div
      className={`min-h-screen pb-24 ${fontClass}`}
      style={{ backgroundColor: theme.surfaceColor, color: surfaceFg }}
    >
      {theme.showCoverImage && restaurant.coverUrl && !failedHeaderImageUrls.has(restaurant.coverUrl) && (
        <div className="h-44 sm:h-60 w-full bg-black/10 overflow-hidden">
          <img
            src={optimizeImageUrl(restaurant.coverUrl, { width: 1200, quality: 'auto:good' })}
            alt={`Capa de ${restaurant.name}`}
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={() => {
              const url = restaurant.coverUrl;
              if (url) {
                setFailedHeaderImageUrls((prev) => new Set(prev).add(url));
              }
            }}
            className="w-full h-full object-cover"
          />
        </div>
      )}

      <header
        className="border-b border-black/10"
        style={{ backgroundColor: theme.primaryColor, color: primaryFg }}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            {restaurant.logoUrl && !failedHeaderImageUrls.has(restaurant.logoUrl) ? (
              <img
                src={optimizeImageUrl(restaurant.logoUrl, { width: 160 })}
                alt={`Logótipo de ${restaurant.name}`}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => {
                  const url = restaurant.logoUrl;
                  if (url) {
                    setFailedHeaderImageUrls((prev) => new Set(prev).add(url));
                  }
                }}
                className="w-16 h-16 rounded-2xl border border-white/20 object-cover shrink-0 bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl border border-white/20 bg-white/15 flex items-center justify-center font-bold text-xl shrink-0">
                {restaurant.name.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight">
                  {restaurant.name}
                </h1>
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-md ${
                    settings.isOpenNow
                      ? 'bg-white/15 text-white'
                      : 'bg-[#FEF3C7] text-[#92400E]'
                  }`}
                >
                  {settings.isOpenNow ? 'Aberto' : 'Em Pausa'}
                </span>
              </div>
              {restaurant.description && (
                <p className="text-sm opacity-90 max-w-2xl leading-relaxed">
                  {restaurant.description}
                </p>
              )}
              <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-85">
                {fullLocationLabel && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span>{fullLocationLabel}</span>
                  </span>
                )}
                {settings.openingHours && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{settings.openingHours}</span>
                  </span>
                )}
                {settings.estimatedPrepMinutes != null && (
                  <span className="inline-flex items-center gap-1">
                    <Utensils className="w-3.5 h-3.5 shrink-0" />
                    <span>Preparação ~{settings.estimatedPrepMinutes} min</span>
                  </span>
                )}
                {settings.acceptsDelivery && settings.deliveryFeeKz != null && (
                  <span className="inline-flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {settings.deliveryFeeKz === 0
                        ? 'Entrega grátis'
                        : `Taxa entrega: ${formatKz(settings.deliveryFeeKz)}`}
                    </span>
                  </span>
                )}
                {settings.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>{settings.phone}</span>
                  </span>
                )}
                {menuData.reviewsSummary.average !== null && menuData.reviewsSummary.count > 0 && (
                  <span className="inline-flex items-center gap-1 font-mono font-bold">
                    <Star className="w-3.5 h-3.5 fill-[#FBBF24] text-[#FBBF24]" />
                    <span>{menuData.reviewsSummary.average.toFixed(1)}</span>
                    <span className="font-normal opacity-80">
                      ({menuData.reviewsSummary.count})
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            {isOnlineAuthenticated && (
              <button
                type="button"
                onClick={() => void handleToggleFavorite()}
                disabled={favoriteBusy}
                aria-pressed={isFavorite}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-[#F87171] text-[#F87171]' : ''}`} />
                <span>{isFavorite ? 'Favorito' : 'Guardar'}</span>
              </button>
            )}

            {directionsUrl && (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Como Chegar</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Ler QR</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShareCurrentMenu()}
              className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              {sharedCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{sharedCopied ? 'Link Copiado' : 'Partilhar'}</span>
            </button>

            {isAuthenticated ? (
              <Link
                to={
                  user && (user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0)
                    ? '/painel?secao=orders'
                    : '/meus-pedidos'
                }
                className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {user && (user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0)
                    ? 'Painel / Alertas'
                    : 'Os Meus Pedidos'}
                </span>
                {unreadNotificationsCount > 0 && (
                  <span className="font-mono font-bold tabular-nums">({unreadNotificationsCount})</span>
                )}
              </Link>
            ) : (
              <Link
                to={`/entrar?tipo=cliente&redirect=${encodeURIComponent(`/menu/${restaurant.slug}`)}`}
                className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Entrar / Alertas</span>
              </Link>
            )}
            {safeInstagram && (
              <a
                href={safeInstagram}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1"
              >
                <span>Instagram</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {safeFacebook && (
              <a
                href={safeFacebook}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-white/15 hover:bg-white/25 transition-colors inline-flex items-center gap-1"
              >
                <span>Facebook</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {canOrderOnline && (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="hidden sm:inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl cursor-pointer transition-opacity hover:opacity-95"
                style={{ backgroundColor: theme.accentColor, color: accentFg }}
              >
                <ShoppingBag className="w-4 h-4" />
                <span className="tabular-nums">
                  Pedido ({cartSummary.totalItems})
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-20 border-b border-black/10 backdrop-blur-md bg-white/95 text-[#0F1F18]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 sm:py-3 space-y-1.5 sm:space-y-2.5">
          <div className="relative">
            <label htmlFor="public-menu-search" className="sr-only">
              Pesquisar pratos ou bebidas
            </label>
            <Search className="w-4 h-4 text-[#556960] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="public-menu-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar pratos, bebidas ou ingredientes..."
              className="w-full min-h-[40px] pl-10 pr-4 py-1.5 sm:py-2 text-sm bg-[#F4F6F5] border border-[#DDE4E0] rounded-xl focus:outline-2 focus:outline-[#16A34A]"
            />
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('')}
                className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold rounded-xl sm:rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors border"
                style={
                  selectedCategoryId === ''
                    ? {
                        backgroundColor: theme.primaryColor,
                        color: primaryFg,
                        borderColor: theme.primaryColor,
                      }
                    : {
                        backgroundColor: '#FFFFFF',
                        color: '#2A3B33',
                        borderColor: '#DDE4E0',
                      }
                }
              >
                Todos
              </button>
              {categories.map((cat) => {
                const active = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold rounded-xl sm:rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors border"
                    style={
                      active
                        ? {
                            backgroundColor: theme.primaryColor,
                            color: primaryFg,
                            borderColor: theme.primaryColor,
                          }
                        : {
                            backgroundColor: '#FFFFFF',
                            color: '#2A3B33',
                            borderColor: '#DDE4E0',
                          }
                    }
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <main
        className={`max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:py-8 space-y-8 ${
          canOrderOnline && cartSummary.totalItems > 0 ? 'pb-24 sm:pb-8' : 'pb-10 sm:pb-8'
        }`}
      >
        {servingOfflineCache && (
          <div
            role="status"
            data-testid="public-menu-offline-cache-banner"
            className="p-3.5 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                <strong>Sem ligação à internet</strong> — a mostrar a versão guardada deste cardápio.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadMenu()}
              className="px-3 py-1 text-xs font-bold bg-white border border-[#F59E0B] text-[#92400E] rounded-lg cursor-pointer"
            >
              Tentar actualizar
            </button>
          </div>
        )}

        {!settings.isOpenNow && (
          <div
            role="status"
            className="p-4 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <p className="font-bold">Estabelecimento em pausa temporária de pedidos</p>
              <p>
                Pode consultar livremente os pratos e preços, mas os novos pedidos encontram-se temporariamente suspensos pelo restaurante.
              </p>
            </div>
          </div>
        )}

        {!canOrderOnline && (
          <section
            aria-label="Cardápio de Consulta"
            data-testid="consultative-menu-banner"
            className="bg-white text-[#0F1F18] border border-black/10 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <p className="text-sm font-bold">Cardápio Digital de Consulta</p>
              <p className="text-xs text-[#475850]">
                Explore os pratos e preços abaixo e faça o seu pedido ao balcão, ao empregado ou por contacto directo.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {consultativeWhatsappUrl && (
                <a
                  href={consultativeWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Falar no WhatsApp</span>
                </a>
              )}
              {settings.phone && (
                <a
                  href={`tel:${settings.phone.replace(/[^\d+()-]/g, '')}`}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{settings.phone}</span>
                </a>
              )}
            </div>
          </section>
        )}

        {/* Table Quick Actions (?mesa= or toggle) */}
        {canUseTableCalls &&
          (showTableServiceBar ? (
          <section
            aria-label="Atendimento na Mesa"
            className="bg-white text-[#0F1F18] border border-black/10 rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Utensils className="w-4 h-4 text-[#16A34A]" />
                <span className="text-sm font-bold">Atendimento na Mesa</span>
                <div className="inline-flex items-center gap-1.5">
                  <label htmlFor="public-table-label" className="text-xs text-[#556960]">
                    Mesa:
                  </label>
                  <input
                    id="public-table-label"
                    type="text"
                    value={tableLabel}
                    onChange={(e) => {
                      setTableLabel(e.target.value);
                      setTableCallError(null);
                    }}
                    placeholder="Ex.: 04"
                    className="w-24 px-2.5 py-1 text-xs font-mono font-bold border border-[#DDE4E0] rounded-lg bg-[#F8FAF9] focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={tableCallBusy}
                  onClick={() => void handleTableCall('CHAMAR_EMPREGADO')}
                  className="px-3.5 py-2 text-xs font-bold rounded-xl bg-[#0B3B2B] hover:bg-[#104E3A] text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Chamar Empregado</span>
                </button>
                <button
                  type="button"
                  disabled={tableCallBusy}
                  onClick={() => void handleTableCall('PEDIR_CONTA')}
                  className="px-3.5 py-2 text-xs font-bold rounded-xl bg-[#F4F6F5] hover:bg-[#E7ECEA] text-[#0B3B2B] border border-[#DDE4E0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Pedir a Conta</span>
                </button>
              </div>
            </div>

            {activeTableCall?.status === 'RESOLVED' ? (
              (() => {
                const resolvedCopy = buildTableCallResolvedCopy({
                  restaurantName: restaurant.name,
                  tableLabel: activeTableCall.tableLabel,
                  callType: activeTableCall.callType,
                });
                return (
                  <div
                    role="status"
                    data-testid="table-call-resolved-banner"
                    className="p-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                      <div className="text-xs space-y-0.5">
                        <p className="font-bold">{resolvedCopy.title}</p>
                        <p className="text-[#15803D]">{resolvedCopy.message}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTableCall(null);
                        setTableCallFeedback(null);
                      }}
                      aria-label="Fechar confirmação da mesa"
                      className="p-1 text-[#15803D] hover:bg-[#DCFCE7] rounded cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })()
            ) : activeTableCall?.status === 'OPEN' ? (
              <div
                role="status"
                data-testid="table-call-pending-banner"
                className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] flex items-center gap-2 text-xs font-semibold"
              >
                <Clock className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>
                  {activeTableCall.callType === 'PEDIR_CONTA'
                    ? `Pedido de conta da Mesa ${activeTableCall.tableLabel} enviado. A aguardar confirmação da equipa...`
                    : `Chamada para a Mesa ${activeTableCall.tableLabel} enviada. A aguardar resposta da equipa...`}
                </span>
              </div>
            ) : (
              tableCallFeedback && (
                <p className="text-xs font-semibold text-[#15803D]">{tableCallFeedback}</p>
              )
            )}
            {tableCallError && (
              <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                {tableCallError}
              </p>
            )}

            {activeTableCall?.callType === 'PEDIR_CONTA' &&
              canShowPaymentCoordinates &&
              (settings.paymentIban || settings.paymentExpressPhone) && (
                <RestaurantPaymentCard settings={settings} />
              )}
          </section>
        ) : (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white/80 text-[#0F1F18] border border-black/10 text-xs">
            <span>Está sentado numa mesa do restaurante?</span>
            <button
              type="button"
              onClick={() => {
                setShowTableServiceBar(true);
                setFulfillmentType('MESA');
              }}
              className="font-bold text-[#0B3B2B] hover:underline cursor-pointer shrink-0"
            >
              Chamar empregado ou pedir conta →
            </button>
          </div>
        ))}

        {/* Authenticated Customer VIP Welcome + Repeat Last Order + Open Table Tab */}
        {isAuthenticated &&
          user &&
          (menuData.customerHistory?.lastOrder || menuData.customerHistory?.openTableTab) && (
            <section
              aria-label="Atalhos da sua conta neste restaurante"
              data-testid="vip-customer-strip"
              className="bg-white text-[#0F1F18] border border-[#16A34A]/40 rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-bold text-[#0B3B2B]">
                    Bem-vindo de volta, {user.name.trim().split(/\s+/)[0]}
                  </p>
                  {menuData.customerHistory?.lastOrder && (
                    <p className="text-xs text-[#475850]">
                      Último pedido nesta casa:{' '}
                      <strong className="font-mono">
                        #{menuData.customerHistory.lastOrder.orderNumber}
                      </strong>{' '}
                      ·{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {formatKz(menuData.customerHistory.lastOrder.totalKz)}
                      </span>
                    </p>
                  )}
                </div>

                {canOrderOnline && menuData.customerHistory?.lastOrder && (
                  <button
                    type="button"
                    onClick={() => {
                      if (menuData.customerHistory?.lastOrder) {
                        hydrateItemsIntoCart(menuData.customerHistory.lastOrder.items);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Repetir (#{menuData.customerHistory.lastOrder.orderNumber})</span>
                  </button>
                )}
              </div>

              {menuData.customerHistory?.openTableTab && (
                <div className="pt-3 border-t border-[#EEF2F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-[#0F1F18]">
                        A Sua Conta na Mesa
                        {menuData.customerHistory.openTableTab.tableLabel
                          ? ` (${menuData.customerHistory.openTableTab.tableLabel})`
                          : ''}
                      </span>
                      <span aria-hidden="true" className="text-[#86978E]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[#556960]">
                        {menuData.customerHistory.openTableTab.ordersCount}{' '}
                        {menuData.customerHistory.openTableTab.ordersCount === 1
                          ? 'pedido'
                          : 'pedidos'}
                      </span>
                      <span aria-hidden="true" className="text-[#86978E]">
                        ·
                      </span>
                      <span className="font-mono font-extrabold tabular-nums text-[#0B3B2B]">
                        {formatKz(menuData.customerHistory.openTableTab.totalKz)}
                      </span>
                    </div>
                    {splitPeopleCount > 1 && (
                      <p className="text-xs text-[#15803D] font-semibold font-mono tabular-nums">
                        Divisão por {splitPeopleCount} pessoas:{' '}
                        {formatKz(
                          Math.round(
                            (menuData.customerHistory.openTableTab.totalKz / splitPeopleCount) *
                              100,
                          ) / 100,
                        )}{' '}
                        cada
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label
                      htmlFor="split-people-select"
                      className="inline-flex items-center gap-1.5 text-xs text-[#475850]"
                    >
                      <Users className="w-3.5 h-3.5 text-[#0B3B2B]" />
                      <select
                        id="split-people-select"
                        aria-label="Dividir conta por número de pessoas"
                        value={splitPeopleCount}
                        onChange={(e) => setSplitPeopleCount(Number(e.target.value))}
                        className="px-2 py-1.5 text-xs font-semibold bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg"
                      >
                        <option value={1}>Sem divisão</option>
                        <option value={2}>Dividir por 2</option>
                        <option value={3}>Dividir por 3</option>
                        <option value={4}>Dividir por 4</option>
                        <option value={5}>Dividir por 5</option>
                        <option value={6}>Dividir por 6</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={() => void handleCopyOpenTableTab()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-bold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                    >
                      {copiedTabBill ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span className="text-[#16A34A]">Conta Copiada</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Conta p/ Dividir</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

        {/* Loyalty Banner */}
        {canUseLoyalty && settings.loyaltyEnabled && (
          <section
            aria-label="Programa de Fidelidade"
            className="bg-white text-[#0F1F18] border border-black/10 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold">
                  Cartão de Fidelidade — {settings.loyaltyTargetOrders} pedidos = Prémio
                </p>
                <p className="text-xs text-[#475850]">
                  {settings.loyaltyRewardText?.trim() ||
                    'Prato ou bebida de oferta no próximo pedido'}
                </p>
                {isOnlineAuthenticated && menuData.loyalty ? (
                  <p className="text-xs font-semibold text-[#15803D] pt-0.5">
                    {menuData.loyalty.rewardReady
                      ? `Tem ${menuData.loyalty.stampsCount}/${menuData.loyalty.targetOrders} carimbos! Active o seu prémio em 1 clique no carrinho ou ao balcão.`
                      : `Os seus carimbos: ${menuData.loyalty.stampsCount}/${menuData.loyalty.targetOrders} · faltam ${menuData.loyalty.remainingOrders} ${menuData.loyalty.remainingOrders === 1 ? 'pedido concluído' : 'pedidos concluídos'}.`}
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[#15803D] pt-0.5">
                    Entre na sua conta para acumular carimbos a cada pedido concluído.
                  </p>
                )}
              </div>
            </div>

            {isOnlineAuthenticated && menuData.loyalty ? (
              <div className="w-full sm:w-44 shrink-0 space-y-1">
                <div className="flex justify-between text-xs font-mono font-bold tabular-nums text-[#0B3B2B]">
                  <span>{menuData.loyalty.stampsCount} carimbos</span>
                  <span>{menuData.loyalty.targetOrders}</span>
                </div>
                <div className="h-2 rounded-full bg-[#E7ECEA] overflow-hidden">
                  <div
                    className="h-full bg-[#16A34A] rounded-full transition-all"
                    style={{ width: `${menuData.loyalty.progressPercent}%` }}
                  />
                </div>
              </div>
            ) : (
              <Link
                to={`/entrar?tipo=cliente&redirect=${encodeURIComponent(`/menu/${restaurant.slug}`)}`}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#0B3B2B] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] shrink-0 text-center"
              >
                Entrar para Acumular Carimbos
              </Link>
            )}
          </section>
        )}

        {habitualAndFavoriteProducts.length > 0 && (
          <section aria-labelledby="heading-habituals-favorites" className="space-y-4">
            <div className="flex items-center gap-2">
              <Heart className="w-4 h-4 text-[#DC2626] fill-[#DC2626]" />
              <h2 id="heading-habituals-favorites" className="text-lg font-bold">
                Os Meus Habituais e Favoritos nesta Casa
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {habitualAndFavoriteProducts.map((prod) => (
                <PublicProductCard
                  key={`vip-${prod.id}`}
                  product={prod}
                  qty={qtyByProductId.get(prod.id) ?? 0}
                  accentColor={theme.accentColor}
                  accentFg={accentFg}
                  canOrderOnline={canOrderOnline}
                  showFavoriteToggle={isOnlineAuthenticated}
                  isFavoriteProduct={favoriteProductIds.has(prod.id)}
                  onToggleFavoriteProduct={() => void handleToggleFavoriteProduct(prod.id)}
                  onAdd={() => handleProductAddClick(prod)}
                  onChangeQty={(delta) => updateQuantity(prod.id, delta)}
                />
              ))}
            </div>
          </section>
        )}

        {featuredProducts.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4" style={{ color: theme.accentColor }} />
              <h2 className="text-lg font-bold">Destaques da Casa</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {featuredProducts.map((prod) => (
                <PublicProductCard
                  key={`feat-${prod.id}`}
                  product={prod}
                  qty={qtyByProductId.get(prod.id) ?? 0}
                  accentColor={theme.accentColor}
                  accentFg={accentFg}
                  canOrderOnline={canOrderOnline}
                  showFavoriteToggle={isOnlineAuthenticated}
                  isFavoriteProduct={favoriteProductIds.has(prod.id)}
                  onToggleFavoriteProduct={() => void handleToggleFavoriteProduct(prod.id)}
                  onAdd={() => handleProductAddClick(prod)}
                  onChangeQty={(delta) => updateQuantity(prod.id, delta)}
                />
              ))}
            </div>
          </section>
        )}

        {filteredCategories.length === 0 ? (
          <div className="bg-white text-[#0F1F18] border border-[#DDE4E0] rounded-2xl p-10 text-center space-y-2">
            <p className="text-base font-bold">Nenhum item encontrado</p>
            <p className="text-sm text-[#556960]">
              {categories.length === 0
                ? 'Este cardápio ainda não tem produtos disponíveis.'
                : 'Experimente outro termo de pesquisa ou seleccione outra categoria.'}
            </p>
          </div>
        ) : (
          filteredCategories.map((cat) => (
            <section key={cat.id} className="space-y-4">
              <div className="border-b border-black/10 pb-2">
                <h2 className="text-xl font-extrabold">{cat.name}</h2>
                {cat.description && (
                  <p className="text-xs opacity-75 mt-0.5">{cat.description}</p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {cat.products.map((prod) => (
                  <PublicProductCard
                    key={prod.id}
                    product={prod}
                    qty={qtyByProductId.get(prod.id) ?? 0}
                    accentColor={theme.accentColor}
                    accentFg={accentFg}
                    canOrderOnline={canOrderOnline}
                    showFavoriteToggle={isOnlineAuthenticated}
                    isFavoriteProduct={favoriteProductIds.has(prod.id)}
                    onToggleFavoriteProduct={() => void handleToggleFavoriteProduct(prod.id)}
                    onAdd={() => handleProductAddClick(prod)}
                    onChangeQty={(delta) => updateQuantity(prod.id, delta)}
                  />
                ))}
              </div>
            </section>
          ))
        )}

        {menuData.reviewsSummary.recent.length > 0 && (
          <section className="space-y-4 pt-4 border-t border-black/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">Avaliações de Clientes</h2>
              {menuData.reviewsSummary.average !== null && (
                <span className="inline-flex items-center gap-1.5 text-sm font-mono font-bold">
                  <Star className="w-4 h-4 fill-[#F59E0B] text-[#F59E0B]" />
                  <span>{menuData.reviewsSummary.average.toFixed(1)}</span>
                  <span className="text-xs font-normal opacity-75">
                    ({menuData.reviewsSummary.count} avaliações)
                  </span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {menuData.reviewsSummary.recent.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-white text-[#0F1F18] border border-black/10 rounded-xl p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold">{rev.authorName}</span>
                    <span className="font-mono font-bold text-[#B45309]">
                      {'★'.repeat(rev.rating)}
                      <span className="text-[#CBD5D0]">{'★'.repeat(5 - rev.rating)}</span>
                    </span>
                  </div>
                  {rev.tag && (
                    <p className="text-[11px] font-semibold text-[#15803D]">{rev.tag}</p>
                  )}
                  {rev.comment && <p className="text-xs text-[#475850]">{rev.comment}</p>}
                </article>
              ))}
            </div>
          </section>
        )}

        <footer className="pt-8 border-t border-black/10 text-xs opacity-80 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>{restaurant.name} · Cardápio Digital</span>
          <div className="flex flex-wrap items-center gap-4">
            <PWAInstallButton variant="subtle" label="Instalar App" />
            <span>
              Plataforma{' '}
              <Link to="/" className="underline font-semibold">
                FlowMenu
              </Link>{' '}
              (FlowBusiness)
            </span>
          </div>
        </footer>
      </main>

      {canOrderOnline && cartSummary.totalItems > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white/95 backdrop-blur-md border-t border-[#DDE4E0] sm:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full h-12 px-5 rounded-xl font-bold text-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform"
            style={{ backgroundColor: theme.accentColor, color: accentFg }}
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">Ver Pedido ({cartSummary.totalItems})</span>
            </span>
            <span className="font-mono tabular-nums">{formatKz(cartSummary.totalKz)}</span>
          </button>
        </div>
      )}

      <Modal
        open={Boolean(canOrderOnline && cartOpen)}
        onClose={() => setCartOpen(false)}
        variant="drawer"
        size="md"
        title={orderResult ? 'Pedido Registado' : 'O Seu Pedido'}
        subtitle={restaurant.name}
        backdropClassName="bg-black/50"
        closeLabel="Fechar carrinho"
        bodyClassName="p-6 space-y-6"
      >
              {orderResult ? (
                <div className="space-y-5">
                  <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-4 space-y-1">
                    <p className="text-sm font-bold text-[#166534]">
                      Pedido #{orderResult.order.orderNumber} confirmado
                    </p>
                    <p className="text-xs text-[#166534]">
                      {orderResult.order.fulfillmentType
                        ? `${FULFILLMENT_LABELS[orderResult.order.fulfillmentType]} · `
                        : ''}
                      O restaurante já recebeu os detalhes. Conclua o envio pelo WhatsApp abaixo.
                    </p>
                    {orderResult.order.loyaltyRewardRedeemed && (
                      <p className="text-xs font-bold text-[#15803D] pt-0.5">
                        Prémio de fidelidade activado e registado neste pedido.
                      </p>
                    )}
                  </div>

                  <div className="border border-[#DDE4E0] rounded-xl p-4 space-y-3">
                    <ul className="divide-y divide-[#EEF2F0] text-sm">
                      {orderResult.order.items.map((item) => (
                        <li key={item.id} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p>
                              <strong className="font-mono tabular-nums">{item.quantity}x</strong>{' '}
                              {item.productName}
                            </p>
                            {item.selectedOptionsSummary && (
                              <p className="text-xs text-[#556960]">
                                {item.selectedOptionsSummary}
                              </p>
                            )}
                          </div>
                          <span className="font-mono font-semibold tabular-nums shrink-0">
                            {formatKz(item.subtotalKz)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {orderResult.order.tableLabel && (
                      <p className="text-xs font-semibold text-[#0B3B2B]">
                        Mesa: {orderResult.order.tableLabel}
                      </p>
                    )}
                    {orderResult.order.deliveryFeeKz && orderResult.order.deliveryFeeKz > 0 ? (
                      <div className="pt-2 border-t border-[#E9EEEC] flex items-center justify-between text-xs text-[#475850]">
                        <span>Taxa de entrega</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatKz(orderResult.order.deliveryFeeKz)}
                        </span>
                      </div>
                    ) : null}
                    <div className="pt-2 border-t border-[#E9EEEC] flex items-center justify-between font-bold">
                      <span>Total</span>
                      <span className="font-mono tabular-nums text-base">
                        {formatKz(orderResult.order.totalKz)}
                      </span>
                    </div>
                  </div>

                  {canShowPaymentCoordinates &&
                    (settings.paymentIban || settings.paymentExpressPhone) && (
                      <RestaurantPaymentCard settings={settings} />
                    )}

                  <div className="space-y-2.5">
                    {orderResult.whatsappUrl ? (
                      <a
                        href={orderResult.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-12 px-5 rounded-xl font-bold text-sm text-white bg-[#16A34A] hover:bg-[#15803D] flex items-center justify-center gap-2 transition-colors"
                      >
                        <MessageCircle className="w-5 h-5" />
                        <span>Enviar Pedido no WhatsApp</span>
                      </a>
                    ) : (
                      <p className="text-xs text-[#556960]">
                        Número WhatsApp não configurado neste estabelecimento. Copie o resumo abaixo.
                      </p>
                    )}

                    {orderResult.order.hasCustomerAccount ? (
                      <Link
                        to="/meus-pedidos"
                        onClick={() => setCartOpen(false)}
                        className="w-full h-11 px-4 rounded-xl text-sm font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] flex items-center justify-center gap-2"
                      >
                        <Bell className="w-4 h-4" />
                        <span>Acompanhar Estado e Alertas</span>
                      </Link>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-2">
                        <p className="font-semibold">
                          Pedido enviado sem conta (acompanhamento limitado)
                        </p>
                        <p className="leading-relaxed">
                          Como pediu sem sessão iniciada, não receberá alertas automáticos na aplicação quando o restaurante actualizar o estado. Utilize o WhatsApp para acompanhar ou crie uma conta gratuita para próximos pedidos.
                        </p>
                        <Link
                          to={`/entrar?modo=registar&tipo=cliente&redirect=${encodeURIComponent('/meus-pedidos')}`}
                          onClick={() => setCartOpen(false)}
                          className="inline-block font-bold underline"
                        >
                          Criar conta gratuita para receber alertas
                        </Link>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsappMessage()}
                      className="w-full h-11 px-4 rounded-xl text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {copiedMessage ? (
                        <>
                          <Check className="w-4 h-4 text-[#16A34A]" />
                          <span className="text-[#16A34A]">Resumo Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>Copiar Resumo do Pedido</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOrderResult(null);
                        setCartOpen(false);
                      }}
                      className="w-full py-2.5 text-xs font-semibold text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                    >
                      Voltar ao Cardápio
                    </button>
                  </div>
                </div>
              ) : cartItems.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <ShoppingBag className="w-8 h-8 text-[#788A81] mx-auto" />
                  <p className="text-sm font-bold text-[#0F1F18]">O seu pedido está vazio</p>
                  <p className="text-xs text-[#556960]">
                    Seleccione pratos e bebidas do cardápio para enviar ao restaurante.
                  </p>
                </div>
              ) : (
                <>
                  <ul className="divide-y divide-[#EEF2F0]">
                    {cartItems.map((entry) => (
                      <li key={entry.key} className="py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F1F18] truncate">
                            {entry.product.name}
                          </p>
                          {entry.selectedOptionsSummary && (
                            <p className="text-xs text-[#475850]">
                              {entry.selectedOptionsSummary}
                            </p>
                          )}
                          <p className="text-xs font-mono tabular-nums text-[#556960]">
                            {formatKz(entry.unitPriceKz)} un. · Subtotal{' '}
                            {formatKz(entry.unitPriceKz * entry.quantity)}
                          </p>
                        </div>

                        <div className="inline-flex items-center gap-1 border border-[#DDE4E0] rounded-lg p-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateQuantity(entry.key, -1)}
                            aria-label={`Diminuir quantidade de ${entry.product.name}`}
                            className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-[#F4F6F5] cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center font-mono text-sm font-bold tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(entry.key, 1)}
                            aria-label={`Aumentar quantidade de ${entry.product.name}`}
                            className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-[#F4F6F5] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-[#2A3B33]">
                      Como deseja receber o pedido?
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={!settings.acceptsDelivery}
                        onClick={() => setFulfillmentType('ENTREGA')}
                        className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                          fulfillmentType === 'ENTREGA'
                            ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                            : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
                        }`}
                      >
                        <Truck className="w-4 h-4" />
                        <span>Entrega</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFulfillmentType('RETIRADA')}
                        className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                          fulfillmentType === 'RETIRADA'
                            ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                            : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
                        }`}
                      >
                        <Store className="w-4 h-4" />
                        <span>Levantamento</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFulfillmentType('MESA')}
                        className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                          fulfillmentType === 'MESA'
                            ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                            : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#F8FAF9]'
                        }`}
                      >
                        <Utensils className="w-4 h-4" />
                        <span>Na Mesa</span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-[#475850]">
                      <span>Subtotal dos itens</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatKz(cartSummary.totalKz)}
                      </span>
                    </div>
                    {fulfillmentType === 'ENTREGA' && settings.acceptsDelivery && (
                      <div className="flex items-center justify-between text-xs text-[#475850]">
                        <span>Taxa de entrega</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {activeDeliveryFeeKz > 0 ? formatKz(activeDeliveryFeeKz) : 'Grátis / A combinar'}
                        </span>
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-[#E9EEEC] flex items-center justify-between">
                      <span className="text-sm font-semibold text-[#2A3B33]">Total Estimado</span>
                      <span className="font-mono text-lg font-extrabold tabular-nums text-[#0B3B2B]">
                        {formatKz(grandTotalKz)}
                      </span>
                    </div>
                  </div>

                  {!isAuthenticated && (
                    <div className="grid grid-cols-2 gap-1 p-1 bg-[#E7ECEA] rounded-xl">
                      <button
                        type="button"
                        onClick={() => setCheckoutTab('guest')}
                        className={`py-2 px-2 text-xs font-semibold rounded-lg cursor-pointer ${
                          checkoutTab === 'guest'
                            ? 'bg-white text-[#0B3B2B] shadow-xs'
                            : 'text-[#475850]'
                        }`}
                      >
                        Pedir Sem Conta
                      </button>
                      <button
                        type="button"
                        onClick={() => setCheckoutTab('account')}
                        className={`py-2 px-2 text-xs font-semibold rounded-lg cursor-pointer ${
                          checkoutTab === 'account'
                            ? 'bg-white text-[#0B3B2B] shadow-xs'
                            : 'text-[#475850]'
                        }`}
                      >
                        Entrar / Conta (Alertas)
                      </button>
                    </div>
                  )}

                  {!isAuthenticated && checkoutTab === 'account' ? (
                    <div className="border border-[#DDE4E0] bg-[#F8FAF9] rounded-xl p-4 space-y-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[#0B3B2B]">
                          <Bell className="w-4 h-4 shrink-0" />
                          <h3 className="text-sm font-bold">
                            Conta Única para Vários Restaurantes
                          </h3>
                        </div>
                        <p className="text-xs text-[#556960] leading-relaxed">
                          Entre ou crie a sua conta para receber alertas automáticos de preparação e entrega em qualquer restaurante FlowMenu.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-1 p-1 bg-[#E7ECEA] rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('register');
                            setAuthError(null);
                          }}
                          className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                            authMode === 'register'
                              ? 'bg-white text-[#0B3B2B] shadow-xs'
                              : 'text-[#475850]'
                          }`}
                        >
                          Criar Conta Rápida
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('login');
                            setAuthError(null);
                          }}
                          className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                            authMode === 'login'
                              ? 'bg-white text-[#0B3B2B] shadow-xs'
                              : 'text-[#475850]'
                          }`}
                        >
                          Já Tenho Conta
                        </button>
                      </div>

                      {authError && (
                        <div
                          role="alert"
                          className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] font-medium"
                        >
                          {authError}
                        </div>
                      )}

                      <form onSubmit={(e) => void handleInlineAuth(e)} className="space-y-3">
                        {authMode === 'register' && (
                          <div className="space-y-1">
                            <label
                              htmlFor="drawer-auth-name"
                              className="block text-xs font-semibold text-[#2A3B33]"
                            >
                              O seu nome *
                            </label>
                            <input
                              id="drawer-auth-name"
                              type="text"
                              required
                              value={authName}
                              onChange={(e) => setAuthName(e.target.value)}
                              placeholder="Ex.: Carlos Manuel"
                              className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                            />
                          </div>
                        )}

                        <div className="space-y-1">
                          <label
                            htmlFor="drawer-auth-email"
                            className="block text-xs font-semibold text-[#2A3B33]"
                          >
                            Email *
                          </label>
                          <input
                            id="drawer-auth-email"
                            type="email"
                            required
                            value={authEmail}
                            onChange={(e) => setAuthEmail(e.target.value)}
                            placeholder="cliente@email.ao"
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                          />
                        </div>

                        {authMode === 'register' && (
                          <div className="space-y-1">
                            <label
                              htmlFor="drawer-auth-phone"
                              className="block text-xs font-semibold text-[#2A3B33]"
                            >
                              Telefone / WhatsApp
                            </label>
                            <input
                              id="drawer-auth-phone"
                              type="tel"
                              value={authPhone}
                              onChange={(e) => setAuthPhone(e.target.value)}
                              placeholder="+244 923 000 000"
                              className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                            />
                          </div>
                        )}

                        <div className="space-y-1">
                          <label
                            htmlFor="drawer-auth-password"
                            className="block text-xs font-semibold text-[#2A3B33]"
                          >
                            Palavra-passe *
                          </label>
                          <input
                            id="drawer-auth-password"
                            type="password"
                            required
                            value={authPassword}
                            onChange={(e) => setAuthPassword(e.target.value)}
                            placeholder={authMode === 'register' ? 'Mínimo 8 caracteres' : '••••••••'}
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={authSubmitting}
                          className="w-full h-11 px-4 rounded-xl font-bold text-sm text-white bg-[#0B3B2B] hover:bg-[#104E3A] disabled:opacity-60 cursor-pointer"
                        >
                          {authSubmitting
                            ? 'A autenticar...'
                            : authMode === 'register'
                              ? 'Criar Conta e Continuar Pedido'
                              : 'Entrar e Continuar Pedido'}
                        </button>
                      </form>
                    </div>
                  ) : (
                    <>
                      {isOnlineAuthenticated ? (
                        <div className="px-3.5 py-2.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] flex items-center gap-2">
                          <UserCheck className="w-4 h-4 shrink-0" />
                          <span>
                            Conta activa: <strong>{user?.name}</strong> — receberá alertas em tempo real quando o pedido mudar de estado.
                          </span>
                        </div>
                      ) : (
                        <div className="px-3.5 py-2.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
                          <p className="font-semibold">Pedido rápido sem conta (controlo limitado)</p>
                          <p className="leading-relaxed">
                            Sem conta não terá histórico nem alertas automáticos na aplicação quando o estado mudar. Pode enviar pelo WhatsApp ou{' '}
                            <button
                              type="button"
                              onClick={() => setCheckoutTab('account')}
                              className="font-bold underline cursor-pointer"
                            >
                              entrar/criar conta
                            </button>{' '}
                            para controlo completo.
                          </p>
                        </div>
                      )}

                      {orderError && (
                        <div
                          role="alert"
                          className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] font-medium"
                        >
                          {orderError}
                        </div>
                      )}

                      <form onSubmit={(e) => void handleSubmitOrder(e)} className="space-y-3.5">
                        <div className="space-y-1">
                          <label htmlFor="order-name" className="block text-xs font-semibold text-[#2A3B33]">
                            O seu nome *
                          </label>
                          <input
                            id="order-name"
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Ex.: Carlos Manuel"
                            className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="order-phone" className="block text-xs font-semibold text-[#2A3B33]">
                            Telefone / WhatsApp
                          </label>
                          <input
                            id="order-phone"
                            type="tel"
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            placeholder="+244 923 000 000"
                            className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor={fulfillmentType === 'MESA' ? 'order-table-label' : 'order-address'}
                            className="block text-xs font-semibold text-[#2A3B33]"
                          >
                            {fulfillmentType === 'MESA'
                              ? 'Número da mesa *'
                              : fulfillmentType === 'RETIRADA'
                                ? 'Referência ou hora de levantamento (opcional)'
                                : 'Morada de entrega / ponto de referência'}
                          </label>
                          {fulfillmentType === 'MESA' ? (
                            <input
                              id="order-table-label"
                              type="text"
                              required
                              value={tableLabel}
                              onChange={(e) => setTableLabel(e.target.value)}
                              placeholder="Ex.: Mesa 04 (Esplanada)"
                              className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                            />
                          ) : (
                            <input
                              id="order-address"
                              type="text"
                              value={deliveryAddress}
                              onChange={(e) => setDeliveryAddress(e.target.value)}
                              placeholder={
                                fulfillmentType === 'RETIRADA'
                                  ? 'Ex.: Levanto em 20 min'
                                  : 'Ex.: Talatona, junto ao Condomínio X'
                              }
                              className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                            />
                          )}

                          {fulfillmentType === 'ENTREGA' && (
                            <div className="pt-1 space-y-2">
                              {isAuthenticated &&
                                (menuData.customerProfile?.savedAddresses?.length ?? 0) > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-bold text-[#0B3B2B]">
                                        As suas moradas guardadas (1 toque):
                                      </span>
                                      <Link
                                        to="/meus-pedidos"
                                        className="text-[11px] font-semibold text-[#556960] hover:text-[#0B3B2B] underline"
                                      >
                                        Gerir moradas
                                      </Link>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {menuData.customerProfile!.savedAddresses.map((addr) => {
                                        const isPicked = selectedAddressId === addr.id;
                                        return (
                                          <button
                                            key={addr.id}
                                            type="button"
                                            onClick={() => handleSelectSavedAddress(addr)}
                                            className={`px-2.5 py-1.5 rounded-lg border text-left text-xs cursor-pointer transition-colors ${
                                              isPicked
                                                ? 'bg-[#0B3B2B] text-white border-[#0B3B2B] font-bold'
                                                : 'bg-[#F8FAF9] text-[#2A3B33] border-[#DDE4E0] hover:bg-[#EFF3F1] font-semibold'
                                            }`}
                                          >
                                            <span>{addr.label}</span>
                                            {addr.latitude != null ? ' · GPS' : ''}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={handleCaptureCustomerGps}
                                  disabled={gpsLoading}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                                >
                                  <Crosshair className="w-3.5 h-3.5 text-[#16A34A]" />
                                  <span>
                                    {gpsLoading
                                      ? 'A obter GPS...'
                                      : customerLocation
                                        ? 'Actualizar pino GPS'
                                        : 'Partilhar a minha localização GPS'}
                                  </span>
                                </button>
                                {customerLocation && (
                                  <button
                                    type="button"
                                    onClick={() => setCustomerLocation(null)}
                                    className="text-xs font-medium text-[#556960] hover:text-[#DC2626] cursor-pointer"
                                  >
                                    Remover GPS
                                  </button>
                                )}
                              </div>
                              {customerLocation && (
                                <p className="text-[11px] font-mono text-[#166534]">
                                  Pin GPS anexado ao pedido ({customerLocation.latitude.toFixed(4)},{' '}
                                  {customerLocation.longitude.toFixed(4)})
                                </p>
                              )}
                              {gpsError && (
                                <p className="text-[11px] text-[#B45309]">{gpsError}</p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="order-notes"
                              className="block text-xs font-semibold text-[#2A3B33]"
                            >
                              Observações (opcional)
                            </label>
                            {isAuthenticated && menuData.customerProfile?.defaultPaymentMethod && (
                              <button
                                type="button"
                                onClick={() => {
                                  const pm = menuData.customerProfile?.defaultPaymentMethod as
                                    | CustomerPreferredPaymentMethod
                                    | undefined;
                                  const pmLabel = pm ? CUSTOMER_PAYMENT_LABELS[pm] : '';
                                  if (!pmLabel) return;
                                  const hint = `Pagamento: ${pmLabel}`;
                                  setNotes((prev) =>
                                    prev.toLowerCase().includes(pmLabel.toLowerCase())
                                      ? prev
                                      : prev.trim()
                                        ? `${prev.trim()} · ${hint}`
                                        : hint,
                                  );
                                }}
                                className="text-[11px] font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                              >
                                + Preferência (
                                {CUSTOMER_PAYMENT_LABELS[
                                  menuData.customerProfile
                                    .defaultPaymentMethod as CustomerPreferredPaymentMethod
                                ] ?? menuData.customerProfile.defaultPaymentMethod}
                                )
                              </button>
                            )}
                          </div>
                          <textarea
                            id="order-notes"
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Sem cebola, bem passado, pagamento por TPA..."
                            className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                          />
                        </div>

                        {isAuthenticated &&
                          canUseLoyalty &&
                          settings.loyaltyEnabled &&
                          menuData.loyalty?.rewardReady && (
                            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F0FDF4] border border-[#16A34A] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={redeemLoyaltyReward}
                                onChange={(e) => setRedeemLoyaltyReward(e.target.checked)}
                                className="mt-0.5 w-4 h-4 accent-[#16A34A] shrink-0"
                              />
                              <div className="text-xs space-y-0.5">
                                <p className="font-bold text-[#166534]">
                                  Activar Prémio de Fidelidade neste Pedido (
                                  {menuData.loyalty.stampsCount}/{menuData.loyalty.targetOrders}{' '}
                                  carimbos)
                                </p>
                                <p className="text-[#15803D]">{menuData.loyalty.rewardText}</p>
                              </div>
                            </label>
                          )}

                        {!settings.isOpenNow && (
                          <p className="text-xs font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-3">
                            O estabelecimento pausou novos pedidos temporariamente.
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={submittingOrder || !settings.isOpenNow}
                          className="w-full h-12 px-5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-opacity hover:opacity-95"
                          style={{ backgroundColor: theme.accentColor, color: accentFg }}
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>
                            {submittingOrder
                              ? 'A registar pedido...'
                              : isOnlineAuthenticated
                                ? `Finalizar Pedido · ${formatKz(grandTotalKz)}`
                                : `Pedir Sem Conta · ${formatKz(grandTotalKz)}`}
                          </span>
                        </button>
                      </form>
                    </>
                  )}
                </>
              )}
      </Modal>

      <Modal
        open={Boolean(canOrderOnline && optionsModalProduct)}
        onClose={() => {
          setOptionsModalProduct(null);
          setOptionsModalError(null);
        }}
        title={optionsModalProduct?.name}
        subtitle="Personalize o prato antes de adicionar ao pedido"
        size="sm"
        backdropClassName="bg-black/60"
        closeLabel="Fechar opções do prato"
        bodyClassName="p-5 space-y-5"
        footerClassName="bg-[#F8FAF9]"
        footer={
          optionsModalProduct ? (
            <button
              type="button"
              onClick={handleConfirmOptionsModal}
              className="w-full h-11 px-4 rounded-xl text-sm font-bold flex items-center justify-between cursor-pointer"
              style={{ backgroundColor: theme.accentColor, color: accentFg }}
            >
              <span>Adicionar ao Pedido</span>
              <span className="font-mono tabular-nums">
                {formatKz(computeModalUnitPrice(optionsModalProduct))}
              </span>
            </button>
          ) : null
        }
      >
        {optionsModalProduct && (
          <>
              {optionsModalProduct.optionsJson.map((group) => {
                const picked = selectedOptionsByGroup[group.id] ?? [];
                return (
                  <div key={group.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0F1F18]">{group.name}</p>
                      <span className="text-[11px] font-semibold text-[#556960]">
                        {group.required ? 'Obrigatório' : 'Opcional'} · máx. {group.maxSelect}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {group.choices.map((choice) => {
                        const checked = picked.includes(choice.id);
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={() => handleToggleOptionChoice(group, choice.id)}
                            aria-pressed={checked}
                            className={`w-full px-3.5 py-2.5 rounded-xl border text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#F0FDF4] border-[#16A34A] text-[#0B3B2B] font-bold'
                                : 'bg-white border-[#DDE4E0] text-[#2A3B33] hover:bg-[#F8FAF9]'
                            }`}
                          >
                            <span>{choice.name}</span>
                            <span className="font-mono tabular-nums">
                              {choice.priceDeltaKz > 0
                                ? `+ ${formatKz(choice.priceDeltaKz)}`
                                : 'Incluído'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {optionsModalError && (
                <p
                  role="alert"
                  className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#991B1B]"
                >
                  {optionsModalError}
                </p>
              )}
          </>
        )}
      </Modal>

      <LazyQrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}

interface PublicProductCardProps {
  product: PublicMenuProduct;
  qty: number;
  accentColor: string;
  accentFg: string;
  canOrderOnline: boolean;
  showFavoriteToggle: boolean;
  isFavoriteProduct: boolean;
  onToggleFavoriteProduct: () => void;
  onAdd: () => void;
  onChangeQty: (delta: number) => void;
}

function PublicProductCard({
  product,
  qty,
  accentColor,
  accentFg,
  canOrderOnline,
  showFavoriteToggle,
  isFavoriteProduct,
  onToggleFavoriteProduct,
  onAdd,
  onChangeQty,
}: PublicProductCardProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const onPromo = hasActiveProductPromo(product.priceKz, product.promoPriceKz);
  const effectivePrice = getEffectiveProductPriceKz(product.priceKz, product.promoPriceKz);
  const hasOptions = product.optionsJson.length > 0;
  const showImage = Boolean(product.imageUrl) && failedImageUrl !== product.imageUrl;

  const showImageFrame = (showImage && Boolean(product.imageUrl)) || canOrderOnline;

  return (
    <article className="bg-white text-[#0F1F18] border border-black/10 rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5">
      <div>
        {showImageFrame && (
          <div className="aspect-[16/10] w-full bg-[#F4F6F5] overflow-hidden flex items-center justify-center relative">
            {showImage && product.imageUrl ? (
              <img
                src={optimizeImageUrl(product.imageUrl, { width: 480 })}
                alt={product.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedImageUrl(product.imageUrl)}
                className="w-full h-full object-cover"
              />
            ) : (
              <UtensilsCrossed className="w-8 h-8 text-[#93A49B]" />
            )}
            {showFavoriteToggle && (
              <button
                type="button"
                onClick={onToggleFavoriteProduct}
                aria-pressed={isFavoriteProduct}
                aria-label={
                  isFavoriteProduct
                    ? `Remover ${product.name} dos pratos favoritos`
                    : `Guardar ${product.name} nos pratos favoritos`
                }
                className="absolute top-2.5 right-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-white/95 border border-black/10 flex items-center justify-center cursor-pointer hover:bg-white transition-colors"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isFavoriteProduct ? 'fill-[#DC2626] text-[#DC2626]' : 'text-[#475850]'
                  }`}
                />
              </button>
            )}
          </div>
        )}

        <div className="p-4 space-y-1.5">
          {onPromo && product.promoLabel && (
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#B45309]">
              {product.promoLabel}
            </p>
          )}
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-base font-bold text-[#0F1F18] leading-snug">{product.name}</h3>
            {!showImageFrame && showFavoriteToggle && (
              <button
                type="button"
                onClick={onToggleFavoriteProduct}
                aria-pressed={isFavoriteProduct}
                aria-label={
                  isFavoriteProduct
                    ? `Remover ${product.name} dos pratos favoritos`
                    : `Guardar ${product.name} nos pratos favoritos`
                }
                className="shrink-0 min-w-[36px] min-h-[36px] rounded-xl bg-[#F4F6F5] border border-black/10 flex items-center justify-center cursor-pointer hover:bg-[#E7ECE9] transition-colors"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isFavoriteProduct ? 'fill-[#DC2626] text-[#DC2626]' : 'text-[#475850]'
                  }`}
                />
              </button>
            )}
          </div>
          {product.description && (
            <p className="text-xs text-[#556960] line-clamp-2 leading-relaxed">
              {product.description}
            </p>
          )}
          {hasOptions && (
            <p className="text-[11px] font-medium text-[#0B3B2B]">
              Permite escolher variações / extras
            </p>
          )}
        </div>
      </div>

      <div className="px-4 pb-4 pt-2 flex items-center justify-between gap-3">
        <div className="flex flex-col">
          {onPromo && (
            <span className="font-mono text-xs line-through text-[#86978E] tabular-nums">
              {formatKz(product.priceKz)}
            </span>
          )}
          <span
            className={`font-mono text-base font-extrabold tabular-nums ${
              onPromo ? 'text-[#15803D]' : 'text-[#0F1F18]'
            }`}
          >
            {formatKz(effectivePrice)}
          </span>
        </div>

        {!product.isAvailable ? (
          <span className="text-xs font-semibold text-[#DC2626]">Esgotado</span>
        ) : !canOrderOnline ? null : hasOptions ? (
          <button
            type="button"
            onClick={onAdd}
            className="min-h-[44px] px-4 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-95"
            style={{ backgroundColor: accentColor, color: accentFg }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{qty > 0 ? `Escolher (${qty})` : 'Escolher'}</span>
          </button>
        ) : qty > 0 ? (
          <div className="inline-flex items-center border border-[#DDE4E0] rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => onChangeQty(-1)}
              aria-label={`Remover 1 ${product.name}`}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[#F4F6F5] active:scale-95 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-7 text-center font-mono text-sm font-bold tabular-nums">{qty}</span>
            <button
              type="button"
              onClick={() => onChangeQty(1)}
              aria-label={`Adicionar mais 1 ${product.name}`}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[#F4F6F5] active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onAdd}
            className="min-h-[44px] px-4 py-2 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-95"
            style={{ backgroundColor: accentColor, color: accentFg }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar</span>
          </button>
        )}
      </div>
    </article>
  );
}

function RestaurantPaymentCard({
  settings,
}: {
  settings: PublicMenuResponse['settings'];
}) {
  const [copiedField, setCopiedField] = useState<'express' | 'iban' | null>(null);

  if (!settings.paymentIban && !settings.paymentExpressPhone) {
    return null;
  }

  async function handleCopy(field: 'express' | 'iban', value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  }

  return (
    <div
      data-testid="restaurant-payment-card"
      className="rounded-xl border border-[#DDE4E0] bg-[#F8FAF9] p-4 space-y-2.5 text-[#0F1F18]"
    >
      <div className="flex items-center gap-2">
        <CreditCard className="w-4 h-4 text-[#0B3B2B] shrink-0" />
        <p className="text-xs font-bold">Dados para Pagamento (Express / Transferência)</p>
      </div>

      <div className="space-y-2 text-xs">
        {settings.paymentExpressPhone && (
          <div className="flex items-center justify-between gap-2 bg-white border border-[#E9EEEC] rounded-lg px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[#556960]">Multicaixa Express</p>
              <p className="font-mono font-bold text-[#0B3B2B] truncate">
                {settings.paymentExpressPhone}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('express', settings.paymentExpressPhone!)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-md cursor-pointer shrink-0"
            >
              {copiedField === 'express' ? (
                <>
                  <Check className="w-3 h-3 text-[#16A34A]" />
                  <span className="text-[#16A34A]">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        )}

        {settings.paymentIban && (
          <div className="flex items-center justify-between gap-2 bg-white border border-[#E9EEEC] rounded-lg px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[#556960]">
                IBAN{settings.paymentBankName ? ` · ${settings.paymentBankName}` : ''}
              </p>
              <p className="font-mono font-bold text-[#0F1F18] break-all">
                {settings.paymentIban}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('iban', settings.paymentIban!)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-md cursor-pointer shrink-0"
            >
              {copiedField === 'iban' ? (
                <>
                  <Check className="w-3 h-3 text-[#16A34A]" />
                  <span className="text-[#16A34A]">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        )}

        {settings.paymentAccountHolder && (
          <p className="text-[11px] text-[#475850]">
            Titular: <strong className="text-[#0F1F18]">{settings.paymentAccountHolder}</strong>
          </p>
        )}
      </div>
    </div>
  );
}
