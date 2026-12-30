import { z } from 'zod';

export function slugifyRestaurantName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const SAFE_IMAGE_DATA_URL_REGEX = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_PROOF_DATA_URL_LENGTH = 450_000;

export function isSafeProofImageOrUrl(value: string): boolean {
  if (value.startsWith('data:')) {
    return value.length <= MAX_PROOF_DATA_URL_LENGTH && SAFE_IMAGE_DATA_URL_REGEX.test(value);
  }
  return value.length <= 500 && isSafeHttpUrl(value);
}

export const safeOptionalUrlSchema = z
  .string()
  .trim()
  .max(500, 'O endereço URL é demasiado longo.')
  .refine((val) => val === '' || isSafeHttpUrl(val), 'URL inválido. Utilize https:// ou http://.')
  .nullable()
  .optional();

const SAFE_LOCAL_DEMO_MEDIA_REGEX = /^\/demo\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)$/i;

export function isSafeMediaUrl(value: string): boolean {
  return SAFE_LOCAL_DEMO_MEDIA_REGEX.test(value) || isSafeHttpUrl(value);
}

export const safeOptionalMediaUrlSchema = z
  .string()
  .trim()
  .max(500, 'O endereço da imagem é demasiado longo.')
  .refine(
    (val) => val === '' || isSafeMediaUrl(val),
    'URL de imagem inválido. Utilize https://, http:// ou caminho /demo/.',
  )
  .nullable()
  .optional();

export const safeProofOrUrlSchema = z
  .string()
  .trim()
  .max(MAX_PROOF_DATA_URL_LENGTH, 'A imagem do comprovativo é demasiado grande. Reduza ou envie URL.')
  .refine(
    (val) => val === '' || isSafeProofImageOrUrl(val),
    'Comprovativo inválido. Utilize uma imagem JPG/PNG/WebP ou um link https://.',
  )
  .nullable()
  .optional();

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Introduza um endereço de email válido.')
  .max(160, 'O email é demasiado longo.');

const passwordSchema = z
  .string()
  .min(8, 'A palavra-passe deve ter pelo menos 8 caracteres.')
  .max(128, 'A palavra-passe não pode exceder 128 caracteres.');

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'O identificador público (slug) deve ter pelo menos 3 caracteres.')
  .max(60, 'O slug não pode exceder 60 caracteres.')
  .regex(SLUG_REGEX, 'O slug deve conter apenas letras minúsculas, números e hífenes.');

export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'O PIN de segurança deve conter entre 4 e 6 dígitos numéricos.');

export const verifyPinSchema = z.object({
  pin: pinSchema,
});

export const phoneRequiredSchema = z
  .string()
  .trim()
  .min(9, 'Introduza um número de telefone/WhatsApp válido (mín. 9 dígitos).')
  .max(30, 'O telefone é demasiado longo.')
  .regex(/^[+\d\s()-]{9,30}$/, 'Número de telefone inválido.');

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(120),
  email: emailSchema,
  phone: z.string().trim().max(30, 'O telefone é demasiado longo.').optional().or(z.literal('')),
  password: passwordSchema,
  restaurantName: z
    .string()
    .trim()
    .min(2, 'O nome do restaurante deve ter pelo menos 2 caracteres.')
    .max(120)
    .optional()
    .or(z.literal('')),
  rememberMe: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Introduza a palavra-passe.').max(128),
  rememberMe: z.boolean().optional(),
});

export const demoAccountKeySchema = z.enum(['START', 'PRO', 'PREMIUM', 'CUSTOMER']);

export const demoLoginSchema = z.object({
  accountKey: demoAccountKeySchema,
  rememberMe: z.boolean().optional(),
});

export const googleIdTokenVerifySchema = z.object({
  idToken: z.string().trim().min(20, 'Token Google inválido.').max(8192),
  state: z.string().trim().min(10, 'Estado de autenticação inválido.').max(2048),
  rememberMe: z.boolean().optional(),
});

