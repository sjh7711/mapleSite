// All dimensions come from fixed buckets. Never log a URL, hash, IP or header.
function classify(method, url) {
  if (method === 'OPTIONS') return 'preflight';
  if (method !== 'GET') return 'write';
  if (url.pathname.endsWith('/managed')) return url.searchParams.get('includeCount') === '1' ? 'initial' : 'managed';
  if (url.pathname.endsWith('/directory')) return url.searchParams.get('countOnly') === '1' ? 'count' : 'directory';
  if (/\/[a-f0-9]{24}$/u.test(url.pathname)) return 'queue';
  return 'other';
}

export function createInboxMetrics(write = console.log, now = () => performance.now()) {
  let routes = {}, discovery = {}, since = now();
  return {
    record(event) {
      discovery[event] = (discovery[event] ?? 0) + 1;
    },
    track(method, url, response) {
      const key = classify(method, url);
      const start = now();
      response.once('close', () => {
        const bucket = routes[key] ??= { requests: 0, totalMs: 0, maxMs: 0, over500ms: 0, http4xx: 0, limited: 0, http5xx: 0, aborted: 0 };
        const elapsed = Math.round(now() - start);
        bucket.requests++;
        bucket.totalMs += elapsed;
        bucket.maxMs = Math.max(bucket.maxMs, elapsed);
        if (elapsed >= 500) bucket.over500ms++;
        if (!response.writableFinished) bucket.aborted++;
        else if (response.statusCode >= 500) bucket.http5xx++;
        else if (response.statusCode >= 400) {
          bucket.http4xx++;
          if (response.statusCode === 429) bucket.limited++;
        }
      });
    },
    flush() {
      const end = now();
      if (Object.keys(routes).length || Object.keys(discovery).length) {
        write(JSON.stringify({ event: 'inbox_metrics', windowMs: Math.round(end - since), routes, discovery }));
      }
      routes = {};
      discovery = {};
      since = end;
    },
  };
}
