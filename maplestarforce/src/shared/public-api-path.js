/** The VM preview is mounted under /starforce/; Pages serves the same app at /. */
export function publicApiPath(resource, pathname = globalThis.location?.pathname ?? "/") {
  const mount = pathname === "/starforce" || pathname.startsWith("/starforce/") ? "/starforce" : "";
  return `${mount}/api/${resource}`;
}