export const completeGoogleOnboardingSchema = z
  .object({
    accountType: z.enum(['customer', 'restaurant']),
    name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(120),
    phone: phoneRequiredSchema,
    pin: pinSchema,
    restaurantName: z
      .string()
      .trim()
      .max(120, 'O nome do restaurante é demasiado longo.')
      .optional()
      .or(z.literal('')),
    city: z.string().trim().max(80).optional().or(z.literal('')),
    neighborhood: z.string().trim().max(80).optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.accountType === 'restaurant') {
      const restName = (data.restaurantName ?? '').trim();
      if (restName.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['restaurantName'],
          message: 'Indique o nome do restaurante (mínimo 2 caracteres).',
        });
      }
    }
  });

export const customerProfileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(120),
  phone: z.string().trim().max(30, 'O telefone é demasiado longo.').nullable().optional(),
  pin: pinSchema.optional().or(z.literal('')),
  currentCredential: z.string().trim().min(1).max(128).optional().or(z.literal('')),
  defaultFulfillment: z.enum(['MESA', 'RETIRADA', 'ENTREGA']).default('ENTREGA'),
  defaultPaymentMethod: z
    .enum(['MULTICAIXA_EXPRESS', 'TPA', 'TRANSFERENCIA', 'NUMERARIO'])
    .nullable()
    .optional(),
  defaultOrderNotes: z
    .string()
    .trim()
    .max(240, 'A nota padrão não pode exceder 240 caracteres.')
    .nullable()
    .optional(),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .transform((value) => value.replace(/\s+/g, ''))
    .refine((value) => /^\d{8}$/.test(value), 'Introduza o código numérico de 8 dígitos.'),
  password: passwordSchema,
});

export const approvePasswordRecoverySchema = z.object({
  identityConfirmed: z.literal(true, {
    message: 'Confirme primeiro a validação da identidade do titular da conta.',
  }),
});

export const rejectPasswordRecoverySchema = z.object({
  reason: z
    .string()
    .trim()
    .max(240, 'O motivo da rejeição não pode exceder 240 caracteres.')
    .optional(),
});

export const diagnosticLeadSchema = z.object({
  businessType: z.string().trim().min(1, 'Seleccione o tipo de estabelecimento.').max(80),
  orderChannel: z.string().trim().min(1, 'Seleccione o canal principal de pedidos.').max(80),
  dailyOrdersBucket: z.string().trim().min(1, 'Seleccione o volume diário de pedidos.').max(60),
  hasDigitalMenu: z.string().trim().min(1, 'Indique se já possui menu digital.').max(60),
  painPoints: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  recommendedPlan: z.enum(['START', 'PRO', 'PREMIUM']),
  contactName: z.string().trim().max(120).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  restaurantName: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  sourcePage: z.string().trim().max(120).nullable().optional(),
});

