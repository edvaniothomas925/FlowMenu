import { useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  ExternalLink,
  FolderTree,
  Globe,
  Package,
  Palette,
  PauseCircle,
  PlayCircle,
  QrCode,
  Rocket,
  Settings,
  ShoppingBag,
  Sparkles,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PLAN_LABELS, formatKz } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import { optimizeImageUrl } from '../../shared/media.ts';
import type { MenuTemplateId } from '../../shared/menuTemplates.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import type { RestaurantSummary } from '../../types/auth.ts';
import type { CategoryRecord, MenuRecord, ProductRecord } from '../../types/menu.ts';
import { MenuTemplateSelector } from './MenuTemplateSelector.tsx';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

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
  entitlements: PlanEntitlements;
  canAdmin: boolean;
  canManageOrders: boolean;
  canManageAvailability: boolean;
  busyAction: boolean;
  onTogglePublish: (menu: MenuRecord) => Promise<void>;
  onToggleOpenNow: (nextOpen: boolean) => Promise<void>;
  onApplyTemplate?: (templateId: MenuTemplateId, publishMenu: boolean) => Promise<boolean>;
  onNavigateSection: (section: DashboardSectionKey) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

export function OverviewPanel({
  restaurant,
  menu,
  categories,
  products,
  entitlements,
  canAdmin,
  canManageOrders,
  canManageAvailability,
  busyAction,
  onTogglePublish,
  onToggleOpenNow,
  onApplyTemplate,
  onNavigateSection,
  onRequestUpgrade,
}: OverviewPanelProps) {
  const [showTemplatesExpanded, setShowTemplatesExpanded] = useState(false);
  const [copiedMenuLink, setCopiedMenuLink] = useState(false);

  async function handleCopyPublicUrl(): Promise<void> {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/menu/${restaurant.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMenuLink(true);
      window.setTimeout(() => setCopiedMenuLink(false), 2200);
    } catch {
      setCopiedMenuLink(false);
    }
  }
  const totalCategories = categories.length;
  const activeCategories = categories.filter((c) => c.isActive).length;
  const totalProducts = products.length;
  const availableProducts = products.filter((p) => p.isAvailable).length;
  const totalOrders = restaurant._count?.orders ?? 0;
  const isPublished = menu?.isPublished ?? false;
  const isOpenNow = restaurant.settings?.isOpenNow ?? true;
  const isSuspended =
    restaurant.status === 'SUSPENDED' || Boolean(restaurant.billingStatus?.isSuspended);

  const hasWhatsappAndCity =
    Boolean(restaurant.settings?.whatsappNumber?.trim()) &&
    Boolean(restaurant.settings?.city?.trim());

  const pilotSteps: Array<{
    id: string;
    label: string;
    hint: string;
    done: boolean;
    onAction: () => void;
    actionLabel: string;
  }> = [
    {
      id: 'settings',
      label: 'WhatsApp e Cidade configurados',
      hint: 'Para os clientes contactarem e localizarem o restaurante.',
      done: hasWhatsappAndCity,
      onAction: () => onNavigateSection('settings'),
      actionLabel: 'Configurar',
    },
    {
      id: 'categories',
      label: 'Categoria activa criada',
      hint: 'Organize o cardápio em secções claras (ex: Pratos, Bebidas).',
      done: activeCategories > 0,
      onAction: () => onNavigateSection('categories'),
      actionLabel: 'Criar categoria',
    },
    {
      id: 'products',
      label: 'Produto disponível adicionado',
      hint: 'Adicione pelo menos 1 prato ou bebida com preço em Kz.',
      done: availableProducts > 0,
      onAction: () => onNavigateSection('products'),
      actionLabel: 'Adicionar prato',
    },
    {
      id: 'publish',
      label: 'Cardápio publicado ao público',
      hint: 'Torne o endereço público e o QR Code visíveis para os clientes.',
      done: isPublished,
      onAction: () => {
        if (!isPublished && menu && canAdmin && !isSuspended) {
          void onTogglePublish(menu);
        } else {
          onNavigateSection('qrcode');
        }
      },
      actionLabel: isPublished ? 'Ver QR Code' : 'Publicar agora',
    },
  ];

  const pilotCompletedCount = pilotSteps.filter((step) => step.done).length;
  const pilotPercent = Math.round((pilotCompletedCount / pilotSteps.length) * 100);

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
              src={optimizeImageUrl(restaurant.logoUrl, { width: 160 })}
              alt={`Logótipo de ${restaurant.name}`}
              decoding="async"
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
              {canAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('billing')}
                  className="text-xs font-bold px-2.5 py-0.5 rounded border border-[#DDE4E0] bg-[#F4F6F5] text-[#0B3B2B] hover:border-[#0B3B2B] transition-colors cursor-pointer"
                >
                  Plano {PLAN_LABELS[entitlements.plan]}
                </button>
              )}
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

          <button
            type="button"
            onClick={() => void handleCopyPublicUrl()}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-white hover:bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedMenuLink ? (
              <>
                <Check className="w-4 h-4 text-[#16A34A]" />
                <span className="text-[#16A34A]">Link Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copiar Link</span>
              </>
            )}
          </button>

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
            {!entitlements.whatsappCartOrders ? (
              canAdmin ? (
                <button
                  type="button"
                  onClick={() => onRequestUpgrade('PRO')}
                  className="text-[#0B3B2B] font-semibold hover:underline cursor-pointer"
                >
                  Disponível a partir do Plano Pro →
                </button>
              ) : (
                'Disponível a partir do Plano Pro'
              )
            ) : restaurant.settings?.whatsappNumber ? (
              `WhatsApp: ${restaurant.settings.whatsappNumber}`
            ) : (
              'Configure o WhatsApp nos dados do restaurante'
            )}
          </p>
        </div>
      </div>

      {canAdmin && (
        <>
          {/* Pilot Readiness Checklist */}
          <div
            data-testid="pilot-readiness-card"
        className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A] flex items-center justify-center shrink-0">
              <Rocket className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F1F18]">
                Checklist de Prontidão para Piloto
              </h3>
              <p className="text-xs text-[#556960]">
                {pilotCompletedCount === pilotSteps.length
                  ? 'Tudo pronto! O seu cardápio já está pronto para receber os primeiros clientes.'
                  : 'Complete os passos essenciais abaixo para colocar o restaurante em operação.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-mono font-bold tabular-nums text-[#0B3B2B]">
              {pilotCompletedCount}/{pilotSteps.length} concluídos
            </span>
            <div className="w-24 h-2 rounded-full bg-[#E7ECEA] overflow-hidden">
              <div
                className="h-full bg-[#16A34A] transition-all"
                style={{ width: `${pilotPercent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {pilotSteps.map((step) => (
            <div
              key={step.id}
              className={`rounded-lg border p-3.5 flex items-center justify-between gap-3 ${
                step.done
                  ? 'bg-[#F0FDF4]/60 border-[#BBF7D0]'
                  : 'bg-[#F8FAF9] border-[#E9EEEC]'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {step.done ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-4 h-4 text-[#86978E] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F1F18] truncate">{step.label}</p>
                  <p className="text-[11px] text-[#556960] line-clamp-1">{step.hint}</p>
                </div>
              </div>

              {!step.done && (
                <button
                  type="button"
                  onClick={step.onAction}
                  className="px-2.5 py-1 text-[11px] font-semibold text-[#0B3B2B] bg-white hover:bg-[#EFF3F1] border border-[#DDE4E0] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {step.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
          </div>
        </>
      )}

      {/* 1-Click Angolan Menu Templates */}
      {canAdmin && onApplyTemplate && !isSuspended && (
        !entitlements.menuTemplates ? (
          <PlanUpgradeNotice
            compact
            feature="menuTemplates"
            currentPlan={entitlements.plan}
            onUpgrade={onRequestUpgrade}
          />
        ) : totalCategories === 0 || totalProducts === 0 || showTemplatesExpanded ? (
          <div className="space-y-2">
            {(totalCategories > 0 && totalProducts > 0) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowTemplatesExpanded(false)}
                  className="text-xs font-semibold text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                >
                  Ocultar modelos prontos
                </button>
              </div>
            )}
            <MenuTemplateSelector
              busyAction={busyAction}
              onApplyTemplate={async (templateId, publishMenu) => {
                const ok = await onApplyTemplate(templateId, publishMenu);
                if (ok) setShowTemplatesExpanded(false);
                return ok;
              }}
            />
          </div>
        ) : (
          <div className="bg-white border border-[#DDE4E0] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[#475850]">
              <Sparkles className="w-4 h-4 text-[#16A34A] shrink-0" />
              <span>
                Precisa de adicionar rapidamente mais categorias ou pratos típicos angolanos?
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTemplatesExpanded(true)}
              className="px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
            >
              Ver Cardápios Modelo
            </button>
          </div>
        )
      )}

      {(canAdmin || canManageOrders || canManageAvailability) && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[#0F1F18]">{canAdmin ? 'Atalhos de Gestão' : 'Atalhos de Trabalho'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {canAdmin && (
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
          )}

          {(canAdmin || canManageAvailability) && (
            <button
              type="button"
              onClick={() => onNavigateSection('products')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Package className="w-5 h-5 text-[#0B3B2B]" />
              <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">{canAdmin ? 'Gerir Produtos' : 'Disponibilidade de Produtos'}</p>
            <p className="text-xs text-[#556960]">
              {canAdmin
                ? 'Adicionar pratos, definir preços em Kz, fotos e disponibilidade.'
                : 'Consultar produtos e actualizar a disponibilidade de venda.'}
            </p>
            </button>
          )}

          {(canAdmin || (canManageOrders && entitlements.whatsappCartOrders)) && (
            <button
              type="button"
              onClick={() => onNavigateSection('orders')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <ShoppingBag className="w-5 h-5 text-[#0B3B2B]" />
              <div className="flex items-center gap-2">
                {!entitlements.whatsappCartOrders && (
                  <span className="text-[11px] font-bold text-[#556960]">Requer Pro</span>
                )}
                <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
              </div>
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Pedidos</p>
            <p className="text-xs text-[#556960]">
              Consultar e actualizar o estado dos pedidos dos clientes.
            </p>
            </button>
          )}

          {canAdmin && (
            <button
              type="button"
              onClick={() => onNavigateSection('theme')}
            className="bg-white border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-xl p-5 text-left transition-colors group cursor-pointer space-y-2"
          >
            <div className="flex items-center justify-between">
              <Palette className="w-5 h-5 text-[#0B3B2B]" />
              <div className="flex items-center gap-2">
                {!entitlements.themeBasicColors && (
                  <span className="text-[11px] font-bold text-[#556960]">Requer Pro</span>
                )}
                <ArrowRight className="w-4 h-4 text-[#788A81] group-hover:text-[#0B3B2B]" />
              </div>
            </div>
            <p className="text-sm font-bold text-[#0F1F18]">Personalização</p>
            <p className="text-xs text-[#556960]">
              Cores da marca, tipografia e exibição da capa do restaurante.
            </p>
            </button>
          )}

          {canAdmin && (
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
          )}

          {canAdmin && (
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
          )}

          {canAdmin && (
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
          )}
        </div>
      </div>
      )}
    </section>
  );
}
