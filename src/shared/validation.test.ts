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

test('isSafeHttpUrl blocks javascript and data URIs', () => {
  assert.equal(isSafeHttpUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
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

