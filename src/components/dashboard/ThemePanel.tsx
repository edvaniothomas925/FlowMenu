import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ExternalLink, Palette } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatKz } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import { optimizeImageUrl } from '../../shared/media.ts';
import { getContrastTextColor } from '../../shared/order.ts';
import { DEFAULT_THEME_VALUES } from '../../shared/planFeatures.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import { updateThemeSchema } from '../../shared/validation.ts';
import type { RestaurantSummary } from '../../types/auth.ts';
import type { FontPreset, ThemeRecord } from '../../types/menu.ts';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface ThemePanelProps {
  restaurant: RestaurantSummary;
  theme: ThemeRecord | null;
  entitlements: PlanEntitlements;
  loading: boolean;
  canAdmin: boolean;
  busyAction: boolean;
  onSaveTheme: (payload: {
    primaryColor: string;
    accentColor: string;
    surfaceColor: string;
    fontPreset: FontPreset;
    showCoverImage: boolean;
  }) => Promise<boolean>;
  onValidationError: (message: string) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

const THEME_PRESETS: ReadonlyArray<{
  name: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
}> = [
  {
    name: 'FlowMenu Verde',
    primaryColor: '#0B3B2B',
    accentColor: '#16A34A',
    surfaceColor: '#FFFFFF',
  },
  {
    name: 'Terra & Brasa',
    primaryColor: '#431407',
    accentColor: '#EA580C',
    surfaceColor: '#FFFBF7',
  },
  {
    name: 'Bistrô Urbano',
    primaryColor: '#111827',
    accentColor: '#0D9488',
    surfaceColor: '#FFFFFF',
  },
  {
    name: 'Café Luanda',
    primaryColor: '#3E2723',
    accentColor: '#B45309',
    surfaceColor: '#FAF8F5',
  },
];

export function ThemePanel({
  restaurant,
  theme,
  entitlements,
  loading,
  canAdmin,
  busyAction,
  onSaveTheme,
  onValidationError,
  onRequestUpgrade,
}: ThemePanelProps) {
  const [primaryColor, setPrimaryColor] = useState<string>(DEFAULT_THEME_VALUES.primaryColor);
  const [accentColor, setAccentColor] = useState<string>(DEFAULT_THEME_VALUES.accentColor);
  const [surfaceColor, setSurfaceColor] = useState<string>(DEFAULT_THEME_VALUES.surfaceColor);
  const [fontPreset, setFontPreset] = useState<FontPreset>(DEFAULT_THEME_VALUES.fontPreset);
  const [showCoverImage, setShowCoverImage] = useState<boolean>(DEFAULT_THEME_VALUES.showCoverImage);

  useEffect(() => {
    if (!theme) return;
    setPrimaryColor(theme.primaryColor);
    setAccentColor(theme.accentColor);
    setSurfaceColor(theme.surfaceColor);
    setFontPreset(theme.fontPreset);
    setShowCoverImage(theme.showCoverImage);
  }, [theme]);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const safeSurfaceColor = entitlements.themeAdvanced
      ? surfaceColor
      : (theme?.surfaceColor ?? DEFAULT_THEME_VALUES.surfaceColor);
    const safeFontPreset = entitlements.themeAdvanced
      ? fontPreset
      : (theme?.fontPreset ?? DEFAULT_THEME_VALUES.fontPreset);
    const safeShowCover = entitlements.themeAdvanced
      ? showCoverImage
      : (theme?.showCoverImage ?? DEFAULT_THEME_VALUES.showCoverImage);

    const parsed = updateThemeSchema.safeParse({
      primaryColor,
      accentColor,
      surfaceColor: safeSurfaceColor,
      fontPreset: safeFontPreset,
      showCoverImage: safeShowCover,
    });
    if (!parsed.success) {
      onValidationError(parsed.error.issues[0]?.message ?? 'Cores ou estilo inválidos.');
      return;
    }

    await onSaveTheme({
      primaryColor,
      accentColor,
      surfaceColor: safeSurfaceColor,
      fontPreset: safeFontPreset,
      showCoverImage: safeShowCover,
    });
  }

  const headerFg = getContrastTextColor(primaryColor);
  const accentFg = getContrastTextColor(accentColor);
  const surfaceFg = getContrastTextColor(surfaceColor);

  const fontPreviewClass =
    fontPreset === 'serif-editorial'
      ? 'font-serif'
      : fontPreset === 'dm-sans'
        ? 'font-sans'
        : 'font-sans tracking-tight';

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">Personalização do Cardápio</h2>
          <p className="text-xs text-[#556960]">
            Adapte cores, tipografia e capa do cardápio público à identidade do estabelecimento.
          </p>
        </div>

        <Link
          to={`/menu/${restaurant.slug}`}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-white border border-[#DDE4E0] hover:bg-[#F4F6F5] rounded-lg whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Ver Cardápio Público</span>
        </Link>
      </div>

      {loading ? (
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-8 text-sm text-[#556960]">
          A carregar definições visuais...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {!entitlements.themeBasicColors ? (
            <div className="lg:col-span-7">
              <PlanUpgradeNotice
                feature="themeBasicColors"
                currentPlan={entitlements.plan}
                onUpgrade={onRequestUpgrade}
              />
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="lg:col-span-7 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-6"
            >
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#2A3B33]">
                  <Palette className="w-4 h-4 text-[#0B3B2B]" />
                  <span>Paletas recomendadas</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      disabled={!canAdmin}
                      onClick={() => {
                        setPrimaryColor(preset.primaryColor);
                        setAccentColor(preset.accentColor);
                        if (entitlements.themeAdvanced) {
                          setSurfaceColor(preset.surfaceColor);
                        }
                      }}
                      className="p-2.5 text-left border border-[#DDE4E0] hover:border-[#0B3B2B] rounded-lg space-y-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center gap-1">
                        <span
                          className="w-4 h-4 rounded-sm border border-black/10"
                          style={{ backgroundColor: preset.primaryColor }}
                        />
                        <span
                          className="w-4 h-4 rounded-sm border border-black/10"
                          style={{ backgroundColor: preset.accentColor }}
                        />
                        {entitlements.themeAdvanced && (
                          <span
                            className="w-4 h-4 rounded-sm border border-black/10"
                            style={{ backgroundColor: preset.surfaceColor }}
                          />
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#0F1F18] truncate">{preset.name}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="theme-primary" className="block text-xs font-semibold text-[#2A3B33]">
                    Cor principal
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="theme-primary-picker"
                      type="color"
                      disabled={!canAdmin}
                      value={/^#[0-9A-Fa-f]{6}$/.test(primaryColor) ? primaryColor : '#0B3B2B'}
                      onChange={(e) => setPrimaryColor(e.target.value.toUpperCase())}
                      aria-label="Selector de cor principal"
                      className="w-10 h-10 p-1 rounded-lg border border-[#DDE4E0] bg-white cursor-pointer disabled:opacity-50"
                    />
                    <input
                      id="theme-primary"
                      type="text"
                      disabled={!canAdmin}
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono border border-[#DDE4E0] rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="theme-accent" className="block text-xs font-semibold text-[#2A3B33]">
                    Cor de destaque (botões)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="theme-accent-picker"
                      type="color"
                      disabled={!canAdmin}
                      value={/^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : '#16A34A'}
                      onChange={(e) => setAccentColor(e.target.value.toUpperCase())}
                      aria-label="Selector de cor de destaque"
                      className="w-10 h-10 p-1 rounded-lg border border-[#DDE4E0] bg-white cursor-pointer disabled:opacity-50"
                    />
                    <input
                      id="theme-accent"
                      type="text"
                      disabled={!canAdmin}
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono border border-[#DDE4E0] rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {entitlements.themeAdvanced ? (
                <div className="space-y-4 pt-2 border-t border-[#E9EEEC]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="theme-surface" className="block text-xs font-semibold text-[#2A3B33]">
                        Cor de fundo / cartões
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="theme-surface-picker"
                          type="color"
                          disabled={!canAdmin}
                          value={/^#[0-9A-Fa-f]{6}$/.test(surfaceColor) ? surfaceColor : '#FFFFFF'}
                          onChange={(e) => setSurfaceColor(e.target.value.toUpperCase())}
                          aria-label="Selector de cor de fundo"
                          className="w-10 h-10 p-1 rounded-lg border border-[#DDE4E0] bg-white cursor-pointer disabled:opacity-50"
                        />
                        <input
                          id="theme-surface"
                          type="text"
                          disabled={!canAdmin}
                          value={surfaceColor}
                          onChange={(e) => setSurfaceColor(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono border border-[#DDE4E0] rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="theme-font" className="block text-xs font-semibold text-[#2A3B33]">
                        Estilo tipográfico
                      </label>
                      <select
                        id="theme-font"
                        disabled={!canAdmin}
                        value={fontPreset}
                        onChange={(e) => setFontPreset(e.target.value as FontPreset)}
                        className="w-full px-3.5 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
                      >
                        <option value="jakarta">Moderno (Plus Jakarta Sans)</option>
                        <option value="dm-sans">Geométrico Limpo (DM Sans)</option>
                        <option value="serif-editorial">Editorial / Bistrô (Serif)</option>
                      </select>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canAdmin}
                      checked={showCoverImage}
                      onChange={(e) => setShowCoverImage(e.target.checked)}
                      className="rounded border-[#DDE4E0]"
                    />
                    <span>Mostrar imagem de capa no topo</span>
                  </label>
                </div>
              ) : (
                <PlanUpgradeNotice
                  compact
                  feature="themeAdvanced"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              )}

              {canAdmin && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-5 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busyAction ? 'A guardar...' : 'Guardar Personalização'}
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="lg:col-span-5 bg-white border border-[#DDE4E0] rounded-xl p-5 space-y-3">
            <p className="text-xs font-semibold text-[#556960]">Pré-visualização do Cardápio</p>
            <div
              className={`rounded-xl border border-[#DDE4E0] overflow-hidden ${fontPreviewClass}`}
              style={{ backgroundColor: surfaceColor, color: surfaceFg }}
            >
              {showCoverImage && (
                <div className="h-24 w-full bg-[#E7ECEA] overflow-hidden">
                  {restaurant.coverUrl ? (
                    <img
                      src={optimizeImageUrl(restaurant.coverUrl, { width: 640 })}
                      alt="Capa do restaurante"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className="w-full h-full opacity-90"
                      style={{ backgroundColor: primaryColor }}
                    />
                  )}
                </div>
              )}

              <div className="p-4" style={{ backgroundColor: primaryColor, color: headerFg }}>
                <p className="text-sm font-bold truncate">{restaurant.name}</p>
                <p className="text-xs opacity-80 truncate">
                  {restaurant.settings?.city ?? 'Luanda'} · /menu/{restaurant.slug}
                </p>
              </div>

              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-black/10">
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">Mufete Tradicional</p>
                    <p className="text-xs opacity-70 truncate">Peixe grelhado, feijão de óleo de palma</p>
                    <p className="mt-1 text-xs font-mono font-bold tabular-nums">
                      {formatKz(6500)}
                    </p>
                  </div>
                  <span
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0"
                    style={{ backgroundColor: accentColor, color: accentFg }}
                  >
                    + Adicionar
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
