import { inboxListing, inboxTerms } from "./blacksmith-inbox-schema.js";

const KEY = "maplestarforce:inbox-listing:v1";

// Keep the invite spelling the owner entered, but only for a matching invite code.
export function listingPrefill(current, getStorage = () => globalThis.localStorage) {
  try {
    const saved = JSON.parse(getStorage().getItem(KEY));
    const checked = inboxListing(saved);
    if (checked && (!current || checked.discord === current.discord)) {
      return { ...inboxTerms(current ?? checked), discord: saved.discord.trim(), promotion: current?.promotion ?? checked.promotion };
    }
  } catch { /* Ignore invalid or inaccessible browser data. */ }
  return current ?? null;
}

export function rememberListing(values, getStorage = () => globalThis.localStorage) {
  // A private save clears the server listing, not the owner's browser defaults.
  if (!values) return;
  try {
    const { promotion } = inboxListing(values);
    getStorage().setItem(KEY, JSON.stringify({ ...inboxTerms(values), discord: values.discord.trim(), promotion }));
  } catch { /* Browser storage is optional for this convenience. */ }
}
