export interface OptimizeImageOptions {
  width?: number;
  quality?: 'auto:eco' | 'auto:good' | 'auto';
}

const CLOUDINARY_UPLOAD_MARKER = '/image/upload/';

export function optimizeImageUrl(
  rawUrl: string | null | undefined,
  options: OptimizeImageOptions = {},
): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return undefined;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
    return trimmed;
  }

  const markerIdx = parsed.pathname.indexOf(CLOUDINARY_UPLOAD_MARKER);
  if (markerIdx === -1) {
    return trimmed;
  }

  const afterMarker = parsed.pathname.slice(markerIdx + CLOUDINARY_UPLOAD_MARKER.length);
  if (!afterMarker) {
    return trimmed;
  }

  const firstSegment = afterMarker.split('/')[0] ?? '';
  const alreadyHasTransforms =
    firstSegment.includes(',') ||
    /^(?:w_|h_|c_|q_|f_|dpr_|g_|ar_|e_)/.test(firstSegment);

  if (alreadyHasTransforms) {
    return trimmed;
  }

  const width =
    typeof options.width === 'number' && Number.isFinite(options.width) && options.width > 0
      ? Math.min(2000, Math.max(48, Math.round(options.width)))
      : 640;
  const quality = options.quality ?? 'auto:eco';
  const transform = `f_auto,q_${quality},w_${width},c_limit`;

  const prefix = parsed.pathname.slice(0, markerIdx + CLOUDINARY_UPLOAD_MARKER.length);
  parsed.pathname = `${prefix}${transform}/${afterMarker}`;
  return parsed.toString();
}
