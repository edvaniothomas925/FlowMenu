import { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { Modal } from './Modal.tsx';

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

      <Modal
        open={showIosGuide}
        onClose={() => setShowIosGuide(false)}
        title="Instalar FlowMenu no iPhone / iPad"
        subtitle="Aceda aos cardápios e notificações directamente a partir do ecrã principal."
        size="sm"
        backdropClassName="bg-black/60"
        panelClassName="max-w-sm text-left"
        closeLabel="Fechar instruções de instalação"
        footer={
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            className="w-full h-10 rounded-xl bg-[#0B3B2B] text-white text-xs font-bold hover:bg-[#104E3A] cursor-pointer"
          >
            Entendido
          </button>
        }
      >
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
      </Modal>
    </>
  );
}
