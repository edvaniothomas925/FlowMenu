import type {
  LoyaltyProgressEvaluation,
  RestaurantAnalyticsSummary,
} from '../shared/growth.ts';
import type { PlanTierId } from '../shared/health.ts';
import type { FulfillmentType, OrderStatusValue } from '../shared/order.ts';
import type { ProductOptionGroup } from '../shared/productOptions.ts';

export interface MenuRecord {
  id: string;
  restaurantId: string;
  title: string;
  isPublished: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  restaurantId: string;
  menuId: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    products: number;
  };
}

export interface ProductRecord {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceKz: number;
  promoPriceKz: number | null;
  promoLabel: string | null;
  optionsJson: ProductOptionGroup[];
  imageUrl: string | null;
  isAvailable: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  category?: {
    id: string;
    name: string;
  };
}

export type FontPreset = 'jakarta' | 'dm-sans' | 'serif-editorial';

export interface ThemeRecord {
  id?: string;
  restaurantId?: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  fontPreset: FontPreset;
  showCoverImage: boolean;
  updatedAt?: string;
}

export interface PublicMenuProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceKz: number;
  promoPriceKz: number | null;
  promoLabel: string | null;
  optionsJson: ProductOptionGroup[];
  imageUrl: string | null;
  isAvailable: boolean;
  isFeatured: boolean;
  sortOrder: number;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  products: PublicMenuProduct[];
}

export interface PublicMenuReviewRecord {
  id: string;
  rating: number;
  tag: string | null;
  comment: string | null;
  authorName: string;
  createdAt: string;
}

export interface PublicMenuPlanCapabilities {
  plan: PlanTierId;
  canOrderOnline: boolean;
  canUseTableCalls: boolean;
  canUseLoyalty: boolean;
  canShowPaymentCoordinates?: boolean;
}

export interface PublicMenuResponse {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    logoUrl: string | null;
    coverUrl: string | null;
  };
  menu: {
    id: string;
    title: string;
    isPublished: boolean;
    publishedAt: string | null;
  };
  planCapabilities?: PublicMenuPlanCapabilities;
  theme: ThemeRecord;
  settings: {
    whatsappNumber: string | null;
    phone: string | null;
    address: string | null;
    neighborhood: string | null;
    city: string;
    latitude: number | null;
    longitude: number | null;
    googleMapsUrl: string | null;
    openingHours: string | null;
    estimatedPrepMinutes: number | null;
    deliveryFeeKz: number | null;
    isOpenNow: boolean;
    instagramUrl: string | null;
    facebookUrl: string | null;
    acceptsDelivery: boolean;
    currencyCode: string;
    loyaltyEnabled: boolean;
    loyaltyTargetOrders: number;
    loyaltyRewardText: string | null;
    paymentBankName?: string | null;
    paymentIban?: string | null;
    paymentAccountHolder?: string | null;
    paymentExpressPhone?: string | null;
  };
  loyalty: (LoyaltyProgressEvaluation & { redeemedCount: number }) | null;
  isFavorite: boolean;
  favoriteProductIds?: string[];
  customerProfile?: {
    defaultFulfillment: FulfillmentType;
    defaultPaymentMethod: string | null;
    defaultOrderNotes: string | null;
    savedAddresses: CustomerAddressRecord[];
  } | null;
  customerHistory?: PublicMenuCustomerHistory | null;
  reviewsSummary: {
    average: number | null;
    count: number;
    recent: PublicMenuReviewRecord[];
  };
  categories: PublicMenuCategory[];
}

export interface OrderItemRecord {
  id: string;
  productId: string | null;
  productName: string;
  selectedOptionsSummary?: string | null;
  selectedOptionIds?: string[];
  unitPriceKz: number;
  quantity: number;
  subtotalKz: number;
}

export interface OrderRecord {
  id: string;
  restaurantId?: string;
  hasCustomerAccount?: boolean;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  fulfillmentType?: FulfillmentType;
  tableLabel?: string | null;
  deliveryFeeKz?: number;
  deliveryAddress: string | null;
  notes: string | null;
  totalKz: number;
  status: OrderStatusValue;
  sentViaWhatsapp: boolean;
  loyaltyAwarded?: boolean;
  loyaltyRewardRedeemed?: boolean;
  createdAt: string;
  updatedAt?: string;
  items: OrderItemRecord[];
}

export interface OrderReviewBrief {
  id: string;
  rating: number;
  tag: string | null;
  comment: string | null;
  createdAt: string;
}

export interface CustomerOrderRecord extends OrderRecord {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    settings: {
      whatsappNumber: string | null;
      phone: string | null;
    } | null;
  };
  review?: OrderReviewBrief | null;
}

