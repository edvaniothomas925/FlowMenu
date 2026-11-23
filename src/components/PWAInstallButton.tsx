import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'default' | 'subtle' | 'contrast';
  label?: string;
  className?: string;
}

export function PWAInstallButton({
  variant = 'default',
  label = 'Instalar App',
  className = '',
}: PWAInstallButtonProps) {
  const { shouldShowInstallOption, canInstallNatively, isIosSafari, promptInstall } =
    usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (!shouldShowInstallOption) {
    return null;
  }

  async function handleClick(): Promise<void> {
    if (canInstallNatively) {
      await promptInstall();
      return;
    }
    if (isIosSafari) {
      setShowIosGuide(true);
    }
  }

  const baseStyles =
    variant === 'contrast'
      ? 'bg-[#4ADE80] text-[#07261C] hover:bg-[#3FCF74]'
      : variant === 'subtle'
        ? 'bg-white border border-[#DDE4E0] text-[#0B3B2B] hover:bg-[#F4F6F5]'
        : 'bg-[#0B3B2B] text-white hover:bg-[#104E3A]';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${baseStyles} ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{label}</span>
      </button>

      {showIosGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-guide-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white border border-[#DDE4E0] rounded-2xl p-6 space-y-4 shadow-xl text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 id="pwa-ios-guide-title" className="text-base font-bold text-[#0F1F18]">
                  Instalar FlowMenu no iPhone / iPad
                </h3>
                <p className="text-xs text-[#556960]">
                  Aceda aos cardápios e notificações directamente a partir do ecrã principal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Fechar instruções de instalação"
                className="p-1.5 rounded-lg text-[#556960] hover:bg-[#F4F6F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-[#2A3B33]">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#F0FDF4] text-[#15803D] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Toque no ícone <Share className="inline w-3.5 h-3.5 mx-0.5 text-[#0B3B2B]" />{' '}
                  <strong>Partilhar</strong> na barra inferior do Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#F0FDF4] text-[#15803D] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Deslize para baixo e escolha <strong>&ldquo;Adicionar ao ecrã principal&rdquo;</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#F0FDF4] text-[#15803D] font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>
                  Confirme em <strong>Adicionar</strong> para abrir o FlowMenu como aplicação.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full h-10 rounded-xl bg-[#0B3B2B] text-white text-xs font-bold hover:bg-[#104E3A] cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
