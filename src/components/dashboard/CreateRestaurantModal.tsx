import { useState } from 'react';
import type { FormEvent } from 'react';
import { Modal } from '../Modal.tsx';
import { ApiError, postCreateRestaurant } from '../../services/api.ts';
import { PLAN_LABELS } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import { createRestaurantSchema, slugifyRestaurantName } from '../../shared/validation.ts';
import type { GlobalRole } from '../../types/auth.ts';

interface CreateRestaurantModalProps {
  open: boolean;
  token: string | null;
  userGlobalRole: GlobalRole;
  busyAction: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
  onCreated: (restaurantId: string, restaurantName: string) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRequestUpgrade?: (targetPlan: PlanTierId) => void;
  onOpenBilling?: () => void;
}

export function CreateRestaurantModal({
  open,
  token,
  userGlobalRole,
  busyAction,
  onBusyChange,
  onClose,
  onCreated,
  onNotify,
  onRequestUpgrade,
  onOpenBilling,
}: CreateRestaurantModalProps) {
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newNeighborhood, setNewNeighborhood] = useState('');
  const [newCity, setNewCity] = useState('Luanda');
  const [newWhatsapp, setNewWhatsapp] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [submitError, setSubmitError] = useState<{
    message: string;
    code?: string;
    requiredPlan?: PlanTierId | null;
  } | null>(null);

  async function handleCreateRestaurant(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;
    setSubmitError(null);

    const parsed = createRestaurantSchema.safeParse({
      name: newName,
      slug: newSlug.trim() || undefined,
      neighborhood: newNeighborhood.trim() || undefined,
      city: newCity.trim() || 'Luanda',
      whatsappNumber: newWhatsapp.trim() || undefined,
      ownerEmail: newOwnerEmail.trim() || undefined,
    });

    if (!parsed.success) {
      const validationMessage =
        parsed.error.issues[0]?.message ?? 'Verifique os dados do estabelecimento.';
      setSubmitError({ message: validationMessage, code: 'VALIDATION_ERROR' });
      onNotify('error', validationMessage);
      return;
    }

    onBusyChange(true);
    try {
      const res = await postCreateRestaurant(token, parsed.data);
      setNewName('');
      setNewSlug('');
      setNewNeighborhood('');
      setNewWhatsapp('');
      setNewOwnerEmail('');
      setSubmitError(null);
      await onCreated(res.restaurant.id, res.restaurant.name);
    } catch (err: unknown) {
      const message = err instanceof ApiError ? err.message : 'Erro ao criar estabelecimento.';
      setSubmitError({
        message,
        code: err instanceof ApiError ? err.code : undefined,
        requiredPlan: err instanceof ApiError ? err.requiredPlan : null,
      });
      onNotify('error', message);
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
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
            onClick={onClose}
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
      <div className="space-y-4">
        {submitError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs space-y-2"
          >
            <p className="font-semibold leading-relaxed">{submitError.message}</p>
            {submitError.code === 'PLAN_UPGRADE_REQUIRED' &&
              submitError.requiredPlan &&
              onRequestUpgrade && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestUpgrade(submitError.requiredPlan!);
                  }}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
                >
                  Actualizar para {PLAN_LABELS[submitError.requiredPlan]}
                </button>
              )}
            {submitError.code === 'SUBSCRIPTION_SUSPENDED' && onOpenBilling && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBilling();
                }}
                className="inline-flex items-center px-3 py-1.5 text-xs font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
              >
                Ir para Plano Mensal
              </button>
            )}
          </div>
        )}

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

          {userGlobalRole === 'SUPER_ADMIN' && (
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
      </div>
    </Modal>
  );
}
