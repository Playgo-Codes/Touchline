import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchEFootballEvents, EFOOTBALL_LEAGUE_NAME, EFOOTBALL_SENTINEL_ID } from '../src/providers/efootball.mjs';
import { feedLeagues } from '../src/live.mjs';

// Step 0 gate: no verified provider => NOT registered.
test('E-FOOTBALL is NOT registered in feedLeagues without a verified provider', () => {
  assert.ok(!feedLeagues.some(([n]) => n === EFOOTBALL_LEAGUE_NAME), 'E-FOOTBALL must not be registered until a verified provider is confirmed');
  assert.ok(!feedLeagues.some(([, id]) => id === EFOOTBALL_SENTINEL_ID), 'the efootball.live sentinel id must not be registered yet');
});

test('adapter returns [] and never fabricates when no provider is configured', async () => {
  const events = await fetchEFootballEvents({});
  assert.deepEqual(events, []);
});

test('adapter returns [] on a failed JSON provider (no fabrication, no throw)', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 503 });
  try {
    const events = await fetchEFootballEvents({ EFOOTBALL_PROVIDER: 'json', EFOOTBALL_FIXTURES_URL: 'https://example.invalid/feed' });
    assert.deepEqual(events, []);
  } finally { globalThis.fetch = old; }
});

test('adapter returns [] for a JSON payload without an events array', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ foo: 1 });
  try {
    const events = await fetchEFootballEvents({ EFOOTBALL_PROVIDER: 'json', EFOOTBALL_FIXTURES_URL: 'https://example.invalid/feed' });
    assert.deepEqual(events, []);
  } finally { globalThis.fetch = old; }
});

test('adapter passes through provider-confirmed ESPN-shape events unchanged', async () => {
  const sample = { events: [{ id: 'ef1', date: '2026-11-30T00:00:00Z', competitions: [{ status: { type: { state: 'in' } }, competitors: [{ homeAway: 'home', team: { displayName: 'Neon Strikers' }, score: '2' }, { homeAway: 'away', team: { displayName: 'Pixel United' }, score: '1' }] }] }] };
  const old = globalThis.fetch;
  globalThis.fetch = async () => Response.json(sample);
  try {
    const events = await fetchEFootballEvents({ EFOOTBALL_PROVIDER: 'json', EFOOTBALL_FIXTURES_URL: 'https://example.invalid/feed' });
    assert.equal(events.length, 1);
    assert.equal(events[0].id, 'ef1');
  } finally { globalThis.fetch = old; }
});

test('adapter reads KV-cached events when provider=kv', async () => {
  const env = { EFOOTBALL_PROVIDER: 'kv', LIVE_CACHE: { get: async () => ({ events: [{ id: 'ef2', date: '2026-11-30T00:00:00Z', competitions: [{ status: { type: { state: 'pre', name: 'STATUS_SCHEDULED' } }, competitors: [{ homeAway: 'home', team: { displayName: 'A' } }, { homeAway: 'away', team: { displayName: 'B' } }] }] }] }) } };
  const events = await fetchEFootballEvents(env);
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'ef2');
});
