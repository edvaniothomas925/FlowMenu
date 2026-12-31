import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Download,
  Image as ImageIcon,
  Layers,
  Pencil,
  Plus,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { Lock } from 'lucide-react';
import QRCode from 'qrcode';
import { formatKz } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import { optimizeImageUrl } from '../../shared/media.ts';
import { getContrastTextColor } from '../../shared/order.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import {
  getEffectiveProductPriceKz,
  hasActiveProductPromo,
} from '../../shared/productOptions.ts';
import type { ProductOptionChoice, ProductOptionGroup } from '../../shared/productOptions.ts';
import { createProductSchema, updateProductSchema } from '../../shared/validation.ts';
import type { CategoryRecord, ProductRecord } from '../../types/menu.ts';
import { ImageUploader } from '../ImageUploader.tsx';
import { Modal } from '../Modal.tsx';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface ProductsPanelProps {
  token: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  primaryColor?: string;
  accentColor?: string;
  categories: CategoryRecord[];
  products: ProductRecord[];
  entitlements: PlanEntitlements;
  loading: boolean;
  canAdmin: boolean;
  canToggleAvailability: boolean;
  busyAction: boolean;
  searchQuery: string;
  categoryFilter: string;
  availableFilter: 'true' | 'false' | '';
  onSearchChange: (val: string) => void;
  onCategoryFilterChange: (val: string) => void;
  onAvailableFilterChange: (val: 'true' | 'false' | '') => void;
  onCreateProduct: (payload: {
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
  }) => Promise<boolean>;
  onUpdateProduct: (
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
  ) => Promise<boolean>;
  onRequestDeleteProduct: (product: ProductRecord) => void;
  onNavigateCategories: () => void;
  onValidationError: (message: string) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

function makeShortId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        return lines;
      }
      current = words[i];
    }
  }
  if (lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function loadImageSafe(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function generateWhatsappStoryPosterDataUrl(params: {
  restaurantName: string;
  restaurantSlug: string;
  menuUrl: string;
  primaryColor: string;
  accentColor: string;
  product: ProductRecord;
}): Promise<string> {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas não suportado neste navegador.');

  const primary = params.primaryColor || '#0B3B2B';
  const accent = params.accentColor || '#16A34A';
  const primaryFg = getContrastTextColor(primary);
  const accentFg = getContrastTextColor(accent);

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, width, height);

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Header brand
  ctx.fillStyle = primaryFg;
  ctx.globalAlpha = 0.78;
  ctx.font = '600 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CARDÁPIO DIGITAL', width / 2, 120);

  ctx.globalAlpha = 1;
  ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
  const brandLines = wrapCanvasText(ctx, params.restaurantName, 920, 2);
  brandLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, 188 + idx * 62);
  });

  // Main white dish card
  const cardX = 80;
  const cardY = 290;
  const cardW = 920;
  const cardH = 1130;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 42);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Dish photo slot
  const imgX = cardX + 36;
  const imgY = cardY + 36;
  const imgW = cardW - 72;
  const imgH = 580;

  ctx.save();
  drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
  ctx.clip();

  const loadedImg = params.product.imageUrl ? await loadImageSafe(params.product.imageUrl) : null;
  if (loadedImg) {
    const scale = Math.max(imgW / loadedImg.width, imgH / loadedImg.height);
    const drawW = loadedImg.width * scale;
    const drawH = loadedImg.height * scale;
    ctx.drawImage(loadedImg, imgX + (imgW - drawW) / 2, imgY + (imgH - drawH) / 2, drawW, drawH);
  } else {
    const fallbackGrad = ctx.createLinearGradient(imgX, imgY, imgX + imgW, imgY + imgH);
    fallbackGrad.addColorStop(0, '#E7ECEA');
    fallbackGrad.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(imgX, imgY, imgW, imgH);

    ctx.fillStyle = '#0B3B2B';
    ctx.font = '800 96px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(params.product.name.slice(0, 2).toUpperCase(), width / 2, imgY + imgH / 2 + 30);
  }
  ctx.restore();

  // Promo ribbon if active
  const onPromo = hasActiveProductPromo(params.product.priceKz, params.product.promoPriceKz);
  const effectivePrice = getEffectiveProductPriceKz(
    params.product.priceKz,
    params.product.promoPriceKz,
  );

  let textY = imgY + imgH + 74;
  ctx.textAlign = 'center';

  if (onPromo) {
    const ribbonText = (params.product.promoLabel || 'PROMOÇÃO DO DIA').toUpperCase();
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const textW = Math.min(620, ctx.measureText(ribbonText).width + 64);
    drawRoundedRect(ctx, (width - textW) / 2, textY - 40, textW, 56, 28);
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.fillStyle = accentFg;
    ctx.fillText(ribbonText, width / 2, textY - 3);
    textY += 72;
  }

  // Product Name
  ctx.fillStyle = '#0F1F18';
  ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapCanvasText(ctx, params.product.name, cardW - 110, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, textY + idx * 64);
  });
  textY += titleLines.length * 64 + 14;

  // Product Description
  if (params.product.description) {
    ctx.fillStyle = '#556960';
    ctx.font = '500 30px "Plus Jakarta Sans", system-ui, sans-serif';
    const descLines = wrapCanvasText(ctx, params.product.description, cardW - 130, 2);
    descLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, textY + idx * 42);
    });
  }

  // Price Footer inside card
  const priceY = cardY + cardH - 80;
  if (onPromo) {
    ctx.fillStyle = '#86978E';
    ctx.font = '600 34px "JetBrains Mono", monospace';
    const oldStr = formatKz(params.product.priceKz);
    ctx.fillText(oldStr, width / 2, priceY - 82);
    const oldW = ctx.measureText(oldStr).width;
    ctx.strokeStyle = '#86978E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(width / 2 - oldW / 2 - 8, priceY - 94);
    ctx.lineTo(width / 2 + oldW / 2 + 8, priceY - 94);
    ctx.stroke();
  }

  ctx.fillStyle = onPromo ? accent : '#0B3B2B';
  ctx.font = '800 84px "JetBrains Mono", monospace';
  ctx.fillText(formatKz(effectivePrice), width / 2, priceY);

  // Bottom QR & CTA strip
  const qrDataUrl = await QRCode.toDataURL(params.menuUrl, {
    width: 300,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0B3B2B', light: '#FFFFFF' },
  });
  const qrImg = await loadImageSafe(qrDataUrl);

  const footerY = 1480;
  drawRoundedRect(ctx, 80, footerY, 920, 320, 32);
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.fill();

  if (qrImg) {
    ctx.drawImage(qrImg, 120, footerY + 35, 250, 250);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F1F18';
  ctx.font = '800 40px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Peça pelo telemóvel', 410, footerY + 115);

  ctx.fillStyle = '#475850';
  ctx.font = '500 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Leia o QR Code ou acesse:', 410, footerY + 170);

  ctx.fillStyle = accent;
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText(`/menu/${params.restaurantSlug}`, 410, footerY + 225);

  return canvas.toDataURL('image/png');
}

