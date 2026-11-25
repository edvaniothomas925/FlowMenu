import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MENU_TEMPLATES,
  countMenuTemplateItems,
  getMenuTemplateById,
} from './menuTemplates.ts';

test('MENU_TEMPLATES exposes 4 Angolan hospitality templates with valid prices', () => {
  assert.equal(MENU_TEMPLATES.length, 4);

  for (const tpl of MENU_TEMPLATES) {
    const counts = countMenuTemplateItems(tpl);
    assert.ok(counts.categoriesCount >= 3, `${tpl.id} should have at least 3 categories`);
    assert.ok(counts.productsCount >= 9, `${tpl.id} should have at least 9 products`);
    for (const category of tpl.categories) {
      assert.ok(category.name.trim().length >= 2);
      for (const product of category.products) {
        assert.ok(product.name.trim().length >= 2);
        assert.ok(Number.isFinite(product.priceKz) && product.priceKz > 0);
      }
    }
  }
});

test('getMenuTemplateById returns exact matching template', () => {
  const churras = getMenuTemplateById('CHURRASQUEIRA');
  assert.equal(churras.id, 'CHURRASQUEIRA');
  assert.ok(churras.categories.some((c) => c.products.some((p) => p.name.includes('Mufete'))));

  const burger = getMenuTemplateById('HAMBURGUERIA');
  assert.equal(burger.id, 'HAMBURGUERIA');
});
