import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  Copy,
  Crosshair,
  ExternalLink,
  Heart,
  History,
  LogOut,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Star,
  Trash2,
  UserCheck,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { OfflineAccessCard } from '../components/OfflineAccessCard.tsx';
import { OfflineSessionBanner } from '../components/OfflineSessionBanner.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { LazyQrScannerModal } from '../components/LazyQrScannerModal.tsx';
import { Modal } from '../components/Modal.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  ApiError,
  deleteCustomerAddress,
  deleteFavoriteProduct,
  deleteFavoriteRestaurant,
  fetchCustomerFavoriteProducts,
  fetchCustomerFavorites,
  fetchCustomerLoyaltyCards,
  fetchCustomerOrders,
  fetchCustomerProfile,
  patchCustomerProfile,
  patchUpdateCustomerAddress,
  postCancelCustomerOrder,
  postCreateCustomerAddress,
  postCreateOrderReview,
} from '../services/api.ts';
import { prewarmOfflineImages } from '../services/offlineMediaCache.ts';
import {
  CUSTOMER_PAYMENT_LABELS,
  canCustomerCancelOrder,
  computeCustomerOrderStats,
  formatSplitBillShareMessage,
  isOrderActiveStatus,
} from '../shared/customerExperience.ts';
import type { CustomerPreferredPaymentMethod } from '../shared/customerExperience.ts';
import { serializeRepeatOrderItemsParam } from '../shared/geo.ts';
import { REVIEW_QUICK_TAGS } from '../shared/growth.ts';
import { formatKz } from '../shared/health.ts';
import { optimizeImageUrl } from '../shared/media.ts';
import { NOTIFICATION_CATEGORY_META } from '../shared/notifications.ts';
import {
  buildWhatsappClickToChatUrl,
  FULFILLMENT_LABELS,
  ORDER_STATUS_META,
} from '../shared/order.ts';
import type { FulfillmentType, OrderStatusValue } from '../shared/order.ts';
import { customerAddressSchema, customerProfileUpdateSchema } from '../shared/validation.ts';
import type {
  CustomerAddressRecord,
  CustomerFavoriteProductRecord,
  CustomerFavoriteRecord,
  CustomerLoyaltyCardRecord,
  CustomerOrderRecord,
  CustomerProfileRecord,
} from '../types/menu.ts';

type CustomerWorkspaceTab = 'active' | 'history' | 'loyalty' | 'profile';
type HistoryFilterMode = 'ALL' | 'COMPLETED' | 'CANCELLED';

const TIMELINE_STEPS: ReadonlyArray<{ status: OrderStatusValue; label: string }> = [
  { status: 'PENDING', label: 'Pendente' },
  { status: 'CONFIRMED', label: 'Confirmado' },
  { status: 'PREPARING', label: 'Preparação' },
  { status: 'READY', label: 'Pronto' },
  { status: 'COMPLETED', label: 'Concluído' },
];

function stepIndexForStatus(status: OrderStatusValue): number {
  return TIMELINE_STEPS.findIndex((s) => s.status === status);
}

interface ReviewDraftState {
  open: boolean;
  rating: number;
  tag: string;
  comment: string;
  submitting: boolean;
  error: string | null;
}

interface AddressFormState {
  editingId: string | null;
  label: string;
  addressLine: string;
  referencePoint: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
}

const EMPTY_ADDRESS_FORM: AddressFormState = {
  editingId: null,
  label: '',
  addressLine: '',
  referencePoint: '',
  latitude: null,
  longitude: null,
  isDefault: false,
};

