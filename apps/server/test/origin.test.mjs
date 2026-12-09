import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedHandshake } from '../src/domain/origin.ts';

const origin = 'http://localhost:5173';
const browserPolling = { method: 'GET', url: '/socket.io/?EIO=4&transport=polling', headers: { host: 'localhost:5173', 'sec-fetch-site': 'same-origin' } };
test('browser polling without Origin is allowed only with matching Host and same-origin Fetch Metadata', () => {
  assert(allowedHandshake(browserPolling, origin));
  for (const headers of [{ host: 'localhost:5173' }, { ...browserPolling.headers, host: 'other.invalid' }, { ...browserPolling.headers, 'sec-fetch-site': 'cross-site' }]) {
    assert.equal(allowedHandshake({ ...browserPolling, headers }, origin), false);
  }
});
test('explicit foreign Origin always rejected, including a request claiming same-origin metadata', () => {
  assert.equal(allowedHandshake({ ...browserPolling, headers: { ...browserPolling.headers, origin: 'https://other.invalid' } }, origin), false);
});
test('WebSocket still requires an explicit matching Origin', () => {
  const req = { ...browserPolling, url: '/socket.io/?EIO=4&transport=websocket' };
  assert.equal(allowedHandshake(req, origin), false);
  assert(allowedHandshake({ ...req, headers: { ...req.headers, origin } }, origin));
});
