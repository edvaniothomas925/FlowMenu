import { Search, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import type { AdminUserRecord } from '../../types/admin.ts';
import type { GlobalRole } from '../../types/auth.ts';

interface SuperAdminUsersPanelProps {
  currentUserId: string;
  users: AdminUserRecord[];
  loading: boolean;
  busyAction: boolean;
  search: string;
  roleFilter: GlobalRole | '';
  onSearchChange: (val: string) => void;
  onRoleFilterChange: (role: GlobalRole | '') => void;
  onToggleUserActive: (user: AdminUserRecord) => Promise<void>;
}

export function SuperAdminUsersPanel({
  currentUserId,
  users,
  loading,
  busyAction,
  search,
  roleFilter,
  onSearchChange,
  onRoleFilterChange,
  onToggleUserActive,
}: SuperAdminUsersPanelProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative">
          <label htmlFor="admin-users-search" className="sr-only">
            Pesquisar utilizadores por nome ou email
          </label>
          <Search className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="admin-users-search"
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Pesquisar utilizador por nome ou email..."
            className="w-full sm:w-80 pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#E7ECEA] rounded-lg self-start sm:self-auto">
          {([
            { id: '', label: 'Todos' },
            { id: 'USER', label: 'Contas USER' },
            { id: 'SUPER_ADMIN', label: 'Super Admin' },
          ] as const).map((item) => (
            <button
              key={item.id || 'ALL'}
              type="button"
              onClick={() => onRoleFilterChange(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                roleFilter === item.id
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar utilizadores...</div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#556960]">
            Nenhum utilizador encontrado com os critérios seleccionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                  <th className="py-3 px-6">Nome & Contacto</th>
                  <th className="py-3 px-6">Papel</th>
                  <th className="py-3 px-6 text-right">Restaurantes</th>
                  <th className="py-3 px-6 text-right">Pedidos Cliente</th>
                  <th className="py-3 px-6">Estado</th>
                  <th className="py-3 px-6 text-right">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-[#0F1F18]">
                          {u.name}
                          {isSelf && (
                            <span className="ml-2 text-[11px] font-mono text-[#16A34A]">(Você)</span>
                          )}
                        </p>
                        <p className="text-xs text-[#556960]">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-6">
                        {u.globalRole === 'SUPER_ADMIN' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-[#0B3B2B]">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                            SUPER_ADMIN
                          </span>
                        ) : (
                          <span className="text-xs font-mono text-[#556960]">USER</span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                        {u._count.memberships}
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                        {u._count.customerOrders}
                      </td>
                      <td className="py-3.5 px-6">
                        <span
                          className={`text-xs font-semibold ${
                            u.isActive ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {u.isActive ? 'Activa' : 'Desactivada'}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <button
                          type="button"
                          disabled={busyAction || isSelf}
                          onClick={() => void onToggleUserActive(u)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            u.isActive
                              ? 'text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2]'
                              : 'text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7]'
                          }`}
                        >
                          {u.isActive ? (
                            <>
                              <UserX className="w-3.5 h-3.5" />
                              <span>Desactivar</span>
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Reactivar</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
