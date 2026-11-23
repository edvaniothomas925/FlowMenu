import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectiveProductPriceKz,
  hasActiveProductPromo,
  parseProductOptionGroups,
  validateAndComputeProductSelection,
} from './productOptions.ts';

test('getEffectiveProductPriceKz and hasActiveProductPromo prioritize valid promo prices', () => {
  assert.equal(getEffectiveProductPriceKz(6500, 5000), 5000);
  assert.equal(hasActiveProductPromo(6500, 5000), true);

  assert.equal(getEffectiveProductPriceKz(6500, null), 6500);
  assert.equal(hasActiveProductPromo(6500, null), false);

  // Promo higher than base price should not discount upward or mark active promo
  assert.equal(getEffectiveProductPriceKz(6500, 8000), 6500);
  assert.equal(hasActiveProductPromo(6500, 8000), false);
});

test('parseProductOptionGroups sanitizes groups and clamps maxSelect', () => {
  const groups = parseProductOptionGroups([
    {
      id: 'g-size',
      name: 'Tamanho',
      required: true,
      maxSelect: 5,
      choices: [
        { id: 'c-normal', name: 'Normal', priceDeltaKz: 0 },
        { id: 'c-xl', name: 'Família', priceDeltaKz: 2500 },
      ],
    },
    { id: 'bad-group', name: 'Sem escolhas', choices: [] },
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.maxSelect, 2);
  assert.equal(groups[0]?.required, true);
});

test('validateAndComputeProductSelection computes delta pricing and enforces group constraints', () => {
  const groups = parseProductOptionGroups([
    {
      id: 'g-guarnicao',
      name: 'Guarnição',
      required: true,
      maxSelect: 1,
      choices: [
        { id: 'c-funge', name: 'Funge de Bombó', priceDeltaKz: 0 },
        { id: 'c-batata', name: 'Batata Frita', priceDeltaKz: 500 },
      ],
    },
    {
      id: 'g-extras',
      name: 'Extras',
      required: false,
      maxSelect: 2,
      choices: [
        { id: 'c-feijao', name: 'Feijão de Óleo de Palma', priceDeltaKz: 800 },
        { id: 'c-pimento', name: 'Molho Picante', priceDeltaKz: 200 },
        { id: 'c-banana', name: 'Banana Pão Assada', priceDeltaKz: 600 },
      ],
    },
  ]);

  const valid = validateAndComputeProductSelection(5000, 4200, groups, [
    'c-batata',
    'c-feijao',
    'c-pimento',
  ]);
  assert.equal(valid.unitPriceKz, 5700); // 4200 + 500 + 800 + 200
  assert.equal(
    valid.summaryLabel,
    'Batata Frita, Feijão de Óleo de Palma, Molho Picante',
  );
  assert.deepEqual(valid.normalizedOptionIds, ['c-batata', 'c-feijao', 'c-pimento']);

  assert.throws(
    () => validateAndComputeProductSelection(5000, null, groups, ['c-feijao']),
    /MISSING_REQUIRED_OPTION:Guarnição/,
  );

  assert.throws(
    () =>
      validateAndComputeProductSelection(5000, null, groups, [
        'c-funge',
        'c-feijao',
        'c-pimento',
        'c-banana',
      ]),
    /TOO_MANY_OPTIONS:Extras/,
  );

  assert.throws(
    () => validateAndComputeProductSelection(5000, null, groups, ['c-funge', 'nao-existe']),
    /INVALID_PRODUCT_OPTIONS/,
  );
});