export interface CustomerLoyaltyCardRecord {
  id: string;
  restaurantId: string;
  stampsCount: number;
  redeemedCount: number;
  lastStampAt: string | null;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  };
  progress: LoyaltyProgressEvaluation;
}

export interface CustomerFavoriteRecord {
  id: string;
  restaurantId: string;
  createdAt: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    coverUrl: string | null;
    status: string;
    settings: {
      city: string;
      neighborhood: string | null;
      isOpenNow: boolean;
      acceptsDelivery: boolean;
      deliveryFeeKz: number | null;
    } | null;
  };
}

export interface CustomerAddressRecord {
  id: string;
  label: string;
  addressLine: string;
  referencePoint: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerProfileRecord {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  authProvider: string;
  hasPin: boolean;
  defaultFulfillment: FulfillmentType;
  defaultPaymentMethod: string | null;
  defaultOrderNotes: string | null;
}

export interface CustomerFavoriteProductRecord {
  id: string;
  productId: string;
  restaurantId: string;
  createdAt: string;
  product: {
    id: string;
    name: string;
    description: string | null;
    priceKz: number;
    promoPriceKz: number | null;
    imageUrl: string | null;
    isAvailable: boolean;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface PublicMenuCustomerHistory {
  lastOrder: {
    id: string;
    orderNumber: string;
    totalKz: number;
    status: OrderStatusValue;
    createdAt: string;
    items: Array<{
      productId: string | null;
      productName: string;
      quantity: number;
      selectedOptionsSummary: string | null;
      selectedOptionIds: string[];
    }>;
  } | null;
  habitualProductIds: string[];
  openTableTab: {
    tableLabel: string | null;
    ordersCount: number;
    itemsCount: number;
    totalKz: number;
    orders: Array<{
      id: string;
      orderNumber: string;
      totalKz: number;
      status: OrderStatusValue;
      createdAt: string;
      items: Array<{
        productName: string;
        quantity: number;
        subtotalKz: number;
      }>;
    }>;
  } | null;
}

export type TableCallType = 'CHAMAR_EMPREGADO' | 'PEDIR_CONTA';
export type TableCallStatus = 'OPEN' | 'RESOLVED';

export interface TableCallRecord {
  id: string;
  restaurantId?: string;
  tableLabel: string;
  callType: TableCallType;
  status: TableCallStatus;
  notes: string | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface RestaurantLoyaltyCardRow {
  id: string;
  stampsCount: number;
  redeemedCount: number;
  lastStampAt: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
  };
  progress: LoyaltyProgressEvaluation;
}

export interface RestaurantAnalyticsResponse {
  analytics: RestaurantAnalyticsSummary;
  loyaltyConfig: {
    enabled: boolean;
    targetOrders: number;
    rewardText: string | null;
  };
  loyaltyCards: RestaurantLoyaltyCardRow[];
}

export type {
  NotificationAudience,
  NotificationCategory,
  NotificationTone,
  UnifiedNotificationRecord,
} from '../shared/notifications.ts';

import type { UnifiedNotificationRecord } from '../shared/notifications.ts';

export type OrderNotificationRecord = UnifiedNotificationRecord;

export interface CreatePublicOrderResponse {
  order: OrderRecord;
  whatsappMessage: string;
  whatsappUrl: string | null;
}

export interface PublicDirectoryRestaurant {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  distanceKm: number | null;
  isSponsored: boolean;
  ratingAvg: number | null;
  reviewCount: number;
  theme: {
    primaryColor: string;
    accentColor: string;
  };
  settings: {
    city: string;
    neighborhood: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    googleMapsUrl: string | null;
    openingHours: string | null;
    estimatedPrepMinutes: number | null;
    deliveryFeeKz: number | null;
    isOpenNow: boolean;
    acceptsDelivery: boolean;
    loyaltyEnabled: boolean;
  };
  publishedProductCount: number;
  featuredProducts: Array<{
    id: string;
    name: string;
    priceKz: number;
    promoPriceKz: number | null;
    promoLabel: string | null;
    imageUrl: string | null;
  }>;
}

export interface PublicDirectoryResponse {
  databaseConfigured: boolean;
  facets: {
    cities: string[];
    neighborhoods: string[];
  };
  restaurants: PublicDirectoryRestaurant[];
}

export interface UploadStatusResponse {
  provider: 'cloudinary';
  configured: boolean;
}

export interface CloudinarySignatureResponse {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  signature: string;
  allowedFormats?: string;
  maxFileSizeBytes?: number;
  uploadUrl: string;
}
