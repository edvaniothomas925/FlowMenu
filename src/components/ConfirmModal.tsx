import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal.tsx';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  busy = false,
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      zIndexClass="z-[60]"
      backdropClassName="bg-black/45"
      panelClassName="rounded-xl"
      closeLabel="Fechar janela de confirmação"
      closeDisabled={busy}
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      headerIcon={
        <AlertTriangle
          className={`w-5 h-5 shrink-0 mt-0.5 ${destructive ? 'text-[#DC2626]' : 'text-[#D97706]'}`}
        />
      }
      bodyClassName="px-5 sm:px-6 py-4"
      footerClassName="bg-[#F8FAF9] py-3.5"
      footer={
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-sm font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 text-sm font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
              destructive
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#0B3B2B] hover:bg-[#104E3A]'
            }`}
          >
            {busy ? 'A processar...' : confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-sm text-[#475850] leading-relaxed">{description}</p>
    </Modal>
  );
}
