import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlanUpgradeMessage,
  DEFAULT_THEME_VALUES,
  getPlanEntitlements,
  getRequiredPlanForFeature,
  hasPlanFeature,
  resolveEffectivePlan,
} from './planFeatures.ts';

test('resolveEffectivePlan returns START when subscription is missing or CANCELLED', () => {
  assert.equal(resolveEffectivePlan(null), 'START');
  assert.equal(resolveEffectivePlan(undefined), 'START');
  assert.equal(resolveEffectivePlan({ plan: 'PREMIUM', status: 'CANCELLED' }), 'START');
});

test('resolveEffectivePlan keeps active/past_due/suspended plan tier intact', () => {
  assert.equal(resolveEffectivePlan({ plan: 'PRO', status: 'ACTIVE' }), 'PRO');
  assert.equal(resolveEffectivePlan({ plan: 'PRO', status: 'PAST_DUE' }), 'PRO');
  assert.equal(resolveEffectivePlan({ plan: 'PREMIUM', status: 'SUSPENDED' }), 'PREMIUM');
});

test('START tier limits team to 1, restaurants to 1, and disables Pro/Premium capabilities', () => {
  const start = getPlanEntitlements('START');
  assert.equal(start.maxTeamMembers, 1);
  assert.equal(start.maxRestaurants, 1);
  assert.equal(start.productImages, false);
  assert.equal(start.brandImages, false);
  assert.equal(start.themeBasicColors, false);
  assert.equal(start.themeAdvanced, false);
  assert.equal(start.whatsappCartOrders, false);
  assert.equal(start.promoPricing, false);
  assert.equal(start.productOptions, false);
  assert.equal(start.storyPoster9x16, false);
  assert.equal(start.menuTemplates, false);
  assert.equal(start.paymentCoordinates, false);
  assert.equal(start.tableQrIndividual, false);
  assert.equal(start.tableQrBatch, false);
  assert.equal(start.tableCalls, false);
  assert.equal(start.kitchenBoardKds, false);
  assert.equal(start.financialAnalytics, false);
  assert.equal(start.loyaltyProgram, false);
});

test('PRO tier allows 3 team members, 3 restaurants, and Pro features while blocking Premium features', () => {
  const pro = getPlanEntitlements('PRO');
  assert.equal(pro.maxTeamMembers, 3);
  assert.equal(pro.maxRestaurants, 3);
  assert.equal(pro.productImages, true);
  assert.equal(pro.brandImages, true);
  assert.equal(pro.themeBasicColors, true);
  assert.equal(pro.whatsappCartOrders, true);
  assert.equal(pro.promoPricing, true);
  assert.equal(pro.productOptions, true);
  assert.equal(pro.storyPoster9x16, true);
  assert.equal(pro.menuTemplates, true);
  assert.equal(pro.paymentCoordinates, true);
  assert.equal(pro.tableQrIndividual, true);

  assert.equal(pro.themeAdvanced, false);
  assert.equal(pro.tableQrBatch, false);
  assert.equal(pro.tableCalls, false);
  assert.equal(pro.kitchenBoardKds, false);
  assert.equal(pro.financialAnalytics, false);
  assert.equal(pro.loyaltyProgram, false);
});

test('PREMIUM tier unlocks unlimited team, 10 restaurants, and all Premium capabilities', () => {
  const premium = getPlanEntitlements('PREMIUM');
  assert.equal(premium.maxTeamMembers, null);
  assert.equal(premium.maxRestaurants, 10);
  assert.equal(hasPlanFeature('PREMIUM', 'menuTemplates'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'paymentCoordinates'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'themeAdvanced'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'tableQrBatch'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'tableCalls'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'kitchenBoardKds'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'financialAnalytics'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'loyaltyProgram'), true);
  assert.equal(hasPlanFeature('PREMIUM', 'prioritySupport'), true);
});

test('getRequiredPlanForFeature and upgrade messages report exact target tiers', () => {
  assert.equal(getRequiredPlanForFeature('productImages'), 'PRO');
  assert.equal(getRequiredPlanForFeature('menuTemplates'), 'PRO');
  assert.equal(getRequiredPlanForFeature('paymentCoordinates'), 'PRO');
  assert.equal(getRequiredPlanForFeature('whatsappCartOrders'), 'PRO');
  assert.equal(getRequiredPlanForFeature('tableCalls'), 'PREMIUM');
  assert.equal(getRequiredPlanForFeature('kitchenBoardKds'), 'PREMIUM');
  assert.equal(getRequiredPlanForFeature('loyaltyProgram'), 'PREMIUM');

  const msg = buildPlanUpgradeMessage('whatsappCartOrders', 'START');
  assert.match(msg, /Pro/);
  assert.match(msg, /Start/);
  assert.equal(DEFAULT_THEME_VALUES.primaryColor, '#0B3B2B');
});
