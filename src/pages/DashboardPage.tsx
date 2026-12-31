import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  Building2,
  CheckCheck,
  CreditCard,
  FolderTree,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Palette,
  Plus,
  QrCode,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { OfflineAccessCard } from '../components/OfflineAccessCard.tsx';
import { OfflineSessionBanner } from '../components/OfflineSessionBanner.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';
import { BillingAlertBanner } from '../components/dashboard/BillingAlertBanner.tsx';
import { OverviewPanel } from '../components/dashboard/OverviewPanel.tsx';
import type { DashboardSectionKey } from '../components/dashboard/OverviewPanel.tsx';

const CreateRestaurantModal = lazy(() =>
  import('../components/dashboard/CreateRestaurantModal.tsx').then((m) => ({
    default: m.CreateRestaurantModal,
  })),
);
const MembershipsPanel = lazy(() =>
  import('../components/dashboard/MembershipsPanel.tsx').then((m) => ({
    default: m.MembershipsPanel,
  })),
);
const RestaurantsPanel = lazy(() =>
  import('../components/dashboard/RestaurantsPanel.tsx').then((m) => ({
    default: m.RestaurantsPanel,
  })),
);
const SettingsPanel = lazy(() =>
  import('../components/dashboard/SettingsPanel.tsx').then((m) => ({
    default: m.SettingsPanel,
  })),
);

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
const SuperAdminRecoveryPanel = lazy(() =>
  import('../components/admin/SuperAdminRecoveryPanel.tsx').then((m) => ({
    default: m.SuperAdminRecoveryPanel,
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
  fetchAdminAuditLogs,
  fetchAdminDiagnosticLeads,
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
  patchOrderStatus,
  patchRestaurantStatus,
  postAdminCreatePayment,
  postAdminCreateSubscription,
  postApplyMenuTemplate,
  postCreateCategory,
  postCreateProduct,
  putUpdateCategory,
  putUpdateMenu,
  putUpdateProduct,
  putUpdateRestaurant,
  putUpdateTheme,
} from '../services/api.ts';
import { ANGOLA_CITIES_SUGGESTIONS } from '../shared/geo.ts';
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
import { getStaffDashboardSections, isStaffDashboardSectionVisible } from '../shared/dashboardAccess.ts';
import {
  collectDashboardImageUrls,
  prewarmOfflineImages,
} from '../services/offlineMediaCache.ts';
import type { ProductOptionGroup } from '../shared/productOptions.ts';
import { evaluateAccountRestaurantQuota } from '../shared/restaurantQuota.ts';
import { evaluateSubscriptionAccess } from '../shared/subscription.ts';
import type { SubscriptionEvaluationResult } from '../shared/subscription.ts';
import type {
  AdminAuditLogRecord,
  AdminMenuRecord,
  AdminOrderRecord,
  AdminOverviewResponse,
  AdminPaymentRecord,
  AdminSubscriptionRecord,
  AdminUserRecord,
  CommercialDiagnosticLeadRecord,
  RenewalRequestRecord,
  RestaurantSubscriptionSummary,
} from '../types/admin.ts';
import type {
  AccountRestaurantQuotaSummary,
  GlobalRole,
  PilotBillingInfo,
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
  const [accountQuota, setAccountQuota] = useState<AccountRestaurantQuotaSummary | null>(null);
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
  const [adminDiagnosticLeads, setAdminDiagnosticLeads] = useState<CommercialDiagnosticLeadRecord[]>([]);
  const [adminAuditLogs, setAdminAuditLogs] = useState<AdminAuditLogRecord[]>([]);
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

  const isStaffSelected =
    user?.globalRole !== 'SUPER_ADMIN' && selectedRestaurant?.myMembership?.role === 'STAFF';
  const staffDashboardAccess = {
    canManageOrders: canManageOrdersSelected && !isOfflineSession,
    canManageAvailability: canToggleAvailabilitySelected && !isOfflineSession,
    ordersFeatureEnabled: entitlements.whatsappCartOrders,
  };
  const staffVisibleSections = getStaffDashboardSections(staffDashboardAccess);
  const activeSection: DashboardSectionKey =
    isStaffSelected && !isStaffDashboardSectionVisible(section, staffDashboardAccess)
      ? selectedRestaurant ? 'overview' : 'restaurants'
      : section;

  useEffect(() => {
    if (activeSection === section) return;
    setSection(activeSection);
    setSearchParams({ secao: activeSection }, { replace: true });
  }, [activeSection, section, setSearchParams]);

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
      setAccountQuota(res.accountQuota ?? null);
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
      activeSection !== 'restaurants'
    ) {
      setSection('restaurants');
    }
  }, [loadingRestaurants, restaurants.length, activeSection, user?.globalRole]);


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

  const isAdminSection = activeSection.startsWith('admin_');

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
    if (activeSection === 'memberships') {
      void loadMemberships();
    }
  }, [activeSection, loadMemberships]);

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
    if (activeSection === 'orders') {
      void loadOrders();
    }
  }, [activeSection, loadOrders]);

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
    if (activeSection === 'theme' || activeSection === 'products') {
      void loadTheme();
    }
  }, [activeSection, loadTheme]);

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
    if (activeSection === 'billing') {
      void loadRestaurantBilling();
    }
  }, [activeSection, loadRestaurantBilling]);

  const loadAdminOverview = useCallback(async () => {
    if (!token || user?.globalRole !== 'SUPER_ADMIN') return;
    setLoadingAdminOverview(true);
    try {
      const [overviewRes, leadsRes, auditRes] = await Promise.allSettled([
        fetchAdminOverview(token),
        fetchAdminDiagnosticLeads(token),
        fetchAdminAuditLogs(token),
      ]);
      if (overviewRes.status === 'fulfilled') {
        setAdminOverview(overviewRes.value);
      } else {
        throw overviewRes.reason;
      }
      if (leadsRes.status === 'fulfilled') {
        setAdminDiagnosticLeads(leadsRes.value.leads);
      }
      if (auditRes.status === 'fulfilled') {
        setAdminAuditLogs(auditRes.value.auditLogs);
      }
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
    if (activeSection === 'admin_overview') void loadAdminOverview();
    if (activeSection === 'admin_users') void loadAdminUsers();
    if (activeSection === 'admin_menus') void loadAdminMenus();
    if (activeSection === 'admin_subscriptions') void loadAdminBilling();
    if (activeSection === 'admin_orders') void loadAdminOrders();
  }, [
    activeSection,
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
      activeSection === 'orders'
    ) {
      void loadOrders();
    } else if (newest.category === 'SUBSCRIPTION_ALERT') {
      void loadRestaurants();
      if (activeSection === 'billing') {
        void loadRestaurantBilling();
      }
    } else if (newest.category === 'RENEWAL_SUBMITTED' && user?.globalRole === 'SUPER_ADMIN') {
      if (activeSection === 'admin_subscriptions') void loadAdminBilling();
      if (activeSection === 'admin_overview') void loadAdminOverview();
    } else if (newest.category === 'TEAM_ACCESS') {
      void loadRestaurants();
    }
  }, [
    notifications,
    activeSection,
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

  const allNavItems: Array<{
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
    ...(canAdminSelected
      ? [{ key: 'billing' as const, label: 'Plano Mensal', icon: CreditCard, requiresRestaurant: true }]
      : []),
    ...(!isSuperAdmin
      ? [{ key: 'restaurants' as const, label: 'Estabelecimentos', icon: Building2, requiresRestaurant: false }]
      : []),
  ];

  const navItems = isStaffSelected
    ? allNavItems.filter((item) => staffVisibleSections.includes(item.key as (typeof staffVisibleSections)[number]))
    : allNavItems;

  const primaryMenu = menus[0] ?? null;

  const effectiveAccountQuota: AccountRestaurantQuotaSummary | null = user
    ? (accountQuota ??
      (!searchQuery && !statusFilter
        ? evaluateAccountRestaurantQuota({
            globalRole: user.globalRole,
            ownedRestaurants: restaurants
              .filter((r) => r.myMembership?.role === 'RESTAURANT_ADMIN')
              .map((r) => ({
                restaurantId: r.id,
                restaurantStatus: r.status,
                subscription: r.currentSubscription ?? null,
              })),
          })
        : null))
    : null;

  const hasAdminMembership = restaurants.some(
    (restaurant) => restaurant.myMembership?.role === 'RESTAURANT_ADMIN',
  );
  const canManageAccount =
    isSuperAdmin ||
    hasAdminMembership ||
    (!isStaffSelected && !loadingRestaurants && restaurants.length === 0);
  const canOpenCreateRestaurant =
    canManageAccount && (isSuperAdmin || (effectiveAccountQuota ? effectiveAccountQuota.canCreate : true));

  const selectedBillingStatus: SubscriptionEvaluationResult | null = selectedRestaurant
    ? (selectedRestaurant.billingStatus ??
      (activeSection === 'billing' ? restaurantBillingStatus : null) ??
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
                        activeSection === item.key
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
                        activeSection === item.key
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
              {user.globalRole === 'SUPER_ADMIN'
                ? 'SUPER ADMIN'
                : isStaffSelected ? 'FUNCIONÁRIO' : 'CONTA RESTAURANTE'}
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
                  {SECTION_TITLES[activeSection]}
                </span>
                {selectedRestaurant && activeSection !== 'restaurants' && (
                  <>
                    <span className="hidden md:inline mx-2">/</span>
                    <span className="hidden md:inline text-[#0B3B2B] font-medium">
                      {selectedRestaurant.name}
                    </span>
                  </>
                )}
              </div>
              {selectedRestaurant && activeSection !== 'restaurants' && (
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

            {canManageAccount && (
              <button
                type="button"
                data-testid="header-create-restaurant-button"
              onClick={() => {
                if (!canOpenCreateRestaurant) {
                  setSection('restaurants');
                  if (effectiveAccountQuota?.message) {
                    setFeedback({ type: 'error', text: effectiveAccountQuota.message });
                  }
                  return;
                }
                setShowCreateForm((prev) => !prev);
              }}
              title={
                !canOpenCreateRestaurant && effectiveAccountQuota?.headline
                  ? effectiveAccountQuota.headline
                  : undefined
              }
              className={`min-h-[44px] sm:min-h-0 inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                canOpenCreateRestaurant
                  ? 'text-white bg-[#0B3B2B] hover:bg-[#104E3A]'
                  : 'text-[#475850] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0]'
              }`}
            >
              {canOpenCreateRestaurant ? (
                <Plus className="w-4 h-4" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Novo Restaurante</span>
                <span className="sm:hidden">Novo</span>
              </button>
            )}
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
            !activeSection.startsWith('admin_') &&
            activeSection !== 'billing' && (
              <BillingAlertBanner
                restaurantName={selectedRestaurant.name}
                billingStatus={selectedBillingStatus}
                isSuperAdmin={isSuperAdmin}
                onOpenBilling={() => setSection('billing')}
                onOpenAdminSubscriptions={() => setSection('admin_subscriptions')}
              />
            )}

          {showCreateForm && (
            <Suspense fallback={null}>
              <CreateRestaurantModal
                open={showCreateForm}
                token={token}
                userGlobalRole={user.globalRole}
                busyAction={busyAction}
                onBusyChange={setBusyAction}
                onClose={() => setShowCreateForm(false)}
                onCreated={async (restaurantId, restaurantName) => {
                  setShowCreateForm(false);
                  await loadRestaurants();
                  setSelectedId(restaurantId);
                  setSection('overview');
                  setFeedback({ type: 'success', text: `Restaurante "${restaurantName}" criado.` });
                }}
                onNotify={(type, text) => setFeedback({ type, text })}
                onRequestUpgrade={handleRequestUpgrade}
                onOpenBilling={() => setSection('billing')}
              />
            </Suspense>
          )}

          <Suspense
            fallback={
              <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
                A carregar painel...
              </div>
            }
          >
            {activeSection === 'admin_overview' && isSuperAdmin && (
              <SuperAdminOverviewPanel
                overview={adminOverview}
                diagnosticLeads={adminDiagnosticLeads}
                auditLogs={adminAuditLogs}
                loading={loadingAdminOverview}
                onRefresh={() => void loadAdminOverview()}
                onNavigateTab={(tab) => setSection(tab)}
              />
            )}

            {activeSection === 'admin_users' && isSuperAdmin && (
              <div className="space-y-8">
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
                {token && <SuperAdminRecoveryPanel token={token} />}
              </div>
            )}

            {activeSection === 'admin_menus' && isSuperAdmin && (
              <SuperAdminMenusPanel
                menus={adminMenus}
                loading={loadingAdminMenus}
                onManageRestaurant={(restId) => {
                  setSelectedId(restId);
                  setSection('overview');
                }}
              />
            )}

            {activeSection === 'admin_subscriptions' && isSuperAdmin && (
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

            {activeSection === 'admin_orders' && isSuperAdmin && (
              <SuperAdminOrdersPanel
                orders={adminOrders}
                loading={loadingAdminOrders}
                statusFilter={adminOrderStatusFilter}
                onStatusFilterChange={setAdminOrderStatusFilter}
                onRefresh={() => void loadAdminOrders()}
              />
            )}

            {activeSection === 'overview' && selectedRestaurant && (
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
                  canManageOrders={canManageOrdersSelected && !isOfflineSession}
                  canManageAvailability={canToggleAvailabilitySelected && !isOfflineSession}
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

            {activeSection === 'billing' && selectedRestaurant && (token ? (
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
                canAdmin={canAdminSelected && !isOfflineSession}
                loading={loadingRestaurantSub}
                onNotify={(type, text) => setFeedback({ type, text })}
              />
            ) : (
              <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 text-sm text-[#556960]">
                Ligue-se à internet e sincronize a sessão para consultar pagamentos e enviar comprovativos.
              </div>
            ))}

            {activeSection === 'orders' && selectedRestaurant && (token || isOfflineSession) && (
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

            {activeSection === 'theme' && selectedRestaurant && (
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

            {activeSection === 'qrcode' && selectedRestaurant && (
              <QrCodePanel
                restaurant={selectedRestaurant}
                menu={primaryMenu}
                entitlements={entitlements}
                onNavigateOverview={() => setSection('overview')}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}

            {activeSection === 'categories' && selectedRestaurant && (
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

            {activeSection === 'products' && selectedRestaurant && (token || isOfflineSession) && (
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
            {activeSection === 'restaurants' && (
              <RestaurantsPanel
                restaurants={restaurants}
                accountQuota={effectiveAccountQuota}
                selectedRestaurantId={selectedRestaurant?.id ?? null}
                loading={loadingRestaurants}
                userGlobalRole={user.globalRole}
                canManageAccount={canManageAccount}
                canCreateRestaurant={canOpenCreateRestaurant}
                searchQuery={searchQuery}
                statusFilter={statusFilter}
                onSearchQueryChange={setSearchQuery}
                onStatusFilterChange={setStatusFilter}
                onOpenCreateForm={() => setShowCreateForm(true)}
                onSelectRestaurant={(restaurantId) => {
                  setSelectedId(restaurantId);
                  setProductCategoryFilter('');
                  setSection('overview');
                }}
                onRequestToggleStatus={(restaurant, nextStatus) =>
                  setConfirmState({
                    kind: 'toggle_status',
                    restaurant,
                    nextStatus,
                  })
                }
                onRequestUpgrade={handleRequestUpgrade}
                onOpenBilling={() => setSection('billing')}
              />
            )}

            {activeSection === 'settings' && selectedRestaurant && (token || isOfflineSession) && (
              <SettingsPanel
                token={token}
                isOfflineSession={isOfflineSession}
                restaurant={selectedRestaurant}
                entitlements={entitlements}
                canAdmin={canAdminSelected}
                busyAction={busyAction}
                onBusyChange={setBusyAction}
                onRestaurantUpdated={loadRestaurants}
                onNotify={(type, text) => setFeedback({ type, text })}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}

            {activeSection === 'memberships' && selectedRestaurant && (
              <MembershipsPanel
                token={token}
                restaurant={selectedRestaurant}
                memberships={memberships}
                loading={loadingMemberships}
                entitlements={entitlements}
                canAdmin={canAdminSelected && !isOfflineSession}
                busyAction={busyAction}
                onBusyChange={setBusyAction}
                onReloadMemberships={loadMemberships}
                onRequestRemoveMember={(membership) =>
                  setConfirmState({ kind: 'remove_member', membership })
                }
                onNotify={(type, text) => setFeedback({ type, text })}
                onRequestUpgrade={handleRequestUpgrade}
              />
            )}
          </Suspense>
        </main>

        {/* Mobile Thumb-Zone Bottom Navigation Bar */}
        <nav
          aria-label="Atalhos principais do painel"
          className="print:hidden lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white/95 backdrop-blur-md border-t border-[#DDE4E0] pb-[env(safe-area-inset-bottom)]"
        >
          <div
            className="grid h-16 items-center px-1"
            style={{
              gridTemplateColumns: `repeat(${(isSuperAdmin ? 4 : Math.min(4, navItems.length)) + 1}, minmax(0, 1fr))`,
            }}
          >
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
              : navItems.slice(0, 4).map((item) => ({
                  key: item.key,
                  label: item.key === 'overview' ? 'Visão' : item.label,
                  icon: item.icon,
                  disabled: item.requiresRestaurant && !selectedRestaurant,
                  badge: item.key === 'orders' ? unreadOrdersAlertsCount : 0,
                }))
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeSection === tab.key;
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
