import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Bell,
  BellRing,
  CheckCheck,
  ExternalLink,
  Heart,
  LogOut,
  MessageCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { QrScannerModal } from '../components/QrScannerModal.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import {
  ApiError,
  deleteFavoriteRestaurant,
  fetchCustomerFavorites,
  fetchCustomerLoyaltyCards,
  fetchCustomerOrders,
  postCreateOrderReview,
} from '../services/api.ts';
import { serializeRepeatOrderItemsParam } from '../shared/geo.ts';
import { REVIEW_QUICK_TAGS } from '../shared/growth.ts';
import { formatKz } from '../shared/health.ts';
import { NOTIFICATION_CATEGORY_META } from '../shared/notifications.ts';
import {
  buildWhatsappClickToChatUrl,
  FULFILLMENT_LABELS,
  ORDER_STATUS_META,
} from '../shared/order.ts';
import type { OrderStatusValue } from '../shared/order.ts';
import type {
  CustomerFavoriteRecord,
  CustomerLoyaltyCardRecord,
  CustomerOrderRecord,
} from '../types/menu.ts';

const TIMELINE_STEPS: ReadonlyArray<{ status: OrderStatusValue; label: string }> = [
  { status: 'PENDING', label: 'Pendente' },
  { status: 'CONFIRMED', label: 'Confirmado' },
  { status: 'PREPARING', label: 'Em Preparação' },
  { status: 'READY', label: 'Pronto' },
  { status: 'COMPLETED', label: 'Concluído' },
];

function stepIndexForStatus(status: OrderStatusValue): number {
  const idx = TIMELINE_STEPS.findIndex((s) => s.status === status);
  return idx;
}

interface ReviewDraftState {
  open: boolean;
  rating: number;
  tag: string;
  comment: string;
  submitting: boolean;
  error: string | null;
}

