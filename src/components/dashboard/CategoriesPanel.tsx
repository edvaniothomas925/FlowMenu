import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowDown, ArrowUp, Lock, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { PlanTierId } from '../../shared/health.ts';
import type { MenuTemplateId } from '../../shared/menuTemplates.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import { createCategorySchema, updateCategorySchema } from '../../shared/validation.ts';
import type { CategoryRecord } from '../../types/menu.ts';
import { Modal } from '../Modal.tsx';
import { MenuTemplateSelector } from './MenuTemplateSelector.tsx';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface CategoriesPanelProps {
  restaurantId: string;
  categories: CategoryRecord[];
  entitlements: PlanEntitlements;
  loading: boolean;
  canAdmin: boolean;
  busyAction: boolean;
  onCreateCategory: (payload: {
    restaurantId: string;
    name: string;
    description?: string | null;
    sortOrder: number;
    isActive: boolean;
  }) => Promise<boolean>;
  onUpdateCategory: (
    categoryId: string,
    payload: {
      name?: string;
      description?: string | null;
      sortOrder?: number;
      isActive?: boolean;
    },
  ) => Promise<boolean>;
  onMoveCategory: (category: CategoryRecord, direction: 'up' | 'down') => Promise<void>;
  onRequestDeleteCategory: (category: CategoryRecord) => void;
  onApplyTemplate?: (templateId: MenuTemplateId, publishMenu: boolean) => Promise<boolean>;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
  onValidationError: (message: string) => void;
}

