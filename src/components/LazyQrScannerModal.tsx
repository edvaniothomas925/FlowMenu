import { Suspense, lazy } from 'react';

interface LazyQrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

const QrScannerModalInner = lazy(() =>
  import('./QrScannerModal.tsx').then((m) => ({ default: m.QrScannerModal })),
);

export function LazyQrScannerModal({ open, onClose }: LazyQrScannerModalProps) {
  if (!open) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <QrScannerModalInner open={open} onClose={onClose} />
    </Suspense>
  );
}