export function CustomerOrdersPage() {
  const navigate = useNavigate();
  const {
    token,
    user,
    isAuthenticated,
    notifications,
    unreadNotificationsCount,
    markNotificationsRead,
    refreshNotifications,
    logout,
  } = useAuth();

  const [orders, setOrders] = useState<CustomerOrderRecord[]>([]);
  const [loyaltyCards, setLoyaltyCards] = useState<CustomerLoyaltyCardRecord[]>([]);
  const [favorites, setFavorites] = useState<CustomerFavoriteRecord[]>([]);
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraftState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return window.Notification.permission;
  });

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/entrar?tipo=cliente&redirect=/meus-pedidos', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const loadOrders = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, loyaltyRes, favRes] = await Promise.all([
        fetchCustomerOrders(token),
        fetchCustomerLoyaltyCards(token).catch(() => ({ loyaltyCards: [] })),
        fetchCustomerFavorites(token).catch(() => ({ favorites: [] })),
      ]);
      setOrders(ordersRes.orders);
      setLoyaltyCards(loyaltyRes.loyaltyCards);
      setFavorites(favRes.favorites);
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar os seus pedidos.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const lastNotifIdRef = useRef<string | null>(null);

  // Whenever a NEW live notification arrives after mount, refresh order cards & loyalty cards cleanly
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

  async function handleRemoveFavorite(restaurantId: string): Promise<void> {
    if (!token) return;
    setFavorites((prev) => prev.filter((f) => f.restaurantId !== restaurantId));
    try {
      await deleteFavoriteRestaurant(token, restaurantId);
    } catch {
      void loadOrders();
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
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, review: res.review } : o)),
      );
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

  if (!user) return null;

  const hasRestaurantAccess = user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0;

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-[#0F1F18]">
      <header className="bg-white border-b border-[#DDE4E0] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link
              to="/"
              className="text-lg font-bold tracking-tight text-[#0B3B2B] whitespace-nowrap shrink-0"
            >
              FlowMenu
            </Link>
            <span className="hidden sm:inline text-xs font-medium text-[#556960] truncate">
              Conta de Cliente · {user.name}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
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

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-[#0F1F18] tracking-tight">
              Os Meus Pedidos e Alertas
            </h1>
            <p className="text-sm text-[#556960]">
              Acompanhe em tempo real cada mudança de estado enviada pelos restaurantes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Ler / Carregar QR Code</span>
            </button>
            <PWAInstallButton variant="subtle" label="Instalar App" />
            {browserPermission === 'default' && (
              <button
                type="button"
                onClick={() => void handleEnableBrowserNotifications()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Activar Alertas no Navegador</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadOrders();
                void refreshNotifications();
              }}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#EFF3F1] rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Notifications Feed */}
        <section
          aria-labelledby="heading-customer-alerts"
          className="bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h2 id="heading-customer-alerts" className="text-base font-bold text-[#0F1F18]">
                  Alertas Recentes{' '}
                  {unreadNotificationsCount > 0 ? (
                    <span className="ml-1.5 font-mono text-xs font-bold text-[#16A34A]">
                      ({unreadNotificationsCount} não {unreadNotificationsCount === 1 ? 'lida' : 'lidas'})
                    </span>
                  ) : null}
                </h2>
                <p className="text-xs text-[#556960]">
                  Notificações automáticas sempre que o restaurante confirma, prepara ou conclui o seu pedido.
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
              {notifications.slice(0, 12).map((notif) => {
                const statusMeta = notif.status ? ORDER_STATUS_META[notif.status] : null;
                const categoryMeta =
                  NOTIFICATION_CATEGORY_META[notif.category] ?? NOTIFICATION_CATEGORY_META.ORDER_STATUS;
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
                        {!notif.isRead && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0"
                            aria-label="Não lida"
                          />
                        )}
                        <span className="text-sm font-bold text-[#0F1F18]">{notif.title}</span>
                        <span className={`text-xs font-semibold ${badgeClassName}`}>
                          {badgeLabel}
                        </span>
                      </div>
                      <p className="text-xs text-[#475850]">{notif.message}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-[#556960] font-mono">{timeLabel}</span>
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

        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {/* Loyalty Cards */}
        {loyaltyCards.length > 0 && (
          <section aria-labelledby="heading-customer-loyalty" className="space-y-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#16A34A]" />
              <h2 id="heading-customer-loyalty" className="text-lg font-bold text-[#0F1F18]">
                Os Meus Cartões de Fidelidade ({loyaltyCards.length})
              </h2>
            </div>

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
                      Pedir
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
                        ? 'Prémio disponível para resgatar no restaurante'
                        : `Faltam ${card.progress.remainingOrders} pedidos para o prémio`}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#0B3B2B]">
                      {card.stampsCount}/{card.progress.targetOrders}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Favorites */}
        {favorites.length > 0 && (
          <section aria-labelledby="heading-customer-favorites" className="space-y-3">
            <div className="flex items-center gap-2">
              <Heart className="w-4 h-4 text-[#DC2626]" />
              <h2 id="heading-customer-favorites" className="text-lg font-bold text-[#0F1F18]">
                Restaurantes Favoritos ({favorites.length})
              </h2>
            </div>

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
          </section>
        )}

        {/* Orders List */}
        <section aria-labelledby="heading-customer-orders" className="space-y-4">
          <h2 id="heading-customer-orders" className="text-lg font-bold text-[#0F1F18]">
            Histórico e Acompanhamento ({orders.length})
          </h2>

          {loading && orders.length === 0 ? (
            <div className="bg-white border border-[#DDE4E0] rounded-2xl p-8 text-sm text-[#556960]">
              A carregar os seus pedidos...
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-white border border-[#DDE4E0] rounded-2xl p-10 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-[#F4F6F5] text-[#0B3B2B] flex items-center justify-center">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="text-base font-bold text-[#0F1F18]">Ainda não efectuou pedidos</p>
              <p className="text-sm text-[#556960] max-w-md mx-auto">
                Digitalize ou carregue o QR Code de qualquer restaurante aderente ou explore os cardápios disponíveis para fazer o seu pedido e acompanhar o estado aqui.
              </p>
              <div className="pt-1 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Ler / Carregar QR Code</span>
                </button>
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg"
                >
                  <span>Explorar Cardápios</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => {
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
                    className="bg-white border border-[#DDE4E0] rounded-2xl p-5 sm:p-6 space-y-5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EEF2F0]">
                      <div className="flex items-center gap-3 min-w-0">
                        {order.restaurant.logoUrl ? (
                          <img
                            src={order.restaurant.logoUrl}
                            alt={order.restaurant.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl border border-[#DDE4E0] object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-[#F4F6F5] text-[#0B3B2B] flex items-center justify-center shrink-0">
                            <UtensilsCrossed className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span className="font-mono text-sm font-bold text-[#0F1F18]">
                              #{order.orderNumber}
                            </span>
                            <span className={`text-xs font-bold ${meta.className}`}>
                              {meta.label}
                            </span>
                            {fulfillmentLabel && (
                              <span className="text-[11px] font-medium text-[#475850] bg-[#F4F6F5] px-2 py-0.5 rounded border border-[#DDE4E0]">
                                {fulfillmentLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-[#0B3B2B] truncate">
                            {order.restaurant.name}
                          </p>
                          <p className="text-xs text-[#556960]">
                            {dateLabel}
                            {order.deliveryFeeKz && order.deliveryFeeKz > 0
                              ? ` · Taxa de entrega: ${formatKz(order.deliveryFeeKz)}`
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

                    {/* Visual Progress Tracker */}
                    {order.status === 'CANCELLED' ? (
                      <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#991B1B]">
                        Este pedido foi cancelado pelo estabelecimento.
                      </div>
                    ) : (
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
                    )}

                    <ul className="divide-y divide-[#EEF2F0] text-sm">
                      {order.items.map((item) => (
                        <li key={item.id} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-[#2A3B33]">
                              <strong className="font-mono tabular-nums">{item.quantity}x</strong>{' '}
                              {item.productName}
                            </span>
                            {item.selectedOptionsSummary && (
                              <p className="text-xs text-[#556960]">{item.selectedOptionsSummary}</p>
                            )}
                          </div>
                          <span className="font-mono text-xs font-semibold tabular-nums text-[#0F1F18] shrink-0">
                            {formatKz(item.subtotalKz)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {(order.tableLabel || order.deliveryAddress || order.notes) && (
                      <div className="text-xs text-[#475850] bg-[#F8FAF9] border border-[#E9EEEC] rounded-xl p-3 space-y-1">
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

                    {/* Post-order 1-tap Review */}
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
                          <div className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-4 space-y-3">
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
                                      onClick={() => updateReviewDraft(order.id, { rating: starVal })}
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
                              className="w-full px-3 py-2 text-xs bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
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
      </main>
      <QrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
