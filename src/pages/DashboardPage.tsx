import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  Building2,
  CheckCheck,
  CreditCard,
  Crosshair,
  FolderTree,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Palette,
  Plus,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { ImageUploader } from '../components/ImageUploader.tsx';
import { Modal } from '../components/Modal.tsx';
import { OfflineAccessCard } from '../components/OfflineAccessCard.tsx';
import { OfflineSessionBanner } from '../components/OfflineSessionBanner.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { BillingAlertBanner } from '../components/dashboard/BillingAlertBanner.tsx';
import { OverviewPanel } from '../components/dashboard/OverviewPanel.tsx';
import type { DashboardSectionKey } from '../components/dashboard/OverviewPanel.tsx';
import { PlanUpgradeNotice } from '../components/dashboard/PlanUpgradeNotice.tsx';

const SuperAdminMenusPanel = lazy(() =>
  import('../components/admin/SuperAdminMenusPanel.tsx').then((m) => ({
    default: m.SuperAdminMenusPanel,
  })),
);
const SuperAdminOrdersPanel = lazy(() =>
  import('../components/admin/SuperAdminOrdersPanel.tsx').then((m) => ({
    default: m.SuperAdminOrdersPanel,
  })),
);
const SuperAdminOverviewPanel = lazy(() =>
  import('../components/admin/SuperAdminOverviewPanel.tsx').then((m) => ({
    default: m.SuperAdminOverviewPanel,
  })),
);
const SuperAdminSubscriptionsPanel = lazy(() =>
  import('../components/admin/SuperAdminSubscriptionsPanel.tsx').then((m) => ({
    default: m.SuperAdminSubscriptionsPanel,
  })),
);
const SuperAdminUsersPanel = lazy(() =>
  import('../components/admin/SuperAdminUsersPanel.tsx').then((m) => ({
    default: m.SuperAdminUsersPanel,
  })),
);
const CategoriesPanel = lazy(() =>
  import('../components/dashboard/CategoriesPanel.tsx').then((m) => ({
    default: m.CategoriesPanel,
  })),
);
const OrdersPanel = lazy(() =>
  import('../components/dashboard/OrdersPanel.tsx').then((m) => ({
    default: m.OrdersPanel,
  })),
);
const ProductsPanel = lazy(() =>
  import('../components/dashboard/ProductsPanel.tsx').then((m) => ({
    default: m.ProductsPanel,
  })),
);
const QrCodePanel = lazy(() =>
  import('../components/dashboard/QrCodePanel.tsx').then((m) => ({
    default: m.QrCodePanel,
  })),
);
const SubscriptionStatusPanel = lazy(() =>
  import('../components/dashboard/SubscriptionStatusPanel.tsx').then((m) => ({
    default: m.SubscriptionStatusPanel,
  })),
);
const ThemePanel = lazy(() =>
  import('../components/dashboard/ThemePanel.tsx').then((m) => ({
    default: m.ThemePanel,
  })),
);
import { useAuth } from '../context/AuthContext.tsx';
import {
  ApiError,
  deleteCategory,
  deleteMembership,
  deleteProduct,
  fetchAdminMenus,
  fetchAdminOrders,
  fetchAdminOverview,
  fetchAdminPayments,
  fetchAdminRenewalRequests,
  fetchAdminSubscriptions,
  fetchAdminUsers,
  fetchBootstrapStatus,
  fetchCategories,
  fetchMenus,
  fetchOrders,
  fetchProducts,
  fetchRestaurantMemberships,
  fetchRestaurantSubscription,
  fetchRestaurants,
  fetchTheme,
  patchAdminRenewalRequest,
  patchAdminRestaurantSponsor,
  patchAdminUpdateSubscription,
  patchAdminUserActive,
  patchMembership,
  patchOrderStatus,
  patchRestaurantStatus,
  postAddMembership,
  postAdminCreatePayment,
  postAdminCreateSubscription,
  postApplyMenuTemplate,
  postCreateCategory,
  postCreateProduct,
  postCreateRestaurant,
  putUpdateCategory,
  putUpdateMenu,
  putUpdateProduct,
  putUpdateRestaurant,
  putUpdateTheme,
} from '../services/api.ts';
import { ANGOLA_CITIES_SUGGESTIONS } from '../shared/geo.ts';
import { PLAN_LABELS } from '../shared/health.ts';
import type {
  BillingCycleId,
  PaymentMethodId,
  PlanTierId,
  SubscriptionStatusId,
} from '../shared/health.ts';
import type { MenuTemplateId } from '../shared/menuTemplates.ts';
import type { OrderStatusValue } from '../shared/order.ts';
import { NOTIFICATION_CATEGORY_META } from '../shared/notifications.ts';
import { getPlanEntitlements, resolveEffectivePlan } from '../shared/planFeatures.ts';
import type { PlanEntitlements } from '../shared/planFeatures.ts';
import {
  collectDashboardImageUrls,
  prewarmOfflineImages,
} from '../services/offlineMediaCache.ts';
import type { ProductOptionGroup } from '../shared/productOptions.ts';
import { evaluateSubscriptionAccess } from '../shared/subscription.ts';
import type { SubscriptionEvaluationResult } from '../shared/subscription.ts';
import {
  addMembershipSchema,
  createRestaurantSchema,
  slugifyRestaurantName,
  updateRestaurantSchema,
} from '../shared/validation.ts';
import type {
  AdminMenuRecord,
  AdminOrderRecord,
  AdminOverviewResponse,
  AdminPaymentRecord,
  AdminSubscriptionRecord,
  AdminUserRecord,
  RenewalRequestRecord,
  RestaurantSubscriptionSummary,
} from '../types/admin.ts';
import type {
  GlobalRole,
  PilotBillingInfo,
  RestaurantRole,
  RestaurantStatus,
  RestaurantSummary,
  TeamMembership,
} from '../types/auth.ts';
import type {
  CategoryRecord,
  FontPreset,
  MenuRecord,
  OrderRecord,
  ProductRecord,
  ThemeRecord,
  UnifiedNotificationRecord,
} from '../types/menu.ts';

const STATUS_LABELS: Record<RestaurantStatus, { label: string; className: string }> = {
  ACTIVE: { label: 'Activo', className: 'text-[#16A34A]' },
  DRAFT: { label: 'Rascunho', className: 'text-[#D97706]' },
  SUSPENDED: { label: 'Suspenso', className: 'text-[#DC2626]' },
};

