import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMembershipSchema,
  createCategorySchema,
  createPaymentSchema,
  createProductSchema,
  createPublicOrderSchema,
  createRestaurantSchema,
  createSubscriptionSchema,
  isSafeHttpUrl,
  isSafeMediaUrl,
  markNotificationsReadSchema,
  registerSchema,
  slugifyRestaurantName,
  updateSubscriptionSchema,
  updateThemeSchema,
  updateUserActiveSchema,
} from './validation.ts';

test('slugifyRestaurantName normalizes Portuguese accents and spaces', () => {
  assert.equal(slugifyRestaurantName('Cantina Sabor de Luanda!'), 'cantina-sabor-de-luanda');
  assert.equal(slugifyRestaurantName('  Café Pão & Açúcar  '), 'cafe-pao-acucar');
});

test('isSafeHttpUrl and isSafeMediaUrl block unsafe URIs and path traversal', () => {
  assert.equal(isSafeHttpUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeMediaUrl('/demo/mufete-cacusso.jpg'), true);
  assert.equal(isSafeMediaUrl('/demo/../etc/passwd.jpg'), false);
  assert.equal(isSafeMediaUrl('//evil.example.com/x.jpg'), false);
});

test('registerSchema enforces password length and valid email', () => {
  const valid = registerSchema.safeParse({
    name: 'Edvânio Tomás',
    email: 'EDVANIO@FLOWMENU.AO',
    password: 'Password123',
    restaurantName: 'Restaurante Baía',
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.email, 'edvanio@flowmenu.ao');
  }

  const shortPass = registerSchema.safeParse({
    name: 'Edvânio',
    email: 'edvanio@flowmenu.ao',
    password: '123',
  });
  assert.equal(shortPass.success, false);
});

test('createRestaurantSchema validates optional slug format', () => {
  const badSlug = createRestaurantSchema.safeParse({
    name: 'Casa Grill',
    slug: 'Casa Grill!',
  });
  assert.equal(badSlug.success, false);

  const ok = createRestaurantSchema.safeParse({
    name: 'Casa Grill',
    slug: 'casa-grill-talatona',
    whatsappNumber: '+244923000000',
  });
  assert.equal(ok.success, true);
});

test('addMembershipSchema validates restaurant roles only', () => {
  const invalidRole = addMembershipSchema.safeParse({
    email: 'staff@restaurante.ao',
    role: 'SUPER_ADMIN',
  });
  assert.equal(invalidRole.success, false);

  const valid = addMembershipSchema.safeParse({
    email: 'staff@restaurante.ao',
    role: 'STAFF',
  });
  assert.equal(valid.success, true);
});

test('createCategorySchema and createProductSchema enforce multi-tenant UUIDs and valid Kz prices', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';
  const cat = createCategorySchema.safeParse({
    restaurantId: validUuid,
    name: 'Hambúrgueres',
    sortOrder: 1,
  });
  assert.equal(cat.success, true);

  const negativePrice = createProductSchema.safeParse({
    restaurantId: validUuid,
    categoryId: validUuid,
    name: 'Hambúrguer Clássico',
    priceKz: -100,
  });
  assert.equal(negativePrice.success, false);

  const badImage = createProductSchema.safeParse({
    restaurantId: validUuid,
    categoryId: validUuid,
    name: 'Hambúrguer Clássico',
    priceKz: 5000,
    imageUrl: 'javascript:alert(1)',
  });
  assert.equal(badImage.success, false);

  const validProd = createProductSchema.safeParse({
    restaurantId: validUuid,
    categoryId: validUuid,
    name: 'Hambúrguer Clássico',
    priceKz: 5000,
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/burger.webp',
  });
  assert.equal(validProd.success, true);
});

test('updateThemeSchema and createPublicOrderSchema validate hex colors and order items', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';

  const badColor = updateThemeSchema.safeParse({ primaryColor: 'red' });
  assert.equal(badColor.success, false);

  const okTheme = updateThemeSchema.safeParse({
    primaryColor: '#0B3B2B',
    accentColor: '#16A34A',
    surfaceColor: '#FFFFFF',
    fontPreset: 'jakarta',
    showCoverImage: true,
  });
  assert.equal(okTheme.success, true);

  const emptyOrder = createPublicOrderSchema.safeParse({
    customerName: 'João',
    items: [],
  });
  assert.equal(emptyOrder.success, false);

  const validOrder = createPublicOrderSchema.safeParse({
    customerName: 'João Silva',
    customerPhone: '+244 923 000 000',
    items: [{ productId: validUuid, quantity: 2 }],
  });
  assert.equal(validOrder.success, true);

  const customerAccount = registerSchema.safeParse({
    name: 'Carlos Cliente',
    email: 'carlos@cliente.ao',
    phone: '+244 923 123 456',
    password: 'Password123',
  });
  assert.equal(customerAccount.success, true);

  assert.equal(markNotificationsReadSchema.safeParse({}).success, true);
  assert.equal(markNotificationsReadSchema.safeParse({ notificationId: validUuid }).success, true);
  assert.equal(markNotificationsReadSchema.safeParse({ notificationId: 'invalido' }).success, false);
});

