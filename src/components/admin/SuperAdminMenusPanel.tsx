import { ExternalLink, Globe } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PLAN_LABELS } from '../../shared/health.ts';
import type { AdminMenuRecord } from '../../types/admin.ts';

interface SuperAdminMenusPanelProps {
  menus: AdminMenuRecord[];
  loading: boolean;
  onManageRestaurant: (restaurantId: string) => void;
}

export function SuperAdminMenusPanel({
  menus,
  loading,
  onManageRestaurant,
}: SuperAdminMenusPanelProps) {
  return (
    <section className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-[#E9EEEC] flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#0F1F18]">Todos os Cardápios da Plataforma</h2>
          <p className="text-xs text-[#556960]">
            Estado de publicação, categorias, produtos e plano comercial associado a cada estabelecimento.
          </p>
        </div>
        <span className="text-xs font-mono text-[#556960] tabular-nums">{menus.length} registados</span>
      </div>

      {loading ? (
        <div className="p-8 text-sm text-[#556960]">A carregar cardápios...</div>
      ) : menus.length === 0 ? (
        <div className="p-8 text-center text-sm text-[#556960]">
          Nenhum cardápio criado ainda na plataforma.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                <th className="py-3 px-6">Restaurante & Cardápio</th>
                <th className="py-3 px-6">Plano</th>
                <th className="py-3 px-6 text-right">Categorias</th>
                <th className="py-3 px-6 text-right">Produtos</th>
                <th className="py-3 px-6">Publicação</th>
                <th className="py-3 px-6 text-right">Acções</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F0] text-sm">
              {menus.map((menu) => {
                const activeSub = menu.restaurant.subscriptions[0];
                return (
                  <tr key={menu.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-[#0F1F18]">{menu.restaurant.name}</p>
                      <p className="text-xs font-mono text-[#556960]">
                        {menu.title} · /menu/{menu.restaurant.slug}
                      </p>
                    </td>
                    <td className="py-3.5 px-6 text-xs font-mono text-[#0B3B2B]">
                      {activeSub ? PLAN_LABELS[activeSub.plan] : 'Sem plano'}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                      {menu._count.categories}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                      {menu.restaurant._count.products}
                    </td>
                    <td className="py-3.5 px-6">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          menu.isPublished ? 'text-[#16A34A]' : 'text-[#D97706]'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>{menu.isPublished ? 'Publicado' : 'Oculto'}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onManageRestaurant(menu.restaurant.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-md cursor-pointer"
                      >
                        Gerir
                      </button>
                      <Link
                        to={`/menu/${menu.restaurant.slug}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#16A34A] hover:underline"
                      >
                        <span>Abrir</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
