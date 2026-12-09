import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Crosshair } from 'lucide-react';
import { ImageUploader } from '../ImageUploader.tsx';
import { ApiError, putUpdateRestaurant } from '../../services/api.ts';
import type { PlanTierId } from '../../shared/health.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import { updateRestaurantSchema } from '../../shared/validation.ts';
import type { RestaurantSummary } from '../../types/auth.ts';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface SettingsPanelProps {
  token: string | null;
  isOfflineSession: boolean;
  restaurant: RestaurantSummary;
  entitlements: PlanEntitlements;
  canAdmin: boolean;
  busyAction: boolean;
  onBusyChange: (busy: boolean) => void;
  onRestaurantUpdated: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

export function SettingsPanel({
  token,
  isOfflineSession,
  restaurant,
  entitlements,
  canAdmin,
  busyAction,
  onBusyChange,
  onRestaurantUpdated,
  onNotify,
  onRequestUpgrade,
}: SettingsPanelProps) {
  const isReadOnly = !canAdmin || isOfflineSession;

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

  useEffect(() => {
    setEditName(restaurant.name);
    setEditSlug(restaurant.slug);
    setEditDescription(restaurant.description ?? '');
    setEditLogoUrl(restaurant.logoUrl ?? '');
    setEditCoverUrl(restaurant.coverUrl ?? '');
    setEditWhatsapp(restaurant.settings?.whatsappNumber ?? '');
    setEditPhone(restaurant.settings?.phone ?? '');
    setEditAddress(restaurant.settings?.address ?? '');
    setEditNeighborhood(restaurant.settings?.neighborhood ?? '');
    setEditCity(restaurant.settings?.city ?? 'Luanda');
    setEditLatitude(
      restaurant.settings?.latitude != null ? String(restaurant.settings.latitude) : '',
    );
    setEditLongitude(
      restaurant.settings?.longitude != null ? String(restaurant.settings.longitude) : '',
    );
    setEditGoogleMapsUrl(restaurant.settings?.googleMapsUrl ?? '');
    setEditHours(restaurant.settings?.openingHours ?? '');
    setEditEstimatedPrepMinutes(
      restaurant.settings?.estimatedPrepMinutes != null
        ? String(restaurant.settings.estimatedPrepMinutes)
        : '',
    );
    setEditDeliveryFeeKz(
      restaurant.settings?.deliveryFeeKz != null ? String(restaurant.settings.deliveryFeeKz) : '',
    );
    setEditIsOpenNow(restaurant.settings?.isOpenNow ?? true);
    setEditInstagramUrl(restaurant.settings?.instagramUrl ?? '');
    setEditFacebookUrl(restaurant.settings?.facebookUrl ?? '');
    setEditDelivery(restaurant.settings?.acceptsDelivery ?? true);
    setEditLoyaltyEnabled(Boolean(restaurant.settings?.loyaltyEnabled));
    setEditLoyaltyTargetOrders(String(restaurant.settings?.loyaltyTargetOrders ?? 8));
    setEditLoyaltyRewardText(restaurant.settings?.loyaltyRewardText ?? '');
    setEditPaymentBankName(restaurant.settings?.paymentBankName ?? '');
    setEditPaymentIban(restaurant.settings?.paymentIban ?? '');
    setEditPaymentAccountHolder(restaurant.settings?.paymentAccountHolder ?? '');
    setEditPaymentExpressPhone(restaurant.settings?.paymentExpressPhone ?? '');
  }, [restaurant]);

  function handleDetectRestaurantGps(): void {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onNotify(
        'error',
        'O navegador não suporta GPS. Introduza as coordenadas ou link do Google Maps.',
      );
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditLatitude(pos.coords.latitude.toFixed(6));
        setEditLongitude(pos.coords.longitude.toFixed(6));
        setDetectingGps(false);
        onNotify(
          'success',
          'Coordenadas GPS capturadas. Clique em "Guardar Alterações" para publicar.',
        );
      },
      () => {
        setDetectingGps(false);
        onNotify(
          'error',
          'Não foi possível capturar o GPS automaticamente. Verifique a permissão de localização.',
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  }

  async function handleUpdateRestaurant(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;

    const latTrimmed = editLatitude.trim();
    const lngTrimmed = editLongitude.trim();
    const prepTrimmed = editEstimatedPrepMinutes.trim();
    const feeTrimmed = editDeliveryFeeKz.trim();

    const parsedLat = latTrimmed ? Number(latTrimmed.replace(',', '.')) : null;
    const parsedLng = lngTrimmed ? Number(lngTrimmed.replace(',', '.')) : null;
    const parsedPrep = prepTrimmed ? Number.parseInt(prepTrimmed, 10) : null;
    const parsedFee = feeTrimmed ? Number(feeTrimmed.replace(',', '.')) : null;

    if ((latTrimmed && !Number.isFinite(parsedLat)) || (lngTrimmed && !Number.isFinite(parsedLng))) {
      onNotify('error', 'Latitude e longitude devem ser números válidos.');
      return;
    }
    if (prepTrimmed && !Number.isFinite(parsedPrep)) {
      onNotify('error', 'O tempo de preparação deve ser um número inteiro.');
      return;
    }
    if (feeTrimmed && !Number.isFinite(parsedFee)) {
      onNotify('error', 'A taxa de entrega deve ser um valor numérico válido.');
      return;
    }

    const parsedLoyaltyTarget = Number.parseInt(editLoyaltyTargetOrders.trim() || '8', 10);

    const parsed = updateRestaurantSchema.safeParse({
      name: editName,
      slug: editSlug,
      description: editDescription.trim() || null,
      logoUrl: entitlements.brandImages
        ? editLogoUrl.trim() || null
        : (restaurant.logoUrl ?? null),
      coverUrl: entitlements.brandImages
        ? editCoverUrl.trim() || null
        : (restaurant.coverUrl ?? null),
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
        : (restaurant.settings?.paymentBankName ?? null),
      paymentIban: entitlements.paymentCoordinates
        ? editPaymentIban.trim() || null
        : (restaurant.settings?.paymentIban ?? null),
      paymentAccountHolder: entitlements.paymentCoordinates
        ? editPaymentAccountHolder.trim() || null
        : (restaurant.settings?.paymentAccountHolder ?? null),
      paymentExpressPhone: entitlements.paymentCoordinates
        ? editPaymentExpressPhone.trim() || null
        : (restaurant.settings?.paymentExpressPhone ?? null),
    });

    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message ?? 'Dados inválidos para actualização.');
      return;
    }

    onBusyChange(true);
    try {
      await putUpdateRestaurant(token, restaurant.id, parsed.data);
      await onRestaurantUpdated();
      onNotify('success', 'Dados do estabelecimento guardados.');
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof ApiError ? err.message : 'Erro ao actualizar estabelecimento.',
      );
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <section className="bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E9EEEC]">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">{restaurant.name}</h2>
          <p className="text-xs text-[#556960] font-mono">
            ID: {restaurant.id} · /menu/{restaurant.slug}
          </p>
        </div>
        {isReadOnly && (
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
                restaurantId={restaurant.id}
                assetType="logo"
                label="Logótipo do estabelecimento"
                value={editLogoUrl}
                disabled={isReadOnly}
                onChange={setEditLogoUrl}
              />
            </div>

            <div className="sm:col-span-2">
              <ImageUploader
                token={token}
                restaurantId={restaurant.id}
                assetType="cover"
                label="Imagem de capa do cardápio"
                value={editCoverUrl}
                disabled={isReadOnly}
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
              onUpgrade={onRequestUpgrade}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            {!isReadOnly && (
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
                disabled={isReadOnly}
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
                disabled={isReadOnly}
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
                disabled={isReadOnly}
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
            disabled={isReadOnly}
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
            disabled={isReadOnly}
            value={editFacebookUrl}
            onChange={(e) => setEditFacebookUrl(e.target.value)}
            placeholder="https://facebook.com/seurestaurante"
            className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5]"
          />
        </div>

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
                  disabled={isReadOnly}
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
                    disabled={isReadOnly}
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
                    disabled={isReadOnly}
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
              onUpgrade={onRequestUpgrade}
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
                  disabled={isReadOnly}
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
                  disabled={isReadOnly}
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
                  disabled={isReadOnly}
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
                  disabled={isReadOnly}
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
              onUpgrade={onRequestUpgrade}
            />
          </div>
        )}

        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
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
                disabled={isReadOnly}
                checked={editIsOpenNow}
                onChange={(e) => setEditIsOpenNow(e.target.checked)}
                className="rounded border-[#DDE4E0]"
              />
              <span>Aberto para receber pedidos agora</span>
            </label>
          </div>

          {!isReadOnly && (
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
  );
}
