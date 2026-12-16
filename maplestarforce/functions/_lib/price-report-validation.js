import { validPrice, priceItems } from "../../src/shared/price-reports.js";

const exact = (object, keys) => object && typeof object === "object" && !Array.isArray(object)
  && Object.keys(object).sort().join(",") === keys;

export function validate(body) {
  if (!exact(body, "tool,values") ||
    typeof body.tool !== "string" || !Object.hasOwn(priceItems, body.tool) ||
    !Array.isArray(body.values) || body.values.length < 1 || body.values.length > 48) return false;
  const seen = new Set();
  for (const entry of body.values) {
    if (!exact(entry, "item,price") || !validPrice(body.tool,entry.item,entry.price) || seen.has(entry.item)) return false;
    seen.add(entry.item);
  }
  return true;
}