export const customerAddressSchema = z.object({
  label: z
    .string()
    .trim()
    .min(2, 'Dê um nome curto à morada (ex.: Casa, Trabalho).')
    .max(40, 'O nome da morada é demasiado longo.'),
  addressLine: z
    .string()
    .trim()
    .min(4, 'Introduza a morada ou bairro (mínimo 4 caracteres).')
    .max(200, 'A morada é demasiado longa.'),
  referencePoint: z
    .string()
    .trim()
    .max(160, 'O ponto de referência é demasiado longo.')
    .nullable()
    .optional(),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const bootstrapSuperAdminSchema = z.object({
  name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const createRestaurantSchema = z.object({
  name: z.string().trim().min(2, 'O nome do restaurante deve ter pelo menos 2 caracteres.').max(120),
  slug: slugSchema.optional(),
  description: z.string().trim().max(500).optional(),
  whatsappNumber: z.string().trim().max(30).optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(240).optional(),
  neighborhood: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  openingHours: z.string().trim().max(160).optional(),
  ownerEmail: emailSchema.optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
});

export const updateRestaurantSchema = z.object({
  name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(120).optional(),
  slug: slugSchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: safeOptionalMediaUrlSchema,
  coverUrl: safeOptionalMediaUrlSchema,
  whatsappNumber: z.string().trim().max(30).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  neighborhood: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(80).optional(),
  latitude: z.number().finite().min(-90, 'Latitude inválida.').max(90, 'Latitude inválida.').nullable().optional(),
  longitude: z.number().finite().min(-180, 'Longitude inválida.').max(180, 'Longitude inválida.').nullable().optional(),
  googleMapsUrl: safeOptionalUrlSchema,
  openingHours: z.string().trim().max(160).nullable().optional(),
  estimatedPrepMinutes: z
    .number()
    .int('O tempo de preparação deve ser um número inteiro.')
    .min(1, 'Tempo mínimo é 1 minuto.')
    .max(300, 'Tempo máximo é 300 minutos.')
    .nullable()
    .optional(),
  deliveryFeeKz: z
    .number()
    .finite('Taxa de entrega inválida.')
    .min(0, 'A taxa de entrega não pode ser negativa.')
    .max(100000, 'Taxa de entrega excede o limite permitido.')
    .nullable()
    .optional(),
  isOpenNow: z.boolean().optional(),
  instagramUrl: safeOptionalUrlSchema,
  facebookUrl: safeOptionalUrlSchema,
  acceptsDelivery: z.boolean().optional(),
  loyaltyEnabled: z.boolean().optional(),
  loyaltyTargetOrders: z
    .number()
    .int('O número de pedidos para recompensa deve ser inteiro.')
    .min(2, 'Mínimo 2 pedidos para fidelidade.')
    .max(30, 'Máximo 30 pedidos para fidelidade.')
    .optional(),
  loyaltyRewardText: z.string().trim().max(160, 'Texto da recompensa demasiado longo.').nullable().optional(),
  paymentBankName: z.string().trim().max(80, 'Nome do banco demasiado longo.').nullable().optional(),
  paymentIban: z.string().trim().max(50, 'IBAN demasiado longo.').nullable().optional(),
  paymentAccountHolder: z.string().trim().max(120, 'Nome do titular demasiado longo.').nullable().optional(),
  paymentExpressPhone: z.string().trim().max(30, 'Número Multicaixa Express demasiado longo.').nullable().optional(),
});

export const applyMenuTemplateSchema = z.object({
  templateId: z.enum(['CHURRASQUEIRA', 'HAMBURGUERIA', 'PASTELARIA', 'BAR_LOUNGE']),
  publishMenu: z.boolean().optional(),
});

export const updateRestaurantStatusSchema = z.object({
  status: z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED']),
});

export const addMembershipSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['RESTAURANT_ADMIN', 'STAFF']),
  canManageOrders: z.boolean().default(true),
  canManageAvailability: z.boolean().default(true),
});

export const updateMembershipSchema = z.object({
  role: z.enum(['RESTAURANT_ADMIN', 'STAFF']).optional(),
  canManageOrders: z.boolean().optional(),
  canManageAvailability: z.boolean().optional(),
});

export const createCategorySchema = z.object({
  restaurantId: z.string().uuid('Restaurante inválido.'),
  menuId: z.string().uuid('Menu inválido.').optional(),
  name: z.string().trim().min(2, 'O nome da categoria deve ter pelo menos 2 caracteres.').max(80),
  description: z.string().trim().max(250).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(2, 'O nome da categoria deve ter pelo menos 2 caracteres.').max(80).optional(),
  description: z.string().trim().max(250).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional(),
});

export const productOptionChoiceSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1, 'Introduza o nome da opção.').max(80),
  priceDeltaKz: z.number().finite('Valor extra inválido.').min(0).max(999999).default(0),
});

export const productOptionGroupSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1, 'Introduza o nome do grupo de opções.').max(80),
  required: z.boolean().default(false),
  maxSelect: z.number().int().min(1).max(20).default(1),
  choices: z.array(productOptionChoiceSchema).min(1, 'Adicione pelo menos 1 escolha ao grupo.').max(25),
});

