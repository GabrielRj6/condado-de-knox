import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeOsmText,
  classifyOsmPrefab,
  isLocalhostRequest,
  createWorldsCache,
  timingSafeTokenEqual
} from '../server.mjs';

test('Fase 4: classifyOsmPrefab recognizes accented Brazilian names like Itaú, Assaí, Pão de Açúcar, and Praça', () => {
  assert.equal(normalizeOsmText('Itaú'), 'itau');
  assert.equal(normalizeOsmText('Assaí Atacadista'), 'assai atacadista');

  assert.equal(classifyOsmPrefab({ name: 'Itaú' }), 'bank');
  assert.equal(classifyOsmPrefab({ name: 'Agência Itaú Unibanco' }), 'bank');
  assert.equal(classifyOsmPrefab({ name: 'Assaí' }), 'supermarket');
  assert.equal(classifyOsmPrefab({ name: 'Assaí Atacadista' }), 'supermarket');
  assert.equal(classifyOsmPrefab({ name: 'Pão de Açúcar' }), 'supermarket');
  assert.equal(classifyOsmPrefab({ name: 'Farmácia São João' }), 'pharmacy');
  assert.equal(classifyOsmPrefab({ name: 'Delegacia de Polícia Civil' }), 'police');
  assert.equal(classifyOsmPrefab({ name: 'Praça da República' }), 'park');
  assert.equal(classifyOsmPrefab({ name: 'Prédio Público Municipal' }), 'public');
});

test('Fase 4: isLocalhostRequest restricts /api/maps-config API key to loopback host only', () => {
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:3000' } }),
    true
  );
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { host: '127.0.0.1:3000' } }),
    true
  );
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '::1' }, headers: { host: '[::1]:3000' } }),
    true
  );
  // ZeroTier / LAN guest IP must NEVER receive the host API key
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '10.147.20.42' }, headers: { host: '10.147.20.1:3000' } }),
    false
  );
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '192.168.1.55' }, headers: { host: '192.168.1.10:3000' } }),
    false
  );
  // Spoofed Host header from non-local IP or proxied X-Forwarded-For must be rejected
  assert.equal(
    isLocalhostRequest({ socket: { remoteAddress: '10.147.20.42' }, headers: { host: 'localhost:3000' } }),
    false
  );
  assert.equal(
    isLocalhostRequest({
      socket: { remoteAddress: '127.0.0.1' },
      headers: { host: 'localhost:3000', 'x-forwarded-for': '203.0.113.5' }
    }),
    false
  );
});

test('Fase 4: worldsCache enforces hostToken on overwrite, renews TTL on read, and preserves active rooms', () => {
  const activeWorlds = new Set();
  const cache = createWorldsCache({
    ttlMs: 1000,
    maxWorlds: 4,
    getActiveWorldIds: () => activeWorlds
  });

  const bpV1 = { sideM: 1000, roads: [], buildings: [] };
  const bpV2 = { sideM: 1200, roads: [], buildings: [] };
  const hostA = 'key-host-alpha-123456';
  const hostB = 'key-attacker-99999999';

  // Rejects missing or short hostToken
  assert.equal(cache.set('room-1-abc', { worldHash: 'h1', blueprint: bpV1, hostToken: '' }, 100).status, 403);
  assert.equal(cache.set('room-1-abc', { worldHash: 'h1', blueprint: bpV1, hostToken: 'short' }, 100).status, 403);

  // Accepts first upload with valid token
  assert.equal(cache.set('room-1-abc', { worldHash: 'h1', blueprint: bpV1, hostToken: hostA }, 100).ok, true);

  // Blocks overwrite from a different token (403)
  const hijack = cache.set('room-1-abc', { worldHash: 'h2', blueprint: bpV2, hostToken: hostB }, 200);
  assert.equal(hijack.ok, false);
  assert.equal(hijack.status, 403);

  // Allows update from the original host token
  assert.equal(cache.set('room-1-abc', { worldHash: 'h2', blueprint: bpV2, hostToken: hostA }, 300).ok, true);

  // Reading renews updatedAt so entry survives past original TTL (100 + 1000 = 1100)
  const readAt900 = cache.get('room-1-abc', 900);
  assert.ok(readAt900);
  assert.equal(readAt900.worldHash, 'h2');
  assert.equal(readAt900.updatedAt, 900);
  assert.ok(cache.get('room-1-abc', 1700), 'World renewed on read must still exist at t=1700');

  // Active room world NEVER expires even after >2x TTL without reads
  activeWorlds.add('room-1-abc');
  cache.prune(5000);
  assert.equal(cache.has('room-1-abc'), true, 'Active room world must survive prune past TTL');

  // Once room is closed (removed from activeWorlds), idle world expires after TTL
  activeWorlds.delete('room-1-abc');
  cache.prune(7500);
  assert.equal(cache.has('room-1-abc'), false, 'Inactive world should expire after TTL');

  // Constant-time helper checks
  assert.equal(timingSafeTokenEqual(hostA, hostA), true);
  assert.equal(timingSafeTokenEqual(hostA, hostB), false);
});
