import type { IncomingMessage } from 'node:http';

/** Same-origin XHR polling may omit Origin. Fetch Metadata and Host must agree. */
export function allowedHandshake(req: Pick<IncomingMessage, 'headers' | 'url' | 'method'>, expectedOrigin: string): boolean {
  if (req.headers.origin !== undefined) return req.headers.origin === expectedOrigin;
  const expected = new URL(expectedOrigin);
  return req.method === 'GET'
    && req.headers.host === expected.host
    && req.headers['sec-fetch-site'] === 'same-origin'
    && new URL(req.url ?? '/', expected).searchParams.get('transport') === 'polling';
}