export function CustomerOrdersPage() {
  const navigate = useNavigate();
  const {
    token,
    user,
    isAuthenticated,
    isOfflineSession,
    offlineSnapshot,
    initializingSession,
    notifications,
    unreadNotificationsCount,
    markNotificationsRead,
    refreshNotifications,
    updateOfflineSnapshot,
    updateAccessToken,
    refreshMe,
    logout,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<CustomerWorkspaceTab>('active');
  const [orders, setOrders] = useState<CustomerOrderRecord[]>([]);
  const [loyaltyCards, setLoyaltyCards] = useState<CustomerLoyaltyCardRecord[]>([]);
  const [favorites, setFavorites] = useState<CustomerFavoriteRecord[]>([]);
  const [favoriteProducts, setFavoriteProducts] = useState<CustomerFavoriteProductRecord[]>([]);
  const [profile, setProfile] = useState<CustomerProfileRecord | null>(null);
  const [addresses, setAddresses] = useState<CustomerAddressRecord[]>([]);

  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraftState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const [cancelConfirmOrderId, setCancelConfirmOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterMode>('ALL');

  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profilePin, setProfilePin] = useState('');
  const [profileCurrentCredential, setProfileCurrentCredential] = useState('');
  const [defaultFulfillment, setDefaultFulfillment] = useState<FulfillmentType>('ENTREGA');
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<string>('');
  const [defaultOrderNotes, setDefaultOrderNotes] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [addressForm, setAddressForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM);
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressGpsBusy, setAddressGpsBusy] = useState(false);
  const [addressGpsError, setAddressGpsError] = useState<string | null>(null);
  const [deletingAddressId, setDeletingAddressId] = useState<string | null>(null);

  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return window.Notification.permission;
  });

  useEffect(() => {
    if (initializingSession) return;
    if (!isAuthenticated) {
      navigate('/entrar?tipo=cliente&redirect=/meus-pedidos', { replace: true });
      return;
    }
    if (user && user.onboardingCompleted === false) {
      navigate('/entrar?configurar=1&redirect=/meus-pedidos', { replace: true });
    }
  }, [initializingSession, isAuthenticated, user, navigate]);

  const hydrateProfileFields = useCallback((p: CustomerProfileRecord) => {
    setProfile(p);
    setProfileName(p.name);
    setProfilePhone(p.phone ?? '');
    setProfileCurrentCredential('');
    setDefaultFulfillment(p.defaultFulfillment ?? 'ENTREGA');
    setDefaultPaymentMethod(p.defaultPaymentMethod ?? '');
    setDefaultOrderNotes(p.defaultOrderNotes ?? '');
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!token) {
      if (isOfflineSession && offlineSnapshot?.customerOrders) {
        setOrders(offlineSnapshot.customerOrders);
      }
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, loyaltyRes, favRes, favProdRes, profileRes] = await Promise.all([
        fetchCustomerOrders(token),
        fetchCustomerLoyaltyCards(token).catch(() => ({ loyaltyCards: [] })),
        fetchCustomerFavorites(token).catch(() => ({ favorites: [] })),
        fetchCustomerFavoriteProducts(token).catch(() => ({ favoriteProducts: [] })),
        fetchCustomerProfile(token).catch(() => null),
      ]);
      setOrders(ordersRes.orders);
      setLoyaltyCards(loyaltyRes.loyaltyCards);
      setFavorites(favRes.favorites);
      setFavoriteProducts(favProdRes.favoriteProducts);
      if (profileRes) {
        hydrateProfileFields(profileRes.profile);
        setAddresses(profileRes.addresses);
      }
      const logoUrls = ordersRes.orders
        .map((o) => optimizeImageUrl(o.restaurant?.logoUrl, { width: 128 }))
        .filter((u): u is string => Boolean(u));
      if (logoUrls.length > 0) {
        void prewarmOfflineImages(logoUrls);
      }
      void updateOfflineSnapshot({ customerOrders: ordersRes.orders });
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar o seu espaço de cliente.');
    } finally {
      setLoading(false);
    }
  }, [token, isOfflineSession, offlineSnapshot, hydrateProfileFields, updateOfflineSnapshot]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const lastNotifIdRef = useRef<string | null>(null);

  useEffect(() => {
    const latestId = notifications[0]?.id ?? null;
    if (!latestId) return;
    if (lastNotifIdRef.current === null) {
      lastNotifIdRef.current = latestId;
      return;
    }
    if (lastNotifIdRef.current !== latestId && token) {
      lastNotifIdRef.current = latestId;
      void Promise.all([
        fetchCustomerOrders(token).then((res) => setOrders(res.orders)),
        fetchCustomerLoyaltyCards(token).then((res) => setLoyaltyCards(res.loyaltyCards)),
      ]).catch(() => {});
    }
  }, [notifications, token]);

  const stats = useMemo(() => computeCustomerOrderStats(orders), [orders]);

  const activeOrders = useMemo(
    () => orders.filter((order) => isOrderActiveStatus(order.status)),
    [orders],
  );

  const historyOrders = useMemo(() => {
    const term = historySearch.trim().toLowerCase();
    return orders.filter((order) => {
      if (historyFilter === 'COMPLETED' && order.status !== 'COMPLETED') return false;
      if (historyFilter === 'CANCELLED' && order.status !== 'CANCELLED') return false;
      if (!term) return true;
      const matchesRestaurant = order.restaurant.name.toLowerCase().includes(term);
      const matchesNumber = order.orderNumber.toLowerCase().includes(term);
      const matchesItems = order.items.some((it) => it.productName.toLowerCase().includes(term));
      return matchesRestaurant || matchesNumber || matchesItems;
    });
  }, [orders, historySearch, historyFilter]);

  async function handleEnableBrowserNotifications(): Promise<void> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    try {
      const perm = await window.Notification.requestPermission();
      setBrowserPermission(perm);
    } catch {
      // Ignore permission rejection
    }
  }

  async function handleConfirmCancelOrder(orderId: string): Promise<void> {
    if (!token || cancellingOrderId) return;
    setCancellingOrderId(orderId);
    setCancelError(null);
    try {
      const res = await postCancelCustomerOrder(token, orderId);
      setOrders((prev) =>
        prev.map((o) => (o.id === res.orderId ? { ...o, status: res.status } : o)),
      );
      setCancelConfirmOrderId(null);
      void refreshNotifications();
    } catch (err: unknown) {
      setCancelError(err instanceof ApiError ? err.message : 'Não foi possível cancelar o pedido.');
    } finally {
      setCancellingOrderId(null);
    }
  }

  async function handleCopyOrderSummary(order: CustomerOrderRecord): Promise<void> {
    const text = formatSplitBillShareMessage({
      restaurantName: order.restaurant.name,
      tableLabel: order.tableLabel,
      orders: [
        {
          orderNumber: order.orderNumber,
          totalKz: order.totalKz,
          items: order.items.map((item) => ({
            productName: item.productName,
            quantity: item.quantity,
            subtotalKz: item.subtotalKz,
          })),
        },
      ],
      totalKz: order.totalKz,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOrderId(order.id);
      window.setTimeout(() => setCopiedOrderId((curr) => (curr === order.id ? null : curr)), 2000);
    } catch {
      setCopiedOrderId(null);
    }
  }

  async function handleRemoveFavorite(restaurantId: string): Promise<void> {
    if (!token) return;
    setFavorites((prev) => prev.filter((f) => f.restaurantId !== restaurantId));
    try {
      await deleteFavoriteRestaurant(token, restaurantId);
    } catch {
      void loadWorkspace();
    }
  }

  async function handleRemoveFavoriteProduct(productId: string): Promise<void> {
    if (!token) return;
    setFavoriteProducts((prev) => prev.filter((fp) => fp.productId !== productId));
    try {
      await deleteFavoriteProduct(token, productId);
    } catch {
      void loadWorkspace();
    }
  }

  function updateReviewDraft(orderId: string, patch: Partial<ReviewDraftState>): void {
    setReviewDrafts((prev) => {
      const current = prev[orderId] ?? {
        open: true,
        rating: 5,
        tag: '',
        comment: '',
        submitting: false,
        error: null,
      };
      return {
        ...prev,
        [orderId]: { ...current, ...patch },
      };
    });
  }

  async function handleSubmitOrderReview(orderId: string): Promise<void> {
    if (!token) return;
    const draft = reviewDrafts[orderId];
    if (!draft || draft.rating < 1 || draft.rating > 5) return;

    updateReviewDraft(orderId, { submitting: true, error: null });
    try {
      const res = await postCreateOrderReview(token, {
        orderId,
        rating: draft.rating,
        tag: draft.tag.trim() || null,
        comment: draft.comment.trim() || null,
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, review: res.review } : o)));
      setReviewDrafts((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    } catch (err: unknown) {
      updateReviewDraft(orderId, {
        submitting: false,
        error: err instanceof ApiError ? err.message : 'Erro ao enviar avaliação.',
      });
    }
  }

  async function handleSaveProfile(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;
    setProfileError(null);
    setProfileFeedback(null);

    const parsed = customerProfileUpdateSchema.safeParse({
      name: profileName,
      phone: profilePhone.trim() || null,
      pin: profilePin.trim() || '',
      ...(profile?.hasPin && profilePin.trim() && profileCurrentCredential.trim()
        ? { currentCredential: profileCurrentCredential.trim() }
        : {}),
      defaultFulfillment,
      defaultPaymentMethod: defaultPaymentMethod
        ? (defaultPaymentMethod as CustomerPreferredPaymentMethod)
        : null,
      defaultOrderNotes: defaultOrderNotes.trim() || null,
    });

    if (!parsed.success) {
      setProfileError(parsed.error.issues[0]?.message ?? 'Verifique os dados do perfil.');
      return;
    }

    if (profile?.hasPin && parsed.data.pin && !profileCurrentCredential.trim()) {
      setProfileError('Introduza o PIN actual ou a palavra-passe para alterar o PIN.');
      return;
    }

    setProfileSaving(true);
    try {
      const res = await patchCustomerProfile(token, {
        name: parsed.data.name,
        phone: parsed.data.phone ?? null,
        ...(parsed.data.pin
          ? {
              pin: parsed.data.pin,
              ...(profileCurrentCredential.trim()
                ? { currentCredential: profileCurrentCredential.trim() }
                : {}),
            }
          : {}),
        defaultFulfillment: parsed.data.defaultFulfillment,
        defaultPaymentMethod: parsed.data.defaultPaymentMethod ?? null,
        defaultOrderNotes: parsed.data.defaultOrderNotes ?? null,
      });
      if (res.token) {
        updateAccessToken(res.token);
      }
      hydrateProfileFields(res.profile);
      setProfilePin('');
      setProfileCurrentCredential('');
      setProfileFeedback('Preferências e dados guardados na sua conta.');
      if (!res.token) {
        void refreshMe();
      }
    } catch (err: unknown) {
      setProfileError(err instanceof ApiError ? err.message : 'Erro ao guardar o perfil.');
    } finally {
      setProfileSaving(false);
    }
  }

  function handleOpenNewAddress(): void {
    setAddressForm({
      ...EMPTY_ADDRESS_FORM,
      isDefault: addresses.length === 0,
    });
    setAddressError(null);
    setAddressGpsError(null);
    setAddressFormOpen(true);
  }

  function handleOpenEditAddress(addr: CustomerAddressRecord): void {
    setAddressForm({
      editingId: addr.id,
      label: addr.label,
      addressLine: addr.addressLine,
      referencePoint: addr.referencePoint ?? '',
      latitude: addr.latitude,
      longitude: addr.longitude,
      isDefault: addr.isDefault,
    });
    setAddressError(null);
    setAddressGpsError(null);
    setAddressFormOpen(true);
  }

  function handleCaptureAddressGps(): void {
    setAddressGpsError(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setAddressGpsError('O seu navegador não suporta captura de GPS.');
      return;
    }
    setAddressGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAddressForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }));
        setAddressGpsBusy(false);
      },
      () => {
        setAddressGpsError('Não foi possível obter as coordenadas GPS agora.');
        setAddressGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  }

  async function handleSaveAddress(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;
    setAddressError(null);

    const parsed = customerAddressSchema.safeParse({
      label: addressForm.label,
      addressLine: addressForm.addressLine,
      referencePoint: addressForm.referencePoint.trim() || null,
      latitude: addressForm.latitude,
      longitude: addressForm.longitude,
      isDefault: addressForm.isDefault,
    });

    if (!parsed.success) {
      setAddressError(parsed.error.issues[0]?.message ?? 'Verifique os dados da morada.');
      return;
    }

    setAddressSaving(true);
    try {
      if (addressForm.editingId) {
        await patchUpdateCustomerAddress(token, addressForm.editingId, parsed.data);
      } else {
        await postCreateCustomerAddress(token, parsed.data);
      }
      const refreshed = await fetchCustomerProfile(token);
      hydrateProfileFields(refreshed.profile);
      setAddresses(refreshed.addresses);
      setAddressFormOpen(false);
      setAddressForm(EMPTY_ADDRESS_FORM);
    } catch (err: unknown) {
      setAddressError(err instanceof ApiError ? err.message : 'Erro ao guardar morada.');
    } finally {
      setAddressSaving(false);
    }
  }

  async function handleSetDefaultAddress(addr: CustomerAddressRecord): Promise<void> {
    if (!token || addr.isDefault) return;
    try {
      await patchUpdateCustomerAddress(token, addr.id, {
        label: addr.label,
        addressLine: addr.addressLine,
        referencePoint: addr.referencePoint,
        latitude: addr.latitude,
        longitude: addr.longitude,
        isDefault: true,
      });
      setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === addr.id })));
    } catch {
      void loadWorkspace();
    }
  }

  async function handleDeleteAddress(addressId: string): Promise<void> {
    if (!token) return;
    setDeletingAddressId(addressId);
    try {
      await deleteCustomerAddress(token, addressId);
      const refreshed = await fetchCustomerProfile(token);
      setAddresses(refreshed.addresses);
    } catch {
      void loadWorkspace();
    } finally {
      setDeletingAddressId(null);
    }
  }

  if (initializingSession) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
        <div className="bg-white border border-[#DDE4E0] rounded-xl px-6 py-4 text-sm font-medium text-[#556960]">
          A restaurar a sua sessão...
        </div>
      </div>
    );
  }

  if (!user || user.onboardingCompleted === false) return null;

  const hasRestaurantAccess = user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0;
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const loyaltyCountTotal = loyaltyCards.length + favorites.length + favoriteProducts.length;

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-[#0F1F18]">
      <header className="bg-white border-b border-[#DDE4E0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="text-lg font-bold tracking-tight text-[#0B3B2B] whitespace-nowrap shrink-0"
            >
              FlowMenu
            </Link>
            <span className="hidden sm:inline text-xs font-medium text-[#556960] truncate">
              Área de Cliente · {user.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasRestaurantAccess && (
              <Link
                to="/painel"
                className="px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg whitespace-nowrap"
              >
                Painel Gestão
              </Link>
            )}
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#475850] hover:text-[#0B3B2B] whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Início</span>
            </Link>
            <button
              type="button"
              onClick={() => void logout().then(() => navigate('/', { replace: true }))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#475850] hover:text-[#991B1B] bg-[#F4F6F5] rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        <OfflineSessionBanner />

        {/* Welcome + Quick Actions */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-[#0F1F18] tracking-tight">
              Olá, {firstName}
            </h1>
            <p className="text-sm text-[#556960]">
              Os seus pedidos em tempo real, moradas guardadas, favoritos e cartões de fidelidade num único sítio.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Ler QR Code</span>
            </button>
            <PWAInstallButton variant="subtle" label="Instalar App" />
            {browserPermission === 'default' && (
              <button
                type="button"
                onClick={() => void handleEnableBrowserNotifications()}
                className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Activar Alertas</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadWorkspace();
                void refreshNotifications();
              }}
              disabled={loading}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#EFF3F1] rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </section>

        {/* 4 Summary Metrics */}
        <section
          aria-label="Resumo da conta"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div className="bg-white border border-[#DDE4E0] rounded-xl p-4 space-y-1">
            <p className="text-xs font-medium text-[#556960]">Pedidos Activos</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-[#0B3B2B]">
              {stats.activeOrdersCount}
            </p>
          </div>
          <div className="bg-white border border-[#DDE4E0] rounded-xl p-4 space-y-1">
            <p className="text-xs font-medium text-[#556960]">Gasto no Mês</p>
            <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#0F1F18]">
              {formatKz(stats.monthSpentKz)}
            </p>
          </div>
          <div className="bg-white border border-[#DDE4E0] rounded-xl p-4 space-y-1">
            <p className="text-xs font-medium text-[#556960]">Concluídos</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-[#15803D]">
              {stats.completedOrdersCount}
            </p>
          </div>
          <div className="bg-white border border-[#DDE4E0] rounded-xl p-4 space-y-1">
            <p className="text-xs font-medium text-[#556960]">Restaurantes</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-[#0F1F18]">
              {stats.uniqueRestaurantsCount}
            </p>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {/* Active Order Spotlight (Fixed top section whenever active orders exist) */}
        {activeOrders.length > 0 && (
          <section aria-labelledby="heading-active-spotlight" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="heading-active-spotlight"
                className="text-base font-bold text-[#0F1F18]"
              >
                Pedido em Acompanhamento ({activeOrders.length})
              </h2>
              <span className="text-xs font-medium text-[#15803D]">
                Actualização automática activa
              </span>
            </div>

            {cancelError && (
              <div
                role="alert"
                className="p-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#991B1B]"
              >
                {cancelError}
              </div>
            )}

            <div className="space-y-3">
              {activeOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status];
                const stepIdx = stepIndexForStatus(order.status);
                const dateLabel = new Date(order.createdAt).toLocaleString('pt-PT', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const whatsappContactUrl = buildWhatsappClickToChatUrl(
                  order.restaurant.settings?.whatsappNumber,
                  `Olá ${order.restaurant.name}, gostaria de acompanhar o meu pedido #${order.orderNumber}.`,
                );
                const fulfillmentLabel = order.fulfillmentType
                  ? FULFILLMENT_LABELS[order.fulfillmentType]
                  : null;
                const canCancel = canCustomerCancelOrder(order.status);
                const confirmingCancel = cancelConfirmOrderId === order.id;

                return (
                  <article
                    key={order.id}
                    data-testid={`active-order-spotlight-${order.orderNumber}`}
                    className="bg-white border border-[#16A34A] rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-mono text-sm font-bold text-[#0F1F18]">
                            #{order.orderNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${meta.className}`}>{meta.label}</span>
                          {fulfillmentLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-[#475850]">{fulfillmentLabel}</span>
                            </>
                          )}
                          {order.tableLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-bold text-[#0B3B2B]">
                                Mesa {order.tableLabel}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#556960]">{dateLabel}</span>
                        </div>
                        <p className="text-sm font-bold text-[#0B3B2B] truncate">
                          {order.restaurant.name}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono text-base font-extrabold tabular-nums text-[#0B3B2B]">
                          {formatKz(order.totalKz)}
                        </span>
                        <Link
                          to={`/menu/${order.restaurant.slug}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg"
                        >
                          <span>Cardápio</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                        {whatsappContactUrl && (
                          <a
                            href={whatsappContactUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-5 gap-2">
                      {TIMELINE_STEPS.map((step, idx) => {
                        const completed = stepIdx >= idx;
                        const current = stepIdx === idx;
                        return (
                          <div key={step.status} className="space-y-1.5">
                            <div
                              className={`h-2 rounded-full transition-colors ${
                                completed ? 'bg-[#16A34A]' : 'bg-[#E7ECEA]'
                              }`}
                            />
                            <p
                              className={`text-[11px] sm:text-xs font-semibold truncate ${
                                current
                                  ? 'text-[#0B3B2B]'
                                  : completed
                                    ? 'text-[#166534]'
                                    : 'text-[#86978E]'
                              }`}
                            >
                              {step.label}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-3 border-t border-[#EEF2F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <p className="text-[#475850] truncate">
                        {order.items.map((it) => `${it.quantity}x ${it.productName}`).join(' · ')}
                        {order.loyaltyRewardRedeemed ? ' · Prémio de fidelidade aplicado' : ''}
                      </p>

                      {canCancel && (
                        <div className="flex items-center gap-2 shrink-0">
                          {confirmingCancel ? (
                            <>
                              <span className="text-[#991B1B] font-semibold">
                                Confirmar cancelamento?
                              </span>
                              <button
                                type="button"
                                disabled={cancellingOrderId === order.id}
                                onClick={() => void handleConfirmCancelOrder(order.id)}
                                className="px-3 py-1.5 font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
                              >
                                {cancellingOrderId === order.id ? 'A cancelar...' : 'Sim, Cancelar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelConfirmOrderId(null)}
                                className="px-2.5 py-1.5 font-semibold text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                              >
                                Manter
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelError(null);
                                setCancelConfirmOrderId(order.id);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Cancelar Pedido</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* 4 Segmented Workspace Tabs */}
        <nav
          aria-label="Secções da conta de cliente"
          className="bg-[#E7ECEA] p-1 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-1"
        >
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'active'
                ? 'bg-white text-[#0B3B2B]'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>Ativos & Alertas</span>
            {unreadNotificationsCount > 0 && (
              <span className="font-mono font-bold tabular-nums text-[#16A34A]">
                ({unreadNotificationsCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'history'
                ? 'bg-white text-[#0B3B2B]'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Histórico ({orders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('loyalty')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'loyalty'
                ? 'bg-white text-[#0B3B2B]'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span>Fidelidade & Favoritos</span>
            {loyaltyCountTotal > 0 && (
              <span className="font-mono tabular-nums opacity-75">({loyaltyCountTotal})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'profile'
                ? 'bg-white text-[#0B3B2B]'
                : 'text-[#475850] hover:text-[#0F1F18]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Perfil & Moradas</span>
          </button>
        </nav>

        {/* TAB 1: ATIVOS & ALERTAS */}
        {activeTab === 'active' && (
          <div className="space-y-6">
            {activeOrders.length === 0 && !loading && (
              <section className="bg-white border border-[#DDE4E0] rounded-2xl p-8 text-center space-y-3">
                <div className="mx-auto w-11 h-11 rounded-xl bg-[#F4F6F5] text-[#0B3B2B] flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-[#0F1F18]">
                    Sem pedidos em curso neste momento
                  </h2>
                  <p className="text-sm text-[#556960] max-w-md mx-auto">
                    {orders.length > 0
                      ? 'Pode repetir o seu último pedido em 1 toque no separador Histórico ou ler o QR Code de uma mesa.'
                      : 'Digitalize o QR Code de qualquer restaurante FlowMenu ou explore os cardápios disponíveis para fazer o seu primeiro pedido.'}
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Ler / Carregar QR Code</span>
                  </button>
                  {orders.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Ver Histórico / Repetir Pedido</span>
                    </button>
                  ) : (
                    <Link
                      to="/explorar"
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg"
                    >
                      <span>Explorar Cardápios</span>
                    </Link>
                  )}
                </div>
              </section>
            )}

            <section
              aria-labelledby="heading-customer-alerts"
              className="bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 id="heading-customer-alerts" className="text-base font-bold text-[#0F1F18]">
                      Alertas Recentes{' '}
                      {unreadNotificationsCount > 0 ? (
                        <span className="ml-1.5 font-mono text-xs font-bold tabular-nums text-[#16A34A]">
                          ({unreadNotificationsCount} não{' '}
                          {unreadNotificationsCount === 1 ? 'lida' : 'lidas'})
                        </span>
                      ) : null}
                    </h2>
                    <p className="text-xs text-[#556960]">
                      Notificações automáticas sobre pedidos, mesas atendidas e prémios de fidelidade.
                    </p>
                  </div>
                </div>

                {unreadNotificationsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markNotificationsRead()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Marcar todas como lidas</span>
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <p className="text-sm text-[#556960] py-3">
                  Ainda não tem alertas registados. Assim que fizer um pedido num cardápio FlowMenu, receberá aqui cada actualização.
                </p>
              ) : (
                <ul className="divide-y divide-[#EEF2F0]">
                  {notifications.slice(0, 15).map((notif) => {
                    const statusMeta = notif.status ? ORDER_STATUS_META[notif.status] : null;
                    const categoryMeta =
                      NOTIFICATION_CATEGORY_META[notif.category] ??
                      NOTIFICATION_CATEGORY_META.ORDER_STATUS;
                    const badgeLabel = statusMeta ? statusMeta.label : categoryMeta.label;
                    const badgeClassName = statusMeta
                      ? statusMeta.className
                      : categoryMeta.tone === 'urgent' || categoryMeta.tone === 'warning'
                        ? 'text-[#B45309]'
                        : categoryMeta.tone === 'info'
                          ? 'text-[#0B3B2B]'
                          : 'text-[#15803D]';
                    const timeLabel = new Date(notif.createdAt).toLocaleString('pt-PT', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <li
                        key={notif.id}
                        className={`py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          notif.isRead ? 'opacity-75' : ''
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#0F1F18]">{notif.title}</span>
                            <span aria-hidden="true" className="text-[#86978E]">
                              ·
                            </span>
                            <span className={`text-xs font-semibold ${badgeClassName}`}>
                              {badgeLabel}
                            </span>
                            {!notif.isRead && (
                              <span className="text-[11px] font-bold text-[#16A34A]">· Nova</span>
                            )}
                          </div>
                          <p className="text-xs text-[#475850]">{notif.message}</p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs text-[#556960] font-mono tabular-nums">
                            {timeLabel}
                          </span>
                          {notif.actionPath && notif.actionPath !== '/meus-pedidos' && (
                            <Link
                              to={notif.actionPath}
                              onClick={() => {
                                if (!notif.isRead) {
                                  void markNotificationsRead(notif.id);
                                }
                              }}
                              className="text-xs font-semibold text-[#0B3B2B] hover:underline"
                            >
                              Abrir
                            </Link>
                          )}
                          {!notif.isRead && (
                            <button
                              type="button"
                              onClick={() => void markNotificationsRead(notif.id)}
                              className="text-xs font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                            >
                              Marcar lida
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: HISTÓRICO */}
        {activeTab === 'history' && (
          <section aria-labelledby="heading-customer-history" className="space-y-4">
            <div className="bg-white border border-[#DDE4E0] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <label htmlFor="customer-history-search" className="sr-only">
                  Pesquisar no histórico de pedidos
                </label>
                <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="customer-history-search"
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Procurar por restaurante, prato ou número (#...)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {(
                  [
                    { id: 'ALL', label: 'Todos' },
                    { id: 'COMPLETED', label: 'Concluídos' },
                    { id: 'CANCELLED', label: 'Cancelados' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHistoryFilter(opt.id)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                      historyFilter === opt.id
                        ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                        : 'bg-white text-[#475850] border-[#DDE4E0] hover:bg-[#F4F6F5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <h2 id="heading-customer-history" className="sr-only">
              Histórico completo de pedidos
            </h2>

            {loading && orders.length === 0 ? (
              <div className="bg-white border border-[#DDE4E0] rounded-2xl p-8 text-sm text-[#556960]">
                A carregar o seu histórico de pedidos...
              </div>
            ) : historyOrders.length === 0 ? (
              <div className="bg-white border border-[#DDE4E0] rounded-2xl p-10 text-center space-y-2">
                <p className="text-base font-bold text-[#0F1F18]">Nenhum pedido encontrado</p>
                <p className="text-sm text-[#556960]">
                  {orders.length === 0
                    ? 'Ainda não tem pedidos na sua conta.'
                    : 'Ajuste a pesquisa ou o filtro acima para ver outros pedidos.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {historyOrders.map((order) => {
                  const meta = ORDER_STATUS_META[order.status];
                  const dateLabel = new Date(order.createdAt).toLocaleString('pt-PT', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const whatsappContactUrl = buildWhatsappClickToChatUrl(
                    order.restaurant.settings?.whatsappNumber,
                    `Olá ${order.restaurant.name}, sobre o meu pedido #${order.orderNumber}.`,
                  );
                  const repeatParam = serializeRepeatOrderItemsParam(order.items);
                  const repeatHref = repeatParam
                    ? `/menu/${order.restaurant.slug}?itens=${encodeURIComponent(repeatParam)}`
                    : `/menu/${order.restaurant.slug}`;
                  const fulfillmentLabel = order.fulfillmentType
                    ? FULFILLMENT_LABELS[order.fulfillmentType]
                    : null;

                  return (
                    <article
                      key={order.id}
                      className="bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EEF2F0]">
                        <div className="flex items-center gap-3 min-w-0">
                          {order.restaurant.logoUrl ? (
                            <img
                              src={optimizeImageUrl(order.restaurant.logoUrl, { width: 128 })}
                              alt={order.restaurant.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-xl border border-[#DDE4E0] object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-[#F4F6F5] text-[#0B3B2B] flex items-center justify-center shrink-0">
                              <UtensilsCrossed className="w-5 h-5" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-mono text-sm font-bold text-[#0F1F18]">
                                #{order.orderNumber}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className={`font-bold ${meta.className}`}>{meta.label}</span>
                              {fulfillmentLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#475850]">
                                    {fulfillmentLabel}
                                  </span>
                                </>
                              )}
                              {order.loyaltyRewardRedeemed && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-[#15803D]">
                                    Prémio fidelidade resgatado
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="text-sm font-semibold text-[#0B3B2B] truncate">
                              {order.restaurant.name}
                            </p>
                            <p className="text-xs font-mono tabular-nums text-[#556960]">
                              {dateLabel}
                              {order.deliveryFeeKz && order.deliveryFeeKz > 0
                                ? ` · Taxa entrega: ${formatKz(order.deliveryFeeKz)}`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                          <span className="font-mono text-base font-extrabold tabular-nums text-[#0B3B2B]">
                            {formatKz(order.totalKz)}
                          </span>
                          {repeatParam && (
                            <Link
                              to={repeatHref}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Pedir Novamente</span>
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopyOrderSummary(order)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                          >
                            {copiedOrderId === order.id ? (
                              <>
                                <Check className="w-3 h-3 text-[#16A34A]" />
                                <span className="text-[#16A34A]">Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copiar Resumo</span>
                              </>
                            )}
                          </button>
                          <Link
                            to={`/menu/${order.restaurant.slug}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg"
                          >
                            <span>Cardápio</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                          {whatsappContactUrl && (
                            <a
                              href={whatsappContactUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                        </div>
                      </div>

                      <ul className="divide-y divide-[#EEF2F0] text-sm">
                        {order.items.map((item) => (
                          <li key={item.id} className="py-2 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <span className="text-[#2A3B33]">
                                <strong className="font-mono tabular-nums">{item.quantity}x</strong>{' '}
                                {item.productName}
                              </span>
                              {item.selectedOptionsSummary && (
                                <p className="text-xs text-[#556960]">
                                  {item.selectedOptionsSummary}
                                </p>
                              )}
                            </div>
                            <span className="font-mono text-xs font-semibold tabular-nums text-[#0F1F18] shrink-0">
                              {formatKz(item.subtotalKz)}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {(order.tableLabel || order.deliveryAddress || order.notes) && (
                        <div className="pt-3 border-t border-[#EEF2F0] text-xs text-[#475850] space-y-1">
                          {order.tableLabel && (
                            <p>
                              <strong>Mesa:</strong> {order.tableLabel}
                            </p>
                          )}
                          {order.deliveryAddress && (
                            <p>
                              <strong>Entrega / Local:</strong> {order.deliveryAddress}
                            </p>
                          )}
                          {order.notes && (
                            <p>
                              <strong>Observações:</strong> {order.notes}
                            </p>
                          )}
                        </div>
                      )}

                      {order.status === 'COMPLETED' && (
                        <div className="pt-3 border-t border-[#EEF2F0]">
                          {order.review ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-[#0F1F18]">A sua avaliação:</span>
                                <span className="font-mono font-bold text-[#B45309]">
                                  {'★'.repeat(order.review.rating)}
                                  <span className="text-[#CBD5D0]">
                                    {'★'.repeat(5 - order.review.rating)}
                                  </span>
                                </span>
                                {order.review.tag && (
                                  <span className="font-semibold text-[#15803D]">
                                    · {order.review.tag}
                                  </span>
                                )}
                              </div>
                              {order.review.comment && (
                                <p className="text-[#556960] italic">{order.review.comment}</p>
                              )}
                            </div>
                          ) : reviewDrafts[order.id]?.open ? (
                            <div className="pt-2 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#0F1F18]">
                                  Como foi a sua experiência em {order.restaurant.name}?
                                </span>
                                <div className="flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map((starVal) => {
                                    const active = (reviewDrafts[order.id]?.rating ?? 5) >= starVal;
                                    return (
                                      <button
                                        key={starVal}
                                        type="button"
                                        onClick={() =>
                                          updateReviewDraft(order.id, { rating: starVal })
                                        }
                                        aria-label={`${starVal} estrelas`}
                                        className="p-1 cursor-pointer"
                                      >
                                        <Star
                                          className={`w-4 h-4 ${
                                            active
                                              ? 'fill-[#F59E0B] text-[#F59E0B]'
                                              : 'text-[#CBD5D0]'
                                          }`}
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {REVIEW_QUICK_TAGS.map((tag) => {
                                  const selected = reviewDrafts[order.id]?.tag === tag;
                                  return (
                                    <button
                                      key={tag}
                                      type="button"
                                      onClick={() =>
                                        updateReviewDraft(order.id, { tag: selected ? '' : tag })
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                        selected
                                          ? 'bg-[#0B3B2B] text-white border-[#0B3B2B]'
                                          : 'bg-white text-[#2A3B33] border-[#DDE4E0] hover:bg-[#EFF3F1]'
                                      }`}
                                    >
                                      {tag}
                                    </button>
                                  );
                                })}
                              </div>

                              <input
                                type="text"
                                value={reviewDrafts[order.id]?.comment ?? ''}
                                onChange={(e) =>
                                  updateReviewDraft(order.id, { comment: e.target.value })
                                }
                                placeholder="Comentário curto (opcional)..."
                                className="w-full px-3 py-2 text-xs bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                              />

                              {reviewDrafts[order.id]?.error && (
                                <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                                  {reviewDrafts[order.id]?.error}
                                </p>
                              )}

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={reviewDrafts[order.id]?.submitting}
                                  onClick={() => void handleSubmitOrderReview(order.id)}
                                  className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer disabled:opacity-60"
                                >
                                  {reviewDrafts[order.id]?.submitting
                                    ? 'A enviar...'
                                    : 'Enviar Avaliação'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateReviewDraft(order.id, { open: false })}
                                  className="px-3 py-2 text-xs font-semibold text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => updateReviewDraft(order.id, { open: true })}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B3B2B] hover:underline cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5 text-[#F59E0B]" />
                              <span>Avaliar este pedido (1 toque)</span>
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: FIDELIDADE & FAVORITOS */}
        {activeTab === 'loyalty' && (
          <div className="space-y-8">
            <section aria-labelledby="heading-customer-loyalty" className="space-y-3">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#16A34A]" />
                <h2 id="heading-customer-loyalty" className="text-lg font-bold text-[#0F1F18]">
                  Os Meus Cartões de Fidelidade ({loyaltyCards.length})
                </h2>
              </div>

              {loyaltyCards.length === 0 ? (
                <div className="bg-white border border-[#DDE4E0] rounded-2xl p-6 text-sm text-[#556960]">
                  Ainda não tem carimbos de fidelidade. Sempre que concluir um pedido num restaurante com programa activo, os carimbos aparecem aqui.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {loyaltyCards.map((card) => (
                    <article
                      key={card.id}
                      className={`bg-white border rounded-2xl p-5 space-y-3 ${
                        card.progress.rewardReady ? 'border-[#16A34A]' : 'border-[#DDE4E0]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#0F1F18] truncate">
                            {card.restaurant.name}
                          </p>
                          <p className="text-xs text-[#556960]">{card.progress.rewardText}</p>
                        </div>
                        <Link
                          to={`/menu/${card.restaurant.slug}`}
                          className="px-3 py-1.5 text-xs font-bold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg shrink-0"
                        >
                          {card.progress.rewardReady ? 'Resgatar' : 'Pedir'}
                        </Link>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {Array.from({ length: card.progress.targetOrders }).map((_, idx) => {
                          const filled = idx < card.stampsCount;
                          return (
                            <span
                              key={idx}
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold border ${
                                filled
                                  ? 'bg-[#16A34A] text-white border-[#16A34A]'
                                  : 'bg-[#F8FAF9] text-[#86978E] border-[#DDE4E0]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={`font-semibold ${
                            card.progress.rewardReady ? 'text-[#15803D]' : 'text-[#475850]'
                          }`}
                        >
                          {card.progress.rewardReady
                            ? 'Prémio disponível! Active em 1 clique no carrinho deste restaurante'
                            : `Faltam ${card.progress.remainingOrders} pedidos para o prémio`}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#0B3B2B]">
                          {card.stampsCount}/{card.progress.targetOrders}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Favorite Dishes */}
            <section aria-labelledby="heading-customer-fav-dishes" className="space-y-3">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="w-4 h-4 text-[#0B3B2B]" />
                <h2 id="heading-customer-fav-dishes" className="text-lg font-bold text-[#0F1F18]">
                  Pratos Favoritos ({favoriteProducts.length})
                </h2>
              </div>

              {favoriteProducts.length === 0 ? (
                <div className="bg-white border border-[#DDE4E0] rounded-2xl p-6 text-sm text-[#556960]">
                  Toque no coração em qualquer prato dentro de um cardápio digital para o guardar aqui e aceder rapidamente.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {favoriteProducts.map((favProd) => (
                    <article
                      key={favProd.id}
                      className="bg-white border border-[#DDE4E0] rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <Link
                          to={`/menu/${favProd.restaurant.slug}?itens=${encodeURIComponent(`${favProd.product.id}:1`)}`}
                          className="text-sm font-bold text-[#0F1F18] hover:text-[#0B3B2B] hover:underline truncate block"
                        >
                          {favProd.product.name}
                        </Link>
                        <p className="text-xs text-[#556960] truncate">
                          {favProd.restaurant.name} ·{' '}
                          <span className="font-mono font-semibold tabular-nums text-[#0B3B2B]">
                            {formatKz(favProd.product.promoPriceKz ?? favProd.product.priceKz)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Link
                          to={`/menu/${favProd.restaurant.slug}`}
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg"
                        >
                          Ver
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleRemoveFavoriteProduct(favProd.productId)}
                          aria-label={`Remover ${favProd.product.name} dos pratos favoritos`}
                          className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                        >
                          <Heart className="w-4 h-4 fill-[#DC2626]" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Favorite Restaurants */}
            <section aria-labelledby="heading-customer-favorites" className="space-y-3">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-[#DC2626]" />
                <h2 id="heading-customer-favorites" className="text-lg font-bold text-[#0F1F18]">
                  Restaurantes Favoritos ({favorites.length})
                </h2>
              </div>

              {favorites.length === 0 ? (
                <div className="bg-white border border-[#DDE4E0] rounded-2xl p-6 text-sm text-[#556960]">
                  Ainda não guardou nenhum restaurante favorito. Clique em «Guardar» no cabeçalho de qualquer cardápio.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {favorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="bg-white border border-[#DDE4E0] rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/menu/${fav.restaurant.slug}`}
                          className="text-sm font-bold text-[#0B3B2B] hover:underline truncate block"
                        >
                          {fav.restaurant.name}
                        </Link>
                        {fav.restaurant.settings && (
                          <p className="text-xs text-[#556960] truncate">
                            {fav.restaurant.settings.neighborhood
                              ? `${fav.restaurant.settings.neighborhood} · ${fav.restaurant.settings.city}`
                              : fav.restaurant.settings.city}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveFavorite(fav.restaurantId)}
                        aria-label={`Remover ${fav.restaurant.name} dos favoritos`}
                        className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer shrink-0"
                      >
                        <Heart className="w-4 h-4 fill-[#DC2626]" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: PERFIL & MORADAS */}
        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Profile Preferences Form */}
            <section
              aria-labelledby="heading-customer-profile-form"
              className="lg:col-span-5 bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div>
                <h2 id="heading-customer-profile-form" className="text-base font-bold text-[#0F1F18]">
                  Dados Pessoais e Preferências
                </h2>
                <p className="text-xs text-[#556960]">
                  Estes dados preenchem automaticamente os seus próximos pedidos com 1 toque.
                </p>
              </div>

              {profileError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
                >
                  {profileError}
                </div>
              )}

              {profileFeedback && (
                <div
                  role="status"
                  className="p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs font-semibold text-[#166534]"
                >
                  {profileFeedback}
                </div>
              )}

              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="prof-name" className="block text-xs font-semibold text-[#2A3B33]">
                    Nome completo *
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="prof-phone" className="block text-xs font-semibold text-[#2A3B33]">
                    Telefone / WhatsApp
                  </label>
                  <input
                    id="prof-phone"
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="+244 923 000 000"
                    className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="prof-pin" className="block text-xs font-semibold text-[#2A3B33]">
                    Novo PIN de segurança (opcional · 4 a 6 dígitos)
                  </label>
                  <input
                    id="prof-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={profilePin}
                    onChange={(e) => setProfilePin(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={profile?.hasPin ? 'PIN configurado (deixe vazio p/ manter)' : 'Ex.: 4820'}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                {profile?.hasPin && profilePin.trim().length > 0 && (
                  <div className="space-y-1">
                    <label
                      htmlFor="customer-current-credential"
                      className="block text-xs font-semibold text-[#2A3B33]"
                    >
                      PIN actual ou palavra-passe *
                    </label>
                    <input
                      id="customer-current-credential"
                      type="password"
                      required
                      value={profileCurrentCredential}
                      onChange={(e) => setProfileCurrentCredential(e.target.value)}
                      placeholder="Confirme a sua credencial actual"
                      className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="prof-fulfillment"
                    className="block text-xs font-semibold text-[#2A3B33]"
                  >
                    Modo de pedido habitual
                  </label>
                  <select
                    id="prof-fulfillment"
                    value={defaultFulfillment}
                    onChange={(e) => setDefaultFulfillment(e.target.value as FulfillmentType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  >
                    <option value="ENTREGA">Entrega ao Domicílio</option>
                    <option value="RETIRADA">Levantamento no Local</option>
                    <option value="MESA">Consumo na Mesa</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="prof-payment"
                    className="block text-xs font-semibold text-[#2A3B33]"
                  >
                    Método de pagamento preferido
                  </label>
                  <select
                    id="prof-payment"
                    value={defaultPaymentMethod}
                    onChange={(e) => setDefaultPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  >
                    <option value="">Escolher na hora do pedido</option>
                    {Object.entries(CUSTOMER_PAYMENT_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="prof-notes" className="block text-xs font-semibold text-[#2A3B33]">
                    Observações habituais (alergias, ponto da carne...)
                  </label>
                  <textarea
                    id="prof-notes"
                    rows={2}
                    maxLength={240}
                    value={defaultOrderNotes}
                    onChange={(e) => setDefaultOrderNotes(e.target.value)}
                    placeholder="Ex.: Sem cebola, molho à parte, pagar por Multicaixa Express..."
                    className="w-full px-3 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={profileSaving || isOfflineSession}
                  className="w-full min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {profileSaving ? 'A guardar...' : 'Guardar Preferências'}
                </button>
              </form>

              <div className="pt-2 border-t border-[#EEF2F0]">
                <OfflineAccessCard
                  compact
                  snapshotProvider={() => ({
                    customerOrders: orders,
                  })}
                />
              </div>
            </section>

            {/* Saved Address Book */}
            <section
              aria-labelledby="heading-customer-addresses"
              className="lg:col-span-7 bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="heading-customer-addresses" className="text-base font-bold text-[#0F1F18]">
                    Moradas Guardadas ({addresses.length}/10)
                  </h2>
                  <p className="text-xs text-[#556960]">
                    Guarde Casa, Trabalho ou outros locais com pino GPS para checkout em 1 toque.
                  </p>
                </div>

                {!addressFormOpen && addresses.length < 10 && (
                  <button
                    type="button"
                    onClick={handleOpenNewAddress}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nova Morada</span>
                  </button>
                )}
              </div>

              <Modal
                open={addressFormOpen}
                onClose={() => {
                  setAddressFormOpen(false);
                  setAddressForm(EMPTY_ADDRESS_FORM);
                }}
                title={addressForm.editingId ? 'Editar Morada' : 'Adicionar Nova Morada'}
                subtitle="Guarde moradas e localização GPS para entregas mais rápidas."
                size="md"
                backdropClassName="bg-black/55"
                closeLabel="Fechar formulário de morada"
                closeDisabled={addressSaving}
                closeOnBackdrop={!addressSaving}
                closeOnEscape={!addressSaving}
                footer={
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={addressSaving}
                      onClick={() => {
                        setAddressFormOpen(false);
                        setAddressForm(EMPTY_ADDRESS_FORM);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      form="customer-address-form"
                      disabled={addressSaving}
                      className="px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {addressSaving ? 'A guardar...' : 'Guardar Morada'}
                    </button>
                  </div>
                }
              >
                <form
                  id="customer-address-form"
                  onSubmit={(e) => void handleSaveAddress(e)}
                  className="space-y-4"
                >

                  {addressError && (
                    <p
                      role="alert"
                      className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
                    >
                      {addressError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="addr-label"
                        className="block text-xs font-semibold text-[#2A3B33]"
                      >
                        Etiqueta *
                      </label>
                      <input
                        id="addr-label"
                        type="text"
                        required
                        value={addressForm.label}
                        onChange={(e) =>
                          setAddressForm((prev) => ({ ...prev, label: e.target.value }))
                        }
                        placeholder="Ex.: Casa"
                        className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label
                        htmlFor="addr-line"
                        className="block text-xs font-semibold text-[#2A3B33]"
                      >
                        Morada / Bairro *
                      </label>
                      <input
                        id="addr-line"
                        type="text"
                        required
                        value={addressForm.addressLine}
                        onChange={(e) =>
                          setAddressForm((prev) => ({ ...prev, addressLine: e.target.value }))
                        }
                        placeholder="Ex.: Talatona, Condomínio Girassol, Vivenda 14"
                        className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="addr-ref"
                      className="block text-xs font-semibold text-[#2A3B33]"
                    >
                      Ponto de referência (opcional)
                    </label>
                    <input
                      id="addr-ref"
                      type="text"
                      value={addressForm.referencePoint}
                      onChange={(e) =>
                        setAddressForm((prev) => ({ ...prev, referencePoint: e.target.value }))
                      }
                      placeholder="Ex.: Portão verde junto à farmácia"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCaptureAddressGps}
                        disabled={addressGpsBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#EFF3F1] rounded-lg cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>
                          {addressGpsBusy
                            ? 'A obter GPS...'
                            : addressForm.latitude != null
                              ? 'Actualizar GPS'
                              : 'Capturar GPS actual'}
                        </span>
                      </button>
                      {addressForm.latitude != null && addressForm.longitude != null && (
                        <span className="text-[11px] font-mono text-[#166534]">
                          {addressForm.latitude.toFixed(4)}, {addressForm.longitude.toFixed(4)}
                        </span>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2A3B33] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addressForm.isDefault}
                        onChange={(e) =>
                          setAddressForm((prev) => ({ ...prev, isDefault: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[#16A34A]"
                      />
                      <span>Definir como principal</span>
                    </label>
                  </div>

                  {addressGpsError && (
                    <p className="text-[11px] text-[#B45309]">{addressGpsError}</p>
                  )}

                </form>
              </Modal>

              {addresses.length === 0 ? (
                <div className="py-6 text-center space-y-2">
                  <MapPin className="w-6 h-6 text-[#86978E] mx-auto" />
                  <p className="text-sm font-medium text-[#556960]">
                    Ainda não guardou nenhuma morada de entrega.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#EEF2F0]">
                  {addresses.map((addr) => (
                    <li
                      key={addr.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-sm font-bold text-[#0F1F18]">{addr.label}</span>
                          {addr.isDefault && (
                            <span className="font-semibold text-[#15803D]">· Principal</span>
                          )}
                          {addr.latitude != null && addr.longitude != null && (
                            <span className="font-mono text-[#556960]">· GPS guardado</span>
                          )}
                        </div>
                        <p className="text-xs text-[#2A3B33]">{addr.addressLine}</p>
                        {addr.referencePoint && (
                          <p className="text-xs text-[#556960]">Ref.: {addr.referencePoint}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!addr.isDefault && (
                          <button
                            type="button"
                            onClick={() => void handleSetDefaultAddress(addr)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                          >
                            Principal
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEditAddress(addr)}
                          aria-label={`Editar morada ${addr.label}`}
                          className="p-2 text-[#475850] hover:text-[#0B3B2B] hover:bg-[#F4F6F5] rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingAddressId === addr.id}
                          onClick={() => void handleDeleteAddress(addr.id)}
                          aria-label={`Eliminar morada ${addr.label}`}
                          className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>
      <LazyQrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