export function ProductsPanel({
  token,
  restaurantId,
  restaurantName,
  restaurantSlug,
  primaryColor = '#0B3B2B',
  accentColor = '#16A34A',
  categories,
  products,
  entitlements,
  loading,
  canAdmin,
  canToggleAvailability,
  busyAction,
  searchQuery,
  categoryFilter,
  availableFilter,
  onSearchChange,
  onCategoryFilterChange,
  onAvailableFilterChange,
  onCreateProduct,
  onUpdateProduct,
  onRequestDeleteProduct,
  onNavigateCategories,
  onValidationError,
  onRequestUpgrade,
}: ProductsPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceKzInput, setPriceKzInput] = useState('');
  const [promoPriceKzInput, setPromoPriceKzInput] = useState('');
  const [promoLabel, setPromoLabel] = useState('');
  const [optionGroups, setOptionGroups] = useState<ProductOptionGroup[]>([]);
  const [imageUrl, setImageUrl] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [sortOrder, setSortOrder] = useState(0);

  const [posterProduct, setPosterProduct] = useState<ProductRecord | null>(null);
  const [posterDataUrl, setPosterDataUrl] = useState<string>('');
  const [posterLoading, setPosterLoading] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);

  useEffect(() => {
    if (!posterProduct) {
      setPosterDataUrl('');
      setPosterError(null);
      return;
    }

    let active = true;
    setPosterLoading(true);
    setPosterError(null);
    const menuUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/menu/${restaurantSlug}`
        : `/menu/${restaurantSlug}`;

    generateWhatsappStoryPosterDataUrl({
      restaurantName,
      restaurantSlug,
      menuUrl,
      primaryColor,
      accentColor,
      product: posterProduct,
    })
      .then((url) => {
        if (active) setPosterDataUrl(url);
      })
      .catch(() => {
        if (active) setPosterError('Não foi possível gerar o cartaz neste navegador.');
      })
      .finally(() => {
        if (active) setPosterLoading(false);
      });

    return () => {
      active = false;
    };
  }, [posterProduct, restaurantName, restaurantSlug, primaryColor, accentColor]);

  function openCreateForm(): void {
    setEditingId(null);
    setCategoryId(categories[0]?.id ?? '');
    setName('');
    setDescription('');
    setPriceKzInput('');
    setPromoPriceKzInput('');
    setPromoLabel('');
    setOptionGroups([]);
    setImageUrl('');
    setIsAvailable(true);
    setIsFeatured(false);
    setSortOrder(0);
    setShowForm(true);
  }

  function openEditForm(product: ProductRecord): void {
    setEditingId(product.id);
    setCategoryId(product.categoryId);
    setName(product.name);
    setDescription(product.description ?? '');
    setPriceKzInput(String(product.priceKz));
    setPromoPriceKzInput(product.promoPriceKz !== null ? String(product.promoPriceKz) : '');
    setPromoLabel(product.promoLabel ?? '');
    setOptionGroups(
      Array.isArray(product.optionsJson)
        ? product.optionsJson.map((g) => ({
            ...g,
            choices: g.choices.map((c) => ({ ...c })),
          }))
        : [],
    );
    setImageUrl(product.imageUrl ?? '');
    setIsAvailable(product.isAvailable);
    setIsFeatured(product.isFeatured);
    setSortOrder(product.sortOrder);
    setShowForm(true);
  }

  function closeForm(): void {
    setShowForm(false);
    setEditingId(null);
  }

  function addOptionGroup(): void {
    setOptionGroups((prev) => [
      ...prev,
      {
        id: makeShortId('grp'),
        name: '',
        required: false,
        maxSelect: 1,
        choices: [{ id: makeShortId('opt'), name: '', priceDeltaKz: 0 }],
      },
    ]);
  }

  function removeOptionGroup(groupId: string): void {
    setOptionGroups((prev) => prev.filter((g) => g.id !== groupId));
  }

  function updateOptionGroup(
    groupId: string,
    patch: Partial<Pick<ProductOptionGroup, 'name' | 'required' | 'maxSelect'>>,
  ): void {
    setOptionGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
    );
  }

  function addOptionChoice(groupId: string): void {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              choices: [...g.choices, { id: makeShortId('opt'), name: '', priceDeltaKz: 0 }],
            }
          : g,
      ),
    );
  }

  function updateOptionChoice(
    groupId: string,
    choiceId: string,
    patch: Partial<Pick<ProductOptionChoice, 'name' | 'priceDeltaKz'>>,
  ): void {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              choices: g.choices.map((c) => (c.id === choiceId ? { ...c, ...patch } : c)),
            }
          : g,
      ),
    );
  }

  function removeOptionChoice(groupId: string, choiceId: string): void {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, choices: g.choices.filter((c) => c.id !== choiceId) }
          : g,
      ),
    );
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const numericPrice = Number(priceKzInput.replace(',', '.'));
    const trimmedPromo = promoPriceKzInput.trim();
    const numericPromo = trimmedPromo ? Number(trimmedPromo.replace(',', '.')) : null;

    if (numericPromo !== null && (!Number.isFinite(numericPromo) || numericPromo < 0)) {
      onValidationError('O preço promocional deve ser um valor válido em Kz.');
      return;
    }
    if (numericPromo !== null && Number.isFinite(numericPrice) && numericPromo >= numericPrice) {
      onValidationError('O preço promocional deve ser inferior ao preço normal.');
      return;
    }

    const sanitizedGroups: ProductOptionGroup[] = optionGroups.map((g) => ({
      id: g.id,
      name: g.name.trim(),
      required: g.required,
      maxSelect: Math.max(1, Math.min(20, Math.round(Number(g.maxSelect) || 1))),
      choices: g.choices.map((c) => ({
        id: c.id,
        name: c.name.trim(),
        priceDeltaKz: Number.isFinite(c.priceDeltaKz) && c.priceDeltaKz >= 0 ? c.priceDeltaKz : 0,
      })),
    }));

    const promoPayload = entitlements.promoPricing
      ? { promoPriceKz: numericPromo, promoLabel: promoLabel.trim() || null }
      : editingId
        ? {}
        : { promoPriceKz: null, promoLabel: null };

    const imagePayload = entitlements.productImages
      ? { imageUrl: imageUrl.trim() || null }
      : editingId
        ? {}
        : { imageUrl: null };

    const optionsPayload = entitlements.productOptions
      ? { optionsJson: sanitizedGroups.length > 0 ? sanitizedGroups : null }
      : editingId
        ? {}
        : { optionsJson: null };

    const basePayload = {
      categoryId,
      name,
      description: description.trim() || null,
      priceKz: numericPrice,
      ...promoPayload,
      ...optionsPayload,
      ...imagePayload,
      isAvailable,
      isFeatured,
      sortOrder,
    };

    if (editingId) {
      const parsed = updateProductSchema.safeParse(basePayload);

      if (!parsed.success) {
        onValidationError(parsed.error.issues[0]?.message ?? 'Dados do produto inválidos.');
        return;
      }

      const ok = await onUpdateProduct(editingId, parsed.data);
      if (ok) closeForm();
      return;
    }

    const parsed = createProductSchema.safeParse({
      restaurantId,
      ...basePayload,
    });

    if (!parsed.success) {
      onValidationError(parsed.error.issues[0]?.message ?? 'Dados do produto inválidos.');
      return;
    }

    const ok = await onCreateProduct({
      restaurantId: parsed.data.restaurantId,
      categoryId: parsed.data.categoryId,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      priceKz: parsed.data.priceKz,
      promoPriceKz: parsed.data.promoPriceKz ?? null,
      promoLabel: parsed.data.promoLabel ?? null,
      optionsJson: parsed.data.optionsJson ?? null,
      imageUrl: parsed.data.imageUrl ?? null,
      isAvailable: parsed.data.isAvailable,
      isFeatured: parsed.data.isFeatured,
      sortOrder: parsed.data.sortOrder,
    });
    if (ok) closeForm();
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">Produtos, Promoções e Variações</h2>
          <p className="text-xs text-[#556960]">
            Defina preços em Kz, promoções relâmpago, variações opcionais/obrigatórias e cartazes 9:16 para WhatsApp.
          </p>
        </div>

        {canAdmin && (
          <button
            type="button"
            disabled={categories.length === 0}
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Produto</span>
          </button>
        )}
      </div>

      {categories.length === 0 && !loading && (
        <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#0F1F18]">
              Crie pelo menos uma categoria primeiro
            </p>
            <p className="text-xs text-[#556960]">
              Cada produto pertence a uma secção do cardápio (ex.: Hambúrgueres, Bebidas).
            </p>
          </div>
          {canAdmin && (
            <button
              type="button"
              onClick={onNavigateCategories}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg whitespace-nowrap cursor-pointer"
            >
              Ir para Categorias
            </button>
          )}
        </div>
      )}

      <Modal
        open={showForm && canAdmin}
        onClose={closeForm}
        title={editingId ? 'Editar Produto' : 'Adicionar Produto'}
        subtitle="Configure categoria, preço em Kwanzas, promoção, fotografia e variações do prato."
        size="xl"
        backdropClassName="bg-black/55"
        closeLabel="Fechar formulário de produto"
        closeDisabled={busyAction}
        closeOnBackdrop={!busyAction}
        closeOnEscape={!busyAction}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAvailable}
                  onChange={(e) => setIsAvailable(e.target.checked)}
                  className="rounded border-[#DDE4E0]"
                />
                <span>Disponível para pedidos</span>
              </label>

              <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="rounded border-[#DDE4E0]"
                />
                <span>Destacar produto</span>
              </label>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={closeForm}
                disabled={busyAction}
                className="px-4 py-2 text-sm font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="product-editor-form"
                disabled={busyAction}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {busyAction ? 'A guardar...' : editingId ? 'Guardar Produto' : 'Adicionar Produto'}
              </button>
            </div>
          </div>
        }
      >
        <form
          id="product-editor-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 sm:grid-cols-2 gap-4"
        >
            <div className="space-y-1.5">
              <label htmlFor="prod-name" className="block text-xs font-semibold text-[#2A3B33]">
                Nome do produto
              </label>
              <input
                id="prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Mufete Tradicional"
                className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-category" className="block text-xs font-semibold text-[#2A3B33]">
                Categoria
              </label>
              <select
                id="prod-category"
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-price" className="block text-xs font-semibold text-[#2A3B33]">
                Preço normal em Kwanzas (Kz)
              </label>
              <input
                id="prod-price"
                type="number"
                required
                min={0}
                step="0.01"
                value={priceKzInput}
                onChange={(e) => setPriceKzInput(e.target.value)}
                placeholder="6500"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-order" className="block text-xs font-semibold text-[#2A3B33]">
                Ordem na categoria
              </label>
              <input
                id="prod-order"
                type="number"
                min={0}
                max={9999}
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            {entitlements.promoPricing ? (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="prod-promo-price" className="block text-xs font-semibold text-[#2A3B33]">
                    Preço promocional (Kz · opcional)
                  </label>
                  <input
                    id="prod-promo-price"
                    type="number"
                    min={0}
                    step="0.01"
                    value={promoPriceKzInput}
                    onChange={(e) => setPromoPriceKzInput(e.target.value)}
                    placeholder="Ex.: 5200 (vazio = sem promoção)"
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prod-promo-label" className="block text-xs font-semibold text-[#2A3B33]">
                    Etiqueta da promoção (opcional)
                  </label>
                  <input
                    id="prod-promo-label"
                    type="text"
                    maxLength={40}
                    value={promoLabel}
                    onChange={(e) => setPromoLabel(e.target.value)}
                    placeholder="Ex.: Prato do Dia, Happy Hour -20%"
                    className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>
              </>
            ) : (
              <div className="sm:col-span-2">
                <PlanUpgradeNotice
                  compact
                  feature="promoPricing"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              </div>
            )}

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="prod-desc" className="block text-xs font-semibold text-[#2A3B33]">
                Descrição (opcional)
              </label>
              <textarea
                id="prod-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ingredientes, acompanhamento ou porção..."
                className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            <div className="sm:col-span-2">
              {entitlements.productImages ? (
                <ImageUploader
                  token={token}
                  restaurantId={restaurantId}
                  assetType="product"
                  label="Fotografia do produto (Cloudinary ou URL https://)"
                  value={imageUrl}
                  onChange={setImageUrl}
                />
              ) : (
                <PlanUpgradeNotice
                  compact
                  feature="productImages"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              )}
            </div>

            {/* Variações e Extras */}
            {entitlements.productOptions ? (
            <div className="sm:col-span-2 border-t border-[#E9EEEC] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#0F1F18] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Variações e Extras do Prato (opcional)</span>
                  </h4>
                  <p className="text-[11px] text-[#556960]">
                    Ex.: Ponto da carne, Tamanho (Médio / Familiar) ou Acompanhamentos extras com acréscimo em Kz.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addOptionGroup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Grupo</span>
                </button>
              </div>

              {optionGroups.length > 0 && (
                <div className="space-y-4">
                  {optionGroups.map((group, gIdx) => (
                    <div
                      key={group.id}
                      className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E2E8E5] space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="text"
                          required
                          aria-label={`Nome do grupo ${gIdx + 1}`}
                          value={group.name}
                          onChange={(e) => updateOptionGroup(group.id, { name: e.target.value })}
                          placeholder="Nome do grupo (ex.: Acompanhamentos)"
                          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-[#DDE4E0] rounded-lg"
                        />

                        <label className="inline-flex items-center gap-1.5 text-xs text-[#2A3B33] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={group.required}
                            onChange={(e) =>
                              updateOptionGroup(group.id, { required: e.target.checked })
                            }
                          />
                          <span>Obrigatório</span>
                        </label>

                        <div className="inline-flex items-center gap-1.5 text-xs text-[#2A3B33]">
                          <span>Máx.:</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            aria-label={`Máximo de escolhas em ${group.name || `grupo ${gIdx + 1}`}`}
                            value={group.maxSelect}
                            onChange={(e) =>
                              updateOptionGroup(group.id, {
                                maxSelect: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-16 px-2 py-1 text-xs font-mono bg-white border border-[#DDE4E0] rounded-md"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => removeOptionGroup(group.id)}
                          aria-label={`Remover grupo ${group.name || gIdx + 1}`}
                          className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2 pl-2 border-l border-[#DDE4E0]">
                        {group.choices.map((choice, cIdx) => (
                          <div key={choice.id} className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              required
                              aria-label={`Opção ${cIdx + 1}`}
                              value={choice.name}
                              onChange={(e) =>
                                updateOptionChoice(group.id, choice.id, { name: e.target.value })
                              }
                              placeholder="Ex.: Dose de Batata Frita"
                              className="flex-1 min-w-[160px] px-3 py-1.5 text-xs bg-white border border-[#DDE4E0] rounded-lg"
                            />
                            <div className="inline-flex items-center gap-1">
                              <span className="text-[11px] text-[#556960]">+ Kz</span>
                              <input
                                type="number"
                                min={0}
                                step="50"
                                aria-label={`Valor extra da opção ${cIdx + 1}`}
                                value={choice.priceDeltaKz}
                                onChange={(e) =>
                                  updateOptionChoice(group.id, choice.id, {
                                    priceDeltaKz: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-24 px-2.5 py-1.5 text-xs font-mono bg-white border border-[#DDE4E0] rounded-lg"
                              />
                            </div>
                            {group.choices.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeOptionChoice(group.id, choice.id)}
                                aria-label={`Remover opção ${choice.name || cIdx + 1}`}
                                className="p-1.5 text-[#556960] hover:text-[#DC2626] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => addOptionChoice(group.id)}
                          className="text-[11px] font-semibold text-[#16A34A] hover:underline cursor-pointer"
                        >
                          + Adicionar opção neste grupo
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            ) : (
              <div className="sm:col-span-2 border-t border-[#E9EEEC] pt-4">
                <PlanUpgradeNotice
                  compact
                  feature="productOptions"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              </div>
            )}

        </form>
      </Modal>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative">
            <label htmlFor="product-search" className="sr-only">
              Pesquisar produtos
            </label>
            <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="product-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Pesquisar produto..."
              className="w-full sm:w-64 pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
            />
          </div>

          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => onCategoryFilterChange(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
          >
            <option value="">Todas as categorias</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-xl self-start">
          {(
            [
              { value: '', label: 'Todos' },
              { value: 'true', label: 'Disponíveis' },
              { value: 'false', label: 'Esgotados' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value || 'ALL'}
              type="button"
              onClick={() => onAvailableFilterChange(opt.value)}
              className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                availableFilter === opt.value
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar produtos...</div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-base font-bold text-[#0F1F18]">Nenhum produto encontrado</p>
            <p className="text-sm text-[#556960]">
              {categories.length === 0
                ? 'Crie uma categoria primeiro para começar a adicionar pratos e bebidas.'
                : 'Adicione produtos ao cardápio ou ajuste os filtros de pesquisa.'}
            </p>
            {canAdmin && categories.length > 0 && (
              <button
                type="button"
                onClick={openCreateForm}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
              >
                Adicionar Primeiro Produto
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile touch card layout */}
            <div className="md:hidden divide-y divide-[#EEF2F0]">
              {products.map((prod) => {
                const onPromo = hasActiveProductPromo(prod.priceKz, prod.promoPriceKz);
                const effectivePrice = getEffectiveProductPriceKz(prod.priceKz, prod.promoPriceKz);
                const optionCount = Array.isArray(prod.optionsJson) ? prod.optionsJson.length : 0;

                return (
                  <article key={prod.id} className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-14 h-14 rounded-xl border border-[#DDE4E0] bg-[#F4F6F5] flex items-center justify-center overflow-hidden shrink-0">
                        {prod.imageUrl ? (
                          <img
                            src={optimizeImageUrl(prod.imageUrl, { width: 160 })}
                            alt={prod.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-[#788A81]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start gap-1.5">
                          <h3 className="text-sm font-bold text-[#0F1F18] leading-snug line-clamp-2 flex-1">
                            {prod.name}
                          </h3>
                          {prod.isFeatured && (
                            <Star
                              className="w-3.5 h-3.5 text-[#D97706] fill-[#D97706] shrink-0 mt-0.5"
                              aria-label="Produto em destaque"
                            />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-sm font-extrabold tabular-nums">
                          {onPromo ? (
                            <>
                              <span className="text-[#16A34A]">{formatKz(effectivePrice)}</span>
                              <span className="text-xs line-through text-[#86978E]">
                                {formatKz(prod.priceKz)}
                              </span>
                            </>
                          ) : (
                            <span className="text-[#0B3B2B]">{formatKz(effectivePrice)}</span>
                          )}
                        </div>

                        <p className="text-xs text-[#556960]">
                          <span>{prod.category?.name ?? 'Sem categoria'}</span>
                          {onPromo && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-semibold text-[#B45309]">
                                {prod.promoLabel || 'Promoção'}
                              </span>
                            </>
                          )}
                          {optionCount > 0 && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-medium text-[#0B3B2B]">
                                {optionCount} {optionCount === 1 ? 'variação' : 'variações'}
                              </span>
                            </>
                          )}
                        </p>

                        {prod.description && (
                          <p className="text-xs text-[#556960] line-clamp-2 leading-relaxed">
                            {prod.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {canToggleAvailability ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            void onUpdateProduct(prod.id, { isAvailable: !prod.isAvailable })
                          }
                          className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer disabled:opacity-60 active:scale-[0.98] ${
                            prod.isAvailable
                              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                              : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                          }`}
                        >
                          {prod.isAvailable ? 'Disponível' : 'Esgotado'}
                        </button>
                      ) : (
                        <span
                          className={`text-xs font-semibold ${
                            prod.isAvailable ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {prod.isAvailable ? 'Disponível' : 'Esgotado'}
                        </span>
                      )}

                      <div className="flex items-center gap-1.5 ml-auto">
                        {entitlements.storyPoster9x16 ? (
                          <button
                            type="button"
                            onClick={() => setPosterProduct(prod)}
                            aria-label={`Gerar cartaz 9:16 para ${prod.name}`}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-xl cursor-pointer active:scale-[0.98]"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Cartaz</span>
                          </button>
                        ) : canAdmin ? (
                          <button
                            type="button"
                            onClick={() => onRequestUpgrade('PRO')}
                            aria-label={`Desbloquear cartaz 9:16 para ${prod.name}`}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#556960] bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl cursor-pointer"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Cartaz</span>
                          </button>
                        ) : (
                          <span
                            aria-label="Cartaz 9:16 requer o plano Pro"
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#556960] bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Cartaz Pro</span>
                          </span>
                        )}
                        {canAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(prod)}
                              aria-label={`Editar produto ${prod.name}`}
                              className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-xl cursor-pointer active:scale-[0.98]"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteProduct(prod)}
                              aria-label={`Eliminar produto ${prod.name}`}
                              className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-xl cursor-pointer active:scale-[0.98]"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop table layout */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                    <th className="py-3 px-6">Produto</th>
                    <th className="py-3 px-6">Categoria</th>
                    <th className="py-3 px-6 text-right">Preço</th>
                    <th className="py-3 px-6">Disponibilidade</th>
                    <th className="py-3 px-6 text-right">Acções</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {products.map((prod) => {
                  const onPromo = hasActiveProductPromo(prod.priceKz, prod.promoPriceKz);
                  const effectivePrice = getEffectiveProductPriceKz(prod.priceKz, prod.promoPriceKz);
                  const optionCount = Array.isArray(prod.optionsJson) ? prod.optionsJson.length : 0;

                  return (
                    <tr key={prod.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-lg border border-[#DDE4E0] bg-[#F4F6F5] flex items-center justify-center overflow-hidden shrink-0">
                            {prod.imageUrl ? (
                              <img
                                src={optimizeImageUrl(prod.imageUrl, { width: 160 })}
                                alt={prod.name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-4 h-4 text-[#788A81]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="font-semibold text-[#0F1F18] truncate">{prod.name}</p>
                              {prod.isFeatured && (
                                <Star
                                  className="w-3.5 h-3.5 text-[#D97706] fill-[#D97706] shrink-0"
                                  aria-label="Produto em destaque"
                                />
                              )}
                            </div>
                            <p className="text-xs text-[#556960] line-clamp-1 max-w-xs">
                              {onPromo && (
                                <span className="font-semibold text-[#B45309]">
                                  {prod.promoLabel || 'Promoção'} ·{' '}
                                </span>
                              )}
                              {optionCount > 0 && (
                                <span className="font-medium text-[#0B3B2B]">
                                  {optionCount} {optionCount === 1 ? 'variação' : 'variações'} ·{' '}
                                </span>
                              )}
                              {prod.description || ''}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-6 text-xs font-medium text-[#475850] whitespace-nowrap">
                        {prod.category?.name ?? '—'}
                      </td>

                      <td className="py-3.5 px-6 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {onPromo ? (
                          <div className="flex flex-col items-end">
                            <span className="text-[11px] line-through text-[#86978E]">
                              {formatKz(prod.priceKz)}
                            </span>
                            <span className="text-[#16A34A]">{formatKz(effectivePrice)}</span>
                          </div>
                        ) : (
                          <span className="text-[#0F1F18]">{formatKz(effectivePrice)}</span>
                        )}
                      </td>

                      <td className="py-3.5 px-6 whitespace-nowrap">
                        {canToggleAvailability ? (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() =>
                              void onUpdateProduct(prod.id, { isAvailable: !prod.isAvailable })
                            }
                            className={`text-xs font-semibold hover:underline cursor-pointer disabled:opacity-60 ${
                              prod.isAvailable ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {prod.isAvailable ? 'Disponível' : 'Esgotado'}
                          </button>
                        ) : (
                          <span
                            className={`text-xs font-semibold ${
                              prod.isAvailable ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {prod.isAvailable ? 'Disponível' : 'Esgotado'}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-6 text-right whitespace-nowrap space-x-1">
                        {entitlements.storyPoster9x16 ? (
                          <button
                            type="button"
                            onClick={() => setPosterProduct(prod)}
                            aria-label={`Gerar cartaz 9:16 para ${prod.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Cartaz 9:16</span>
                          </button>
                        ) : canAdmin ? (
                          <button
                            type="button"
                            onClick={() => onRequestUpgrade('PRO')}
                            aria-label={`Desbloquear cartaz 9:16 para ${prod.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#556960] bg-[#F8FAF9] hover:bg-[#EFF3F1] border border-[#DDE4E0] rounded-lg cursor-pointer"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Cartaz (Pro)</span>
                          </button>
                        ) : (
                          <span
                            aria-label="Cartaz 9:16 requer o plano Pro"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#556960] bg-[#F8FAF9] border border-[#DDE4E0] rounded-lg"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Cartaz (Pro)</span>
                          </span>
                        )}
                        {canAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(prod)}
                              aria-label={`Editar produto ${prod.name}`}
                              className="p-2 text-[#0B3B2B] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteProduct(prod)}
                              aria-label={`Eliminar produto ${prod.name}`}
                              className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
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

      <Modal
        open={Boolean(posterProduct)}
        onClose={() => setPosterProduct(null)}
        title="Cartaz WhatsApp Status (9:16)"
        subtitle="Pronto para publicar no WhatsApp, Instagram Stories ou Facebook."
        size="sm"
        backdropClassName="bg-black/60"
        closeLabel="Fechar gerador de cartaz"
        bodyClassName="p-5 flex flex-col items-center justify-center bg-[#F4F6F5] space-y-4"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPosterProduct(null)}
              className="px-4 py-2 text-xs font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
            >
              Fechar
            </button>
            {posterDataUrl && posterProduct && (
              <a
                href={posterDataUrl}
                download={`cartaz-${restaurantSlug}-${posterProduct.id.slice(0, 6)}.png`}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg"
              >
                <Download className="w-4 h-4" />
                <span>Descarregar PNG (1080×1920)</span>
              </a>
            )}
          </div>
        }
      >
        {posterLoading ? (
          <p className="text-sm text-[#556960] py-16">A desenhar cartaz em alta resolução...</p>
        ) : posterError ? (
          <p className="text-sm text-[#DC2626] py-10 text-center">{posterError}</p>
        ) : posterDataUrl && posterProduct ? (
          <img
            src={posterDataUrl}
            alt={`Cartaz promocional de ${posterProduct.name}`}
            className="max-h-[60dvh] w-auto rounded-xl border border-[#DDE4E0] shadow-sm"
          />
        ) : null}
      </Modal>
    </section>
  );
}
