import { isSafeHttpUrl } from './validation.ts';

export const ANGOLA_CITIES_SUGGESTIONS: ReadonlyArray<string> = [
  'Luanda',
  'Talatona, Luanda',
  'Kilamba, Luanda',
  'Viana, Luanda',
  'Cacuaco, Luanda',
  'Lobito, Benguela',
  'Benguela',
  'Huambo',
  'Lubango',
  'Cabinda',
  'Moçâmedes, Namibe',
  'Malanje',
  'Soyo',
  'Uíge',
];

export function isValidLatitude(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= -180 && value <= 180;
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number | null {
  if (
    !isValidLatitude(lat1) ||
    !isValidLongitude(lng1) ||
    !isValidLatitude(lat2) ||
    !isValidLongitude(lng2)
  ) {
    return null;
  }

  const EARTH_RADIUS_KM = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const km = EARTH_RADIUS_KM * c;
  return Math.round(km * 100) / 100;
}

export function formatDistancePt(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '';
  if (distanceKm < 1) {
    const meters = Math.max(50, Math.round((distanceKm * 1000) / 50) * 50);
    return `${meters} m`;
  }
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(distanceKm)} km`;
}

export function buildCustomerPinMapsUrl(lat: number, lng: number): string | null {
  if (!isValidLatitude(lat) || !isValidLongitude(lng)) return null;
  const roundedLat = lat.toFixed(6);
  const roundedLng = lng.toFixed(6);
  return `https://www.google.com/maps/search/?api=1&query=${roundedLat},${roundedLng}`;
}

export function buildGoogleMapsDirectionsUrl(input: {
  googleMapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  name?: string | null;
}): string | null {
  if (input.googleMapsUrl && isSafeHttpUrl(input.googleMapsUrl)) {
    return input.googleMapsUrl;
  }

  if (isValidLatitude(input.latitude) && isValidLongitude(input.longitude)) {
    return buildCustomerPinMapsUrl(input.latitude, input.longitude);
  }

  const parts = [input.name, input.address, input.neighborhood, input.city]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p && p.length > 0));

  if (parts.length === 0) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRepeatOrderItemsParam(
  rawParam: string | null | undefined,
): Array<{ productId: string; quantity: number }> {
  if (!rawParam) return [];
  const entries: Array<{ productId: string; quantity: number }> = [];
  const seen = new Set<string>();

  for (const part of rawParam.split(',')) {
    const [rawId, rawQty] = part.split(':');
    const productId = rawId?.trim() ?? '';
    const quantity = Number.parseInt(rawQty ?? '1', 10);
    if (!UUID_REGEX.test(productId) || seen.has(productId)) continue;
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    seen.add(productId);
    entries.push({ productId, quantity: Math.min(99, quantity) });
    if (entries.length >= 30) break;
  }

  return entries;
}

export function serializeRepeatOrderItemsParam(
  items: ReadonlyArray<{ productId: string | null; quantity: number }>,
): string {
  return items
    .filter((item): item is { productId: string; quantity: number } => Boolean(item.productId))
    .slice(0, 30)
    .map((item) => `${item.productId}:${Math.max(1, Math.min(99, Math.round(item.quantity)))}`)
    .join(',');
}
