import { useState } from 'react';
import type { FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { ApiError, patchMembership, postAddMembership } from '../../services/api.ts';
import { PLAN_LABELS } from '../../shared/health.ts';
import type { PlanTierId } from '../../shared/health.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import { addMembershipSchema } from '../../shared/validation.ts';
import type { RestaurantRole, RestaurantSummary, TeamMembership } from '../../types/auth.ts';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface MembershipsPanelProps {
  token: string | null;
  restaurant: RestaurantSummary;
  memberships: TeamMembership[];
  loading: boolean;
  entitlements: PlanEntitlements;
  canAdmin: boolean;
  busyAction: boolean;
  onBusyChange: (busy: boolean) => void;
  onReloadMemberships: () => Promise<void>;
  onRequestRemoveMember: (membership: TeamMembership) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

export function MembershipsPanel({
  token,
  restaurant,
  memberships,
  loading,
  entitlements,
  canAdmin,
  busyAction,
  onBusyChange,
  onReloadMemberships,
  onRequestRemoveMember,
  onNotify,
  onRequestUpgrade,
}: MembershipsPanelProps) {
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<RestaurantRole>('STAFF');
  const [memberOrders, setMemberOrders] = useState(true);
  const [memberAvailability, setMemberAvailability] = useState(true);

  async function handleAddMember(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!token) return;

    const parsed = addMembershipSchema.safeParse({
      email: memberEmail,
      role: memberRole,
      canManageOrders: memberOrders,
      canManageAvailability: memberAvailability,
    });

    if (!parsed.success) {
      onNotify('error', parsed.error.issues[0]?.message ?? 'Dados do colaborador inválidos.');
      return;
    }

    onBusyChange(true);
    try {
      await postAddMembership(token, restaurant.id, parsed.data);
      setMemberEmail('');
      await onReloadMemberships();
      onNotify('success', 'Colaborador adicionado à equipa.');
    } catch (err: unknown) {
      onNotify('error', err instanceof ApiError ? err.message : 'Erro ao adicionar colaborador.');
    } finally {
      onBusyChange(false);
    }
  }

  async function handleTogglePermission(
    membership: TeamMembership,
    field: 'canManageOrders' | 'canManageAvailability',
  ): Promise<void> {
    if (!token) return;
    onBusyChange(true);
    try {
      await patchMembership(token, restaurant.id, membership.id, {
        [field]: !membership[field],
      });
      await onReloadMemberships();
    } catch (err: unknown) {
      onNotify('error', err instanceof ApiError ? err.message : 'Erro ao actualizar permissão.');
    } finally {
      onBusyChange(false);
    }
  }

  return (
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

      {canAdmin &&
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
            onUpgrade={onRequestUpgrade}
          />
        ) : (
          <div className="bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F1F18]">
              Associar Utilizador a {restaurant.name}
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
        {loading ? (
          <div className="p-6 text-sm text-[#556960]">A carregar equipa...</div>
        ) : memberships.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Nenhum membro associado a este estabelecimento.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-[#EEF2F0]">
              {memberships.map((m) => (
                <article key={m.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F1F18] truncate">{m.user.name}</p>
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
                        disabled={!canAdmin || busyAction}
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
                        disabled={!canAdmin || busyAction}
                        onClick={() => void handleTogglePermission(m, 'canManageAvailability')}
                        className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border cursor-pointer disabled:opacity-60 ${
                          m.canManageAvailability
                            ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                            : 'bg-[#F4F6F5] border-[#DDE4E0] text-[#556960]'
                        }`}
                      >
                        Stock: {m.canManageAvailability ? 'Sim' : 'Não'}
                      </button>
                    </div>

                    {canAdmin && (
                      <button
                        type="button"
                        aria-label={`Remover acesso de ${m.user.name}`}
                        onClick={() => onRequestRemoveMember(m)}
                        className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-xl cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                    <th className="py-3 px-6">Utilizador</th>
                    <th className="py-3 px-6">Papel</th>
                    <th className="py-3 px-6">Pedidos</th>
                    <th className="py-3 px-6">Disponibilidade</th>
                    {canAdmin && <th className="py-3 px-6 text-right">Acções</th>}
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
                          disabled={!canAdmin || busyAction}
                          onClick={() => void handleTogglePermission(m, 'canManageOrders')}
                          className="text-xs font-medium text-[#2A3B33] hover:underline disabled:opacity-60 cursor-pointer"
                        >
                          {m.canManageOrders ? 'Permitido' : 'Restrito'}
                        </button>
                      </td>
                      <td className="py-3 px-6">
                        <button
                          type="button"
                          disabled={!canAdmin || busyAction}
                          onClick={() => void handleTogglePermission(m, 'canManageAvailability')}
                          className="text-xs font-medium text-[#2A3B33] hover:underline disabled:opacity-60 cursor-pointer"
                        >
                          {m.canManageAvailability ? 'Permitido' : 'Restrito'}
                        </button>
                      </td>
                      {canAdmin && (
                        <td className="py-3 px-6 text-right">
                          <button
                            type="button"
                            aria-label={`Remover acesso de ${m.user.name}`}
                            onClick={() => onRequestRemoveMember(m)}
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
  );
}
