import type {
  AccountRestaurantQuotaSummary,
  AuthResponse,
  AuthUser,
  BootstrapStatusResponse,
  GlobalRole,
  PilotBillingInfo,
  RestaurantRole,
  RestaurantStatus,
  RestaurantSummary,
  TeamMembership,
} from '../types/auth.ts';
import type { DemoAccountKey } from '../shared/demoAccounts.ts';
import type { PlanEntitlements } from '../shared/planFeatures.ts';
import type { MenuTemplateId } from '../shared/menuTemplates.ts';
import type {
  CategoryRecord,
  CloudinarySignatureResponse,
  CreatePublicOrderResponse,
  CustomerAddressRecord,
  CustomerFavoriteProductRecord,
  CustomerFavoriteRecord,
  CustomerLoyaltyCardRecord,
  CustomerOrderRecord,
  CustomerProfileRecord,
  FontPreset,
  MenuRecord,
  OrderNotificationRecord,
  OrderRecord,
  OrderReviewBrief,
  ProductRecord,
  PublicDirectoryResponse,
  PublicMenuResponse,
  RestaurantAnalyticsResponse,
  TableCallRecord,
  TableCallType,
  ThemeRecord,
  UploadStatusResponse,
} from '../types/menu.ts';
import type { FulfillmentType, OrderStatusValue } from '../shared/order.ts';
import type { ProductOptionGroup } from '../shared/productOptions.ts';
import type { SubscriptionEvaluationResult } from '../shared/subscription.ts';
import type {
  ArchitectureMetaResponse,
  DbHealthApiResponse,
  HealthApiResponse,
} from '../types/system.ts';
import type {
  AdminAuditLogRecord,
  AdminMenuRecord,
  AdminOrderRecord,
  AdminOverviewResponse,
  AdminPasswordRecoveryRecord,
  AdminPasswordRecoveryStatus,
  AdminPaymentRecord,
  AdminSubscriptionRecord,
  AdminUserRecord,
  ApprovePasswordRecoveryResponse,
  CommercialDiagnosticLeadRecord,
  RenewalRequestRecord,
  RenewalRequestStatus,
  RestaurantSubscriptionSummary,
} from '../types/admin.ts';
import type {
  BillingCycleId,
  PaymentMethodId,
  PlanTierId,
  SubscriptionStatusId,
} from '../shared/health.ts';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requiredPlan?: PlanTierId | null;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    requiredPlan?: PlanTierId | null,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requiredPlan = requiredPlan;
  }
}

let unauthorizedSessionHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: () => void): () => void {
  unauthorizedSessionHandler = handler;
  return () => {
    if (unauthorizedSessionHandler === handler) {
      unauthorizedSessionHandler = null;
    }
  };
}

const SESSION_INVALID_CODES = new Set(['INVALID_TOKEN', 'ACCOUNT_DISABLED', 'UNAUTHORIZED']);

async function requestJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    allow503Body?: boolean;
    withCredentials?: boolean;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 12000);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.extraHeaders ?? {}),
  };

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      credentials: options.withCredentials ? 'include' : 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => null)) as
      | (T & { error?: string; message?: string; requiredPlan?: PlanTierId | null })
      | null;

    if (!response.ok && !(options.allow503Body && response.status === 503)) {
      const code = data?.error ?? 'API_ERROR';
      if (options.token && response.status === 401 && SESSION_INVALID_CODES.has(code)) {
        unauthorizedSessionHandler?.();
      }
      throw new ApiError(
        data?.message ?? `Pedido falhou com estado HTTP ${response.status}`,
        response.status,
        code,
        data?.requiredPlan ?? null,
      );
    }

    if (data === null) {
      throw new ApiError('Resposta inválida do servidor.', response.status, 'INVALID_RESPONSE');
    }

    return data;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function fetchSystemHealth(): Promise<HealthApiResponse> {
  return requestJson<HealthApiResponse>('/api/health');
}

export function fetchDatabaseHealth(): Promise<DbHealthApiResponse> {
  return requestJson<DbHealthApiResponse>('/api/health/db', { allow503Body: true });
}

export function fetchArchitectureMeta(): Promise<ArchitectureMetaResponse> {
  return requestJson<ArchitectureMetaResponse>('/api/meta/architecture');
}

export function fetchBootstrapStatus(): Promise<BootstrapStatusResponse> {
  return requestJson<BootstrapStatusResponse>('/api/auth/bootstrap-status');
}

export function postBootstrapSuperAdmin(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/bootstrap-super-admin', {
    method: 'POST',
    body: payload,
  });
}

export function postRegister(payload: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  restaurantName?: string;
  rememberMe?: boolean;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: payload,
    withCredentials: true,
  });
}

export function postLogin(payload: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
    withCredentials: true,
  });
}

export function postDemoLogin(payload: {
  accountKey: DemoAccountKey;
  rememberMe?: boolean;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/demo-login', {
    method: 'POST',
    body: payload,
    withCredentials: true,
  });
}