export function CategoriesPanel({
  restaurantId,
  categories,
  entitlements,
  loading,
  canAdmin,
  busyAction,
  onCreateCategory,
  onUpdateCategory,
  onMoveCategory,
  onRequestDeleteCategory,
  onApplyTemplate,
  onRequestUpgrade,
  onValidationError,
}: CategoriesPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState(0);
  const [isActive, setIsActive] = useState(true);

  function openCreateForm(): void {
    setEditingId(null);
    setName('');
    setDescription('');
    const nextOrder =
      categories.length > 0 ? Math.max(...categories.map((c) => c.sortOrder)) + 1 : 0;
    setSortOrder(nextOrder);
    setIsActive(true);
    setShowForm(true);
  }

  function openEditForm(cat: CategoryRecord): void {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description ?? '');
    setSortOrder(cat.sortOrder);
    setIsActive(cat.isActive);
    setShowForm(true);
  }

  function closeForm(): void {
    setShowForm(false);
    setEditingId(null);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();

    if (editingId) {
      const parsed = updateCategorySchema.safeParse({
        name,
        description: description.trim() || null,
        sortOrder,
        isActive,
      });
      if (!parsed.success) {
        onValidationError(parsed.error.issues[0]?.message ?? 'Dados da categoria inválidos.');
        return;
      }
      const ok = await onUpdateCategory(editingId, parsed.data);
      if (ok) closeForm();
      return;
    }

    const parsed = createCategorySchema.safeParse({
      restaurantId,
      name,
      description: description.trim() || null,
      sortOrder,
      isActive,
    });
    if (!parsed.success) {
      onValidationError(parsed.error.issues[0]?.message ?? 'Dados da categoria inválidos.');
      return;
    }

    const ok = await onCreateCategory({
      restaurantId: parsed.data.restaurantId,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      sortOrder: parsed.data.sortOrder,
      isActive: parsed.data.isActive,
    });
    if (ok) closeForm();
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">Categorias do Cardápio</h2>
          <p className="text-xs text-[#556960]">
            Organize secções como Entradas, Pratos Principais, Bebidas ou Sobremesas.
          </p>
        </div>

        {canAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onApplyTemplate && (
              <button
                type="button"
                onClick={() => setShowTemplates((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#0B3B2B] bg-white hover:bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {entitlements.menuTemplates ? (
                  <Sparkles className="w-4 h-4 text-[#16A34A]" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[#D97706]" />
                )}
                <span>
                  {showTemplates
                    ? 'Fechar Modelos'
                    : entitlements.menuTemplates
                      ? 'Modelos Prontos'
                      : 'Modelos Prontos · Pro'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Categoria</span>
            </button>
          </div>
        )}
      </div>

      {showTemplates && canAdmin && onApplyTemplate && (
        entitlements.menuTemplates ? (
          <MenuTemplateSelector
            busyAction={busyAction}
            onApplyTemplate={async (templateId, publishMenu) => {
              const ok = await onApplyTemplate(templateId, publishMenu);
              if (ok) setShowTemplates(false);
              return ok;
            }}
          />
        ) : (
          <PlanUpgradeNotice
            compact
            feature="menuTemplates"
            currentPlan={entitlements.plan}
            onUpgrade={onRequestUpgrade}
          />
        )
      )}

      <Modal
        open={showForm && canAdmin}
        onClose={closeForm}
        title={editingId ? 'Editar Categoria' : 'Criar Categoria'}
        subtitle="Defina o nome da secção, ordem no cardápio e visibilidade pública."
        size="md"
        backdropClassName="bg-black/55"
        closeLabel="Fechar formulário de categoria"
        closeDisabled={busyAction}
        closeOnBackdrop={!busyAction}
        closeOnEscape={!busyAction}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-[#2A3B33] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-[#DDE4E0]"
              />
              <span>Categoria activa no cardápio público</span>
            </label>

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
                form="category-editor-form"
                disabled={busyAction}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {busyAction ? 'A guardar...' : editingId ? 'Guardar Categoria' : 'Criar Categoria'}
              </button>
            </div>
          </div>
        }
      >
        <form
          id="category-editor-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 sm:grid-cols-2 gap-4"
        >
            <div className="space-y-1.5">
              <label htmlFor="cat-name" className="block text-xs font-semibold text-[#2A3B33]">
                Nome da categoria
              </label>
              <input
                id="cat-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Pratos Principais"
                className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cat-order" className="block text-xs font-semibold text-[#2A3B33]">
                Ordem de apresentação
              </label>
              <input
                id="cat-order"
                type="number"
                min={0}
                max={9999}
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="cat-desc" className="block text-xs font-semibold text-[#2A3B33]">
                Descrição (opcional)
              </label>
              <input
                id="cat-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Grelhados na brasa e acompanhamentos típicos"
                className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
              />
            </div>

        </form>
      </Modal>

      <div className="bg-white border border-[#DDE4E0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#556960]">A carregar categorias...</div>
        ) : categories.length === 0 ? (
          <div className="p-8 sm:p-10 space-y-6">
            <div className="text-center space-y-3">
              <p className="text-base font-bold text-[#0F1F18]">Nenhuma categoria criada</p>
              <p className="text-sm text-[#556960]">
                Crie categorias manualmente ou importe um cardápio modelo angolano em 1 clique.
              </p>
              {canAdmin && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer"
                >
                  Criar Primeira Categoria
                </button>
              )}
            </div>
            {canAdmin && onApplyTemplate && !showTemplates && (
              entitlements.menuTemplates ? (
                <MenuTemplateSelector
                  busyAction={busyAction}
                  onApplyTemplate={onApplyTemplate}
                />
              ) : (
                <PlanUpgradeNotice
                  compact
                  feature="menuTemplates"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              )
            )}
          </div>
        ) : (
          <>
            {/* Mobile touch card layout */}
            <div className="md:hidden divide-y divide-[#EEF2F0]">
              {categories.map((cat, idx) => (
                <article key={cat.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-sm font-bold text-[#0F1F18]">{cat.name}</h3>
                      <p className="text-xs text-[#556960]">
                        Ordem <span className="font-mono tabular-nums">{cat.sortOrder}</span> ·{' '}
                        <span className="font-mono tabular-nums">{cat._count?.products ?? 0}</span>{' '}
                        {(cat._count?.products ?? 0) === 1 ? 'produto' : 'produtos'}
                      </p>
                      {cat.description && (
                        <p className="text-xs text-[#556960] line-clamp-2 pt-0.5">
                          {cat.description}
                        </p>
                      )}
                    </div>

                    {canAdmin ? (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void onUpdateCategory(cat.id, { isActive: !cat.isActive })
                        }
                        className={`min-h-[38px] px-3 py-1 text-xs font-semibold rounded-xl border shrink-0 cursor-pointer disabled:opacity-60 ${
                          cat.isActive
                            ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                            : 'bg-[#F4F6F5] border-[#DDE4E0] text-[#556960]'
                        }`}
                      >
                        {cat.isActive ? 'Activa' : 'Inactiva'}
                      </button>
                    ) : (
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          cat.isActive ? 'text-[#16A34A]' : 'text-[#788A81]'
                        }`}
                      >
                        {cat.isActive ? 'Activa' : 'Inactiva'}
                      </span>
                    )}
                  </div>

                  {canAdmin && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyAction || idx === 0}
                          onClick={() => void onMoveCategory(cat, 'up')}
                          aria-label={`Subir categoria ${cat.name}`}
                          className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[#DDE4E0] bg-[#F8FAF9] text-[#475850] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busyAction || idx === categories.length - 1}
                          onClick={() => void onMoveCategory(cat, 'down')}
                          aria-label={`Descer categoria ${cat.name}`}
                          className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[#DDE4E0] bg-[#F8FAF9] text-[#475850] disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(cat)}
                          aria-label={`Editar categoria ${cat.name}`}
                          className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-xl cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteCategory(cat)}
                          aria-label={`Eliminar categoria ${cat.name}`}
                          className="min-w-[44px] min-h-[40px] inline-flex items-center justify-center text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-xl cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>

            {/* Desktop table layout */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EEEC] bg-[#F8FAF9] text-xs font-semibold text-[#475850]">
                    <th className="py-3 px-6">Ordem</th>
                    <th className="py-3 px-6">Categoria</th>
                  <th className="py-3 px-6 text-right">Produtos</th>
                  <th className="py-3 px-6">Estado</th>
                  {canAdmin && <th className="py-3 px-6 text-right">Acções</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {categories.map((cat, idx) => (
                  <tr key={cat.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-mono text-xs tabular-nums text-[#556960] w-6">
                          {cat.sortOrder}
                        </span>
                        {canAdmin && (
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={busyAction || idx === 0}
                              onClick={() => void onMoveCategory(cat, 'up')}
                              aria-label={`Subir categoria ${cat.name}`}
                              className="p-1 rounded text-[#556960] hover:bg-[#E7ECEA] hover:text-[#0F1F18] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyAction || idx === categories.length - 1}
                              onClick={() => void onMoveCategory(cat, 'down')}
                              aria-label={`Descer categoria ${cat.name}`}
                              className="p-1 rounded text-[#556960] hover:bg-[#E7ECEA] hover:text-[#0F1F18] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-[#0F1F18]">{cat.name}</p>
                      {cat.description && (
                        <p className="text-xs text-[#556960] line-clamp-1">{cat.description}</p>
                      )}
                    </td>

                    <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[#2A3B33]">
                      {cat._count?.products ?? 0}
                    </td>

                    <td className="py-3.5 px-6 whitespace-nowrap">
                      {canAdmin ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            void onUpdateCategory(cat.id, { isActive: !cat.isActive })
                          }
                          className={`text-xs font-semibold hover:underline cursor-pointer disabled:opacity-60 ${
                            cat.isActive ? 'text-[#16A34A]' : 'text-[#788A81]'
                          }`}
                        >
                          {cat.isActive ? 'Activa' : 'Inactiva'}
                        </button>
                      ) : (
                        <span
                          className={`text-xs font-semibold ${
                            cat.isActive ? 'text-[#16A34A]' : 'text-[#788A81]'
                          }`}
                        >
                          {cat.isActive ? 'Activa' : 'Inactiva'}
                        </span>
                      )}
                    </td>

                    {canAdmin && (
                      <td className="py-3.5 px-6 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(cat)}
                          aria-label={`Editar categoria ${cat.name}`}
                          className="p-2 text-[#0B3B2B] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteCategory(cat)}
                          aria-label={`Eliminar categoria ${cat.name}`}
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
