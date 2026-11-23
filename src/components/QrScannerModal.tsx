import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import jsQR from 'jsqr';
import { Camera, ImageUp, Link2, QrCode, X } from 'lucide-react';
import { extractMenuTargetFromQrValue } from '../shared/order.ts';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

type ScannerTab = 'camera' | 'upload' | 'manual';

export function QrScannerModal({ open, onClose }: QrScannerModalProps) {
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<ScannerTab>('camera');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const handleDecodedValue = useCallback(
    (rawValue: string, source: ScannerTab) => {
      const target = extractMenuTargetFromQrValue(rawValue);
      if (!target) {
        const message =
          'O código lido não corresponde a um cardápio FlowMenu válido. Verifique se o QR Code pertence a um restaurante aderente.';
        if (source === 'camera') setCameraError(message);
        else if (source === 'upload') setUploadError(message);
        else setManualError(message);
        return false;
      }

      stopCamera();
      onClose();
      const query = target.tableLabel ? `?mesa=${encodeURIComponent(target.tableLabel)}` : '';
      navigate(`/menu/${target.slug}${query}`);
      return true;
    },
    [navigate, onClose, stopCamera],
  );

  useEffect(() => {
    if (!open || activeTab !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    let scanTimer: number | undefined;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    async function startCamera(): Promise<void> {
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Este navegador não permite acesso à câmara. Utilize "Carregar Foto" ou "Código / Link".',
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);

        const tick = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0 && ctx) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (code?.data) {
              const ok = handleDecodedValue(code.data, 'camera');
              if (ok) return;
            }
          }
          scanTimer = window.setTimeout(tick, 220);
        };

        scanTimer = window.setTimeout(tick, 300);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Não foi possível activar a câmara (permissão recusada ou dispositivo sem câmara). Pode carregar a foto do QR Code.',
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (scanTimer !== undefined) {
        window.clearTimeout(scanTimer);
      }
      stopCamera();
    };
  }, [open, activeTab, handleDecodedValue, stopCamera]);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError(null);
    const objectUrl = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error('INVALID_IMAGE'));
        element.src = objectUrl;
      });

      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setUploadError('Não foi possível processar a imagem neste navegador.');
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const imageData = ctx.getImageData(0, 0, width, height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (!code?.data) {
        setUploadError(
          'Nenhum QR Code reconhecido nesta imagem. Certifique-se de que o código está nítido e bem enquadrado.',
        );
        return;
      }

      handleDecodedValue(code.data, 'upload');
    } catch {
      setUploadError('Não foi possível ler o ficheiro seleccionado. Utilize uma imagem PNG, JPG ou WebP.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function handleManualSubmit(event: FormEvent): void {
    event.preventDefault();
    setManualError(null);
    handleDecodedValue(manualInput, 'manual');
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-white border border-[#DDE4E0] rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-[#DDE4E0] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 id="qr-scanner-modal-title" className="text-base font-bold text-[#0F1F18]">
                Abrir Cardápio por QR Code
              </h2>
              <p className="text-xs text-[#556960]">
                Digitalize ou carregue o QR Code de qualquer restaurante mantendo a sua conta activa.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Fechar leitor de QR Code"
            className="p-2 rounded-lg text-[#556960] hover:bg-[#F4F6F5] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div
            role="tablist"
            aria-label="Método de leitura do QR Code"
            className="grid grid-cols-3 gap-1 p-1 bg-[#E7ECEA] rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'camera'}
              onClick={() => setActiveTab('camera')}
              className={`py-2 px-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'camera'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Câmara</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'upload'}
              onClick={() => setActiveTab('upload')}
              className={`py-2 px-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'upload'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              <ImageUp className="w-3.5 h-3.5 shrink-0" />
              <span>Carregar Foto</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'manual'}
              onClick={() => setActiveTab('manual')}
              className={`py-2 px-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'manual'
                  ? 'bg-white text-[#0B3B2B] shadow-xs'
                  : 'text-[#475850] hover:text-[#0F1F18]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span>Código / Link</span>
            </button>
          </div>

          {activeTab === 'camera' && (
            <div className="space-y-3">
              {!cameraError ? (
                <>
                  <div className="relative aspect-[4/3] w-full bg-[#0F1F18] rounded-xl overflow-hidden flex items-center justify-center border border-[#DDE4E0]">
                    <video
                      ref={videoRef}
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                    {!cameraActive && (
                      <p className="absolute text-xs text-white/80 px-4 text-center">
                        A solicitar acesso à câmara...
                      </p>
                    )}
                    {cameraActive && (
                      <div className="pointer-events-none absolute inset-8 border-2 border-[#4ADE80]/80 rounded-2xl" />
                    )}
                  </div>
                  <p className="text-xs text-[#556960] text-center">
                    Aponte a câmara para o QR Code da mesa ou do balcão do restaurante.
                  </p>
                </>
              ) : (
                <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-3">
                  <p>{cameraError}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('upload')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold bg-[#92400E] text-white hover:bg-[#78350F] cursor-pointer"
                    >
                      <ImageUp className="w-3.5 h-3.5" />
                      <span>Carregar Foto do QR Code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('manual')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold bg-white border border-[#FDE68A] text-[#92400E] hover:bg-[#FEF3C7] cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Inserir Código / Link</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'upload' && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleFileUpload(e)}
                className="sr-only"
                id="qr-upload-input"
              />
              <label
                htmlFor="qr-upload-input"
                className="block border-2 border-dashed border-[#C7D3CD] hover:border-[#16A34A] bg-[#F8FAF9] rounded-xl p-8 text-center space-y-2 cursor-pointer transition-colors"
              >
                <div className="mx-auto w-11 h-11 rounded-xl bg-white border border-[#DDE4E0] flex items-center justify-center text-[#0B3B2B]">
                  <ImageUp className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-[#0F1F18]">
                  Seleccionar imagem com QR Code
                </p>
                <p className="text-xs text-[#556960]">
                  Envie uma fotografia ou captura de ecrã (PNG, JPG ou WebP)
                </p>
              </label>

              {uploadError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
                >
                  {uploadError}
                </div>
              )}
            </div>
          )}

          {activeTab === 'manual' && (
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="qr-manual-input" className="block text-xs font-semibold text-[#2A3B33]">
                  Link do cardápio ou identificador do restaurante
                </label>
                <input
                  id="qr-manual-input"
                  type="text"
                  required
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Ex.: cantina-baia ou https://.../menu/cantina-baia"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>

              {manualError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
                >
                  {manualError}
                </div>
              )}

              <button
                type="submit"
                className="w-full h-11 px-4 rounded-xl text-sm font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] cursor-pointer"
              >
                Abrir Cardápio
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