export const createProductSchema = z.object({
  restaurantId: z.string().uuid('Restaurante inválido.'),
  categoryId: z.string().uuid('Seleccione uma categoria válida.'),
  name: z.string().trim().min(2, 'O nome do produto deve ter pelo menos 2 caracteres.').max(120),
  description: z.string().trim().max(500).nullable().optional(),
  priceKz: z
    .number()
    .finite('Preço inválido.')
    .min(0, 'O preço não pode ser negativo.')
    .max(999999999, 'Preço excede o limite permitido.'),
  promoPriceKz: z
    .number()
    .finite('Preço promocional inválido.')
    .min(0, 'O preço promocional não pode ser negativo.')
    .max(999999999)
    .nullable()
    .optional(),
  promoLabel: z.string().trim().max(40, 'Etiqueta promocional demasiado longa.').nullable().optional(),
  optionsJson: z.array(productOptionGroupSchema).max(12).nullable().optional(),
  imageUrl: safeOptionalMediaUrlSchema,
  isAvailable: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});

export const updateProductSchema = z.object({
  categoryId: z.string().uuid('Categoria inválida.').optional(),
  name: z.string().trim().min(2, 'O nome do produto deve ter pelo menos 2 caracteres.').max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  priceKz: z
    .number()
    .finite('Preço inválido.')
    .min(0, 'O preço não pode ser negativo.')
    .max(999999999, 'Preço excede o limite permitido.')
    .optional(),
  promoPriceKz: z
    .number()
    .finite('Preço promocional inválido.')
    .min(0, 'O preço promocional não pode ser negativo.')
    .max(999999999)
    .nullable()
    .optional(),
  promoLabel: z.string().trim().max(40, 'Etiqueta promocional demasiado longa.').nullable().optional(),
  optionsJson: z.array(productOptionGroupSchema).max(12).nullable().optional(),
  imageUrl: safeOptionalMediaUrlSchema,
  isAvailable: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export const updateMenuSchema = z.object({
  title: z.string().trim().min(2, 'O título do cardápio deve ter pelo menos 2 caracteres.').max(100).optional(),
  isPublished: z.boolean().optional(),
});

export const cloudinarySignatureRequestSchema = z.object({
  restaurantId: z.string().uuid('Restaurante inválido.'),
  assetType: z.enum(['product', 'logo', 'cover', 'proof']),
});

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida. Utilize formato hexadecimal #RRGGBB.');

export const updateThemeSchema = z.object({
  primaryColor: hexColorSchema.optional(),
  accentColor: hexColorSchema.optional(),
  surfaceColor: hexColorSchema.optional(),
  fontPreset: z.enum(['jakarta', 'dm-sans', 'serif-editorial']).optional(),
  showCoverImage: z.boolean().optional(),
});

export const createPublicOrderSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, 'Introduza o seu nome (mínimo 2 caracteres).')
    .max(120, 'O nome é demasiado longo.'),
  customerPhone: z.string().trim().max(30).nullable().optional(),
  fulfillmentType: z.enum(['MESA', 'RETIRADA', 'ENTREGA']).default('ENTREGA'),
  tableLabel: z.string().trim().max(40).nullable().optional(),
  deliveryAddress: z.string().trim().max(240).nullable().optional(),
  customerLocation: z
    .object({
      latitude: z.number().finite().min(-90).max(90),
      longitude: z.number().finite().min(-180).max(180),
    })
    .nullable()
    .optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  redeemLoyaltyReward: z.boolean().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid('Produto inválido.'),
        quantity: z.number().int().min(1, 'Quantidade mínima é 1.').max(99, 'Máximo 99 por item.'),
        selectedOptionIds: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
      }),
    )
    .min(1, 'Adicione pelo menos um item ao pedido.')
    .max(50, 'O pedido excede o máximo de 50 linhas.'),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
});