test('Phase 5 subscription, payment, and user activation schemas validate correctly', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';

  assert.equal(
    createSubscriptionSchema.safeParse({
      restaurantId: validUuid,
      plan: 'PRO',
      status: 'ACTIVE',
      setupFeeKz: 30000,
      monthlyFeeKz: 5000,
      startsAt: '2026-11-22',
      expiresAt: '2026-12-22',
    }).success,
    true,
  );

  assert.equal(
    createSubscriptionSchema.safeParse({
      restaurantId: validUuid,
      plan: 'ENTERPRISE',
    }).success,
    false,
  );

  assert.equal(
    updateSubscriptionSchema.safeParse({
      status: 'PAST_DUE',
      notes: 'Aguardando comprovativo IBAN',
    }).success,
    true,
  );

  assert.equal(
    createPaymentSchema.safeParse({
      restaurantId: validUuid,
      subscriptionId: validUuid,
      amountKz: 5000,
      method: 'MULTICAIXA_EXPRESS',
      reference: 'MCX-2026-001',
    }).success,
    true,
  );

  assert.equal(
    createPaymentSchema.safeParse({
      restaurantId: validUuid,
      subscriptionId: validUuid,
      amountKz: 0,
      method: 'TRANSFERENCIA',
    }).success,
    false,
  );

  assert.equal(updateUserActiveSchema.safeParse({ isActive: false }).success, true);
});

test('isSafeProofImageOrUrl and renewal/template schemas validate safely', async () => {
  const {
    applyMenuTemplateSchema,
    createRenewalRequestSchema,
    isSafeProofImageOrUrl,
    updateRestaurantSchema,
  } = await import('./validation.ts');

  assert.equal(isSafeProofImageOrUrl('https://res.cloudinary.com/demo/image/upload/proof.png'), true);
  assert.equal(isSafeProofImageOrUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeProofImageOrUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeProofImageOrUrl('javascript:alert(1)'), false);

  assert.equal(
    createRenewalRequestSchema.safeParse({
      plan: 'PRO',
      billingCycle: 'MONTHLY',
      method: 'MULTICAIXA_EXPRESS',
      reference: 'MCX-900123',
      proofUrl: 'data:image/png;base64,iVBORw0KGgo=',
    }).success,
    true,
  );

  assert.equal(
    updateRestaurantSchema.safeParse({
      paymentBankName: 'BAI',
      paymentIban: 'AO06 0040 0000 1234 5678 9012 3',
      paymentAccountHolder: 'Tasca da Ilha Lda',
      paymentExpressPhone: '923 555 111',
    }).success,
    true,
  );

  assert.equal(
    applyMenuTemplateSchema.safeParse({
      templateId: 'CHURRASQUEIRA',
      publishMenu: true,
    }).success,
    true,
  );
  assert.equal(
    applyMenuTemplateSchema.safeParse({
      templateId: 'INVALID_TPL',
    }).success,
    false,
  );
});

test('completeGoogleOnboardingSchema and rememberMe validate PIN, phone, and restaurant requirements', async () => {
  const { completeGoogleOnboardingSchema, loginSchema } = await import('./validation.ts');

  assert.equal(
    loginSchema.safeParse({
      email: 'gestor@flowmenu.ao',
      password: 'Password123',
      rememberMe: true,
    }).success,
    true,
  );

  assert.equal(
    completeGoogleOnboardingSchema.safeParse({
      accountType: 'restaurant',
      name: 'Edvânio Tomás',
      phone: '+244 923 000 111',
      pin: '1234',
      restaurantName: 'Cantina do Kilamba',
      city: 'Luanda',
      neighborhood: 'Kilamba',
    }).success,
    true,
  );

  // Missing restaurant name when accountType is restaurant
  assert.equal(
    completeGoogleOnboardingSchema.safeParse({
      accountType: 'restaurant',
      name: 'Edvânio Tomás',
      phone: '+244 923 000 111',
      pin: '1234',
      restaurantName: '',
    }).success,
    false,
  );

  // Customer onboarding does not require restaurantName
  assert.equal(
    completeGoogleOnboardingSchema.safeParse({
      accountType: 'customer',
      name: 'Ana Silva',
      phone: '923111222',
      pin: '567890',
    }).success,
    true,
  );

  // Invalid PIN (non-numeric or < 4 digits)
  assert.equal(
    completeGoogleOnboardingSchema.safeParse({
      accountType: 'customer',
      name: 'Ana Silva',
      phone: '923111222',
      pin: '12a4',
    }).success,
    false,
  );
  assert.equal(
    completeGoogleOnboardingSchema.safeParse({
      accountType: 'customer',
      name: 'Ana Silva',
      phone: '923111222',
      pin: '123',
    }).success,
    false,
  );
});