const SECTION_TITLES: Record<DashboardSectionKey, string> = {
  overview: 'Visão Geral',
  categories: 'Categorias',
  products: 'Produtos',
  orders: 'Pedidos',
  theme: 'Personalização',
  qrcode: 'QR Code',
  settings: 'Dados do Restaurante',
  memberships: 'Equipa e Acessos',
  billing: 'Plano Mensal',
  restaurants: 'Estabelecimentos',
  admin_overview: 'Consola Super Admin',
  admin_users: 'Utilizadores da Plataforma',
  admin_menus: 'Cardápios Globais',
  admin_subscriptions: 'Planos e Pagamentos',
  admin_orders: 'Pedidos Globais',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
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
    updateOfflineSnapshot,
    bootstrapSuperAdmin,
    logout,
  } = useAuth();

  const [canClaimSuperAdmin, setCanClaimSuperAdmin] = useState(false);
  const [claimPassword, setClaimPassword] = useState('');
  const [claimingSuperAdmin, setClaimingSuperAdmin] = useState(false);

  const [section, setSection] = useState<DashboardSectionKey>(() => {
    const requested = searchParams.get('secao') as DashboardSectionKey | null;
    if (requested && Object.prototype.hasOwnProperty.call(SECTION_TITLES, requested)) {
      if (!requested.startsWith('admin_') || user?.globalRole === 'SUPER_ADMIN') {
        return requested;
      }
    }
    return user?.globalRole === 'SUPER_ADMIN' ? 'admin_overview' : 'overview';
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const lastLiveNotifIdRef = useRef<string | null>(null);

  useBodyScrollLock(mobileSidebarOpen);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    function handleEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setMobileSidebarOpen(false);
      }
    }
    function handleDesktopResize(): void {
      if (window.innerWidth >= 1024) {
        setMobileSidebarOpen(false);
      }
    }
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleDesktopResize);
    return () => {
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleDesktopResize);
    };
  }, [mobileSidebarOpen]);

  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RestaurantStatus | ''>('');

  const [menus, setMenus] = useState<MenuRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('');
  const [productAvailableFilter, setProductAvailableFilter] = useState<'true' | 'false' | ''>('');

  const [memberships, setMemberships] = useState<TeamMembership[]>([]);
  const [loadingMemberships, setLoadingMemberships] = useState(false);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusValue | ''>('');

  const [theme, setTheme] = useState<ThemeRecord | null>(null);
  const [loadingTheme, setLoadingTheme] = useState(false);

  const [restaurantSub, setRestaurantSub] = useState<RestaurantSubscriptionSummary | null>(null);
  const [restaurantBillingStatus, setRestaurantBillingStatus] =
    useState<SubscriptionEvaluationResult | null>(null);
  const [billingInfo, setBillingInfo] = useState<PilotBillingInfo | null>(null);
  const [preferredUpgradePlan, setPreferredUpgradePlan] = useState<PlanTierId | null>(null);
  const [loadingRestaurantSub, setLoadingRestaurantSub] = useState(false);

  const [adminOverview, setAdminOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingAdminOverview, setLoadingAdminOverview] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [loadingAdminUsers, setLoadingAdminUsers] = useState(false);
  const [adminUserSearch, setAdminUserSearch] = useState('');
  const [adminUserRoleFilter, setAdminUserRoleFilter] = useState<GlobalRole | ''>('');
  const [adminMenus, setAdminMenus] = useState<AdminMenuRecord[]>([]);
  const [loadingAdminMenus, setLoadingAdminMenus] = useState(false);
  const [adminSubscriptions, setAdminSubscriptions] = useState<AdminSubscriptionRecord[]>([]);
  const [adminPayments, setAdminPayments] = useState<AdminPaymentRecord[]>([]);
  const [adminRenewalRequests, setAdminRenewalRequests] = useState<RenewalRequestRecord[]>([]);
  const [loadingAdminBilling, setLoadingAdminBilling] = useState(false);
  const [adminOrders, setAdminOrders] = useState<AdminOrderRecord[]>([]);
  const [loadingAdminOrders, setLoadingAdminOrders] = useState(false);
  const [adminOrderStatusFilter, setAdminOrderStatusFilter] = useState<OrderStatusValue | ''>('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newNeighborhood, setNewNeighborhood] = useState('');
  const [newCity, setNewCity] = useState('Luanda');
  const [newWhatsapp, setNewWhatsapp] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');

  const [editName, setEditName] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNeighborhood, setEditNeighborhood] = useState('');
  const [editCity, setEditCity] = useState('Luanda');
  const [editLatitude, setEditLatitude] = useState('');
  const [editLongitude, setEditLongitude] = useState('');
  const [editGoogleMapsUrl, setEditGoogleMapsUrl] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editEstimatedPrepMinutes, setEditEstimatedPrepMinutes] = useState('');
  const [editDeliveryFeeKz, setEditDeliveryFeeKz] = useState('');
  const [editIsOpenNow, setEditIsOpenNow] = useState(true);
  const [editInstagramUrl, setEditInstagramUrl] = useState('');
  const [editFacebookUrl, setEditFacebookUrl] = useState('');
  const [editDelivery, setEditDelivery] = useState(true);
  const [editLoyaltyEnabled, setEditLoyaltyEnabled] = useState(false);
  const [editLoyaltyTargetOrders, setEditLoyaltyTargetOrders] = useState('8');
  const [editLoyaltyRewardText, setEditLoyaltyRewardText] = useState('');
  const [editPaymentBankName, setEditPaymentBankName] = useState('');
  const [editPaymentIban, setEditPaymentIban] = useState('');
  const [editPaymentAccountHolder, setEditPaymentAccountHolder] = useState('');
  const [editPaymentExpressPhone, setEditPaymentExpressPhone] = useState('');
  const [detectingGps, setDetectingGps] = useState(false);

  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<RestaurantRole>('STAFF');
  const [memberOrders, setMemberOrders] = useState(true);
  const [memberAvailability, setMemberAvailability] = useState(true);

  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [confirmState, setConfirmState] = useState<
    | { kind: 'remove_member'; membership: TeamMembership }
    | { kind: 'toggle_status'; restaurant: RestaurantSummary; nextStatus: RestaurantStatus }
    | { kind: 'delete_category'; category: CategoryRecord }
    | { kind: 'delete_product'; product: ProductRecord }
    | null
  >(null);

  useEffect(() => {
    if (initializingSession) return;
    if (!isAuthenticated) {
      navigate('/entrar', { replace: true });
      return;
    }
    if (user && user.onboardingCompleted === false) {
      navigate('/entrar?configurar=1', { replace: true });
    }
  }, [initializingSession, isAuthenticated, user, navigate]);

  useEffect(() => {
    const requested = searchParams.get('secao') as DashboardSectionKey | null;
    if (!requested || !Object.prototype.hasOwnProperty.call(SECTION_TITLES, requested)) {
      return;
    }
    if (requested.startsWith('admin_') && user?.globalRole !== 'SUPER_ADMIN') {
      return;
    }
    setSection(requested);
  }, [searchParams, user?.globalRole]);

  useEffect(() => {
    if (!notifPopoverOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifPopoverOpen]);

  useEffect(() => {
    if (!user || user.globalRole === 'SUPER_ADMIN') {
      setCanClaimSuperAdmin(false);
      return;
    }
    let active = true;
    fetchBootstrapStatus()
      .then((status) => {
        if (active) setCanClaimSuperAdmin(Boolean(status.canBootstrapSuperAdmin));
      })
      .catch(() => {
        if (active) setCanClaimSuperAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const selectedRestaurant = restaurants.find((r) => r.id === selectedId) ?? restaurants[0] ?? null;

  const canAdminSelected = Boolean(
    user?.globalRole === 'SUPER_ADMIN' ||
      selectedRestaurant?.myMembership?.role === 'RESTAURANT_ADMIN',
  );

  const canToggleAvailabilitySelected = Boolean(
    canAdminSelected || selectedRestaurant?.myMembership?.canManageAvailability,
  );

  const canManageOrdersSelected = Boolean(
    canAdminSelected || selectedRestaurant?.myMembership?.canManageOrders,
  );

  const currentPlan: PlanTierId =
    selectedRestaurant?.effectivePlan ??
    resolveEffectivePlan(selectedRestaurant?.currentSubscription);

  const entitlements: PlanEntitlements =
    selectedRestaurant?.entitlements ?? getPlanEntitlements(currentPlan);

  const handleRequestUpgrade = useCallback((targetPlan: PlanTierId) => {
    setPreferredUpgradePlan(targetPlan);
    setSection('billing');
  }, []);

  const loadRestaurants = useCallback(async () => {
    if (!token) {
      if (isOfflineSession && offlineSnapshot?.restaurants) {
        const cached = offlineSnapshot.restaurants;
        setRestaurants(cached);
        setMenus(offlineSnapshot.menus ?? []);
        setCategories(offlineSnapshot.categories ?? []);
        setProducts(offlineSnapshot.products ?? []);
        setOrders(offlineSnapshot.orders ?? []);
        setSelectedId((prev) => {
          if (prev && cached.some((r) => r.id === prev)) return prev;
          if (
            offlineSnapshot.selectedRestaurantId &&
            cached.some((r) => r.id === offlineSnapshot.selectedRestaurantId)
          ) {
            return offlineSnapshot.selectedRestaurantId;
          }
          return cached[0]?.id ?? null;
        });
      }
      setLoadingRestaurants(false);
      return;
    }
    setLoadingRestaurants(true);
    try {
      const res = await fetchRestaurants(token, { search: searchQuery, status: statusFilter });
      setRestaurants(res.restaurants);
      const nextSelectedId =
        selectedId && res.restaurants.some((r) => r.id === selectedId)
          ? selectedId
          : (res.restaurants[0]?.id ?? null);
      setSelectedId((prev) => {
        if (prev && res.restaurants.some((r) => r.id === prev)) return prev;
        return res.restaurants[0]?.id ?? null;
      });
      if (!searchQuery && !statusFilter) {
        void prewarmOfflineImages(collectDashboardImageUrls(res.restaurants, []));
        void updateOfflineSnapshot({
          restaurants: res.restaurants,
          selectedRestaurantId: nextSelectedId,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar estabelecimentos.',
      });
    } finally {
      setLoadingRestaurants(false);
    }
  }, [token, isOfflineSession, offlineSnapshot, searchQuery, statusFilter, selectedId, updateOfflineSnapshot]);

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

  useEffect(() => {
    if (
      !loadingRestaurants &&
      restaurants.length === 0 &&
      user?.globalRole !== 'SUPER_ADMIN' &&
      section !== 'restaurants'
    ) {
      setSection('restaurants');
    }
  }, [loadingRestaurants, restaurants.length, section, user?.globalRole]);

  useEffect(() => {
    if (!selectedRestaurant) return;
    setEditName(selectedRestaurant.name);
    setEditSlug(selectedRestaurant.slug);
    setEditDescription(selectedRestaurant.description ?? '');
    setEditLogoUrl(selectedRestaurant.logoUrl ?? '');
    setEditCoverUrl(selectedRestaurant.coverUrl ?? '');
    setEditWhatsapp(selectedRestaurant.settings?.whatsappNumber ?? '');
    setEditPhone(selectedRestaurant.settings?.phone ?? '');
    setEditAddress(selectedRestaurant.settings?.address ?? '');
    setEditNeighborhood(selectedRestaurant.settings?.neighborhood ?? '');
    setEditCity(selectedRestaurant.settings?.city ?? 'Luanda');
    setEditLatitude(
      selectedRestaurant.settings?.latitude != null
        ? String(selectedRestaurant.settings.latitude)
        : '',
    );
    setEditLongitude(
      selectedRestaurant.settings?.longitude != null
        ? String(selectedRestaurant.settings.longitude)
        : '',
    );
    setEditGoogleMapsUrl(selectedRestaurant.settings?.googleMapsUrl ?? '');
    setEditHours(selectedRestaurant.settings?.openingHours ?? '');
    setEditEstimatedPrepMinutes(
      selectedRestaurant.settings?.estimatedPrepMinutes != null
        ? String(selectedRestaurant.settings.estimatedPrepMinutes)
        : '',
    );
    setEditDeliveryFeeKz(
      selectedRestaurant.settings?.deliveryFeeKz != null
        ? String(selectedRestaurant.settings.deliveryFeeKz)
        : '',
    );
    setEditIsOpenNow(selectedRestaurant.settings?.isOpenNow ?? true);
    setEditInstagramUrl(selectedRestaurant.settings?.instagramUrl ?? '');
    setEditFacebookUrl(selectedRestaurant.settings?.facebookUrl ?? '');
    setEditDelivery(selectedRestaurant.settings?.acceptsDelivery ?? true);
    setEditLoyaltyEnabled(Boolean(selectedRestaurant.settings?.loyaltyEnabled));
    setEditLoyaltyTargetOrders(
      String(selectedRestaurant.settings?.loyaltyTargetOrders ?? 8),
    );
    setEditLoyaltyRewardText(selectedRestaurant.settings?.loyaltyRewardText ?? '');
    setEditPaymentBankName(selectedRestaurant.settings?.paymentBankName ?? '');
    setEditPaymentIban(selectedRestaurant.settings?.paymentIban ?? '');
    setEditPaymentAccountHolder(selectedRestaurant.settings?.paymentAccountHolder ?? '');
    setEditPaymentExpressPhone(selectedRestaurant.settings?.paymentExpressPhone ?? '');
  }, [selectedRestaurant]);

  const loadMenusAndCategories = useCallback(async () => {
    if (!selectedRestaurant) {
      setMenus([]);
      setCategories([]);
      return;
    }
    if (!token) {
      if (isOfflineSession && offlineSnapshot) {
        setMenus(offlineSnapshot.menus ?? []);
        setCategories(offlineSnapshot.categories ?? []);
      } else {
        setMenus([]);
        setCategories([]);
      }
      setLoadingCategories(false);
      return;
    }
    setLoadingCategories(true);
    try {
      const [menuRes, catRes] = await Promise.all([
        fetchMenus(token, selectedRestaurant.id),
        fetchCategories(token, selectedRestaurant.id),
      ]);
      setMenus(menuRes.menus);
      setCategories(catRes.categories);
      void updateOfflineSnapshot({
        selectedRestaurantId: selectedRestaurant.id,
        menus: menuRes.menus,
        categories: catRes.categories,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar cardápio e categorias.',
      });
    } finally {
      setLoadingCategories(false);
    }
  }, [token, isOfflineSession, offlineSnapshot, selectedRestaurant, updateOfflineSnapshot]);

  const loadProducts = useCallback(async () => {
    if (!selectedRestaurant) {
      setProducts([]);
      return;
    }
    if (!token) {
      if (isOfflineSession && offlineSnapshot) {
        setProducts(offlineSnapshot.products ?? []);
      } else {
        setProducts([]);
      }
      setLoadingProducts(false);
      return;
    }
    setLoadingProducts(true);
    try {
      const res = await fetchProducts(token, selectedRestaurant.id, {
        search: productSearch,
        categoryId: productCategoryFilter,
        available: productAvailableFilter,
      });
      setProducts(res.products);
      if (!productSearch && !productCategoryFilter && !productAvailableFilter) {
        void prewarmOfflineImages(collectDashboardImageUrls([], res.products));
        void updateOfflineSnapshot({ products: res.products });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar produtos.',
      });
    } finally {
      setLoadingProducts(false);
    }
  }, [
    token,
    isOfflineSession,
    offlineSnapshot,
    selectedRestaurant,
    productSearch,
    productCategoryFilter,
    productAvailableFilter,
    updateOfflineSnapshot,
  ]);

  const isAdminSection = section.startsWith('admin_');

  useEffect(() => {
    if (!isAdminSection) {
      void loadMenusAndCategories();
    }
  }, [isAdminSection, loadMenusAndCategories]);

  useEffect(() => {
    if (!isAdminSection) {
      void loadProducts();
    }
  }, [isAdminSection, loadProducts]);

  const loadMemberships = useCallback(async () => {
    if (!token || !selectedRestaurant) {
      setMemberships([]);
      return;
    }
    setLoadingMemberships(true);
    try {
      const res = await fetchRestaurantMemberships(token, selectedRestaurant.id);
      setMemberships(res.memberships);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar membros da equipa.',
      });
    } finally {
      setLoadingMemberships(false);
    }
  }, [token, selectedRestaurant]);

  useEffect(() => {
    if (section === 'memberships') {
      void loadMemberships();
    }
  }, [section, loadMemberships]);

  const loadOrders = useCallback(async () => {
    if (!selectedRestaurant || !canManageOrdersSelected || !entitlements.whatsappCartOrders) {
      setOrders([]);
      return;
    }
    if (!token) {
      if (isOfflineSession && offlineSnapshot) {
        setOrders(offlineSnapshot.orders ?? []);
      } else {
        setOrders([]);
      }
      setLoadingOrders(false);
      return;
    }
    setLoadingOrders(true);
    try {
      const res = await fetchOrders(token, selectedRestaurant.id, orderStatusFilter);
      const list = Array.isArray(res.orders) ? res.orders : [];
      setOrders(list);
      if (!orderStatusFilter) {
        void updateOfflineSnapshot({ orders: list });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar pedidos.',
      });
    } finally {
      setLoadingOrders(false);
    }
  }, [
    token,
    isOfflineSession,
    offlineSnapshot,
    selectedRestaurant,
    canManageOrdersSelected,
    entitlements.whatsappCartOrders,
    orderStatusFilter,
    updateOfflineSnapshot,
  ]);

  useEffect(() => {
    if (section === 'orders') {
      void loadOrders();
    }
  }, [section, loadOrders]);

  const loadTheme = useCallback(async () => {
    if (!token || !selectedRestaurant) {
      setTheme(null);
      return;
    }
    setLoadingTheme(true);
    try {
      const res = await fetchTheme(token, selectedRestaurant.id);
      setTheme(res.theme);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar personalização.',
      });
    } finally {
      setLoadingTheme(false);
    }
  }, [token, selectedRestaurant]);

  useEffect(() => {
    if (section === 'theme' || section === 'products') {
      void loadTheme();
    }
  }, [section, loadTheme]);

  const loadRestaurantBilling = useCallback(async () => {
    if (!token || !selectedRestaurant) {
      setRestaurantSub(null);
      setRestaurantBillingStatus(null);
      setBillingInfo(null);
      return;
    }
    setLoadingRestaurantSub(true);
    try {
      const res = await fetchRestaurantSubscription(token, selectedRestaurant.id);
      setRestaurantSub(res.subscription);
      setRestaurantBillingStatus(res.billingStatus ?? null);
      setBillingInfo(res.billingInfo ?? null);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar assinatura comercial.',
      });
    } finally {
      setLoadingRestaurantSub(false);
    }
  }, [token, selectedRestaurant]);

  useEffect(() => {
    if (section === 'billing') {
      void loadRestaurantBilling();
    }
  }, [section, loadRestaurantBilling]);

  const loadAdminOverview = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminOverview(true);
    try {
      const res = await fetchAdminOverview(token);
      setAdminOverview(res);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar consola Super Admin.',
      });
    } finally {
      setLoadingAdminOverview(false);
    }
  }, [token, user?.globalRole]);

  const loadAdminUsers = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminUsers(true);
    try {
      const res = await fetchAdminUsers(token, {
        search: adminUserSearch,
        role: adminUserRoleFilter,
      });
      setAdminUsers(res.users);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar utilizadores.',
      });
    } finally {
      setLoadingAdminUsers(false);
    }
  }, [token, user?.globalRole, adminUserSearch, adminUserRoleFilter]);

  const loadAdminMenus = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminMenus(true);
    try {
      const res = await fetchAdminMenus(token);
      setAdminMenus(res.menus);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar cardápios globais.',
      });
    } finally {
      setLoadingAdminMenus(false);
    }
  }, [token, user?.globalRole]);

  const loadAdminBilling = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminBilling(true);
    try {
      const [subsRes, payRes, renewRes] = await Promise.all([
        fetchAdminSubscriptions(token),
        fetchAdminPayments(token),
        fetchAdminRenewalRequests(token),
      ]);
      setAdminSubscriptions(subsRes.subscriptions);
      setAdminPayments(payRes.payments);
      setAdminRenewalRequests(renewRes.renewalRequests);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar assinaturas e pagamentos.',
      });
    } finally {
      setLoadingAdminBilling(false);
    }
  }, [token, user?.globalRole]);

  const loadAdminOrders = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminOrders(true);
    try {
      const res = await fetchAdminOrders(token, adminOrderStatusFilter);
      setAdminOrders(res.orders);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao carregar pedidos globais.',
      });
    } finally {
      setLoadingAdminOrders(false);
    }
  }, [token, user?.globalRole, adminOrderStatusFilter]);

  useEffect(() => {
    if (section === 'admin_overview') void loadAdminOverview();
    if (section === 'admin_users') void loadAdminUsers();
    if (section === 'admin_menus') void loadAdminMenus();
    if (section === 'admin_subscriptions') void loadAdminBilling();
    if (section === 'admin_orders') void loadAdminOrders();
  }, [
    section,
    loadAdminOverview,
    loadAdminUsers,
    loadAdminMenus,
    loadAdminBilling,
    loadAdminOrders,
  ]);

  useEffect(() => {
    const newest = notifications[0];
    if (!newest) return;
    if (lastLiveNotifIdRef.current === null) {
      lastLiveNotifIdRef.current = newest.id;
      return;
    }
    if (lastLiveNotifIdRef.current === newest.id) return;
    lastLiveNotifIdRef.current = newest.id;

    if (
      (newest.category === 'NEW_ORDER' || newest.category === 'TABLE_CALL') &&
      section === 'orders'
    ) {
      void loadOrders();
    } else if (newest.category === 'SUBSCRIPTION_ALERT') {
      void loadRestaurants();
      if (section === 'billing') {
        void loadRestaurantBilling();
      }
    } else if (newest.category === 'RENEWAL_SUBMITTED' && user?.globalRole === 'SUPER_ADMIN') {
      if (section === 'admin_subscriptions') void loadAdminBilling();
      if (section === 'admin_overview') void loadAdminOverview();
    } else if (newest.category === 'TEAM_ACCESS') {
      void loadRestaurants();
    }
  }, [
    notifications,
    section,
    user?.globalRole,
    loadOrders,
    loadRestaurants,
    loadRestaurantBilling,
    loadAdminBilling,
    loadAdminOverview,
  ]);

  function handleSelectNotification(notif: UnifiedNotificationRecord): void {
    if (!notif.isRead) {
      void markNotificationsRead(notif.id);
    }
    if (notif.restaurantId && restaurants.some((r) => r.id === notif.restaurantId)) {
      setSelectedId(notif.restaurantId);
    }
    setNotifPopoverOpen(false);
    if (notif.actionPath) {
      if (notif.actionPath.startsWith('/painel')) {
        const queryIdx = notif.actionPath.indexOf('?');
        const params = new URLSearchParams(queryIdx >= 0 ? notif.actionPath.slice(queryIdx + 1) : '');
        const targetSection = params.get('secao') as DashboardSectionKey | null;
        if (targetSection && Object.prototype.hasOwnProperty.call(SECTION_TITLES, targetSection)) {
          if (!targetSection.startsWith('admin_') || user?.globalRole === 'SUPER_ADMIN') {
            setSection(targetSection);
            setSearchParams({ secao: targetSection }, { replace: true });
            return;
          }
        }
      }
      if (notif.actionPath.startsWith('/') && !/^\/[\\/]/.test(notif.actionPath)) {
        navigate(notif.actionPath);
      }
    }
  }

  async function handleCreateRestaurant(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;
    setFeedback(null);

    const parsed = createRestaurantSchema.safeParse({
      name: newName,
      slug: newSlug.trim() || undefined,
      neighborhood: newNeighborhood.trim() || undefined,
      city: newCity.trim() || 'Luanda',
      whatsappNumber: newWhatsapp.trim() || undefined,
      ownerEmail: newOwnerEmail.trim() || undefined,
    });

    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message ?? 'Verifique os dados do estabelecimento.',
      });
      return;
    }

    setBusyAction(true);
    try {
      const res = await postCreateRestaurant(token, parsed.data);
      setShowCreateForm(false);
      setNewName('');
      setNewSlug('');
      setNewNeighborhood('');
      setNewWhatsapp('');
      setNewOwnerEmail('');
      await loadRestaurants();
      setSelectedId(res.restaurant.id);
      setSection('overview');
      setFeedback({ type: 'success', text: `Restaurante "${res.restaurant.name}" criado.` });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao criar estabelecimento.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  function handleDetectRestaurantGps(): void {
    setFeedback(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setFeedback({
        type: 'error',
        text: 'O navegador não suporta GPS. Introduza as coordenadas ou link do Google Maps.',
      });
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditLatitude(pos.coords.latitude.toFixed(6));
        setEditLongitude(pos.coords.longitude.toFixed(6));
        setDetectingGps(false);
        setFeedback({
          type: 'success',
          text: 'Coordenadas GPS capturadas. Clique em "Guardar Alterações" para publicar.',
        });
      },
      () => {
        setDetectingGps(false);
        setFeedback({
          type: 'error',
          text: 'Não foi possível capturar o GPS automaticamente. Verifique a permissão de localização.',
        });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  }

  async function handleToggleOpenNow(nextOpen: boolean): Promise<void> {
    if (!token || !selectedRestaurant) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await putUpdateRestaurant(token, selectedRestaurant.id, { isOpenNow: nextOpen });
      await loadRestaurants();
      setFeedback({
        type: 'success',
        text: nextOpen
          ? 'Estabelecimento marcado como aberto para receber pedidos.'
          : 'Pedidos temporariamente colocados em pausa.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar estado operacional.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleUpdateRestaurant(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token || !selectedRestaurant) return;
    setFeedback(null);

    const latTrimmed = editLatitude.trim();
    const lngTrimmed = editLongitude.trim();
    const prepTrimmed = editEstimatedPrepMinutes.trim();
    const feeTrimmed = editDeliveryFeeKz.trim();

    const parsedLat = latTrimmed ? Number(latTrimmed.replace(',', '.')) : null;
    const parsedLng = lngTrimmed ? Number(lngTrimmed.replace(',', '.')) : null;
    const parsedPrep = prepTrimmed ? Number.parseInt(prepTrimmed, 10) : null;
    const parsedFee = feeTrimmed ? Number(feeTrimmed.replace(',', '.')) : null;

    if ((latTrimmed && !Number.isFinite(parsedLat)) || (lngTrimmed && !Number.isFinite(parsedLng))) {
      setFeedback({ type: 'error', text: 'Latitude e longitude devem ser números válidos.' });
      return;
    }
    if (prepTrimmed && !Number.isFinite(parsedPrep)) {
      setFeedback({ type: 'error', text: 'O tempo de preparação deve ser um número inteiro.' });
      return;
    }
    if (feeTrimmed && !Number.isFinite(parsedFee)) {
      setFeedback({ type: 'error', text: 'A taxa de entrega deve ser um valor numérico válido.' });
      return;
    }

    const parsedLoyaltyTarget = Number.parseInt(editLoyaltyTargetOrders.trim() || '8', 10);

    const parsed = updateRestaurantSchema.safeParse({
      name: editName,
      slug: editSlug,
      description: editDescription.trim() || null,
      logoUrl: entitlements.brandImages
        ? editLogoUrl.trim() || null
        : (selectedRestaurant.logoUrl ?? null),
      coverUrl: entitlements.brandImages
        ? editCoverUrl.trim() || null
        : (selectedRestaurant.coverUrl ?? null),
      whatsappNumber: editWhatsapp.trim() || null,
      phone: editPhone.trim() || null,
      address: editAddress.trim() || null,
      neighborhood: editNeighborhood.trim() || null,
      city: editCity.trim() || 'Luanda',
      latitude: parsedLat,
      longitude: parsedLng,
      googleMapsUrl: editGoogleMapsUrl.trim() || null,
      openingHours: editHours.trim() || null,
      estimatedPrepMinutes: parsedPrep,
      deliveryFeeKz: parsedFee,
      isOpenNow: editIsOpenNow,
      instagramUrl: editInstagramUrl.trim() || null,
      facebookUrl: editFacebookUrl.trim() || null,
      acceptsDelivery: editDelivery,
      loyaltyEnabled: entitlements.loyaltyProgram ? editLoyaltyEnabled : false,
      loyaltyTargetOrders: Number.isFinite(parsedLoyaltyTarget) ? parsedLoyaltyTarget : 8,
      loyaltyRewardText: editLoyaltyRewardText.trim() || null,
      paymentBankName: entitlements.paymentCoordinates
        ? editPaymentBankName.trim() || null
        : (selectedRestaurant.settings?.paymentBankName ?? null),
      paymentIban: entitlements.paymentCoordinates
        ? editPaymentIban.trim() || null
        : (selectedRestaurant.settings?.paymentIban ?? null),
      paymentAccountHolder: entitlements.paymentCoordinates
        ? editPaymentAccountHolder.trim() || null
        : (selectedRestaurant.settings?.paymentAccountHolder ?? null),
      paymentExpressPhone: entitlements.paymentCoordinates
        ? editPaymentExpressPhone.trim() || null
        : (selectedRestaurant.settings?.paymentExpressPhone ?? null),
    });

    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message ?? 'Dados inválidos para actualização.',
      });
      return;
    }

    setBusyAction(true);
    try {
      await putUpdateRestaurant(token, selectedRestaurant.id, parsed.data);
      await loadRestaurants();
      setFeedback({ type: 'success', text: 'Dados do estabelecimento guardados.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar estabelecimento.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleApplyMenuTemplate(
    templateId: MenuTemplateId,
    publishMenu: boolean,
  ): Promise<boolean> {
    if (!token || !selectedRestaurant) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await postApplyMenuTemplate(token, selectedRestaurant.id, {
        templateId,
        publishMenu,
      });
      await Promise.all([loadMenusAndCategories(), loadProducts(), loadRestaurants()]);
      setFeedback({
        type: 'success',
        text: `Modelo "${res.templateName}" importado: ${res.createdCategories} categorias e ${res.createdProducts} produtos criados.`,
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao importar modelo de cardápio.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleMenuPublish(menu: MenuRecord): Promise<void> {
    if (!token) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await putUpdateMenu(token, menu.id, { isPublished: !menu.isPublished });
      await loadMenusAndCategories();
      setFeedback({
        type: 'success',
        text: res.menu.isPublished
          ? 'Cardápio publicado com sucesso.'
          : 'Cardápio ocultado do acesso público.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao alterar estado do cardápio.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateCategory(payload: {
    restaurantId: string;
    name: string;
    description?: string | null;
    sortOrder: number;
    isActive: boolean;
  }): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await postCreateCategory(token, payload);
      await loadMenusAndCategories();
      setFeedback({ type: 'success', text: `Categoria "${payload.name}" criada.` });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao criar categoria.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleUpdateCategory(
    categoryId: string,
    payload: {
      name?: string;
      description?: string | null;
      sortOrder?: number;
      isActive?: boolean;
    },
  ): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await putUpdateCategory(token, categoryId, payload);
      await loadMenusAndCategories();
      await loadProducts();
      setFeedback({ type: 'success', text: 'Categoria actualizada.' });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar categoria.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleMoveCategory(
    category: CategoryRecord,
    direction: 'up' | 'down',
  ): Promise<void> {
    if (!token) return;
    const index = categories.findIndex((c) => c.id === category.id);
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || swapIndex < 0 || swapIndex >= categories.length) return;

    const neighbor = categories[swapIndex];
    const currentOrder = category.sortOrder;
    const neighborOrder =
      neighbor.sortOrder === currentOrder
        ? direction === 'up'
          ? Math.max(0, currentOrder - 1)
          : currentOrder + 1
        : neighbor.sortOrder;

    setBusyAction(true);
    setFeedback(null);
    try {
      await Promise.all([
        putUpdateCategory(token, category.id, { sortOrder: neighborOrder }),
        putUpdateCategory(token, neighbor.id, {
          sortOrder: neighbor.sortOrder === currentOrder ? currentOrder + (direction === 'up' ? 1 : 0) : currentOrder,
        }),
      ]);
      await loadMenusAndCategories();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao reordenar categorias.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateProduct(payload: {
    restaurantId: string;
    categoryId: string;
    name: string;
    description?: string | null;
    priceKz: number;
    promoPriceKz?: number | null;
    promoLabel?: string | null;
    optionsJson?: ProductOptionGroup[] | null;
    imageUrl?: string | null;
    isAvailable: boolean;
    isFeatured: boolean;
    sortOrder: number;
  }): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await postCreateProduct(token, payload);
      await Promise.all([loadProducts(), loadMenusAndCategories()]);
      setFeedback({ type: 'success', text: `Produto "${payload.name}" adicionado ao cardápio.` });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao criar produto.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleUpdateProduct(
    productId: string,
    payload: {
      categoryId?: string;
      name?: string;
      description?: string | null;
      priceKz?: number;
      promoPriceKz?: number | null;
      promoLabel?: string | null;
      optionsJson?: ProductOptionGroup[] | null;
      imageUrl?: string | null;
      isAvailable?: boolean;
      isFeatured?: boolean;
      sortOrder?: number;
    },
  ): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await putUpdateProduct(token, productId, payload);
      await Promise.all([loadProducts(), loadMenusAndCategories()]);
      setFeedback({ type: 'success', text: 'Produto actualizado.' });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar produto.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAddMember(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token || !selectedRestaurant) return;
    setFeedback(null);

    const parsed = addMembershipSchema.safeParse({
      email: memberEmail,
      role: memberRole,
      canManageOrders: memberOrders,
      canManageAvailability: memberAvailability,
    });

    if (!parsed.success) {
      setFeedback({
        type: 'error',
        text: parsed.error.issues[0]?.message ?? 'Dados do colaborador inválidos.',
      });
      return;
    }

    setBusyAction(true);
    try {
      await postAddMembership(token, selectedRestaurant.id, parsed.data);
      setMemberEmail('');
      await loadMemberships();
      setFeedback({ type: 'success', text: 'Colaborador adicionado à equipa.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao adicionar colaborador.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTogglePermission(
    membership: TeamMembership,
    field: 'canManageOrders' | 'canManageAvailability',
  ): Promise<void> {
    if (!token || !selectedRestaurant) return;
    setBusyAction(true);
    try {
      await patchMembership(token, selectedRestaurant.id, membership.id, {
        [field]: !membership[field],
      });
      await loadMemberships();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar permissão.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleConfirmModal(): Promise<void> {
    if (!token || !confirmState) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      if (confirmState.kind === 'remove_member' && selectedRestaurant) {
        await deleteMembership(token, selectedRestaurant.id, confirmState.membership.id);
        await loadMemberships();
        setFeedback({ type: 'success', text: 'Acesso do colaborador removido.' });
      } else if (confirmState.kind === 'toggle_status') {
        await patchRestaurantStatus(token, confirmState.restaurant.id, confirmState.nextStatus);
        await loadRestaurants();
        setFeedback({ type: 'success', text: 'Estado do estabelecimento actualizado.' });
      } else if (confirmState.kind === 'delete_category') {
        await deleteCategory(token, confirmState.category.id);
        await Promise.all([loadMenusAndCategories(), loadProducts()]);
        setFeedback({ type: 'success', text: 'Categoria eliminada.' });
      } else if (confirmState.kind === 'delete_product') {
        await deleteProduct(token, confirmState.product.id);
        await Promise.all([loadProducts(), loadMenusAndCategories()]);
        setFeedback({ type: 'success', text: 'Produto eliminado do cardápio.' });
      }
      setConfirmState(null);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Operação não concluída.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveTheme(payload: {
    primaryColor: string;
    accentColor: string;
    surfaceColor: string;
    fontPreset: FontPreset;
    showCoverImage: boolean;
  }): Promise<boolean> {
    if (!token || !selectedRestaurant) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await putUpdateTheme(token, selectedRestaurant.id, payload);
      setTheme(res.theme);
      setFeedback({ type: 'success', text: 'Personalização do cardápio guardada.' });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao guardar personalização.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleUpdateOrderStatus(
    orderId: string,
    status: OrderStatusValue,
  ): Promise<void> {
    if (!token) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await patchOrderStatus(token, orderId, status);
      await loadOrders();
      setFeedback({ type: 'success', text: 'Estado do pedido actualizado.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar estado do pedido.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleAdminUserActive(targetUser: AdminUserRecord): Promise<void> {
    if (!token) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await patchAdminUserActive(token, targetUser.id, !targetUser.isActive);
      await loadAdminUsers();
      setFeedback({
        type: 'success',
        text: targetUser.isActive
          ? `Conta de ${targetUser.name} desactivada.`
          : `Conta de ${targetUser.name} reactivada.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar estado da conta.',
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAdminCreateSubscription(payload: {
    restaurantId: string;
    plan: PlanTierId;
    status: SubscriptionStatusId;
    billingCycle?: BillingCycleId;
    setupFeeKz: number;
    monthlyFeeKz: number;
    startsAt?: string | null;
    expiresAt?: string | null;
    notes?: string | null;
  }): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await postAdminCreateSubscription(token, payload);
      await Promise.all([loadAdminBilling(), loadAdminOverview(), loadRestaurants()]);
      setFeedback({ type: 'success', text: 'Assinatura comercial atribuída ao restaurante.' });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao criar assinatura.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAdminUpdateSubscription(
    subscriptionId: string,
    payload: {
      plan?: PlanTierId;
      status?: SubscriptionStatusId;
      billingCycle?: BillingCycleId;
      expiresAt?: string | null;
      renewDays?: number;
    },
  ): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await patchAdminUpdateSubscription(token, subscriptionId, payload);
      await Promise.all([loadAdminBilling(), loadAdminOverview(), loadRestaurants()]);
      setFeedback({
        type: 'success',
        text: payload.renewDays
          ? `Assinatura renovada por +${payload.renewDays} dias e restaurante reactivado.`
          : 'Assinatura actualizada.',
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar assinatura.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClaimSuperAdmin(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!user || !claimPassword.trim()) return;
    setClaimingSuperAdmin(true);
    setFeedback(null);
    try {
      await bootstrapSuperAdmin({
        name: user.name,
        email: user.email,
        password: claimPassword,
      });
      setCanClaimSuperAdmin(false);
      setClaimPassword('');
      setSection('admin_overview');
      setFeedback({
        type: 'success',
        text: 'Conta promovida a Super Admin da FlowBusiness mantendo o seu restaurante.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Não foi possível activar o Super Admin.',
      });
    } finally {
      setClaimingSuperAdmin(false);
    }
  }

  async function handleAdminCreatePayment(payload: {
    restaurantId: string;
    subscriptionId: string;
    amountKz: number;
    method: PaymentMethodId;
    reference?: string | null;
    notes?: string | null;
    paidAt?: string | null;
    renewSubscription?: boolean;
    renewDays?: number;
  }): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await postAdminCreatePayment(token, payload);
      await Promise.all([loadAdminBilling(), loadAdminOverview(), loadRestaurants()]);
      setFeedback({
        type: 'success',
        text: res.subscriptionRenewed
          ? `Pagamento registado, assinatura renovada (+${payload.renewDays ?? 30} dias) e conta reactivada.`
          : 'Pagamento manual registado com sucesso.',
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao registar pagamento.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAdminReviewRenewalRequest(
    requestId: string,
    action: 'APPROVE' | 'REJECT',
  ): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await patchAdminRenewalRequest(token, requestId, { action });
      await Promise.all([loadAdminBilling(), loadAdminOverview(), loadRestaurants()]);
      setFeedback({
        type: 'success',
        text:
          action === 'APPROVE'
            ? 'Comprovativo aprovado! Assinatura renovada e restaurante activado.'
            : 'Pedido de renovação rejeitado.',
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao processar comprovativo.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAdminToggleSponsor(
    restaurantId: string,
    isSponsoredFeature: boolean,
    sponsoredDays = 30,
  ): Promise<boolean> {
    if (!token) return false;
    setBusyAction(true);
    setFeedback(null);
    try {
      await patchAdminRestaurantSponsor(token, restaurantId, {
        isSponsoredFeature,
        sponsoredDays,
      });
      await Promise.all([loadAdminBilling(), loadRestaurants()]);
      setFeedback({
        type: 'success',
        text: isSponsoredFeature
          ? `Destaque patrocinado activado por ${sponsoredDays} dias.`
          : 'Destaque patrocinado removido.',
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Erro ao actualizar destaque patrocinado.',
      });
      return false;
    } finally {
      setBusyAction(false);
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

  const isSuperAdmin = user.globalRole === 'SUPER_ADMIN';

  const superAdminNavItems: Array<{
    key: DashboardSectionKey;
    label: string;
    icon: typeof LayoutDashboard;
  }> = [
    { key: 'admin_overview', label: 'Visão Super Admin', icon: ShieldCheck },
    { key: 'restaurants', label: 'Restaurantes', icon: Building2 },
    { key: 'admin_menus', label: 'Cardápios Globais', icon: Globe },
    { key: 'admin_subscriptions', label: 'Planos & Pagamentos', icon: CreditCard },
    { key: 'admin_users', label: 'Utilizadores', icon: Users },
    { key: 'admin_orders', label: 'Pedidos Globais', icon: ShoppingBag },
  ];

  const navItems: Array<{
    key: DashboardSectionKey;
    label: string;
    icon: typeof LayoutDashboard;
    requiresRestaurant: boolean;
  }> = [
    { key: 'overview', label: 'Visão Geral', icon: LayoutDashboard, requiresRestaurant: true },
    { key: 'categories', label: 'Categorias', icon: FolderTree, requiresRestaurant: true },
    { key: 'products', label: 'Produtos', icon: Package, requiresRestaurant: true },
    { key: 'orders', label: 'Pedidos', icon: ShoppingBag, requiresRestaurant: true },
    { key: 'theme', label: 'Personalização', icon: Palette, requiresRestaurant: true },
    { key: 'qrcode', label: 'QR Code', icon: QrCode, requiresRestaurant: true },
    { key: 'settings', label: 'Dados do Restaurante', icon: Settings, requiresRestaurant: true },
    { key: 'memberships', label: 'Equipa e Acessos', icon: Users, requiresRestaurant: true },
    { key: 'billing', label: 'Plano Mensal', icon: CreditCard, requiresRestaurant: true },
    ...(!isSuperAdmin
      ? [{ key: 'restaurants' as const, label: 'Estabelecimentos', icon: Building2, requiresRestaurant: false }]
      : []),
  ];

  const primaryMenu = menus[0] ?? null;

  const selectedBillingStatus: SubscriptionEvaluationResult | null = selectedRestaurant
    ? (selectedRestaurant.billingStatus ??
      (section === 'billing' ? restaurantBillingStatus : null) ??
      evaluateSubscriptionAccess({
        restaurantStatus: selectedRestaurant.status,
        subscription: selectedRestaurant.currentSubscription ?? null,
      }))
    : null;

  const confirmTitle =
    confirmState?.kind === 'remove_member'
      ? 'Remover membro da equipa'
      : confirmState?.kind === 'delete_category'
        ? 'Eliminar categoria'
        : confirmState?.kind === 'delete_product'
          ? 'Eliminar produto'
          : confirmState?.nextStatus === 'SUSPENDED'
            ? 'Suspender estabelecimento'
            : 'Reactivar estabelecimento';

  const confirmDescription =
    confirmState?.kind === 'remove_member'
      ? `Tem a certeza que pretende revogar o acesso de ${confirmState.membership.user.name} (${confirmState.membership.user.email}) a este restaurante?`
      : confirmState?.kind === 'delete_category'
        ? `Tem a certeza que pretende eliminar a categoria "${confirmState.category.name}"? Todos os produtos associados a esta categoria também serão removidos.`
        : confirmState?.kind === 'delete_product'
          ? `Tem a certeza que pretende eliminar "${confirmState.product.name}" do cardápio?`
          : confirmState
            ? `Confirma a alteração do estado de "${confirmState.restaurant.name}" para ${STATUS_LABELS[confirmState.nextStatus].label}?`
            : '';

  const confirmLabel =
    confirmState?.kind === 'remove_member'
      ? 'Remover Acesso'
      : confirmState?.kind === 'delete_category' || confirmState?.kind === 'delete_product'
        ? 'Eliminar'
        : confirmState?.nextStatus === 'SUSPENDED'
          ? 'Suspender'
          : 'Reactivar';

  const unreadOrdersAlertsCount = notifications.filter(
    (n) =>
      !n.isRead &&
      (n.category === 'TABLE_CALL' || n.category === 'NEW_ORDER') &&
      (!selectedRestaurant || !n.restaurantId || n.restaurantId === selectedRestaurant.id),
  ).length;

  const unreadRenewalsAlertsCount = notifications.filter(
    (n) => !n.isRead && n.category === 'RENEWAL_SUBMITTED',
  ).length;

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-[#0F1F18] flex">
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
          className="print:hidden fixed inset-0 z-30 bg-black/45 lg:hidden touch-none overscroll-none"
        />
      )}

      <aside
        aria-label="Barra lateral de navegação"
        className={`print:hidden fixed inset-y-0 left-0 z-40 h-dvh w-64 bg-[#0B3B2B] text-white flex flex-col justify-between overflow-hidden transition-transform lg:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
          <div className="h-16 shrink-0 px-6 flex items-center justify-between border-b border-[#195440]">
            <Link to="/" className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
              FlowMenu
            </Link>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Fechar menu lateral"
              className="lg:hidden min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav
            aria-label="Menu do painel"
            className={`flex-1 overflow-y-auto overscroll-contain touch-pan-y ${
              isSuperAdmin ? 'px-3 py-2.5 space-y-2' : 'p-3.5 space-y-3'
            }`}
          >
            {isSuperAdmin && (
              <div className="space-y-0.5">
                <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#8AB8A7]">
                  FlowBusiness Global
                </p>
                {superAdminNavItems.map((item) => {
                  const Icon = item.icon;
                  const renewalCount =
                    item.key === 'admin_subscriptions' ? unreadRenewalsAlertsCount : 0;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setSection(item.key);
                        setMobileSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-[13px] leading-tight font-medium rounded-lg transition-colors cursor-pointer ${
                        section === item.key
                          ? 'bg-[#16A34A] text-white'
                          : 'text-[#D1E3DC] hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {renewalCount > 0 && (
                        <span className="text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded bg-[#D97706] text-white shrink-0">
                          {renewalCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div className={isSuperAdmin ? 'space-y-0.5' : 'space-y-1'}>
              {isSuperAdmin && (
                <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#8AB8A7]">
                  Gestão do Restaurante
                </p>
              )}
              {navItems.map((item) => {
                const Icon = item.icon;
                const disabled = item.requiresRestaurant && !selectedRestaurant;
                const showBillingAlertDot =
                  item.key === 'billing' && Boolean(selectedBillingStatus?.needsRenewal);
                const ordersAlertCount = item.key === 'orders' ? unreadOrdersAlertsCount : 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSection(item.key);
                      setMobileSidebarOpen(false);
                    }}
                    disabled={disabled}
                      className={`w-full min-h-[44px] lg:min-h-0 flex items-center justify-between gap-2 font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isSuperAdmin
                          ? 'px-3 py-1.5 text-[13px] leading-tight'
                          : 'px-3.5 py-2 text-sm'
                      } ${
                        section === item.key
                          ? 'bg-[#16A34A] text-white'
                          : 'text-[#D1E3DC] hover:bg-white/10'
                      }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {ordersAlertCount > 0 && (
                      <span className="text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded bg-[#D97706] text-white shrink-0">
                        {ordersAlertCount}
                      </span>
                    )}
                    {showBillingAlertDot && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          selectedBillingStatus?.isSuspended
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-[#D97706] text-white'
                        }`}
                      >
                        {selectedBillingStatus?.isSuspended ? 'Suspensa' : 'Renovar'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>

        <div className="shrink-0 px-4 py-3 border-t border-[#195440] space-y-2.5">
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="text-[#A9CEC0] truncate">{user.email}</p>
            <p className="text-[#8AB8A7] font-mono text-[11px]">
              {user.globalRole === 'SUPER_ADMIN' ? 'SUPER ADMIN' : 'CONTA RESTAURANTE'}
            </p>
          </div>
          <PWAInstallButton
            variant="contrast"
            label="Instalar Painel"
            className="w-full py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              void logout().then(() => navigate('/entrar', { replace: true }));
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Terminar Sessão</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        <header className="print:hidden sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-sm border-b border-[#DDE4E0] px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Abrir menu lateral"
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#0B3B2B] hover:bg-[#F4F6F5] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 truncate">
              <div className="text-sm text-[#556960] truncate">
                <span className="hidden sm:inline">Painel</span>
                <span className="hidden sm:inline mx-2">/</span>
                <span className="font-bold sm:font-semibold text-[#0F1F18]">
                  {SECTION_TITLES[section]}
                </span>
                {selectedRestaurant && section !== 'restaurants' && (
                  <>
                    <span className="hidden md:inline mx-2">/</span>
                    <span className="hidden md:inline text-[#0B3B2B] font-medium">
                      {selectedRestaurant.name}
                    </span>
                  </>
                )}
              </div>
              {selectedRestaurant && section !== 'restaurants' && (
                <p className="md:hidden text-[11px] font-medium text-[#556960] truncate leading-tight">
                  {selectedRestaurant.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {restaurants.length > 1 && (
              <select
                aria-label="Seleccionar estabelecimento activo"
                value={selectedRestaurant?.id ?? ''}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setProductCategoryFilter('');
                }}
                className="hidden sm:block px-3 py-2 text-xs font-medium bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg max-w-48 truncate"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}

            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifPopoverOpen((prev) => !prev)}
                aria-label={`Notificações${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} não lidas)` : ''}`}
                aria-expanded={notifPopoverOpen}
                data-testid="dashboard-notifications-bell"
                className="relative min-w-[44px] min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                <span className="hidden md:inline">Alertas</span>
                {unreadNotificationsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold tabular-nums rounded bg-[#D97706] text-white">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                )}
              </button>

              {notifPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Centro de Notificações"
                  className="fixed inset-x-3 top-[72px] sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-96 bg-white border border-[#DDE4E0] rounded-2xl shadow-xl z-50 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[#EEF2F0] flex items-center justify-between gap-2 bg-[#F8FAF9]">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#0F1F18]">Notificações</span>
                      {unreadNotificationsCount > 0 && (
                        <span className="text-[11px] font-mono font-semibold tabular-nums text-[#B45309]">
                          ({unreadNotificationsCount} novas)
                        </span>
                      )}
                    </div>
                    {unreadNotificationsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markNotificationsRead()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Marcar lidas</span>
                      </button>
                    )}
                  </div>

                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#556960]">
                      Ainda não existem alertas para esta conta. Novos pedidos, chamadas de mesa e renovações aparecerão aqui em tempo real.
                    </div>
                  ) : (
                    <ul className="max-h-96 overflow-y-auto overscroll-contain divide-y divide-[#EEF2F0]">
                      {notifications.slice(0, 14).map((notif) => {
                        const catMeta =
                          NOTIFICATION_CATEGORY_META[notif.category] ??
                          NOTIFICATION_CATEGORY_META.ORDER_STATUS;
                        const timeLabel = new Date(notif.createdAt).toLocaleTimeString('pt-PT', {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <li key={notif.id}>
                            <button
                              type="button"
                              onClick={() => handleSelectNotification(notif)}
                              className={`w-full text-left px-4 py-3 hover:bg-[#F4F6F5] transition-colors cursor-pointer space-y-1 ${
                                notif.isRead ? 'opacity-70' : 'bg-[#FFFDF5]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-wide ${
                                    catMeta.tone === 'urgent' || catMeta.tone === 'warning'
                                      ? 'text-[#B45309]'
                                      : catMeta.tone === 'info'
                                        ? 'text-[#0B3B2B]'
                                        : 'text-[#15803D]'
                                  }`}
                                >
                                  {catMeta.label}
                                </span>
                                <span className="text-[10px] font-mono tabular-nums text-[#556960]">
                                  {timeLabel}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-[#0F1F18] leading-snug">
                                {notif.title}
                              </p>
                              <p className="text-[11px] text-[#475850] leading-relaxed line-clamp-2">
                                {notif.message}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Novo Restaurante</span>
              <span className="sm:hidden">Novo</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 pb-24 lg:pb-8 max-w-6xl w-full mx-auto space-y-6">
          <OfflineSessionBanner />

          {feedback && (
            <div
              role="status"
              className={`p-4 rounded-lg border text-sm flex items-center justify-between gap-4 ${
                feedback.type === 'success'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Fechar aviso"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {canClaimSuperAdmin && !isSuperAdmin && (
            <section
              aria-labelledby="heading-claim-super-admin"
              className="bg-white border border-[#16A34A]/40 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-[#F0FDF4] text-[#16A34A] shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 id="heading-claim-super-admin" className="text-sm font-bold text-[#0F1F18]">
                    Activar acesso Super Admin da FlowBusiness
                  </h2>
                  <p className="text-xs text-[#556960] leading-relaxed">
                    Ainda não existe um administrador global na plataforma. Pode promover esta conta (
                    <span className="font-semibold text-[#0F1F18]">{user.email}</span>) a Super Admin
                    mantendo o acesso completo ao seu restaurante.
                  </p>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleClaimSuperAdmin(e)}
                className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1"
              >
                <label htmlFor="claim-super-admin-password" className="sr-only">
                  Palavra-passe actual da conta
                </label>
                <input
                  id="claim-super-admin-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="current-password"
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder="Confirme a sua palavra-passe actual"
                  className="flex-1 px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                />
                <button
                  type="submit"
                  disabled={claimingSuperAdmin}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{claimingSuperAdmin ? 'A activar...' : 'Activar Super Admin'}</span>
                </button>
              </form>
            </section>
          )}

          {selectedRestaurant &&
            selectedBillingStatus &&
            selectedBillingStatus.warningLevel !== 'NONE' &&
            !section.startsWith('admin_') &&
            section !== 'billing' && (
              <BillingAlertBanner
                restaurantName={selectedRestaurant.name}
                billingStatus={selectedBillingStatus}
                isSuperAdmin={isSuperAdmin}
                onOpenBilling={() => setSection('billing')}
                onOpenAdminSubscriptions={() => setSection('admin_subscriptions')}
              />
            )}

          <Modal
            open={showCreateForm}
            onClose={() => setShowCreateForm(false)}
            title="Registar Novo Estabelecimento"
            subtitle="Configure os dados principais do estabelecimento e o seu endereço público."
            size="lg"
            backdropClassName="bg-black/55"
            closeLabel="Fechar formulário de estabelecimento"
            closeDisabled={busyAction}
            closeOnBackdrop={!busyAction}
            closeOnEscape={!busyAction}
            footer={
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  disabled={busyAction}
                  className="px-4 py-2 text-sm font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="create-restaurant-form"
                  disabled={busyAction}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busyAction ? 'A criar...' : 'Guardar Estabelecimento'}
                </button>
              </div>
            }
          >
            <form
              id="create-restaurant-form"
              onSubmit={(e) => void handleCreateRestaurant(e)}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
                <div className="space-y-1.5">
                  <label htmlFor="create-name" className="block text-xs font-semibold text-[#2A3B33]">
                    Nome comercial
                  </label>
                  <input
                    id="create-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      if (!newSlug) {
                        setNewSlug(slugifyRestaurantName(e.target.value));
                      }
                    }}
                    placeholder="Ex.: Sabores de Benguela"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="create-slug" className="block text-xs font-semibold text-[#2A3B33]">
                    Slug público (/menu/...)
                  </label>
                  <input
                    id="create-slug"
                    type="text"
                    value={newSlug}
                    onChange={(e) => setNewSlug(slugifyRestaurantName(e.target.value))}
                    placeholder="sabores-de-benguela"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="create-whatsapp" className="block text-xs font-semibold text-[#2A3B33]">
                    WhatsApp de pedidos
                  </label>
                  <input
                    id="create-whatsapp"
                    type="text"
                    value={newWhatsapp}
                    onChange={(e) => setNewWhatsapp(e.target.value)}
                    placeholder="+244 923 000 000"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="create-city" className="block text-xs font-semibold text-[#2A3B33]">
                    Cidade / Província
                  </label>
                  <input
                    id="create-city"
                    list="angola-cities-list"
                    type="text"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="create-neighborhood" className="block text-xs font-semibold text-[#2A3B33]">
                    Bairro / Zona (opcional)
                  </label>
                  <input
                    id="create-neighborhood"
                    type="text"
                    value={newNeighborhood}
                    onChange={(e) => setNewNeighborhood(e.target.value)}
                    placeholder="Ex.: Maianga, Talatona, Restinga"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                {user.globalRole === 'SUPER_ADMIN' && (
                  <div className="sm:col-span-2 space-y-1.5">
                    <label htmlFor="create-owner" className="block text-xs font-semibold text-[#2A3B33]">
                      Email do administrador do restaurante (opcional · Modelo A)
                    </label>
                    <input
                      id="create-owner"
                      type="email"
                      value={newOwnerEmail}
                      onChange={(e) => setNewOwnerEmail(e.target.value)}
                      placeholder="cliente@restaurante.ao"
                      className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                    />
                  </div>
                )}

            </form>
          </Modal>

          <Suspense
            fallback={
              <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
                A carregar painel...
              </div>
            }
          >
            {section === 'admin_overview' && isSuperAdmin && (
              <SuperAdminOverviewPanel
                overview={adminOverview}
                loading={loadingAdminOverview}
                onRefresh={() => void loadAdminOverview()}
                onNavigateTab={(tab) => setSection(tab)}
              />
            )}

            {section === 'admin_users' && isSuperAdmin && (
              <SuperAdminUsersPanel
                currentUserId={user.id}
                users={adminUsers}
                loading={loadingAdminUsers}
                busyAction={busyAction}
                search={adminUserSearch}
                roleFilter={adminUserRoleFilter}
                onSearchChange={setAdminUserSearch}
                onRoleFilterChange={setAdminUserRoleFilter}
                onToggleUserActive={handleToggleAdminUserActive}
              />
            )}

            {section === 'admin_menus' && isSuperAdmin && (
              <SuperAdminMenusPanel
                menus={adminMenus}
                loading={loadingAdminMenus}
                onManageRestaurant={(restId) => {
                  setSelectedId(restId);
                  setSection('overview');
                }}
              />
            )}

            {section === 'admin_subscriptions' && isSuperAdmin && (
              <SuperAdminSubscriptionsPanel
                restaurants={restaurants}
                subscriptions={adminSubscriptions}
                payments={adminPayments}
                renewalRequests={adminRenewalRequests}
                loading={loadingAdminBilling}
                busyAction={busyAction}
                onCreateSubscription={handleAdminCreateSubscription}
                onUpdateSubscription={handleAdminUpdateSubscription}
                onCreatePayment={handleAdminCreatePayment}
                onReviewRenewalRequest={handleAdminReviewRenewalRequest}
                onToggleSponsor={handleAdminToggleSponsor}
              />
            )}

            {section === 'admin_orders' && isSuperAdmin && (
              <SuperAdminOrdersPanel
                orders={adminOrders}
                loading={loadingAdminOrders}
                statusFilter={adminOrderStatusFilter}
                onStatusFilterChange={setAdminOrderStatusFilter}
                onRefresh={() => void loadAdminOrders()}
              />
            )}

            {section === 'overview' && selectedRestaurant && (
              <div className="space-y-6">
                <OverviewPanel
                  restaurant={selectedRestaurant}
                  menu={primaryMenu}
                  categories={categories}
                  products={products}
                  entitlements={entitlements}
                  canAdmin={canAdminSelected && !isOfflineSession}
                  busyAction={busyAction}
                  onTogglePublish={handleToggleMenuPublish}
                  onToggleOpenNow={handleToggleOpenNow}
                  onApplyTemplate={handleApplyMenuTemplate}
                  onNavigateSection={(next) => setSection(next)}
                  onRequestUpgrade={handleRequestUpgrade}
                />
                <OfflineAccessCard
                  snapshotProvider={() => ({
                    restaurants,
                    selectedRestaurantId: selectedRestaurant.id,
                    menus,
                    categories,
                    products,
                    orders,
                  })}
                />
              </div>
            )}

            {section === 'billing' && selectedRestaurant && (token ? (
              <SubscriptionStatusPanel
                token={token}
                restaurantId={selectedRestaurant.id}
                restaurantName={selectedRestaurant.name}
                restaurantSlug={selectedRestaurant.slug}
                restaurantStatus={selectedRestaurant.status}
                subscription={restaurantSub}
                billingStatus={restaurantBillingStatus ?? selectedBillingStatus ?? undefined}
                preferredPlan={preferredUpgradePlan}
                billingInfo={billingInfo}
                loading={loadingRestaurantSub}
                onNotify={(type, text) => setFeedback({ type, text })}
              />
            ) : (
              <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 text-sm text-[#556960]">
                Ligue-se à internet e sincronize a sessão para consultar pagamentos e enviar comprovativos.
              </div>
            ))}

            {section === 'orders' && selectedRestaurant && (token || isOfflineSession) && (
              <OrdersPanel
                token={token ?? ''}
                restaurantId={selectedRestaurant.id}
                restaurantName={selectedRestaurant.name}
                whatsappNumber={selectedRestaurant.settings?.whatsappNumber}
                entitlements={entitlements}
                orders={orders}
                loading={loadingOrders}
                canManageOrders={canManageOrdersSelected && !isOfflineSession}
                busyAction={busyAction}
                statusFilter={orderStatusFilter}
                onStatusFilterChange={setOrderStatusFilter}
                onRefresh={() => void loadOrders()}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onRequestUpgrade={handleRequestUpgrade}
                onNotify={(type, text) => setFeedback({ type, text })}
              />
            )}

            {section === 'theme' && selectedRestaurant && (
              <ThemePanel
                restaurant={selectedRestaurant}
                theme={theme}
                entitlements={entitlements}
                loading={loadingTheme}
                canAdmin={canAdminSelected && !isOfflineSession}
                busyAction={busyAction}
                onSaveTheme={handleSaveTheme}
                onValidationError={(msg) => setFeedback({ type: 'error', text: msg })}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}

            {section === 'qrcode' && selectedRestaurant && (
              <QrCodePanel
                restaurant={selectedRestaurant}
                menu={primaryMenu}
                entitlements={entitlements}
                onNavigateOverview={() => setSection('overview')}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}

            {section === 'categories' && selectedRestaurant && (
              <CategoriesPanel
                restaurantId={selectedRestaurant.id}
                categories={categories}
                entitlements={entitlements}
                loading={loadingCategories}
                canAdmin={canAdminSelected && !isOfflineSession}
                busyAction={busyAction}
                onCreateCategory={handleCreateCategory}
                onUpdateCategory={handleUpdateCategory}
                onMoveCategory={handleMoveCategory}
                onRequestDeleteCategory={(cat) => setConfirmState({ kind: 'delete_category', category: cat })}
                onApplyTemplate={handleApplyMenuTemplate}
                onRequestUpgrade={handleRequestUpgrade}
                onValidationError={(msg) => setFeedback({ type: 'error', text: msg })}
              />
            )}

            {section === 'products' && selectedRestaurant && (token || isOfflineSession) && (
              <ProductsPanel
                token={token ?? ''}
                restaurantId={selectedRestaurant.id}
                restaurantName={selectedRestaurant.name}
                restaurantSlug={selectedRestaurant.slug}
                primaryColor={theme?.primaryColor ?? '#0B3B2B'}
                accentColor={theme?.accentColor ?? '#16A34A'}
                categories={categories}
                products={products}
                entitlements={entitlements}
                loading={loadingProducts}
                canAdmin={canAdminSelected && !isOfflineSession}
                canToggleAvailability={canToggleAvailabilitySelected && !isOfflineSession}
                busyAction={busyAction}
                searchQuery={productSearch}
                categoryFilter={productCategoryFilter}
                availableFilter={productAvailableFilter}
                onSearchChange={setProductSearch}
                onCategoryFilterChange={setProductCategoryFilter}
                onAvailableFilterChange={setProductAvailableFilter}
                onCreateProduct={handleCreateProduct}
                onUpdateProduct={handleUpdateProduct}
                onRequestDeleteProduct={(prod) => setConfirmState({ kind: 'delete_product', product: prod })}
                onNavigateCategories={() => setSection('categories')}
                onValidationError={(msg) => setFeedback({ type: 'error', text: msg })}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}
          </Suspense>

          {section === 'restaurants' && (
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative">
                  <label htmlFor="restaurant-search" className="sr-only">
                    Pesquisar restaurantes
                  </label>
                  <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="restaurant-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Pesquisar por nome ou slug..."
                    className="w-full sm:w-72 pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg">
                  {(['', 'ACTIVE', 'DRAFT', 'SUSPENDED'] as const).map((statusVal) => (
                    <button
                      key={statusVal || 'ALL'}
                      type="button"
                      onClick={() => setStatusFilter(statusVal)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        statusFilter === statusVal
                          ? 'bg-white text-[#0B3B2B] shadow-xs'
                          : 'text-[#475850] hover:text-[#0F1F18]'
                      }`}
                    >
                      {statusVal === '' ? 'Todos' : STATUS_LABELS[statusVal].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
                {loadingRestaurants ? (
                  <div className="p-8 text-sm text-[#556960]">A carregar estabelecimentos...</div>
                ) : restaurants.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-base font-bold text-[#0F1F18]">Nenhum estabelecimento registado</p>
                    <p className="text-sm text-[#556960]">
                      Crie o primeiro restaurante para configurar o cardápio digital e a equipa.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreateForm(true)}
                      className="px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
                    >
                      Criar Primeiro Restaurante
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Mobile cards for establishments */}
                    <div className="md:hidden divide-y divide-[#EEF2F0]">
                      {restaurants.map((rest) => {
                        const isSelected = selectedRestaurant?.id === rest.id;
                        const statusMeta = STATUS_LABELS[rest.status];
                        return (
                          <article
                            key={rest.id}
                            className={`p-4 space-y-3 ${isSelected ? 'bg-[#F2F7F4]' : ''}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <h3 className="text-sm font-bold text-[#0F1F18] truncate">
                                  {rest.name}
                                </h3>
                                <p className="font-mono text-xs text-[#475850] truncate">
                                  /menu/{rest.slug}
                                </p>
                              </div>
                              <span className={`text-xs font-semibold shrink-0 ${statusMeta.className}`}>
                                {statusMeta.label}
                              </span>
                            </div>

                            {rest.billingStatus?.isSuspended ? (
                              <p className="text-xs font-medium text-[#DC2626]">
                                {rest.billingStatus.isExpired
                                  ? 'Mensalidade expirada'
                                  : 'Renovação pendente'}
                              </p>
                            ) : rest.billingStatus?.needsRenewal ? (
                              <p className="text-xs font-medium text-[#D97706]">
                                {rest.billingStatus.isExpiringSoon &&
                                rest.billingStatus.daysUntilExpiration !== null
                                  ? `Expira em ${rest.billingStatus.daysUntilExpiration}d`
                                  : 'Pagamento em atraso'}
                              </p>
                            ) : null}

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <p className="text-xs text-[#556960] font-mono tabular-nums">
                                {rest._count?.products ?? 0} prod · {rest._count?.memberships ?? 0} equipa
                              </p>
                              <div className="flex items-center gap-2">
                                {user.globalRole === 'SUPER_ADMIN' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmState({
                                        kind: 'toggle_status',
                                        restaurant: rest,
                                        nextStatus: rest.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                                      })
                                    }
                                    className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#475850] bg-[#F4F6F5] rounded-xl cursor-pointer"
                                  >
                                    {rest.status === 'SUSPENDED' ? 'Reactivar' : 'Suspender'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(rest.id);
                                    setProductCategoryFilter('');
                                    setSection('overview');
                                  }}
                                  className="min-h-[40px] px-4 py-1.5 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl cursor-pointer"
                                >
                                  Gerir
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    {/* Desktop table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                          <th className="py-3 px-6">Restaurante</th>
                          <th className="py-3 px-6">Slug</th>
                          <th className="py-3 px-6">Estado</th>
                          <th className="py-3 px-6 text-right">Produtos</th>
                          <th className="py-3 px-6 text-right">Equipa</th>
                          <th className="py-3 px-6 text-right">Acções</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F0] text-sm">
                        {restaurants.map((rest) => {
                          const isSelected = selectedRestaurant?.id === rest.id;
                          const statusMeta = STATUS_LABELS[rest.status];
                          return (
                            <tr
                              key={rest.id}
                              className={isSelected ? 'bg-[#F2F7F4]' : 'hover:bg-[#F8FAF9]'}
                            >
                              <td className="py-3.5 px-6 font-semibold text-[#0F1F18]">
                                {rest.name}
                              </td>
                              <td className="py-3.5 px-6 font-mono text-xs text-[#475850]">
                                /menu/{rest.slug}
                              </td>
                              <td className={`py-3.5 px-6 text-xs font-semibold ${statusMeta.className}`}>
                                <span>{statusMeta.label}</span>
                                {rest.billingStatus?.isSuspended && (
                                  <p className="text-[11px] font-medium text-[#DC2626] mt-0.5">
                                    {rest.billingStatus.isExpired
                                      ? 'Mensalidade expirada'
                                      : 'Renovação pendente'}
                                  </p>
                                )}
                                {!rest.billingStatus?.isSuspended && rest.billingStatus?.needsRenewal && (
                                  <p className="text-[11px] font-medium text-[#D97706] mt-0.5">
                                    {rest.billingStatus.isExpiringSoon &&
                                    rest.billingStatus.daysUntilExpiration !== null
                                      ? `Expira em ${rest.billingStatus.daysUntilExpiration}d`
                                      : 'Pagamento em atraso'}
                                  </p>
                                )}
                              </td>
                              <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                                {rest._count?.products ?? 0}
                              </td>
                              <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                                {rest._count?.memberships ?? 0}
                              </td>
                              <td className="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(rest.id);
                                    setProductCategoryFilter('');
                                    setSection('overview');
                                  }}
                                  className="px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-md cursor-pointer"
                                >
                                  Gerir
                                </button>
                                {user.globalRole === 'SUPER_ADMIN' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmState({
                                        kind: 'toggle_status',
                                        restaurant: rest,
                                        nextStatus: rest.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                                      })
                                    }
                                    className="px-3 py-1.5 text-xs font-semibold text-[#475850] hover:text-[#0F1F18] cursor-pointer"
                                  >
                                    {rest.status === 'SUSPENDED' ? 'Reactivar' : 'Suspender'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </section>
          )}

          {section === 'settings' && selectedRestaurant && (token || isOfflineSession) && (
            <section className="bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E9EEEC]">
                <div>
                  <h2 className="text-lg font-bold text-[#0F1F18]">{selectedRestaurant.name}</h2>
                  <p className="text-xs text-[#556960] font-mono">
                    ID: {selectedRestaurant.id} · /menu/{selectedRestaurant.slug}
                  </p>
                </div>
                {(!canAdminSelected || isOfflineSession) && (
                  <span className="text-xs font-medium text-[#556960]">
                    {isOfflineSession ? 'Modo de consulta (Offline)' : 'Modo de consulta (Funcionário)'}
                  </span>
                )}
              </div>

              <form
                onSubmit={(e) => void handleUpdateRestaurant(e)}
                className="grid grid-cols-1 sm:grid-cols-2 gap-5"
              >
                <div className="space-y-1.5">
                  <label htmlFor="edit-name" className="block text-xs font-semibold text-[#2A3B33]">
                    Nome comercial
                  </label>
                  <input
                    id="edit-name"
                    type="text"
                    disabled={!canAdminSelected || isOfflineSession}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-slug" className="block text-xs font-semibold text-[#2A3B33]">
                    Endereço público (slug)
                  </label>
                  <input
                    id="edit-slug"
                    type="text"
                    disabled={!canAdminSelected || isOfflineSession}
                    value={editSlug}
                    onChange={(e) => setEditSlug(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="edit-desc" className="block text-xs font-semibold text-[#2A3B33]">
                    Descrição
                  </label>
                  <textarea
                    id="edit-desc"
                    rows={3}
                    disabled={!canAdminSelected || isOfflineSession}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                {entitlements.brandImages && token ? (
                  <>
                    <div className="sm:col-span-2">
                      <ImageUploader
                        token={token}
                        restaurantId={selectedRestaurant.id}
                        assetType="logo"
                        label="Logótipo do estabelecimento"
                        value={editLogoUrl}
                        disabled={!canAdminSelected || isOfflineSession}
                        onChange={setEditLogoUrl}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <ImageUploader
                        token={token}
                        restaurantId={selectedRestaurant.id}
                        assetType="cover"
                        label="Imagem de capa do cardápio"
                        value={editCoverUrl}
                        disabled={!canAdminSelected || isOfflineSession}
                        onChange={setEditCoverUrl}
                      />
                    </div>
                  </>
                ) : !entitlements.brandImages ? (
                  <div className="sm:col-span-2">
                    <PlanUpgradeNotice
                      compact
                      feature="brandImages"
                      currentPlan={entitlements.plan}
                      onUpgrade={handleRequestUpgrade}
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label htmlFor="edit-whatsapp" className="block text-xs font-semibold text-[#2A3B33]">
                    Número WhatsApp
                  </label>
                  <input
                    id="edit-whatsapp"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editWhatsapp}
                    onChange={(e) => setEditWhatsapp(e.target.value)}
                    placeholder="+244 923 000 000"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-phone" className="block text-xs font-semibold text-[#2A3B33]">
                    Telefone alternativo
                  </label>
                  <input
                    id="edit-phone"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-address" className="block text-xs font-semibold text-[#2A3B33]">
                    Endereço / Rua
                  </label>
                  <input
                    id="edit-address"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    placeholder="Ex.: Rua Comandante Gika, n.º 12"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-neighborhood" className="block text-xs font-semibold text-[#2A3B33]">
                    Bairro / Zona
                  </label>
                  <input
                    id="edit-neighborhood"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editNeighborhood}
                    onChange={(e) => setEditNeighborhood(e.target.value)}
                    placeholder="Ex.: Maianga, Alvalade, Restinga"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-city" className="block text-xs font-semibold text-[#2A3B33]">
                    Cidade / Província
                  </label>
                  <input
                    id="edit-city"
                    list="angola-cities-list"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-hours" className="block text-xs font-semibold text-[#2A3B33]">
                    Horário de funcionamento
                  </label>
                  <input
                    id="edit-hours"
                    type="text"
                    disabled={!canAdminSelected}
                    value={editHours}
                    onChange={(e) => setEditHours(e.target.value)}
                    placeholder="Seg–Dom · 08:00 às 22:00"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-prep-minutes" className="block text-xs font-semibold text-[#2A3B33]">
                    Tempo médio de preparação (minutos)
                  </label>
                  <input
                    id="edit-prep-minutes"
                    type="number"
                    min={1}
                    max={300}
                    disabled={!canAdminSelected}
                    value={editEstimatedPrepMinutes}
                    onChange={(e) => setEditEstimatedPrepMinutes(e.target.value)}
                    placeholder="Ex.: 25"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-delivery-fee" className="block text-xs font-semibold text-[#2A3B33]">
                    Taxa de entrega base (Kz)
                  </label>
                  <input
                    id="edit-delivery-fee"
                    type="number"
                    min={0}
                    max={100000}
                    step="50"
                    disabled={!canAdminSelected}
                    value={editDeliveryFeeKz}
                    onChange={(e) => setEditDeliveryFeeKz(e.target.value)}
                    placeholder="Ex.: 1000 (0 para grátis)"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="sm:col-span-2 bg-[#F8FAF9] border border-[#E9EEEC] rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#0F1F18]">
                        Localização Exacta para Proximidade (GPS) e Mapa
                      </p>
                      <p className="text-[11px] text-[#556960]">
                        Permite aos clientes encontrarem o seu restaurante em &ldquo;Perto de Mim&rdquo; e abrir direcções no Google Maps.
                      </p>
                    </div>
                    {canAdminSelected && (
                      <button
                        type="button"
                        disabled={detectingGps}
                        onClick={handleDetectRestaurantGps}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>{detectingGps ? 'A capturar...' : 'Capturar GPS Actual'}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="edit-latitude" className="block text-xs font-semibold text-[#2A3B33]">
                        Latitude
                      </label>
                      <input
                        id="edit-latitude"
                        type="text"
                        disabled={!canAdminSelected}
                        value={editLatitude}
                        onChange={(e) => setEditLatitude(e.target.value)}
                        placeholder="-8.838333"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="edit-longitude" className="block text-xs font-semibold text-[#2A3B33]">
                        Longitude
                      </label>
                      <input
                        id="edit-longitude"
                        type="text"
                        disabled={!canAdminSelected}
                        value={editLongitude}
                        onChange={(e) => setEditLongitude(e.target.value)}
                        placeholder="13.234444"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="edit-maps-url" className="block text-xs font-semibold text-[#2A3B33]">
                        Link Google Maps (opcional)
                      </label>
                      <input
                        id="edit-maps-url"
                        type="url"
                        disabled={!canAdminSelected}
                        value={editGoogleMapsUrl}
                        onChange={(e) => setEditGoogleMapsUrl(e.target.value)}
                        placeholder="https://maps.google.com/..."
                        className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-instagram" className="block text-xs font-semibold text-[#2A3B33]">
                    Instagram (URL)
                  </label>
                  <input
                    id="edit-instagram"
                    type="url"
                    disabled={!canAdminSelected}
                    value={editInstagramUrl}
                    onChange={(e) => setEditInstagramUrl(e.target.value)}
                    placeholder="https://instagram.com/seurestaurante"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-facebook" className="block text-xs font-semibold text-[#2A3B33]">
                    Facebook (URL)
                  </label>
                  <input
                    id="edit-facebook"
                    type="url"
                    disabled={!canAdminSelected}
                    value={editFacebookUrl}
                    onChange={(e) => setEditFacebookUrl(e.target.value)}
                    placeholder="https://facebook.com/seurestaurante"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                  />
                </div>

                {/* Loyalty Program Settings */}
                {entitlements.loyaltyProgram ? (
                  <div className="sm:col-span-2 bg-[#F8FAF9] border border-[#E9EEEC] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#0F1F18]">
                          Programa de Fidelidade (Cartão de Carimbos)
                        </p>
                        <p className="text-[11px] text-[#556960]">
                          Clientes com conta ganham +1 carimbo por cada pedido concluído para fidelização recorrente.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B3B2B] cursor-pointer">
                        <input
                          id="edit-loyalty-enabled"
                          type="checkbox"
                          disabled={!canAdminSelected}
                          checked={editLoyaltyEnabled}
                          onChange={(e) => setEditLoyaltyEnabled(e.target.checked)}
                          className="rounded border-[#DDE4E0]"
                        />
                        <span>Activar fidelidade</span>
                      </label>
                    </div>

                    {editLoyaltyEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor="edit-loyalty-target"
                            className="block text-xs font-semibold text-[#2A3B33]"
                          >
                            Pedidos para prémio (2–30)
                          </label>
                          <input
                            id="edit-loyalty-target"
                            type="number"
                            min={2}
                            max={30}
                            disabled={!canAdminSelected}
                            value={editLoyaltyTargetOrders}
                            onChange={(e) => setEditLoyaltyTargetOrders(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                          />
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label
                            htmlFor="edit-loyalty-reward"
                            className="block text-xs font-semibold text-[#2A3B33]"
                          >
                            Prémio oferecido ao cliente
                          </label>
                          <input
                            id="edit-loyalty-reward"
                            type="text"
                            maxLength={160}
                            disabled={!canAdminSelected}
                            value={editLoyaltyRewardText}
                            onChange={(e) => setEditLoyaltyRewardText(e.target.value)}
                            placeholder="Ex.: 1 Hambúrguer Clássico ou Bebida Grátis"
                            className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <PlanUpgradeNotice
                      compact
                      feature="loyaltyProgram"
                      currentPlan={entitlements.plan}
                      onUpgrade={handleRequestUpgrade}
                    />
                  </div>
                )}

                {entitlements.paymentCoordinates ? (
                  <div className="sm:col-span-2 bg-[#F8FAF9] border border-[#E9EEEC] rounded-xl p-4 space-y-3">
                    <div>
                      <p className="text-xs font-bold text-[#0F1F18]">
                        Coordenadas de Pagamento para Clientes (Multicaixa Express / IBAN)
                      </p>
                      <p className="text-[11px] text-[#556960]">
                        Opcional: quando preenchidos, os clientes vêem estes dados para pagar ao finalizar o pedido ou ao pedir a conta na mesa.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="edit-pay-express" className="block text-xs font-semibold text-[#2A3B33]">
                          Telemóvel Multicaixa Express
                        </label>
                        <input
                          id="edit-pay-express"
                          type="text"
                          maxLength={40}
                          disabled={!canAdminSelected}
                          value={editPaymentExpressPhone}
                          onChange={(e) => setEditPaymentExpressPhone(e.target.value)}
                          placeholder="+244 923 000 000"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="edit-pay-iban" className="block text-xs font-semibold text-[#2A3B33]">
                          IBAN do Restaurante
                        </label>
                        <input
                          id="edit-pay-iban"
                          type="text"
                          maxLength={50}
                          disabled={!canAdminSelected}
                          value={editPaymentIban}
                          onChange={(e) => setEditPaymentIban(e.target.value)}
                          placeholder="AO06 0040 0000 ..."
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="edit-pay-bank" className="block text-xs font-semibold text-[#2A3B33]">
                          Banco (opcional)
                        </label>
                        <input
                          id="edit-pay-bank"
                          type="text"
                          maxLength={80}
                          disabled={!canAdminSelected}
                          value={editPaymentBankName}
                          onChange={(e) => setEditPaymentBankName(e.target.value)}
                          placeholder="Ex.: BAI, BFA, Atlântico"
                          className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="edit-pay-holder" className="block text-xs font-semibold text-[#2A3B33]">
                          Titular da Conta (opcional)
                        </label>
                        <input
                          id="edit-pay-holder"
                          type="text"
                          maxLength={120}
                          disabled={!canAdminSelected}
                          value={editPaymentAccountHolder}
                          onChange={(e) => setEditPaymentAccountHolder(e.target.value)}
                          placeholder="Nome do restaurante ou proprietário"
                          className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <PlanUpgradeNotice
                      compact
                      feature="paymentCoordinates"
                      currentPlan={entitlements.plan}
                      onUpgrade={handleRequestUpgrade}
                    />
                  </div>
                )}

                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 pt-2">
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canAdminSelected}
                        checked={editDelivery}
                        onChange={(e) => setEditDelivery(e.target.checked)}
                        className="rounded border-[#DDE4E0]"
                      />
                      <span>Aceitar entregas ao domicílio</span>
                    </label>

                    <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
                      <input
                        id="edit-is-open-now"
                        type="checkbox"
                        disabled={!canAdminSelected}
                        checked={editIsOpenNow}
                        onChange={(e) => setEditIsOpenNow(e.target.checked)}
                        className="rounded border-[#DDE4E0]"
                      />
                      <span>Aberto para receber pedidos agora</span>
                    </label>
                  </div>

                  {canAdminSelected && !isOfflineSession && (
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="px-5 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {busyAction ? 'A guardar...' : 'Guardar Alterações'}
                    </button>
                  )}
                </div>
              </form>
            </section>
          )}

          {section === 'memberships' && selectedRestaurant && (
            <section className="space-y-6">
              <div className="bg-white border border-[#DDE4E0] rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#0F1F18]">
                    Quota de Equipa — Plano {PLAN_LABELS[entitlements.plan]}
                  </p>
                  <p className="text-xs text-[#556960]">
                    {entitlements.maxTeamMembers === null
                      ? 'Membros ilimitados disponíveis no seu plano.'
                      : `O seu plano permite até ${entitlements.maxTeamMembers} ${
                          entitlements.maxTeamMembers === 1 ? 'utilizador' : 'utilizadores'
                        } na equipa.`}
                  </p>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums px-3 py-1 rounded-lg bg-[#F4F6F5] border border-[#DDE4E0] text-[#0B3B2B]">
                  {memberships.length} /{' '}
                  {entitlements.maxTeamMembers === null ? '∞' : entitlements.maxTeamMembers}
                </span>
              </div>

              {canAdminSelected &&
                (entitlements.maxTeamMembers !== null &&
                memberships.length >= entitlements.maxTeamMembers ? (
                  <PlanUpgradeNotice
                    compact
                    title="Limite de Membros na Equipa Atingido"
                    description={`Atingiu o limite de ${entitlements.maxTeamMembers} ${
                      entitlements.maxTeamMembers === 1 ? 'utilizador' : 'utilizadores'
                    } do plano ${PLAN_LABELS[entitlements.plan]}. Actualize o plano para adicionar mais colaboradores.`}
                    currentPlan={entitlements.plan}
                    requiredPlan={entitlements.plan === 'START' ? 'PRO' : 'PREMIUM'}
                    onUpgrade={handleRequestUpgrade}
                  />
                ) : (
                <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
                  <h2 className="text-base font-bold text-[#0F1F18]">
                    Associar Utilizador a {selectedRestaurant.name}
                  </h2>
                  <form
                    onSubmit={(e) => void handleAddMember(e)}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end"
                  >
                    <div className="sm:col-span-2 space-y-1.5">
                      <label htmlFor="member-email" className="block text-xs font-semibold text-[#2A3B33]">
                        Email da conta existente
                      </label>
                      <input
                        id="member-email"
                        type="email"
                        required
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="colaborador@restaurante.ao"
                        className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="member-role" className="block text-xs font-semibold text-[#2A3B33]">
                        Papel
                      </label>
                      <select
                        id="member-role"
                        value={memberRole}
                        onChange={(e) => setMemberRole(e.target.value as RestaurantRole)}
                        className="w-full px-3.5 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg"
                      >
                        <option value="STAFF">STAFF</option>
                        <option value="RESTAURANT_ADMIN">RESTAURANT ADMIN</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={busyAction}
                      className="px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      Adicionar
                    </button>

                    <div className="sm:col-span-4 flex flex-wrap gap-6 text-xs text-[#2A3B33]">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={memberOrders}
                          onChange={(e) => setMemberOrders(e.target.checked)}
                        />
                        <span>Pode gerir pedidos</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={memberAvailability}
                          onChange={(e) => setMemberAvailability(e.target.checked)}
                        />
                        <span>Pode gerir disponibilidade de produtos</span>
                      </label>
                    </div>
                  </form>
                </div>
              ))}

              <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
                {loadingMemberships ? (
                  <div className="p-6 text-sm text-[#556960]">A carregar equipa...</div>
                ) : memberships.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#556960]">
                    Nenhum membro associado a este estabelecimento.
                  </div>
                ) : (
                  <>
                    {/* Mobile cards for team members */}
                    <div className="md:hidden divide-y divide-[#EEF2F0]">
                      {memberships.map((m) => (
                        <article key={m.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#0F1F18] truncate">
                                {m.user.name}
                              </p>
                              <p className="text-xs text-[#556960] truncate">{m.user.email}</p>
                            </div>
                            <span className="font-mono text-xs font-semibold text-[#0B3B2B] shrink-0">
                              {m.role}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={!canAdminSelected || busyAction}
                                onClick={() => void handleTogglePermission(m, 'canManageOrders')}
                                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer disabled:opacity-60 ${
                                  m.canManageOrders
                                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                                    : 'bg-[#F4F6F5] border-[#DDE4E0] text-[#556960]'
                                }`}
                              >
                                Pedidos: {m.canManageOrders ? 'Sim' : 'Não'}
                              </button>
                              <button
                                type="button"
                                disabled={!canAdminSelected || busyAction}
                                onClick={() =>
                                  void handleTogglePermission(m, 'canManageAvailability')
                                }
                                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer disabled:opacity-60 ${
                                  m.canManageAvailability
                                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                                    : 'bg-[#F4F6F5] border-[#DDE4E0] text-[#556960]'
                                }`}
                              >
                                Stock: {m.canManageAvailability ? 'Sim' : 'Não'}
                              </button>
                            </div>

                            {canAdminSelected && (
                              <button
                                type="button"
                                aria-label={`Remover acesso de ${m.user.name}`}
                                onClick={() =>
                                  setConfirmState({ kind: 'remove_member', membership: m })
                                }
                                className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-xl cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>

                    {/* Desktop table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                          <th className="py-3 px-6">Utilizador</th>
                          <th className="py-3 px-6">Papel</th>
                          <th className="py-3 px-6">Pedidos</th>
                          <th className="py-3 px-6">Disponibilidade</th>
                          {canAdminSelected && <th className="py-3 px-6 text-right">Acções</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F0] text-sm">
                        {memberships.map((m) => (
                          <tr key={m.id} className="hover:bg-[#F8FAF9]">
                            <td className="py-3 px-6">
                              <p className="font-semibold text-[#0F1F18]">{m.user.name}</p>
                              <p className="text-xs text-[#556960]">{m.user.email}</p>
                            </td>
                            <td className="py-3 px-6 font-mono text-xs text-[#0B3B2B]">{m.role}</td>
                            <td className="py-3 px-6">
                              <button
                                type="button"
                                disabled={!canAdminSelected || busyAction}
                                onClick={() => void handleTogglePermission(m, 'canManageOrders')}
                                className="text-xs font-medium text-[#2A3B33] hover:underline disabled:opacity-60 cursor-pointer"
                              >
                                {m.canManageOrders ? 'Permitido' : 'Restrito'}
                              </button>
                            </td>
                            <td className="py-3 px-6">
                              <button
                                type="button"
                                disabled={!canAdminSelected || busyAction}
                                onClick={() => void handleTogglePermission(m, 'canManageAvailability')}
                                className="text-xs font-medium text-[#2A3B33] hover:underline disabled:opacity-60 cursor-pointer"
                              >
                                {m.canManageAvailability ? 'Permitido' : 'Restrito'}
                              </button>
                            </td>
                            {canAdminSelected && (
                              <td className="py-3 px-6 text-right">
                                <button
                                  type="button"
                                  aria-label={`Remover acesso de ${m.user.name}`}
                                  onClick={() =>
                                    setConfirmState({ kind: 'remove_member', membership: m })
                                  }
                                  className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </section>
          )}
        </main>

        {/* Mobile Thumb-Zone Bottom Navigation Bar */}
        <nav
          aria-label="Atalhos principais do painel"
          className="print:hidden lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white/95 backdrop-blur-md border-t border-[#DDE4E0] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16 items-center px-1">
            {(isSuperAdmin
              ? ([
                  { key: 'admin_overview', label: 'Global', icon: ShieldCheck, disabled: false, badge: 0 },
                  { key: 'admin_menus', label: 'Menus', icon: Globe, disabled: false, badge: 0 },
                  { key: 'admin_orders', label: 'Pedidos', icon: ShoppingBag, disabled: false, badge: 0 },
                  {
                    key: 'admin_subscriptions',
                    label: 'Planos',
                    icon: CreditCard,
                    disabled: false,
                    badge: unreadRenewalsAlertsCount,
                  },
                ] as const)
              : ([
                  {
                    key: 'overview',
                    label: 'Visão',
                    icon: LayoutDashboard,
                    disabled: !selectedRestaurant,
                    badge: 0,
                  },
                  {
                    key: 'orders',
                    label: 'Pedidos',
                    icon: ShoppingBag,
                    disabled: !selectedRestaurant,
                    badge: unreadOrdersAlertsCount,
                  },
                  {
                    key: 'products',
                    label: 'Produtos',
                    icon: Package,
                    disabled: !selectedRestaurant,
                    badge: 0,
                  },
                  {
                    key: 'categories',
                    label: 'Categorias',
                    icon: FolderTree,
                    disabled: !selectedRestaurant,
                    badge: 0,
                  },
                ] as const)
            ).map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  disabled={tab.disabled}
                  onClick={() => {
                    setSection(tab.key);
                    setMobileSidebarOpen(false);
                  }}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    active ? 'text-[#0B3B2B]' : 'text-[#556960] hover:text-[#0F1F18]'
                  }`}
                >
                  <div className="relative">
                    <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                    {tab.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 px-1 min-w-[16px] h-4 flex items-center justify-center text-[9px] font-mono font-bold tabular-nums rounded-full bg-[#D97706] text-white">
                        {tab.badge > 9 ? '9+' : tab.badge}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] leading-tight truncate max-w-full ${
                      active ? 'font-bold text-[#16A34A]' : 'font-medium'
                    }`}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[#556960] hover:text-[#0F1F18] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-tight">Mais</span>
            </button>
          </div>
        </nav>
      </div>

      <datalist id="angola-cities-list">
        {ANGOLA_CITIES_SUGGESTIONS.map((cityOption) => (
          <option key={cityOption} value={cityOption} />
        ))}
      </datalist>

      <ConfirmModal
        open={confirmState !== null}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        destructive={
          confirmState?.kind === 'remove_member' ||
          confirmState?.kind === 'delete_category' ||
          confirmState?.kind === 'delete_product' ||
          confirmState?.nextStatus === 'SUSPENDED'
        }
        busy={busyAction}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
