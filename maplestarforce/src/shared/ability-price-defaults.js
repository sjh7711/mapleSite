import { publicApiPath } from "./public-api-path.js";

export const DEFAULT_ABILITY_HONOR_PRICE_MAN = 300;
export const MAX_ABILITY_HONOR_PRICE_MAN = Math.floor(Number.MAX_SAFE_INTEGER / 10_000);
export const PUBLISHED_PRICE_UPDATE_KEY = "maplestarforce:price-update";

export function isAbilityHonorPrice(value) {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= MAX_ABILITY_HONOR_PRICE_MAN;
}

export async function fetchPublishedAbilityHonorPrice() {
  const response = await fetch(publicApiPath("starforce-prices"), {
    credentials: "omit", cache: "no-cache", headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return null;
  const document = await response.json();
  return isAbilityHonorPrice(document?.abilityHonorPriceMan) ? document.abilityHonorPriceMan : null;
}