test('googleIdTokenVerifySchema validates Google ID token and signed state payload', async () => {
  const { googleIdTokenVerifySchema } = await import('./validation.ts');

  assert.equal(
    googleIdTokenVerifySchema.safeParse({
      idToken: 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImFiYyJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl',
      state: 'payloadBase64.hmacSignature',
      rememberMe: true,
    }).success,
    true,
  );

  assert.equal(
    googleIdTokenVerifySchema.safeParse({
      idToken: 'short',
      state: 'a',
    }).success,
    false,
  );
});

test('customerProfileUpdateSchema, customerAddressSchema, and VIP createPublicOrderSchema fields validate safely', async () => {
  const { customerProfileUpdateSchema, customerAddressSchema } = await import('./validation.ts');
  const validUuid = '11111111-1111-4111-8111-111111111111';

  assert.equal(
    customerProfileUpdateSchema.safeParse({
      name: 'Maria João',
      phone: '+244 923 111 222',
      pin: '4321',
      defaultFulfillment: 'ENTREGA',
      defaultPaymentMethod: 'MULTICAIXA_EXPRESS',
      defaultOrderNotes: 'Sem cebola, tocar à campainha',
    }).success,
    true,
  );

  assert.equal(
    customerProfileUpdateSchema.safeParse({
      name: 'Maria João',
      pin: '12ab',
      defaultFulfillment: 'RETIRADA',
    }).success,
    false,
  );

  assert.equal(
    customerAddressSchema.safeParse({
      label: 'Casa',
      addressLine: 'Talatona, Condomínio Girassol, Casa 12',
      referencePoint: 'Portão verde após a farmácia',
      latitude: -8.9182,
      longitude: 13.1924,
      isDefault: true,
    }).success,
    true,
  );

  assert.equal(
    customerAddressSchema.safeParse({
      label: 'A',
      addressLine: 'Rua',
    }).success,
    false,
  );

  assert.equal(
    createPublicOrderSchema.safeParse({
      customerName: 'Maria João',
      fulfillmentType: 'ENTREGA',
      redeemLoyaltyReward: true,
      items: [
        {
          productId: validUuid,
          quantity: 2,
          selectedOptionIds: ['opt-1', 'opt-2'],
        },
      ],
    }).success,
    true,
  );
});

test('verifyPinSchema validates 4 to 6 numeric digits strictly', async () => {
  const { verifyPinSchema } = await import('./validation.ts');

  assert.equal(verifyPinSchema.safeParse({ pin: '4820' }).success, true);
  assert.equal(verifyPinSchema.safeParse({ pin: '482019' }).success, true);
  assert.equal(verifyPinSchema.safeParse({ pin: '123' }).success, false);
  assert.equal(verifyPinSchema.safeParse({ pin: '1234567' }).success, false);
  assert.equal(verifyPinSchema.safeParse({ pin: '12ab' }).success, false);
});

test('demoLoginSchema and demoAccounts catalog strictly accept START/PRO/PREMIUM/CUSTOMER only', async () => {
  const { demoLoginSchema } = await import('./validation.ts');
  const {
    DEMO_ACCOUNT_KEYS,
    DEMO_CUSTOMER_ACCOUNTS,
    DEMO_QUICK_ACCESS_ACCOUNTS,
    DEMO_RESTAURANT_ACCOUNTS,
  } = await import('./demoAccounts.ts');

  for (const key of DEMO_ACCOUNT_KEYS) {
    assert.equal(demoLoginSchema.safeParse({ accountKey: key, rememberMe: true }).success, true);
  }
  assert.equal(demoLoginSchema.safeParse({ accountKey: 'SUPER_ADMIN' }).success, false);
  assert.equal(demoLoginSchema.safeParse({ accountKey: '' }).success, false);

  assert.equal(DEMO_RESTAURANT_ACCOUNTS.length, 3);
  assert.deepEqual(
    DEMO_RESTAURANT_ACCOUNTS.map((item) => item.accountKey),
    ['START', 'PRO', 'PREMIUM'],
  );
  assert.deepEqual(
    DEMO_RESTAURANT_ACCOUNTS.map((item) => item.priceLabel.replace(/\u00a0/g, ' ')),
    ['3 000 Kz/mês', '5 000 Kz/mês', '10 000 Kz/mês'],
  );
  assert.equal(DEMO_CUSTOMER_ACCOUNTS.length, 1);
  assert.equal(DEMO_CUSTOMER_ACCOUNTS[0]?.accountKey, 'CUSTOMER');
  assert.equal(DEMO_QUICK_ACCESS_ACCOUNTS.length, 4);
});

