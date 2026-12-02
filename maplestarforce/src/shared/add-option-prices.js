export const DEFAULT_ADD_OPTION_FLAME_PRICES = Object.freeze({ abyssPrice: 6000, strongPrice: 80 });
export const MAX_ADD_OPTION_FLAME_PRICE_MAN = Math.floor(Number.MAX_SAFE_INTEGER / 10_000);

export function isAddOptionFlamePrice(value) {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= MAX_ADD_OPTION_FLAME_PRICE_MAN;
}

export function isAddOptionFlamePrices(value) {
  return Boolean(value && typeof value === "object" &&
    Object.keys(value).length === 2 &&
    isAddOptionFlamePrice(value.abyssPrice) && isAddOptionFlamePrice(value.strongPrice));
}

export function restoreAddOptionFlamePriceOverrides(saved, { preservePrices = false } = {}) {
  // The previous form stored 0 as its default. New saves distinguish it from an inherited price.
  const legacy = saved.flamePriceRevision !== 1 && !preservePrices;
  const restore = (value) => isAddOptionFlamePrice(value) && !(legacy && value === 0) ? value : null;
  return { abyssPrice: restore(saved.abyssPrice), strongPrice: restore(saved.strongPrice) };
}
