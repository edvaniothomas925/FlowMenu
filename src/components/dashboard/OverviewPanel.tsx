import {
  ArrowRight,
  Clock,
  ExternalLink,
  FolderTree,
  Globe,
  Package,
  Palette,
  PauseCircle,
  PlayCircle,
  QrCode,
  Settings,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatKz } from '../../shared/health.ts';
import type { RestaurantSummary } from '../../types/auth.ts';
import type { CategoryRecord, MenuRecord, ProductRecord } from '../../types/menu.ts';

export type DashboardSectionKey =
  | 'overview'
  | 'categories'
  | 'products'
  | 'orders'
  | 'theme'
  | 'qrcode'
  | 'settings'
  | 'memberships'
  | 'billing'
  | 'restaurants'
  | 'admin_overview'
  | 'admin_users'
  | 'admin_menus'
  | 'admin_subscriptions'
  | 'admin_orders';

interface OverviewPanelProps {
  restaurant: RestaurantSummary;
  menu: MenuRecord | null;
  categories: CategoryRecord[];
  products: ProductRecord[];
  canAdmin: boolean;
  busyAction: boolean;
  onTogglePublish: (menu: MenuRecord) => Promise<void>;
  onToggleOpenNow: (nextOpen: boolean) => Promise<void>;
  onNavigateSection: (section: DashboardSectionKey) => void;
}

