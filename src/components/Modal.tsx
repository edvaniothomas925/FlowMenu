import { useEffect, useId, useRef } from 'react';
import type { FocusEvent as ReactFocusEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock.ts';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl';
type ModalVariant = 'dialog' | 'drawer';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  variant?: ModalVariant;
  size?: ModalSize;
  zIndexClass?: string;
  containerClassName?: string;
  backdropClassName?: string;
  panelClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  closeLabel?: string;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  hideCloseButton?: boolean;
  headerIcon?: ReactNode;
  subHeader?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

const DIALOG_MAX_WIDTH: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

const DRAWER_MAX_WIDTH: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-xl',
  xl: 'max-w-2xl',
};

const activeModalStack: string[] = [];

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  ariaLabel,
  ariaLabelledBy,
  variant = 'dialog',
  size = 'md',
  zIndexClass = 'z-50',
  containerClassName = '',
  backdropClassName = 'bg-black/55',
  panelClassName = '',
  headerClassName = '',
  bodyClassName = 'p-5 sm:p-6',
  footerClassName = '',
  closeLabel = 'Fechar janela',
  closeDisabled = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  hideCloseButton = false,
  headerIcon,
  subHeader,
  footer,
  children,
}: ModalProps) {
  const modalId = useId();
  const titleId = `${modalId}-title`;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;

    activeModalStack.push(modalId);
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (!panel.contains(document.activeElement)) {
        panel.focus({ preventScroll: true });
      }
    });

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      if (!closeOnEscape || closeDisabled) return;
      const topId = activeModalStack[activeModalStack.length - 1];
      if (topId !== modalId) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);

      const idx = activeModalStack.lastIndexOf(modalId);
      if (idx !== -1) {
        activeModalStack.splice(idx, 1);
      }

      const prevEl = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prevEl && prevEl.isConnected) {
        window.requestAnimationFrame(() => {
          if (prevEl.isConnected) {
            prevEl.focus({ preventScroll: true });
          }
        });
      }
    };
  }, [open, modalId, closeOnEscape, closeDisabled]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const resolvedLabelledBy = ariaLabelledBy ?? (title ? titleId : undefined);
  const isDrawer = variant === 'drawer';

  function handleBackdropClick(): void {
    if (!closeOnBackdrop || closeDisabled) return;
    onClose();
  }

  function handleFocusInsideBody(event: ReactFocusEvent<HTMLDivElement>): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT'
    ) {
      window.setTimeout(() => {
        if (target.isConnected && bodyRef.current?.contains(target)) {
          target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }, 120);
    }
  }

  const containerLayoutClass = isDrawer
    ? 'flex justify-end items-stretch'
    : 'flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]';

  const panelSizeClass = isDrawer
    ? `w-full ${DRAWER_MAX_WIDTH[size]} h-dvh max-h-dvh rounded-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`
    : `w-full ${DIALOG_MAX_WIDTH[size]} max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] rounded-2xl border border-[#DDE4E0]`;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={resolvedLabelledBy}
      aria-label={resolvedLabelledBy ? undefined : ariaLabel}
      className={`fixed inset-0 ${zIndexClass} ${containerLayoutClass} overscroll-none ${containerClassName}`}
    >
      <div
        aria-hidden="true"
        onClick={handleBackdropClick}
        className={`fixed inset-0 ${backdropClassName} touch-none overscroll-none`}
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative z-10 bg-white text-[#0F1F18] shadow-xl overflow-hidden flex flex-col outline-none ${panelSizeClass} ${panelClassName}`}
      >
        {(title || !hideCloseButton) && (
          <div
            className={`shrink-0 px-5 sm:px-6 py-4 border-b border-[#DDE4E0] flex items-start justify-between gap-3 touch-none ${headerClassName}`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {headerIcon}
              <div className="min-w-0">
                {title && (
                  <h2 id={titleId} className="text-base sm:text-lg font-bold text-[#0F1F18] leading-snug">
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-xs text-[#556960] mt-0.5 leading-relaxed">{subtitle}</p>
                )}
              </div>
            </div>

            {!hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                disabled={closeDisabled}
                aria-label={closeLabel}
                className="p-1.5 rounded-lg text-[#556960] hover:bg-[#F4F6F5] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        {subHeader && <div className="shrink-0 touch-none">{subHeader}</div>}

        <div
          ref={bodyRef}
          onFocusCapture={handleFocusInsideBody}
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y ${bodyClassName}`}
        >
          {children}
        </div>

        {footer && (
          <div
            className={`shrink-0 px-5 sm:px-6 py-4 border-t border-[#DDE4E0] bg-white touch-none ${footerClassName}`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