export function postRefreshSession(): Promise<{
  authenticated: boolean;
  token: string | null;
  user: AuthUser | null;
}> {
  return requestJson<{
    authenticated: boolean;
    token: string | null;
    user: AuthUser | null;
  }>('/api/auth/refresh', {
    method: 'POST',
    withCredentials: true,
    extraHeaders: { 'X-Requested-With': 'FlowMenu' },
  });
}

export function fetchGoogleAuthUrl(options: {
  rememberMe: boolean;
  origin: string;
}): Promise<{ url: string }> {
  const params = new URLSearchParams({
    rememberMe: options.rememberMe ? 'true' : 'false',
    origin: options.origin,
  });
  return requestJson<{ url: string }>(`/api/auth/google/url?${params.toString()}`);
}

export function postVerifyGoogleIdToken(payload: {
  idToken: string;
  state: string;
  rememberMe?: boolean;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/google/verify', {
    method: 'POST',
    body: payload,
    withCredentials: true,
    extraHeaders: { 'X-Requested-With': 'FlowMenu' },
  });
}

export function postCompleteGoogleOnboarding(
  token: string,
  payload: {
    accountType: 'customer' | 'restaurant';
    name: string;
    phone: string;
    pin: string;
    restaurantName?: string;
    city?: string;
    neighborhood?: string;
  },
): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>('/api/auth/complete-onboarding', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function postVerifyPin(token: string, pin: string): Promise<{ verified: boolean }> {
  return requestJson<{ verified: boolean }>('/api/auth/verify-pin', {
    method: 'POST',
    token,
    body: { pin },
  });
}

export function postLogout(token: string | null): Promise<{ loggedOut: boolean }> {
  return requestJson<{ loggedOut: boolean }>('/api/auth/logout', {
    method: 'POST',
    token,
    withCredentials: true,
    extraHeaders: { 'X-Requested-With': 'FlowMenu' },
  });
}

export function fetchMe(token: string): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>('/api/auth/me', { token });
}

export function postForgotPassword(email: string): Promise<{
  requested: boolean;
  message: string;
}> {
  return requestJson<{ requested: boolean; message: string }>('/api/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
}

export function postResetPassword(payload: {
  email: string;
  code: string;
  password: string;
}): Promise<{ reset: boolean; message: string }> {
  return requestJson<{ reset: boolean; message: string }>('/api/auth/reset-password', {
    method: 'POST',
    body: payload,
  });
}

export function fetchRestaurants(
  token: string,
  filters?: { search?: string; status?: RestaurantStatus | '' },
): Promise<{ restaurants: RestaurantSummary[]; accountQuota?: AccountRestaurantQuotaSummary }> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.status) params.set('status', filters.status);
  const query = params.toString();
  return requestJson<{
    restaurants: RestaurantSummary[];
    accountQuota?: AccountRestaurantQuotaSummary;
  }>(query ? `/api/restaurants?${query}` : '/api/restaurants', { token });
}