export function OverviewPanel({
  restaurant,
  menu,
  categories,
  products,
  canAdmin,
  busyAction,
  onTogglePublish,
  onToggleOpenNow,
  onNavigateSection,
}: OverviewPanelProps) {
  const totalCategories = categories.length;
  const activeCategories = categories.filter((c) => c.isActive).length;
  const totalProducts = products.length;
  const availableProducts = products.filter((p) => p.isAvailable).length;
  const totalOrders = restaurant._count?.orders ?? 0;
  const isPublished = menu?.isPublished ?? false;
  const isOpenNow = restaurant.settings?.isOpenNow ?? true;
  const isSuspended =
    restaurant.status === 'SUSPENDED' || Boolean(restaurant.billingStatus?.isSuspended);

  const publishedDateLabel =
    menu?.publishedAt !== null && menu?.publishedAt !== undefined
      ? new Date(menu.publishedAt).toLocaleDateString('pt-PT', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : null;

  return (
    <section className="space-y-6">
      <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          {restaurant.logoUrl ? (
            <img
              src={restaurant.logoUrl}
              alt={`Logótipo de ${restaurant.name}`}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-xl border border-[#DDE4E0] object-cover shrink-0 bg-[#F4F6F5]"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl border border-[#DDE4E0] bg-[#0B3B2B] text-white flex items-center justify-center font-bold text-lg shrink-0">
              {restaurant.name.slice(0, 2).toUpperCase()}
            </div>
          )}

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-xl font-bold text-[#0F1F18] truncate">{restaurant.name}</h2>
              {isSuspended ? (
                <span className="text-xs font-semibold px-2 py-0.5 rounded border text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]">
                  Conta Suspensa
                </span>
              ) : (
                <>
                  <span
                    className={`text-xs font-semibold ${
                      isPublished ? 'text-[#16A34A]' : 'text-[#D97706]'
                    }`}
                  >
                    {isPublished ? 'Cardápio Publicado' : 'Cardápio Oculto'}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                      isOpenNow
                        ? 'text-[#166534] bg-[#F0FDF4] border-[#BBF7D0]'
                        : 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]'
                    }`}
                  >
                    {isOpenNow ? 'Aberto para Pedidos' : 'Em Pausa'}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs font-mono text-[#556960] truncate">
              /menu/{restaurant.slug}
              {restaurant.settings?.neighborhood ? ` · ${restaurant.settings.neighborhood}` : ''}
              {restaurant.settings?.city ? ` · ${restaurant.settings.city}` : ''}
              {publishedDateLabel ? ` · Publicado em ${publishedDateLabel}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#556960]">
              {restaurant.settings?.estimatedPrepMinutes != null && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Preparação ~{restaurant.settings.estimatedPrepMinutes} min</span>
                </span>
              )}
              {restaurant.settings?.acceptsDelivery &&
                restaurant.settings?.deliveryFeeKz != null && (
                  <span>
                    Taxa de entrega:{' '}
                    {restaurant.settings.deliveryFeeKz === 0
                      ? 'Grátis'
                      : formatKz(restaurant.settings.deliveryFeeKz)}
                  </span>
                )}
            </div>
            {restaurant.description && (
              <p className="text-sm text-[#475850] line-clamp-2 max-w-2xl">
                {restaurant.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canAdmin && !isSuspended && (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onToggleOpenNow(!isOpenNow)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                isOpenNow
                  ? 'bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                  : 'bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]'
              }`}
            >
              {isOpenNow ? (
                <PauseCircle className="w-4 h-4" />
              ) : (
                <PlayCircle className="w-4 h-4" />
              )}
              <span>{isOpenNow ? 'Pausar Pedidos' : 'Reabrir Pedidos'}</span>
            </button>
          )}

          <Link
            to={`/menu/${restaurant.slug}`}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Ver Cardápio</span>
          </Link>

          {menu && canAdmin && !isSuspended && (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onTogglePublish(menu)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                isPublished
                  ? 'bg-[#F4F6F5] hover:bg-[#E7ECEA] text-[#0F1F18] border border-[#DDE4E0]'
                  : 'bg-[#16A34A] hover:bg-[#15803D] text-white'
              }`}
            >
              <Globe className="w-4 h-4" />
              <span>{isPublished ? 'Ocultar Cardápio' : 'Publicar Cardápio'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E9EEEC]">
        <div className="p-6 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
            <span>Categorias</span>
            <FolderTree className="w-4 h-4 text-[#0B3B2B]" />
          </div>
          <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{totalCategories}</p>
          <p className="text-xs text-[#556960] tabular-nums">{activeCategories} activas no cardápio</p>
        </div>

        <div className="p-6 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
            <span>Produtos</span>
            <Package className="w-4 h-4 text-[#0B3B2B]" />
          </div>
          <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{totalProducts}</p>
          <p className="text-xs text-[#556960] tabular-nums">
            {availableProducts} disponíveis para venda
          </p>
        </div>

        <div className="p-6 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#556960]">
            <span>Pedidos Recebidos</span>
            <ShoppingBag className="w-4 h-4 text-[#0B3B2B]" />
          </div>
          <p className="text-3xl font-extrabold text-[#0F1F18] tabular-nums">{totalOrders}</p>
          <p className="text-xs text-[#556960]">
            {restaurant.settings?.whatsappNumber
              ? `WhatsApp: ${restaurant.settings.whatsappNumber}`
              : 'Configure o WhatsApp nos dados do restaurante'}
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-[#0F1F18]">Atalhos de Gestão</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigateSection('categories')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <FolderTree className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Gerir Categorias</p>
            <p className="text-xs text-[#556960]">
              Organizar secções, ordem de apresentação e estado activo.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('products')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Package className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Gerir Produtos</p>
            <p className="text-xs text-[#556960]">
              Adicionar pratos, definir preços em Kz, fotos e disponibilidade.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('orders')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <ShoppingBag className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Pedidos</p>
            <p className="text-xs text-[#556960]">
              Consultar e actualizar o estado dos pedidos dos clientes.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('theme')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Palette className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Personalização</p>
            <p className="text-xs text-[#556960]">
              Cores da marca, tipografia e exibição da capa do restaurante.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('qrcode')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <QrCode className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">QR Code do Cardápio</p>
            <p className="text-xs text-[#556960]">
              Descarregar PNG, imprimir cartão de mesa e copiar ligação.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('settings')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Settings className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Dados do Restaurante</p>
            <p className="text-xs text-[#556960]">
              Logótipo, capa, WhatsApp, horários e redes sociais.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSection('memberships')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Users className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Equipa e Acessos</p>
            <p className="text-xs text-[#556960]">
              Convidar administradores ou funcionários para pedidos e stock.
            </p>
          </button>
        </div>
      </div>
    </section>
  );
}