test('forgotPasswordSchema, resetPasswordSchema, diagnosticLeadSchema, and optionsJson caps validate bounds', async () => {
  const {
    createProductSchema,
    customerProfileUpdateSchema,
    diagnosticLeadSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
  } = await import('./validation.ts');

  assert.equal(forgotPasswordSchema.safeParse({ email: 'USER@FLOWMENU.AO' }).success, true);
  assert.equal(forgotPasswordSchema.safeParse({ email: 'invalido' }).success, false);

  const {
    approvePasswordRecoverySchema,
    rejectPasswordRecoverySchema,
  } = await import('./validation.ts');

  assert.equal(
    resetPasswordSchema.safeParse({
      email: 'USER@FLOWMENU.AO',
      code: '1234 5678',
      password: 'NovaPassword123',
    }).success,
    true,
  );
  assert.equal(
    resetPasswordSchema.safeParse({
      email: 'USER@FLOWMENU.AO',
      code: '1234',
      password: 'NovaPassword123',
    }).success,
    false,
  );
  assert.equal(
    resetPasswordSchema.safeParse({
      email: 'USER@FLOWMENU.AO',
      code: '1234567a',
      password: 'NovaPassword123',
    }).success,
    false,
  );
  assert.equal(
    resetPasswordSchema.safeParse({
      email: 'invalido',
      code: '12345678',
      password: 'NovaPassword123',
    }).success,
    false,
  );
  assert.equal(
    resetPasswordSchema.safeParse({
      email: 'user@flowmenu.ao',
      code: '12345678',
      password: '123',
    }).success,
    false,
  );
  assert.equal(approvePasswordRecoverySchema.safeParse({ identityConfirmed: true }).success, true);
  assert.equal(approvePasswordRecoverySchema.safeParse({ identityConfirmed: false }).success, false);
  assert.equal(rejectPasswordRecoverySchema.safeParse({ reason: 'Identidade não validada' }).success, true);
  assert.equal(rejectPasswordRecoverySchema.safeParse({ reason: 'x'.repeat(241) }).success, false);

  assert.equal(
    customerProfileUpdateSchema.safeParse({
      name: 'Maria João',
      pin: '5678',
      currentCredential: '1234',
      defaultFulfillment: 'ENTREGA',
    }).success,
    true,
  );

  assert.equal(
    diagnosticLeadSchema.safeParse({
      businessType: 'Restaurante',
      orderChannel: 'WhatsApp',
      dailyOrdersBucket: '31 a 60',
      hasDigitalMenu: 'Menu físico',
      painPoints: ['pedidos', 'respostas'],
      recommendedPlan: 'PRO',
      contactName: 'Carlos',
      contactPhone: '+244 923 000 000',
    }).success,
    true,
  );
  assert.equal(
    diagnosticLeadSchema.safeParse({
      businessType: 'Restaurante',
      orderChannel: 'WhatsApp',
      dailyOrdersBucket: '31 a 60',
      hasDigitalMenu: 'Menu físico',
      painPoints: ['pedidos'],
      recommendedPlan: 'ENTERPRISE',
    }).success,
    false,
  );

  const validUuid = '11111111-1111-4111-8111-111111111111';
  const tooManyGroups = Array.from({ length: 13 }, (_, idx) => ({
    id: `grp-${idx}`,
    name: `Grupo ${idx}`,
    required: false,
    maxSelect: 1,
    choices: [{ id: `ch-${idx}`, name: 'Normal', priceDeltaKz: 0 }],
  }));
  assert.equal(
    createProductSchema.safeParse({
      restaurantId: validUuid,
      categoryId: validUuid,
      name: 'Prato Teste',
      priceKz: 3000,
      optionsJson: tooManyGroups,
    }).success,
    false,
  );
});