export function postCreateRestaurant(
  token: string,
  payload: {
    name: string;
    slug?: string;
    description?: string;
    whatsappNumber?: string;
    phone?: string;
    address?: string;
    neighborhood?: string;
    city?: string;
    openingHours?: string;
    ownerEmail?: string;
  },
): Promise<{ restaurant: RestaurantSummary; accountQuota?: AccountRestaurantQuotaSummary }> {
  return requestJson<{
    restaurant: RestaurantSummary;
    accountQuota?: AccountRestaurantQuotaSummary;
  }>('/api/restaurants', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function putUpdateRestaurant(
  token: string,
  restaurantId: string,
  payload: {
    name?: string;
    slug?: string;
    description?: string | null;
    logoUrl?: string | null;
    coverUrl?: string | null;
    whatsappNumber?: string | null;
    phone?: string | null;
    address?: string | null;
    neighborhood?: string | null;
    city?: string;
    latitude?: number | null;
    longitude?: number | null;
    googleMapsUrl?: string | null;
    openingHours?: string | null;
    estimatedPrepMinutes?: number | null;
    deliveryFeeKz?: number | null;
    isOpenNow?: boolean;
    instagramUrl?: string | null;
    facebookUrl?: string | null;
    acceptsDelivery?: boolean;
    loyaltyEnabled?: boolean;
    loyaltyTargetOrders?: number;
    loyaltyRewardText?: string | null;
    paymentBankName?: string | null;
    paymentIban?: string | null;
    paymentAccountHolder?: string | null;
    paymentExpressPhone?: string | null;
  },
): Promise<{ restaurant: RestaurantSummary }> {
  return requestJson<{ restaurant: RestaurantSummary }>(`/api/restaurants/${restaurantId}`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function postApplyMenuTemplate(
  token: string,
  restaurantId: string,
  payload: { templateId: MenuTemplateId; publishMenu?: boolean },
): Promise<{
  templateName: string;
  createdCategories: number;
  createdProducts: number;
  menu: MenuRecord;
}> {
  return requestJson(`/api/restaurants/${encodeURIComponent(restaurantId)}/apply-template`, {
    method: 'POST',
    token,
    body: payload,
  });
}

export function patchRestaurantStatus(
  token: string,
  restaurantId: string,
  status: RestaurantStatus,
): Promise<{ restaurant: { id: string; name: string; slug: string; status: RestaurantStatus } }> {
  return requestJson(`/api/restaurants/${restaurantId}/status`, {
    method: 'PATCH',
    token,
    body: { status },
  });
}

export function fetchRestaurantMemberships(
  token: string,
  restaurantId: string,
): Promise<{ memberships: TeamMembership[] }> {
  return requestJson<{ memberships: TeamMembership[] }>(
    `/api/restaurants/${restaurantId}/memberships`,
    { token },
  );
}

export function postAddMembership(
  token: string,
  restaurantId: string,
  payload: {
    email: string;
    role: RestaurantRole;
    canManageOrders: boolean;
    canManageAvailability: boolean;
  },
): Promise<{ membership: TeamMembership }> {
  return requestJson<{ membership: TeamMembership }>(
    `/api/restaurants/${restaurantId}/memberships`,
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export function patchMembership(
  token: string,
  restaurantId: string,
  membershipId: string,
  payload: {
    role?: RestaurantRole;
    canManageOrders?: boolean;
    canManageAvailability?: boolean;
  },
): Promise<{ membership: TeamMembership }> {
  return requestJson<{ membership: TeamMembership }>(
    `/api/restaurants/${restaurantId}/memberships/${membershipId}`,
    {
      method: 'PATCH',
      token,
      body: payload,
    },
  );
}

export function deleteMembership(
  token: string,
  restaurantId: string,
  membershipId: string,
): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/restaurants/${restaurantId}/memberships/${membershipId}`,
    {
      method: 'DELETE',
      token,
    },
  );
}

export function fetchCategories(
  token: string,
  restaurantId: string,
): Promise<{ categories: CategoryRecord[] }> {
  return requestJson<{ categories: CategoryRecord[] }>(
    `/api/categories?restaurantId=${encodeURIComponent(restaurantId)}`,
    { token },
  );
}

export function postCreateCategory(
  token: string,
  payload: {
    restaurantId: string;
    name: string;
    description?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<{ category: CategoryRecord }> {
  return requestJson<{ category: CategoryRecord }>('/api/categories', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function putUpdateCategory(
  token: string,
  categoryId: string,
  payload: {
    name?: string;
    description?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<{ category: CategoryRecord }> {
  return requestJson<{ category: CategoryRecord }>(`/api/categories/${categoryId}`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function deleteCategory(token: string, categoryId: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/categories/${categoryId}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchProducts(
  token: string,
  restaurantId: string,
  filters?: { categoryId?: string; search?: string; available?: 'true' | 'false' | '' },
): Promise<{ products: ProductRecord[] }> {
  const params = new URLSearchParams({ restaurantId });
  if (filters?.categoryId) params.set('categoryId', filters.categoryId);
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.available) params.set('available', filters.available);
  return requestJson<{ products: ProductRecord[] }>(`/api/products?${params.toString()}`, {
    token,
  });
}

export function postCreateProduct(
  token: string,
  payload: {
    restaurantId: string;
    categoryId: string;
    name: string;
    description?: string | null;
    priceKz: number;
    promoPriceKz?: number | null;
    promoLabel?: string | null;
    optionsJson?: ProductOptionGroup[] | null;
    imageUrl?: string | null;
    isAvailable?: boolean;
    isFeatured?: boolean;
    sortOrder?: number;
  },
): Promise<{ product: ProductRecord }> {
  return requestJson<{ product: ProductRecord }>('/api/products', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function putUpdateProduct(
  token: string,
  productId: string,
  payload: {
    categoryId?: string;
    name?: string;
    description?: string | null;
    priceKz?: number;
    promoPriceKz?: number | null;
    promoLabel?: string | null;
    optionsJson?: ProductOptionGroup[] | null;
    imageUrl?: string | null;
    isAvailable?: boolean;
    isFeatured?: boolean;
    sortOrder?: number;
  },
): Promise<{ product: ProductRecord }> {
  return requestJson<{ product: ProductRecord }>(`/api/products/${productId}`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function deleteProduct(token: string, productId: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/products/${productId}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchMenus(
  token: string,
  restaurantId: string,
): Promise<{ menus: MenuRecord[] }> {
  return requestJson<{ menus: MenuRecord[] }>(
    `/api/menus?restaurantId=${encodeURIComponent(restaurantId)}`,
    { token },
  );
}

export function putUpdateMenu(
  token: string,
  menuId: string,
  payload: { title?: string; isPublished?: boolean },
): Promise<{ menu: MenuRecord }> {
  return requestJson<{ menu: MenuRecord }>(`/api/menus/${menuId}`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function fetchUploadStatus(token: string): Promise<UploadStatusResponse> {
  return requestJson<UploadStatusResponse>('/api/uploads/status', { token });
}

export async function uploadImageToCloudinary(
  token: string,
  restaurantId: string,
  assetType: 'product' | 'logo' | 'cover' | 'proof',
  file: File,
): Promise<string> {
  const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (file.type && !allowedMimes.has(file.type.toLowerCase())) {
    throw new ApiError(
      'Formato de imagem não suportado. Utilize JPG, PNG ou WebP.',
      400,
      'INVALID_IMAGE_TYPE',
    );
  }

  const fallbackMaxBytes = assetType === 'proof' ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
  if (file.size > fallbackMaxBytes) {
    throw new ApiError(
      `A imagem excede o limite máximo de ${Math.round(fallbackMaxBytes / (1024 * 1024))} MB.`,
      400,
      'IMAGE_TOO_LARGE',
    );
  }

  const sig = await requestJson<CloudinarySignatureResponse>('/api/uploads/signature', {
    method: 'POST',
    token,
    body: { restaurantId, assetType },
  });

  if (sig.maxFileSizeBytes && file.size > sig.maxFileSizeBytes) {
    throw new ApiError(
      `A imagem excede o limite máximo de ${Math.round(sig.maxFileSizeBytes / (1024 * 1024))} MB.`,
      400,
      'IMAGE_TOO_LARGE',
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('folder', sig.folder);
  if (sig.allowedFormats) {
    formData.append('allowed_formats', sig.allowedFormats);
  }
  formData.append('signature', sig.signature);

  const uploadController = new AbortController();
  const uploadTimeoutId = setTimeout(() => uploadController.abort(), 30_000);

  let response: Response;
  try {
    response = await fetch(sig.uploadUrl, {
      method: 'POST',
      body: formData,
      signal: uploadController.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'Tempo limite excedido ao enviar a imagem. Tente uma fotografia mais leve ou verifique a ligação.',
        408,
        'UPLOAD_TIMEOUT',
      );
    }
    throw new ApiError(
      'Não foi possível enviar a imagem para o servidor de media.',
      0,
      'UPLOAD_NETWORK_ERROR',
    );
  } finally {
    clearTimeout(uploadTimeoutId);
  }

  if (!response.ok) {
    throw new ApiError('Falha ao enviar imagem para o Cloudinary.', response.status, 'UPLOAD_FAILED');
  }

  const uploaded = (await response.json()) as { secure_url?: string };
  if (!uploaded.secure_url) {
    throw new ApiError('Cloudinary não devolveu o endereço da imagem.', 500, 'UPLOAD_FAILED');
  }

  return uploaded.secure_url;
}

export function fetchPublicMenusDirectory(filters?: {
  search?: string;
  city?: string;
  neighborhood?: string;
  deliveryOnly?: boolean;
  openOnly?: boolean;
  lat?: number;
  lng?: number;
  maxDistanceKm?: number;
  sort?: 'distance' | 'recent' | 'fee';
}): Promise<PublicDirectoryResponse> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.city?.trim()) params.set('city', filters.city.trim());
  if (filters?.neighborhood?.trim()) params.set('neighborhood', filters.neighborhood.trim());
  if (filters?.deliveryOnly) params.set('deliveryOnly', 'true');
  if (filters?.openOnly) params.set('openOnly', 'true');
  if (typeof filters?.lat === 'number' && typeof filters?.lng === 'number') {
    params.set('lat', String(filters.lat));
    params.set('lng', String(filters.lng));
  }
  if (typeof filters?.maxDistanceKm === 'number' && filters.maxDistanceKm > 0) {
    params.set('maxDistanceKm', String(filters.maxDistanceKm));
  }
  if (filters?.sort) {
    params.set('sort', filters.sort);
  }
  const qs = params.toString();
  return requestJson<PublicDirectoryResponse>(qs ? `/api/public/menus?${qs}` : '/api/public/menus');
}

export function fetchPublicMenu(
  slug: string,
  token?: string | null,
): Promise<PublicMenuResponse> {
  return requestJson<PublicMenuResponse>(`/api/public/menus/${encodeURIComponent(slug)}`, {
    token: token ?? undefined,
  });
}

export function postPublicTableCall(
  slug: string,
  payload: {
    tableLabel: string;
    callType: TableCallType;
    notes?: string | null;
  },
  token?: string | null,
): Promise<{ tableCall: TableCallRecord }> {
  return requestJson<{ tableCall: TableCallRecord }>(
    `/api/public/table-calls/${encodeURIComponent(slug)}`,
    {
      method: 'POST',
      token: token ?? undefined,
      body: payload,
    },
  );
}

export function fetchPublicTableCallStatus(
  slug: string,
  callId: string,
): Promise<{ tableCall: TableCallRecord }> {
  return requestJson<{ tableCall: TableCallRecord }>(
    `/api/public/table-calls/${encodeURIComponent(slug)}/${encodeURIComponent(callId)}`,
  );
}

export function subscribePublicTableCallStatus(
  slug: string,
  callId: string,
  onStatus: (tableCall: TableCallRecord) => void,
  onError?: (status?: number) => void,
  onOpen?: () => void,
  onStreamEnd?: (mode: 'serverless' | 'stream') => void,
): () => void {
  const controller = new AbortController();

  async function runStream(): Promise<void> {
    let intentionalEndMode: 'serverless' | 'stream' | null = null;
    try {
      const response = await fetch(
        `/api/public/table-calls/${encodeURIComponent(slug)}/${encodeURIComponent(callId)}/stream`,
        {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        },
      );

      if (!response.ok || !response.body) {
        onError?.(response.status);
        return;
      }

      onOpen?.();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) {
          if (!controller.signal.aborted) {
            if (intentionalEndMode) {
              onStreamEnd?.(intentionalEndMode);
            } else {
              onError?.();
            }
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataParts: string[] = [];

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataParts.push(line.slice(5).trim());
            }
          }

          if (eventName === 'table_call_status' && dataParts.length > 0) {
            try {
              const payload = JSON.parse(dataParts.join('\n')) as TableCallRecord;
              onStatus(payload);
            } catch {
              // Ignore malformed SSE event payload
            }
          } else if (eventName === 'stream_end' && dataParts.length > 0) {
            try {
              const meta = JSON.parse(dataParts.join('\n')) as { mode?: string };
              intentionalEndMode = meta.mode === 'serverless' ? 'serverless' : 'stream';
            } catch {
              intentionalEndMode = 'stream';
            }
          }
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        if (intentionalEndMode) {
          onStreamEnd?.(intentionalEndMode);
        } else {
          onError?.();
        }
      }
    }
  }

  void runStream();

  return () => {
    controller.abort();
  };
}

export function postPublicOrder(
  token: string | null,
  slug: string,
  payload: {
    customerName: string;
    customerPhone?: string | null;
    fulfillmentType?: FulfillmentType;
    tableLabel?: string | null;
    deliveryAddress?: string | null;
    customerLocation?: { latitude: number; longitude: number } | null;
    notes?: string | null;
    redeemLoyaltyReward?: boolean;
    items: Array<{ productId: string; quantity: number; selectedOptionIds?: string[] }>;
  },
  options?: { idempotencyKey?: string },
): Promise<CreatePublicOrderResponse> {
  return requestJson<CreatePublicOrderResponse>(`/api/public/orders/${encodeURIComponent(slug)}`, {
    method: 'POST',
    token: token ?? undefined,
    body: payload,
    extraHeaders: options?.idempotencyKey
      ? { 'X-Idempotency-Key': options.idempotencyKey }
      : undefined,
  });
}

export function postPublicDiagnosticLead(payload: {
  businessType: string;
  orderChannel: string;
  dailyOrdersBucket: string;
  hasDigitalMenu: string;
  painPoints: string[];
  recommendedPlan: PlanTierId;
  contactName?: string | null;
  contactPhone?: string | null;
  restaurantName?: string | null;
  city?: string | null;
  sourcePage?: string | null;
}): Promise<{ leadId: string }> {
  return requestJson<{ leadId: string }>('/api/public/diagnostic-leads', {
    method: 'POST',
    body: payload,
  });
}

export function fetchTheme(token: string, restaurantId: string): Promise<{ theme: ThemeRecord }> {
  return requestJson<{ theme: ThemeRecord }>(
    `/api/themes?restaurantId=${encodeURIComponent(restaurantId)}`,
    { token },
  );
}

export function putUpdateTheme(
  token: string,
  restaurantId: string,
  payload: {
    primaryColor?: string;
    accentColor?: string;
    surfaceColor?: string;
    fontPreset?: FontPreset;
    showCoverImage?: boolean;
  },
): Promise<{ theme: ThemeRecord }> {
  return requestJson<{ theme: ThemeRecord }>(`/api/themes/${encodeURIComponent(restaurantId)}`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function fetchOrders(
  token: string,
  restaurantId: string,
  status?: OrderStatusValue | '',
): Promise<{ orders: OrderRecord[] }> {
  const params = new URLSearchParams({ restaurantId });
  if (status) params.set('status', status);
  return requestJson<{ orders: OrderRecord[] }>(`/api/orders?${params.toString()}`, { token });
}

export function patchOrderStatus(
  token: string,
  orderId: string,
  status: OrderStatusValue,
): Promise<{ order: OrderRecord }> {
  return requestJson<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    token,
    body: { status },
  });
}

export function fetchOrderAnalytics(
  token: string,
  restaurantId: string,
  days = 30,
): Promise<RestaurantAnalyticsResponse> {
  const params = new URLSearchParams({
    restaurantId,
    days: String(days),
  });
  return requestJson<RestaurantAnalyticsResponse>(`/api/orders/analytics?${params.toString()}`, {
    token,
  });
}

export function fetchTableCalls(
  token: string,
  restaurantId: string,
): Promise<{ tableCalls: TableCallRecord[] }> {
  return requestJson<{ tableCalls: TableCallRecord[] }>(
    `/api/orders/table-calls?restaurantId=${encodeURIComponent(restaurantId)}`,
    { token },
  );
}

export function patchResolveTableCall(
  token: string,
  tableCallId: string,
): Promise<{ tableCall: TableCallRecord }> {
  return requestJson<{ tableCall: TableCallRecord }>(
    `/api/orders/table-calls/${encodeURIComponent(tableCallId)}`,
    {
      method: 'PATCH',
      token,
    },
  );
}

export function postRedeemLoyaltyCard(
  token: string,
  cardId: string,
): Promise<{ card: { id: string; stampsCount: number; redeemedCount: number } }> {
  return requestJson<{ card: { id: string; stampsCount: number; redeemedCount: number } }>(
    `/api/orders/loyalty/${encodeURIComponent(cardId)}/redeem`,
    {
      method: 'POST',
      token,
    },
  );
}

export function fetchCustomerOrders(token: string): Promise<{
  orders: CustomerOrderRecord[];
  stats?: {
    activeOrdersCount: number;
    completedOrdersCount: number;
    cancelledOrdersCount: number;
    monthSpentKz: number;
    uniqueRestaurantsCount: number;
  };
}> {
  return requestJson('/api/customer/orders', { token });
}

export function postCancelCustomerOrder(
  token: string,
  orderId: string,
): Promise<{ orderId: string; status: OrderStatusValue }> {
  return requestJson(`/api/customer/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    token,
  });
}

export function fetchCustomerProfile(token: string): Promise<{
  profile: CustomerProfileRecord;
  addresses: CustomerAddressRecord[];
}> {
  return requestJson('/api/customer/profile', { token });
}

export function patchCustomerProfile(
  token: string,
  payload: {
    name: string;
    phone?: string | null;
    pin?: string;
    currentCredential?: string;
    defaultFulfillment: FulfillmentType;
    defaultPaymentMethod?: string | null;
    defaultOrderNotes?: string | null;
  },
): Promise<{ profile: CustomerProfileRecord; token?: string }> {
  return requestJson('/api/customer/profile', {
    method: 'PATCH',
    token,
    withCredentials: true,
    body: payload,
  });
}

export function postCreateCustomerAddress(
  token: string,
  payload: {
    label: string;
    addressLine: string;
    referencePoint?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    isDefault?: boolean;
  },
): Promise<{ address: CustomerAddressRecord }> {
  return requestJson('/api/customer/addresses', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function patchUpdateCustomerAddress(
  token: string,
  addressId: string,
  payload: {
    label: string;
    addressLine: string;
    referencePoint?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    isDefault?: boolean;
  },
): Promise<{ address: CustomerAddressRecord }> {
  return requestJson(`/api/customer/addresses/${encodeURIComponent(addressId)}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export function deleteCustomerAddress(
  token: string,
  addressId: string,
): Promise<{ deleted: boolean; addressId: string }> {
  return requestJson(`/api/customer/addresses/${encodeURIComponent(addressId)}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchCustomerFavoriteProducts(
  token: string,
): Promise<{ favoriteProducts: CustomerFavoriteProductRecord[] }> {
  return requestJson('/api/customer/favorite-products', { token });
}

export function postAddFavoriteProduct(
  token: string,
  productId: string,
): Promise<{ isFavorite: boolean; productId: string }> {
  return requestJson(`/api/customer/favorite-products/${encodeURIComponent(productId)}`, {
    method: 'POST',
    token,
  });
}

export function deleteFavoriteProduct(
  token: string,
  productId: string,
): Promise<{ isFavorite: boolean; productId: string }> {
  return requestJson(`/api/customer/favorite-products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchCustomerLoyaltyCards(
  token: string,
): Promise<{ loyaltyCards: CustomerLoyaltyCardRecord[] }> {
  return requestJson<{ loyaltyCards: CustomerLoyaltyCardRecord[] }>('/api/customer/loyalty', {
    token,
  });
}

export function fetchCustomerFavorites(
  token: string,
): Promise<{ favorites: CustomerFavoriteRecord[] }> {
  return requestJson<{ favorites: CustomerFavoriteRecord[] }>('/api/customer/favorites', {
    token,
  });
}

export function postAddFavoriteRestaurant(
  token: string,
  restaurantId: string,
): Promise<{ isFavorite: boolean; restaurantId: string }> {
  return requestJson<{ isFavorite: boolean; restaurantId: string }>(
    `/api/customer/favorites/${encodeURIComponent(restaurantId)}`,
    {
      method: 'POST',
      token,
    },
  );
}

export function deleteFavoriteRestaurant(
  token: string,
  restaurantId: string,
): Promise<{ isFavorite: boolean; restaurantId: string }> {
  return requestJson<{ isFavorite: boolean; restaurantId: string }>(
    `/api/customer/favorites/${encodeURIComponent(restaurantId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
}

export function postCreateOrderReview(
  token: string,
  payload: {
    orderId: string;
    rating: number;
    tag?: string | null;
    comment?: string | null;
  },
): Promise<{ review: OrderReviewBrief }> {
  return requestJson<{ review: OrderReviewBrief }>('/api/customer/reviews', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function fetchCustomerNotifications(
  token: string,
): Promise<{ notifications: OrderNotificationRecord[]; unreadCount: number }> {
  return requestJson<{ notifications: OrderNotificationRecord[]; unreadCount: number }>(
    '/api/notifications',
    { token },
  );
}

export const fetchUnifiedNotifications = fetchCustomerNotifications;

export function markCustomerNotificationsRead(
  token: string,
  notificationId?: string,
): Promise<{ unreadCount: number }> {
  return requestJson<{ unreadCount: number }>('/api/notifications/read', {
    method: 'PATCH',
    token,
    body: notificationId ? { notificationId } : {},
  });
}

export const markUnifiedNotificationsReadApi = markCustomerNotificationsRead;

export function subscribeCustomerOrderAlerts(
  token: string,
  onAlert: (alert: OrderNotificationRecord) => void,
  onError?: (status?: number) => void,
  onOpen?: () => void,
  onStreamEnd?: (mode: 'serverless' | 'stream') => void,
): () => void {
  const controller = new AbortController();

  async function runStream(): Promise<void> {
    let intentionalEndMode: 'serverless' | 'stream' | null = null;
    try {
      const response = await fetch('/api/notifications/stream', {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        if (response.status === 401) {
          unauthorizedSessionHandler?.();
        }
        onError?.(response.status);
        return;
      }

      onOpen?.();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) {
          if (!controller.signal.aborted) {
            if (intentionalEndMode) {
              onStreamEnd?.(intentionalEndMode);
            } else {
              onError?.();
            }
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataParts: string[] = [];

          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataParts.push(line.slice(5).trim());
            }
          }

          if (eventName === 'notification' && dataParts.length > 0) {
            try {
              const payload = JSON.parse(dataParts.join('\n')) as OrderNotificationRecord;
              onAlert(payload);
            } catch {
              // Ignore malformed SSE event payload
            }
          } else if (eventName === 'stream_end' && dataParts.length > 0) {
            try {
              const meta = JSON.parse(dataParts.join('\n')) as { mode?: string };
              intentionalEndMode = meta.mode === 'serverless' ? 'serverless' : 'stream';
            } catch {
              intentionalEndMode = 'stream';
            }
          }
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        if (intentionalEndMode) {
          onStreamEnd?.(intentionalEndMode);
        } else {
          onError?.();
        }
      }
    }
  }

  void runStream();

  return () => {
    controller.abort();
  };
}

export const subscribeUnifiedNotifications = subscribeCustomerOrderAlerts;

export function fetchRestaurantSubscription(
  token: string,
  restaurantId: string,
): Promise<{
  subscription: RestaurantSubscriptionSummary | null;
  billingStatus?: SubscriptionEvaluationResult;
  effectivePlan?: PlanTierId;
  entitlements?: PlanEntitlements;
  billingInfo?: PilotBillingInfo;
}> {
  return requestJson<{
    subscription: RestaurantSubscriptionSummary | null;
    billingStatus?: SubscriptionEvaluationResult;
    effectivePlan?: PlanTierId;
    entitlements?: PlanEntitlements;
    billingInfo?: PilotBillingInfo;
  }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/subscription`, { token });
}

export function fetchRestaurantRenewalRequests(
  token: string,
  restaurantId: string,
): Promise<{ renewalRequests: RenewalRequestRecord[] }> {
  return requestJson<{ renewalRequests: RenewalRequestRecord[] }>(
    `/api/restaurants/${encodeURIComponent(restaurantId)}/renewal-requests`,
    { token },
  );
}

export function postCreateRenewalRequest(
  token: string,
  restaurantId: string,
  payload: {
    plan: PlanTierId;
    billingCycle: BillingCycleId;
    method: PaymentMethodId;
    reference: string;
    proofUrl?: string | null;
    notes?: string | null;
  },
): Promise<{ renewalRequest: RenewalRequestRecord }> {
  return requestJson<{ renewalRequest: RenewalRequestRecord }>(
    `/api/restaurants/${encodeURIComponent(restaurantId)}/renewal-requests`,
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export function fetchAdminOverview(token: string): Promise<AdminOverviewResponse> {
  return requestJson<AdminOverviewResponse>('/api/admin/overview', { token });
}

export function fetchAdminUsers(
  token: string,
  filters?: { search?: string; role?: GlobalRole | '' },
): Promise<{ users: AdminUserRecord[] }> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.role) params.set('role', filters.role);
  const qs = params.toString();
  return requestJson<{ users: AdminUserRecord[] }>(
    qs ? `/api/admin/users?${qs}` : '/api/admin/users',
    { token },
  );
}

export function patchAdminUserActive(
  token: string,
  userId: string,
  isActive: boolean,
): Promise<{ user: { id: string; name: string; email: string; globalRole: GlobalRole; isActive: boolean } }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    token,
    body: { isActive },
  });
}

export function fetchAdminMenus(token: string): Promise<{ menus: AdminMenuRecord[] }> {
  return requestJson<{ menus: AdminMenuRecord[] }>('/api/admin/menus', { token });
}

export function patchAdminRestaurantSponsor(
  token: string,
  restaurantId: string,
  payload: { isSponsoredFeature: boolean; sponsoredDays?: number },
): Promise<{
  restaurant: {
    id: string;
    name: string;
    slug: string;
    isSponsoredFeature: boolean;
    sponsoredUntil: string | null;
    isSponsorActive: boolean;
  };
}> {
  return requestJson(`/api/admin/restaurants/${encodeURIComponent(restaurantId)}/sponsor`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export function fetchAdminRenewalRequests(
  token: string,
  status?: RenewalRequestStatus | '',
): Promise<{ renewalRequests: RenewalRequestRecord[] }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestJson<{ renewalRequests: RenewalRequestRecord[] }>(
    `/api/admin/renewal-requests${qs}`,
    { token },
  );
}

export function patchAdminRenewalRequest(
  token: string,
  requestId: string,
  payload: { action: 'APPROVE' | 'REJECT'; notes?: string | null },
): Promise<{ approved?: { id: string; status: RenewalRequestStatus }; renewalRequest?: { id: string; status: RenewalRequestStatus } }> {
  return requestJson(`/api/admin/renewal-requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export function fetchAdminSubscriptions(
  token: string,
  filters?: { status?: SubscriptionStatusId | ''; plan?: PlanTierId | '' },
): Promise<{ subscriptions: AdminSubscriptionRecord[] }> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.plan) params.set('plan', filters.plan);
  const qs = params.toString();
  return requestJson<{ subscriptions: AdminSubscriptionRecord[] }>(
    qs ? `/api/admin/subscriptions?${qs}` : '/api/admin/subscriptions',
    { token },
  );
}

export function postAdminCreateSubscription(
  token: string,
  payload: {
    restaurantId: string;
    plan: PlanTierId;
    status: SubscriptionStatusId;
    billingCycle?: BillingCycleId;
    setupFeeKz?: number;
    monthlyFeeKz?: number;
    startsAt?: string | null;
    expiresAt?: string | null;
    notes?: string | null;
  },
): Promise<{ subscription: AdminSubscriptionRecord }> {
  return requestJson<{ subscription: AdminSubscriptionRecord }>('/api/admin/subscriptions', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function patchAdminUpdateSubscription(
  token: string,
  subscriptionId: string,
  payload: {
    plan?: PlanTierId;
    status?: SubscriptionStatusId;
    billingCycle?: BillingCycleId;
    setupFeeKz?: number;
    monthlyFeeKz?: number;
    startsAt?: string | null;
    expiresAt?: string | null;
    renewDays?: number;
    notes?: string | null;
  },
): Promise<{ subscription: AdminSubscriptionRecord }> {
  return requestJson<{ subscription: AdminSubscriptionRecord }>(
    `/api/admin/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      method: 'PATCH',
      token,
      body: payload,
    },
  );
}

export function fetchAdminPayments(token: string): Promise<{ payments: AdminPaymentRecord[] }> {
  return requestJson<{ payments: AdminPaymentRecord[] }>('/api/admin/payments', { token });
}

export function postAdminCreatePayment(
  token: string,
  payload: {
    restaurantId: string;
    subscriptionId: string;
    amountKz: number;
    method: PaymentMethodId;
    reference?: string | null;
    notes?: string | null;
    paidAt?: string | null;
    renewSubscription?: boolean;
    renewDays?: number;
  },
): Promise<{ payment: AdminPaymentRecord; subscriptionRenewed?: boolean }> {
  return requestJson<{ payment: AdminPaymentRecord; subscriptionRenewed?: boolean }>(
    '/api/admin/payments',
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export function fetchAdminOrders(
  token: string,
  status?: OrderStatusValue | '',
): Promise<{ orders: AdminOrderRecord[] }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestJson<{ orders: AdminOrderRecord[] }>(`/api/admin/orders${qs}`, { token });
}

export function fetchAdminAuditLogs(
  token: string,
): Promise<{ auditLogs: AdminAuditLogRecord[] }> {
  return requestJson<{ auditLogs: AdminAuditLogRecord[] }>('/api/admin/audit-logs', { token });
}

export function fetchAdminDiagnosticLeads(
  token: string,
): Promise<{ leads: CommercialDiagnosticLeadRecord[] }> {
  return requestJson<{ leads: CommercialDiagnosticLeadRecord[] }>('/api/admin/diagnostic-leads', {
    token,
  });
}

export function fetchAdminPasswordRecoveries(
  token: string,
  status?: AdminPasswordRecoveryStatus | '',
): Promise<{
  requests: AdminPasswordRecoveryRecord[];
  pagination: { total: number; limit: number; offset: number; hasMore: boolean };
}> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestJson<{
    requests: AdminPasswordRecoveryRecord[];
    pagination: { total: number; limit: number; offset: number; hasMore: boolean };
  }>(`/api/admin/password-recovery${qs}`, { token });
}

export function postAdminApprovePasswordRecovery(
  token: string,
  requestId: string,
  identityConfirmed: true,
): Promise<ApprovePasswordRecoveryResponse> {
  return requestJson<ApprovePasswordRecoveryResponse>(
    `/api/admin/password-recovery/${encodeURIComponent(requestId)}/approve`,
    {
      method: 'POST',
      token,
      body: { identityConfirmed },
    },
  );
}

export function postAdminRejectPasswordRecovery(
  token: string,
  requestId: string,
  reason?: string,
): Promise<{ requestId: string; status: 'REJECTED'; message: string }> {
  return requestJson<{ requestId: string; status: 'REJECTED'; message: string }>(
    `/api/admin/password-recovery/${encodeURIComponent(requestId)}/reject`,
    {
      method: 'POST',
      token,
      body: reason?.trim() ? { reason: reason.trim() } : {},
    },
  );
}
