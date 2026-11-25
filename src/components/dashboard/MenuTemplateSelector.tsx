import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  MENU_TEMPLATES,
  countMenuTemplateItems,
} from '../../shared/menuTemplates.ts';
import type { MenuTemplateId } from '../../shared/menuTemplates.ts';

interface MenuTemplateSelectorProps {
  busyAction: boolean;
  onApplyTemplate: (templateId: MenuTemplateId, publishMenu: boolean) => Promise<boolean>;
  title?: string;
  subtitle?: string;
}

export function MenuTemplateSelector({
  busyAction,
  onApplyTemplate,
  title = 'Comece em 1 Clique com um Cardápio Modelo Angolano',
  subtitle = 'Importe categorias e pratos típicos já organizados com preços base em Kwanzas — depois só ajusta o que quiser.',
}: MenuTemplateSelectorProps) {
  const [publishAfterImport, setPublishAfterImport] = useState(true);
  const [applyingId, setApplyingId] = useState<MenuTemplateId | null>(null);

  async function handleApply(templateId: MenuTemplateId): Promise<void> {
    setApplyingId(templateId);
    try {
      await onApplyTemplate(templateId, publishAfterImport);
    } finally {
      setApplyingId(null);
    }
  }

  return (
    <div
      data-testid="menu-template-selector"
      className="bg-white border border-[#DDE4E0] rounded-xl p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-[#0F1F18]">{title}</h3>
            <p className="text-xs text-[#556960]">{subtitle}</p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B3B2B] cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={publishAfterImport}
            onChange={(e) => setPublishAfterImport(e.target.checked)}
            className="rounded border-[#DDE4E0]"
          />
          <span>Publicar cardápio automaticamente</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {MENU_TEMPLATES.map((tpl) => {
          const stats = countMenuTemplateItems(tpl);
          const isApplyingThis = applyingId === tpl.id;
          return (
            <div
              key={tpl.id}
              className="border border-[#E9EEEC] bg-[#F8FAF9] rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#0F1F18]">{tpl.shortLabel}</p>
                  <span className="text-[11px] font-mono font-semibold text-[#0B3B2B]">
                    {stats.categoriesCount} cat · {stats.productsCount} itens
                  </span>
                </div>
                <p className="text-xs text-[#556960] leading-relaxed">{tpl.description}</p>
              </div>

              <button
                type="button"
                disabled={busyAction || applyingId !== null}
                onClick={() => void handleApply(tpl.id)}
                className="w-full py-2 px-3 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isApplyingThis ? 'A importar...' : 'Importar Modelo'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
