import { useEffect, useId, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Image as ImageIcon, Upload, X } from 'lucide-react';
import { ApiError, fetchUploadStatus, uploadImageToCloudinary } from '../services/api.ts';
import { prewarmOfflineImages } from '../services/offlineMediaCache.ts';
import { optimizeImageUrl } from '../shared/media.ts';
import { compressImageFileForUpload } from '../utils/compressImage.ts';

interface ImageUploaderProps {
  token: string;
  restaurantId: string;
  assetType: 'product' | 'logo' | 'cover';
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (nextUrl: string) => void;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function ImageUploader({
  token,
  restaurantId,
  assetType,
  label,
  value,
  disabled = false,
  onChange,
}: ImageUploaderProps) {
  const inputId = useId();
  const fileInputId = useId();

  const [cloudinaryReady, setCloudinaryReady] = useState<boolean | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [imgLoadError, setImgLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    fetchUploadStatus(token)
      .then((res) => {
        if (active) setCloudinaryReady(res.configured);
      })
      .catch(() => {
        if (active) setCloudinaryReady(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    setImgLoadError(false);
  }, [value]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError(null);
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setUploadError('Formato inválido. Utilize JPG, PNG ou WebP.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setUploadError('A imagem excede o limite de 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const maxDimension = assetType === 'logo' ? 512 : assetType === 'cover' ? 1400 : 900;
      const optimizedFile = await compressImageFileForUpload(file, {
        maxDimension,
        quality: 0.78,
      });
      const secureUrl = await uploadImageToCloudinary(
        token,
        restaurantId,
        assetType,
        optimizedFile,
      );
      onChange(secureUrl);
      const previewUrl = optimizeImageUrl(secureUrl, {
        width: assetType === 'logo' ? 160 : assetType === 'cover' ? 1200 : 480,
      });
      if (previewUrl) {
        void prewarmOfflineImages([previewUrl]);
      }
    } catch (err: unknown) {
      setUploadError(
        err instanceof ApiError ? err.message : 'Erro ao carregar imagem para o Cloudinary.',
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="block text-xs font-semibold text-[#2A3B33]">
          {label}
        </label>
        {cloudinaryReady === false && (
          <span className="text-[11px] text-[#556960]">
            Cloudinary por configurar · aceita URL https://
          </span>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="w-12 h-12 rounded-lg border border-[#DDE4E0] bg-[#F4F6F5] flex items-center justify-center overflow-hidden shrink-0">
          {value && !imgLoadError ? (
            <img
              src={value}
              alt={label}
              referrerPolicy="no-referrer"
              onError={() => setImgLoadError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-5 h-5 text-[#788A81]" />
          )}
        </div>

        <input
          id={inputId}
          type="url"
          disabled={disabled || uploading}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://res.cloudinary.com/..."
          className="flex-1 px-3.5 py-2 text-sm bg-white border border-[#DDE4E0] rounded-lg disabled:bg-[#F4F6F5] focus:outline-2 focus:outline-[#16A34A]"
        />

        {!disabled && (
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor={fileInputId}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                cloudinaryReady && !uploading
                  ? 'bg-[#F4F6F5] hover:bg-[#E7ECEA] text-[#0B3B2B] border-[#DDE4E0] cursor-pointer'
                  : 'bg-[#F8FAF9] text-[#86978E] border-[#E9EEEC] cursor-not-allowed'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'A enviar...' : 'Carregar'}</span>
            </label>
            <input
              id={fileInputId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={!cloudinaryReady || uploading || disabled}
              onChange={(e) => void handleFileSelect(e)}
              className="sr-only"
            />

            {value && (
              <button
                type="button"
                onClick={() => onChange('')}
                aria-label={`Remover ${label}`}
                className="p-2 text-[#556960] hover:text-[#DC2626] rounded-lg border border-[#DDE4E0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {uploadError && (
        <p role="alert" className="text-xs text-[#DC2626] font-medium">
          {uploadError}
        </p>
      )}
    </div>
  );
}