export const createTableCallSchema = z.object({
  tableLabel: z.string().trim().min(1, 'Indique o número da mesa.').max(40),
  callType: z.enum(['CHAMAR_EMPREGADO', 'PEDIR_CONTA']),
  notes: z.string().trim().max(200).nullable().optional(),
});

export const createReviewSchema = z.object({
  orderId: z.string().uuid('Pedido inválido.'),
  rating: z.number().int().min(1, 'Classificação mínima é 1 estrela.').max(5, 'Classificação máxima é 5 estrelas.'),
  tag: z.string().trim().max(60).nullable().optional(),
  comment: z.string().trim().max(300).nullable().optional(),
});

export const markNotificationsReadSchema = z.object({
  notificationId: z.string().uuid('Notificação inválida.').optional(),
});

const optionalDateStringSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || !Number.isNaN(Date.parse(val)), 'Data inválida.')
  .nullable()
  .optional();

export const createSubscriptionSchema = z.object({
  restaurantId: z.string().uuid('Restaurante inválido.'),
  plan: z.enum(['START', 'PRO', 'PREMIUM']),
  status: z.enum(['ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED']).default('ACTIVE'),
  billingCycle: z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUAL']).default('MONTHLY').optional(),
  setupFeeKz: z
    .number()
    .finite('Valor de instalação inválido.')
    .min(0, 'O valor de instalação não pode ser negativo.')
    .max(50000000)
    .optional(),
  monthlyFeeKz: z
    .number()
    .finite('Mensalidade inválida.')
    .min(0, 'A mensalidade não pode ser negativa.')
    .max(50000000)
    .optional(),
  startsAt: optionalDateStringSchema,
  expiresAt: optionalDateStringSchema,
  notes: z.string().trim().max(400).nullable().optional(),
});

export const updateSubscriptionSchema = z.object({
  plan: z.enum(['START', 'PRO', 'PREMIUM']).optional(),
  status: z.enum(['ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED']).optional(),
  billingCycle: z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUAL']).optional(),
  setupFeeKz: z.number().finite().min(0).max(50000000).optional(),
  monthlyFeeKz: z.number().finite().min(0).max(50000000).optional(),
  startsAt: optionalDateStringSchema,
  expiresAt: optionalDateStringSchema,
  renewDays: z.number().int().min(1).max(365).optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

export const createPaymentSchema = z.object({
  restaurantId: z.string().uuid('Restaurante inválido.'),
  subscriptionId: z.string().uuid('Assinatura inválida.'),
  amountKz: z
    .number()
    .finite('Valor do pagamento inválido.')
    .positive('O valor do pagamento deve ser superior a zero.')
    .max(50000000, 'Valor excede o limite permitido.'),
  method: z
    .enum(['TRANSFERENCIA', 'MULTICAIXA_EXPRESS', 'TPA', 'NUMERARIO', 'OUTRO'])
    .default('TRANSFERENCIA'),
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  paidAt: optionalDateStringSchema,
  renewSubscription: z.boolean().optional(),
  renewDays: z.number().int().min(1).max(365).optional(),
});

export const createRenewalRequestSchema = z.object({
  plan: z.enum(['START', 'PRO', 'PREMIUM']),
  billingCycle: z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUAL']).default('MONTHLY'),
  method: z
    .enum(['TRANSFERENCIA', 'MULTICAIXA_EXPRESS', 'TPA', 'NUMERARIO', 'OUTRO'])
    .default('MULTICAIXA_EXPRESS'),
  reference: z
    .string()
    .trim()
    .min(3, 'Introduza a referência ou número do comprovativo (mín. 3 caracteres).')
    .max(120),
  proofUrl: safeProofOrUrlSchema,
  notes: z.string().trim().max(300).nullable().optional(),
});

export const reviewRenewalRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const toggleSponsorSchema = z.object({
  isSponsoredFeature: z.boolean(),
  sponsoredDays: z.number().int().min(1).max(365).optional(),
});

export const updateUserActiveSchema = z.object({
  isActive: z.boolean(),
});

export const uuidParamSchema = z.string().uuid('Identificador inválido.');
