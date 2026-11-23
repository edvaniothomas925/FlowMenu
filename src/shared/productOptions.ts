export interface ProductOptionChoice {
  id: string;
  name: string;
  priceDeltaKz: number;
}

export interface ProductOptionGroup {
  id: string;
  name: string;
  required: boolean;
  maxSelect: number;
  choices: ProductOptionChoice[];
}

export function getEffectiveProductPriceKz(
  basePriceKz: number,
  promoPriceKz: number | null | undefined,
): number {
  const safeBase = Number.isFinite(basePriceKz) && basePriceKz >= 0 ? Number(basePriceKz) : 0;
  if (
    promoPriceKz !== null &&
    promoPriceKz !== undefined &&
    Number.isFinite(promoPriceKz) &&
    promoPriceKz >= 0 &&
    promoPriceKz <= safeBase
  ) {
    return Math.round(Number(promoPriceKz) * 100) / 100;
  }
  return Math.round(safeBase * 100) / 100;
}

export function hasActiveProductPromo(
  basePriceKz: number,
  promoPriceKz: number | null | undefined,
): boolean {
  return (
    promoPriceKz !== null &&
    promoPriceKz !== undefined &&
    Number.isFinite(promoPriceKz) &&
    promoPriceKz >= 0 &&
    promoPriceKz < basePriceKz
  );
}

export function parseProductOptionGroups(raw: unknown): ProductOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups: ProductOptionGroup[] = [];

  for (const g of raw) {
    if (!g || typeof g !== 'object') continue;
    const rec = g as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : '';
    if (!id || !name || !Array.isArray(rec.choices)) continue;

    const choices: ProductOptionChoice[] = [];
    for (const c of rec.choices) {
      if (!c || typeof c !== 'object') continue;
      const crecord = c as Record<string, unknown>;
      const cid = typeof crecord.id === 'string' && crecord.id.trim() ? crecord.id.trim() : '';
      const cname =
        typeof crecord.name === 'string' && crecord.name.trim() ? crecord.name.trim() : '';
      const rawDelta = Number(crecord.priceDeltaKz ?? 0);
      const priceDeltaKz = Number.isFinite(rawDelta) && rawDelta >= 0 ? Math.round(rawDelta * 100) / 100 : 0;
      if (cid && cname) {
        choices.push({ id: cid, name: cname, priceDeltaKz });
      }
    }

    if (choices.length === 0) continue;

    const required = Boolean(rec.required);
    const rawMax = Number(rec.maxSelect ?? 1);
    const maxSelect = Number.isFinite(rawMax)
      ? Math.max(1, Math.min(choices.length, Math.round(rawMax)))
      : 1;

    groups.push({
      id,
      name,
      required,
      maxSelect,
      choices,
    });
  }

  return groups;
}

export function validateAndComputeProductSelection(
  basePriceKz: number,
  promoPriceKz: number | null | undefined,
  groups: readonly ProductOptionGroup[],
  selectedOptionIds: readonly string[] | undefined,
): {
  unitPriceKz: number;
  summaryLabel: string | null;
  normalizedOptionIds: string[];
} {
  const effectiveBase = getEffectiveProductPriceKz(basePriceKz, promoPriceKz);
  const requestedSet = new Set(
    (selectedOptionIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0),
  );

  if (groups.length === 0) {
    if (requestedSet.size > 0) {
      throw new Error('INVALID_PRODUCT_OPTIONS:Produto não aceita variações.');
    }
    return {
      unitPriceKz: effectiveBase,
      summaryLabel: null,
      normalizedOptionIds: [],
    };
  }

  const choiceToGroup = new Map<string, { group: ProductOptionGroup; choice: ProductOptionChoice }>();
  for (const group of groups) {
    for (const choice of group.choices) {
      choiceToGroup.set(choice.id, { group, choice });
    }
  }

  for (const optionId of requestedSet) {
    if (!choiceToGroup.has(optionId)) {
      throw new Error(`INVALID_PRODUCT_OPTIONS:${optionId}`);
    }
  }

  const pickedNames: string[] = [];
  const normalizedIds: string[] = [];
  let deltaTotalKz = 0;

  for (const group of groups) {
    const pickedInGroup = group.choices.filter((c) => requestedSet.has(c.id));
    if (group.required && pickedInGroup.length === 0) {
      throw new Error(`MISSING_REQUIRED_OPTION:${group.name}`);
    }
    if (pickedInGroup.length > group.maxSelect) {
      throw new Error(`TOO_MANY_OPTIONS:${group.name}`);
    }
    for (const choice of pickedInGroup) {
      normalizedIds.push(choice.id);
      pickedNames.push(choice.name);
      deltaTotalKz += choice.priceDeltaKz;
    }
  }

  const unitPriceKz = Math.round((effectiveBase + deltaTotalKz) * 100) / 100;
  return {
    unitPriceKz,
    summaryLabel: pickedNames.length > 0 ? pickedNames.join(', ') : null,
    normalizedOptionIds: normalizedIds,
  };
}
