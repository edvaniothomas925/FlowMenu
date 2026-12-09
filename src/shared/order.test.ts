import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderStatusNotificationCopy,
  buildWhatsappClickToChatUrl,
  computeOrderSummary,
  extractMenuSlugFromQrValue,
  formatCustomerStatusWhatsappMessage,
  formatWhatsappOrderMessage,
  getContrastTextColor,
  isAllowedOrderStatusTransition,
  normalizeWhatsappNumber,
} from './order.ts';

test('normalizeWhatsappNumber formats Angolan 9-digit numbers and strips symbols', () => {
  assert.equal(normalizeWhatsappNumber('+244 923 456 789'), '244923456789');
  assert.equal(normalizeWhatsappNumber('923 111 222'), '244923111222');
  assert.equal(normalizeWhatsappNumber('00244 912 000 111'), '244912000111');
  assert.equal(normalizeWhatsappNumber('123'), null);
});

test('computeOrderSummary calculates subtotals and totals exclusively from authoritative product map', () => {
  const productMap = new Map([
    ['prod-1', { id: 'prod-1', name: 'Mufete', priceKz: 6500 }],
    ['prod-2', { id: 'prod-2', name: 'Sumo Natural', priceKz: 1200 }],
  ]);

  const summary = computeOrderSummary(
    [
      { productId: 'prod-1', quantity: 2 },
      { productId: 'prod-2', quantity: 1 },
      { productId: 'prod-1', quantity: 1 },
    ],
    productMap,
  );

  assert.equal(summary.lines.length, 2);
  assert.equal(summary.lines[0]?.quantity, 3);
  assert.equal(summary.lines[0]?.subtotalKz, 19500);
  assert.equal(summary.totalKz, 20700);
});

test('computeOrderSummary throws when requesting unavailable or foreign product', () => {
  const productMap = new Map([['prod-1', { id: 'prod-1', name: 'Mufete', priceKz: 6500 }]]);
  assert.throws(
    () => computeOrderSummary([{ productId: 'prod-999', quantity: 1 }], productMap),
    /PRODUCT_UNAVAILABLE/,
  );
});

test('buildWhatsappClickToChatUrl encodes structured Portuguese order message', () => {
  const message = formatWhatsappOrderMessage({
    restaurantName: 'Cantina Baía',
    orderNumber: 'FM-20261121-A1B2',
    customerName: 'Ana Maria',
    customerPhone: '+244 923 000 111',
    deliveryAddress: 'Maianga, Rua Kwame Nkrumah 40',
    items: [{ productName: 'Mufete', quantity: 2, subtotalKz: 13000 }],
    totalKz: 13000,
  });

  const url = buildWhatsappClickToChatUrl('+244 923 999 888', message);
  assert.ok(url);
  assert.ok(url.startsWith('https://wa.me/244923999888?text='));
  assert.ok(decodeURIComponent(url).includes('13 000 Kz'));
  assert.ok(decodeURIComponent(url).includes('Ana Maria'));
});

test('buildOrderStatusNotificationCopy and formatCustomerStatusWhatsappMessage produce Portuguese status alerts', () => {
  const readyCopy = buildOrderStatusNotificationCopy('FM-20261121-A1B2', 'Cantina Baía', 'READY');
  assert.ok(readyCopy.title.includes('#FM-20261121-A1B2'));
  assert.ok(readyCopy.title.includes('pronto'));
  assert.ok(readyCopy.message.includes('Cantina Baía'));

  const waText = formatCustomerStatusWhatsappMessage({
    restaurantName: 'Cantina Baía',
    orderNumber: 'FM-20261121-A1B2',
    customerName: 'Ana Maria',
    status: 'PREPARING',
  });
  assert.ok(waText.includes('Ana Maria'));
  assert.ok(waText.includes('Em Preparação'));
});

test('extractMenuSlugFromQrValue extracts menu slugs safely from URLs, paths, and bare slugs', () => {
  assert.equal(
    extractMenuSlugFromQrValue('https://flowmenu.ao/menu/cantina-baia?mesa=04'),
    'cantina-baia',
  );
  assert.equal(extractMenuSlugFromQrValue('/menu/sabores-de-luanda'), 'sabores-de-luanda');
  assert.equal(extractMenuSlugFromQrValue('casa-grill-talatona'), 'casa-grill-talatona');
  assert.equal(extractMenuSlugFromQrValue('javascript:alert(1)'), null);
  assert.equal(extractMenuSlugFromQrValue('https://google.com/search?q=food'), null);
});

test('getContrastTextColor chooses accessible foreground for light and dark surfaces', () => {
  assert.equal(getContrastTextColor('#0B3B2B'), '#FFFFFF');
  assert.equal(getContrastTextColor('#FFFFFF'), '#0F1F18');
  assert.equal(getContrastTextColor('#FACC15'), '#0F1F18');
});

test('isAllowedOrderStatusTransition enforces forward workflow and blocks terminal state rollbacks', () => {
  assert.equal(isAllowedOrderStatusTransition('PENDING', 'CONFIRMED'), true);
  assert.equal(isAllowedOrderStatusTransition('CONFIRMED', 'PREPARING'), true);
  assert.equal(isAllowedOrderStatusTransition('PREPARING', 'READY'), true);
  assert.equal(isAllowedOrderStatusTransition('READY', 'COMPLETED'), true);
  assert.equal(isAllowedOrderStatusTransition('PENDING', 'PENDING'), true);

  assert.equal(isAllowedOrderStatusTransition('COMPLETED', 'PENDING'), false);
  assert.equal(isAllowedOrderStatusTransition('COMPLETED', 'CANCELLED'), false);
  assert.equal(isAllowedOrderStatusTransition('CANCELLED', 'CONFIRMED'), false);
  assert.equal(isAllowedOrderStatusTransition('READY', 'PENDING'), false);
});

