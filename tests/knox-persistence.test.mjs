import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const KP = require('../public/knox-persistence.js');

const VALID_PID_1 = 'player_alpha_001';
const VALID_PID_2 = 'player_beta_0002';
const VALID_TOK_1 = '0123456789abcdef0123456789abcdef';
const VALID_TOK_2 = 'fedcba9876543210fedcba9876543210';

test('KP: constants and OFFLINE_RULES', () => {
  assert.equal(KP.OFFLINE_RULES.logoutTimerSec, 30);
  assert.equal(KP.OFFLINE_RULES.survivalDecayWhileOffline, 'paused');
  assert.equal(KP.OFFLINE_RULES.keepOfflineBodyVisible, false);
  assert.equal(KP.OFFLINE_RULES.saveExpireHours, 72);
  assert.equal(KP.OFFLINE_RULES.maxSavesPerRoom, 200);
  assert.equal(KP.MSG.HELLO, 'hello');
  assert.equal(KP.MSG.RESUME_OK, 'resume_ok');
  assert.equal(KP.MSG.SERVER_CLOSED, 'server_closed');
});

test('KP.LOC helpers', () => {
  assert.equal(KP.LOC.world('0,0'), 'w:0,0');
  assert.equal(KP.LOC.player('p1'), 'p:p1');
  assert.equal(KP.LOC.container('c1'), 'c:c1');
  assert.equal(KP.LOC.vehicle('v1'), 'v:v1');
  assert.equal(KP.LOC.corpse('dead1'), 'b:dead1');
});

test('KP.isPersistenceMessage detects valid messages and ignores others', () => {
  assert.equal(KP.isPersistenceMessage({ t: 'hello' }), true);
  assert.equal(KP.isPersistenceMessage({ t: 'resume_ok' }), true);
  assert.equal(KP.isPersistenceMessage({ t: 'server_closed' }), true);
  assert.equal(KP.isPersistenceMessage({ t: 'pos', x: 0 }), false);
  assert.equal(KP.isPersistenceMessage(null), false);
  assert.equal(KP.isPersistenceMessage('hello'), false);
});

test('KP.createEmptySave and sanitizeSave preserve appearance.characterId', () => {
  const empty = KP.createEmptySave({
    playerId: VALID_PID_1,
    nick: 'Survivor',
    appearance: { characterId: 'swat' }
  });
  assert.equal(empty.v, 1);
  assert.equal(empty.playerId, VALID_PID_1);
  assert.equal(empty.nick, 'Survivor');
  assert.equal(empty.alive, true);
  assert.equal(empty.stats.hp, 100);
  assert.equal(empty.appearance.characterId, 'swat');

  const { save, issues } = KP.sanitizeSave({
    v: 1,
    playerId: VALID_PID_2,
    pos: { x: 10, y: 2, z: -5 },
    stats: { hp: -5, food: 40 },
    stance: 'INVALID STANCE!',
    appearance: { characterId: 'adventurer' }
  });
  assert.ok(save);
  assert.equal(save.stats.hp, 0);
  assert.equal(save.stats.food, 40);
  assert.equal(save.stance, 'stand');
  assert.equal(save.appearance.characterId, 'adventurer');
  assert.equal(issues.length, 0);

  const invalid = KP.sanitizeSave(null);
  assert.equal(invalid.save, null);
  assert.ok(invalid.issues.includes('not_object'));
});

test('KP.sha256Hex returns stable SHA-256 hash', async () => {
  const h1 = await KP.sha256Hex('my-secret-token');
  const h2 = await KP.sha256Hex('my-secret-token');
  const h3 = await KP.sha256Hex('different-token');
  assert.equal(typeof h1, 'string');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('ItemLedger: atomic move and anti-duplication', () => {
  const ledger = new KP.ItemLedger();
  const uid = 'item_m4a1_01';
  const worldLoc = KP.LOC.world('0,0');
  const playerLoc = KP.LOC.player('p_alpha');
  const player2Loc = KP.LOC.player('p_beta');

  ledger.register(uid, worldLoc);
  assert.equal(ledger.locationOf(uid), worldLoc);
  assert.deepEqual(ledger.itemsAt(worldLoc), [uid]);

  const r1 = ledger.move(uid, worldLoc, playerLoc);
  assert.equal(r1.ok, true);
  assert.equal(ledger.locationOf(uid), playerLoc);
  assert.deepEqual(ledger.itemsAt(worldLoc), []);
  assert.deepEqual(ledger.itemsAt(playerLoc), [uid]);

  const rDup = ledger.move(uid, worldLoc, player2Loc);
  assert.equal(rDup.ok, false);
  assert.equal(rDup.reason, 'wrong_source');
  assert.equal(rDup.at, playerLoc);
  assert.equal(ledger.locationOf(uid), playerLoc);

  const r2 = ledger.move(uid, playerLoc, player2Loc);
  assert.equal(r2.ok, true);
  assert.equal(ledger.locationOf(uid), player2Loc);
});

test('WorldDiffStore: loot diffs, doors, containers, vehicles and snapshotNear', () => {
  const store = new KP.WorldDiffStore({ worldSeed: 4242 });
  const cid = '1,2';
  const item1 = { uid: '4242:1,2:0', type: 'knife' };
  const item2 = { uid: '4242:1,2:1', type: 'canteen' };

  assert.equal(store.applyLoot(cid, [item1, item2]).length, 2);

  store.itemTaken(cid, item1.uid);
  const afterTake = store.applyLoot(cid, [item1, item2]);
  assert.equal(afterTake.length, 1);
  assert.equal(afterTake[0].uid, item2.uid);

  const droppedGun = { uid: 'player_drop_99', type: 'ak47', x: 10, y: 0, z: 12 };
  store.itemDropped(cid, droppedGun);
  const reloaded = store.applyLoot(cid, [item1, item2]);
  assert.equal(reloaded.length, 2);

  store.setDoor(cid, 'door_house_1', true);
  assert.equal(store.getDoor(cid, 'door_house_1'), true);
  store.setContainer(cid, 'chest_1', { items: ['bandage'] });
  assert.deepEqual(store.getContainer(cid, 'chest_1'), { items: ['bandage'] });
  store.saveVehicle('veh_jeep', { x: 50, z: -20, fuel: 85 });
  assert.equal(store.getVehicle('veh_jeep').fuel, 85);

  const snap = store.snapshotNear([cid]);
  assert.ok(snap.chunks[cid]);
  assert.deepEqual(snap.chunks[cid].doors, [['door_house_1', true]]);
  assert.equal(snap.vehicles[0][0], 'veh_jeep');
});

test('HostPersistence: handshake, token validation, duplicate kick, linger and died offline', async () => {
  const sent = [];
  let bodyRemoved = false;
  const persist = new KP.HostPersistence({
    roomId: 'room1',
    worldSeed: '1234',
    rules: { closeDelayMs: 0 },
    hooks: {
      send: (connId, msg) => sent.push({ connId, msg }),
      close: () => {},
      removeBody: () => { bodyRemoved = true; },
      snapshotPlayer: (pid) => KP.createEmptySave({
        playerId: pid,
        worldSeed: '1234',
        pos: { x: 12, y: 1, z: -8 },
        appearance: { characterId: 'swat' }
      })
    }
  });

  await persist.handleHello('conn_1', {
    t: KP.MSG.HELLO,
    playerId: VALID_PID_1,
    token: VALID_TOK_1,
    nick: 'Hero',
    version: 1
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].msg.t, KP.MSG.NEW_CHARACTER);

  persist.onCharacterSpawned(VALID_PID_1);

  // Wrong token denied
  sent.length = 0;
  await persist.handleHello('conn_2', {
    t: KP.MSG.HELLO,
    playerId: VALID_PID_1,
    token: VALID_TOK_2,
    version: 1
  });
  assert.equal(sent[0].msg.t, KP.MSG.RESUME_DENIED);

  // Duplicate tab kicks conn_1 and resumes conn_3 instantly with appearance preserved
  sent.length = 0;
  await persist.handleHello('conn_3', {
    t: KP.MSG.HELLO,
    playerId: VALID_PID_1,
    token: VALID_TOK_1,
    version: 1
  });
  assert.ok(sent.some(s => s.connId === 'conn_1' && s.msg.t === KP.MSG.KICKED_DUPLICATE));
  const resumed = sent.find(s => s.connId === 'conn_3' && s.msg.t === KP.MSG.RESUME_OK);
  assert.ok(resumed);
  assert.equal(resumed.msg.instant, true);
  assert.equal(resumed.msg.save.appearance.characterId, 'swat');

  // Connection lost -> lingering -> died offline
  persist.onConnectionLost('conn_3');
  assert.equal(persist.players.get(VALID_PID_1).status, 'lingering');
  assert.equal(bodyRemoved, false);

  persist.onPlayerDied(VALID_PID_1, { by: 'zombie' });
  sent.length = 0;
  await persist.handleHello('conn_4', {
    t: KP.MSG.HELLO,
    playerId: VALID_PID_1,
    token: VALID_TOK_1,
    version: 1
  });
  assert.equal(sent[0].msg.t, KP.MSG.NEW_CHARACTER);
  assert.equal(sent[0].msg.diedWhileOffline, true);

  persist.closeServer();
  persist.invalidateAll('9999');
  assert.equal(persist.stats().players, 1); // conn_4 connected gets world_reset
});

test('KP.createClientIdentity and createClientSession', () => {
  const id1 = KP.createClientIdentity({ profile: 'test1', storage: null });
  const id2 = KP.createClientIdentity({ profile: 'test2', storage: null });
  assert.ok(id1.playerId);
  assert.ok(id1.token);
  assert.notEqual(id1.playerId, id2.playerId);

  const sent = [];
  let resumed = null;
  const session = KP.createClientSession({
    identity: id1,
    nick: 'Tester',
    autoHeartbeat: false,
    send: (m) => sent.push(m),
    handlers: { onResumeOk: (m) => { resumed = m; } }
  });
  session.start();
  assert.equal(sent[0].t, KP.MSG.HELLO);
  assert.equal(session.receive({ t: 'chat' }), false);
  assert.equal(session.receive({ t: KP.MSG.RESUME_OK, instant: true }), true);
  assert.ok(resumed);
  session.sendReady();
  assert.equal(sent[1].t, KP.MSG.RESUME_READY);
  session.stop();
});

test('Fase 1: HostPersistence splits oversized world snapshots into RESUME_OK + WORLD_BATCH', async () => {
  const world = new KP.WorldDiffStore({ worldSeed: '7777' });
  // Create 20 chunks with ~400 chars each, using a small partChars so splitMessage limit is exceeded if unbatched
  for (let i = 0; i < 20; i++) {
    world.setContainer(`${i},0`, 'locker', { items: ['a'.repeat(180), 'b'.repeat(180)] });
  }
  const sent = [];
  const persist = new KP.HostPersistence({
    roomId: 'bigroom',
    worldSeed: '7777',
    world,
    rules: { partChars: 20, closeDelayMs: 0 }, // maxPayloadChars = floor(20 * 200 * 0.85) = 3400
    hooks: {
      send: (connId, msg) => sent.push({ connId, msg }),
      close: () => {},
      snapshotPlayer: (pid) => KP.createEmptySave({ playerId: pid, worldSeed: '7777', pos: { x: 0, y: 0, z: 0 } })
    }
  });

  await persist.handleHello('conn_a', { t: KP.MSG.HELLO, playerId: VALID_PID_1, token: VALID_TOK_1, nick: 'HostTest', version: 1 });
  persist.onCharacterSpawned(VALID_PID_1);

  sent.length = 0;
  await persist.handleHello('conn_b', { t: KP.MSG.HELLO, playerId: VALID_PID_1, token: VALID_TOK_1, nick: 'HostTest', version: 1 });

  // Reassemble all parts received by conn_b
  const reasm = new KP.Reassembler();
  const decoded = [];
  for (const item of sent) {
    if (item.connId !== 'conn_b') continue;
    if (item.msg.t === KP.MSG.PART) {
      const full = reasm.feed(item.msg);
      if (full) decoded.push(full);
    } else {
      decoded.push(item.msg);
    }
  }
  const resumeMsg = decoded.find((m) => m.t === KP.MSG.RESUME_OK);
  const batchMsgs = decoded.filter((m) => m.t === KP.MSG.WORLD_BATCH);
  assert.ok(resumeMsg, 'RESUME_OK should be delivered without being dropped by splitMessage');
  assert.ok(batchMsgs.length >= 1, 'Overflow chunks should be delivered via WORLD_BATCH');

  const mergedChunks = Object.assign({}, resumeMsg.world.chunks);
  for (const b of batchMsgs) Object.assign(mergedChunks, b.chunks);
  assert.equal(Object.keys(mergedChunks).length, 20, 'All 20 chunk diffs should arrive across RESUME_OK + WORLD_BATCH');
});

test('Fase 1: createClientSession tolerates main-thread stall and supports handshake timeout + retry', () => {
  let fakeNow = 10000;
  const id = KP.createClientIdentity({ profile: 'stall_test', storage: null });
  const sent = [];
  let timedOut = 0;
  let handshakeTimedOut = 0;
  let worldBatches = 0;

  const session = KP.createClientSession({
    identity: id,
    nick: 'StallTester',
    autoHeartbeat: false,
    now: () => fakeNow,
    rules: { heartbeatIntervalMs: 3000, heartbeatTimeoutMs: 10000, handshakeTimeoutMs: 15000 },
    send: (m) => sent.push(m),
    handlers: {
      onTimeout: () => { timedOut++; },
      onHandshakeTimeout: () => { handshakeTimedOut++; },
      onWorldBatch: () => { worldBatches++; }
    }
  });

  session.start();
  assert.equal(sent[0].t, KP.MSG.HELLO);

  // Main thread freezes for 14 seconds (> stallThreshold 7.5s and > heartbeatTimeoutMs 10s)
  fakeNow += 14000;
  session._beat();
  assert.equal(timedOut, 0, 'Main-thread stall must renew lastPong instead of firing false onTimeout');
  assert.equal(handshakeTimedOut, 0, 'Main-thread stall must shift helloSentAt instead of firing false handshake timeout');
  assert.equal(sent[sent.length - 1].t, KP.MSG.PING);

  // Now simulate real handshake timeout (normal 3s beats without reply for >15s)
  for (let i = 0; i < 6; i++) {
    fakeNow += 3000;
    session._beat();
  }
  assert.equal(handshakeTimedOut, 1, 'Normal unresponsive handshake should fire onHandshakeTimeout');

  // Retry sends a fresh HELLO and handles WORLD_BATCH
  sent.length = 0;
  session.retry();
  assert.equal(sent[0].t, KP.MSG.HELLO);
  assert.equal(session.receive({ t: KP.MSG.WORLD_BATCH, chunks: { '0,0': {} } }), true);
  assert.equal(worldBatches, 1);
  session.stop();
});

test('Fase 1: HostPersistence.tick compensates host thread stall without dropping guests', async () => {
  let fakeNow = 50000;
  const persist = new KP.HostPersistence({
    roomId: 'stall_room',
    worldSeed: '999',
    now: () => fakeNow,
    rules: { heartbeatTimeoutMs: 10000, closeDelayMs: 0 },
    hooks: {
      send: () => {},
      close: () => {},
      snapshotPlayer: (pid) => KP.createEmptySave({ playerId: pid, worldSeed: '999', pos: { x: 0, y: 0, z: 0 } })
    }
  });

  await persist.handleHello('conn_guest', { t: KP.MSG.HELLO, playerId: VALID_PID_1, token: VALID_TOK_1, nick: 'Guest', version: 1 });
  persist.onCharacterSpawned(VALID_PID_1);
  assert.equal(persist.statusOf(VALID_PID_1), 'online');

  // Host freezes for 15 seconds during world generation
  fakeNow += 15000;
  persist.tick();
  assert.equal(persist.statusOf(VALID_PID_1), 'online', 'Guest must not be kicked when host thread itself stalled');
});

test('Fase 3: equipment.helmet, equipment.vest, durability and ItemLedger survive reconnect without duplication', async () => {
  const ledger = new KP.ItemLedger();
  const hUid = 'arm_helmet_01';
  const vUid = 'arm_vest_01';
  assert.equal(ledger.move(hUid, KP.LOC.world('0,0'), KP.LOC.player(VALID_PID_1)).ok, true);
  assert.equal(ledger.move(vUid, KP.LOC.world('0,0'), KP.LOC.player(VALID_PID_1)).ok, true);
  // Attempting to loot the same helmet UID twice must fail (anti-duplication)
  assert.equal(ledger.move(hUid, KP.LOC.world('0,0'), KP.LOC.player(VALID_PID_2)).ok, false);

  const sent = [];
  const persist = new KP.HostPersistence({
    roomId: 'armor_persist_room',
    worldSeed: '777',
    ledger,
    rules: { closeDelayMs: 0 },
    hooks: {
      send: (connId, msg) => sent.push({ connId, msg }),
      close: () => {},
      snapshotPlayer: (pid) => ({
        v: 1,
        playerId: pid,
        worldSeed: '777',
        nick: 'Operador',
        alive: true,
        pos: { x: 10, y: 0.2, z: -8 },
        yaw: 1.2,
        stance: 'stand',
        stats: { hp: 180, stamina: 90, activeSlot: 0 },
        equipment: {
          slot_0: 'w_0',
          helmet: hUid,
          vest: vUid
        },
        items: {
          w_0: { type: 'weapon', slot: 0, weaponId: 'tactical_knife', ammoInMag: 0, attachments: {} },
          [hUid]: { type: 'armor', slot: 'helmet', armorId: 'helmet_lv3', durability: 112, maxDurability: 150 },
          [vUid]: { type: 'armor', slot: 'vest', armorId: 'vest_lv2', durability: 87, maxDurability: 130 }
        },
        appearance: { characterId: 'swat' },
        lastSeen: Date.now()
      })
    }
  });

  await persist.handleHello('conn_1', { t: KP.MSG.HELLO, playerId: VALID_PID_1, token: VALID_TOK_1, nick: 'Operador', version: 1 });
  persist.onCharacterSpawned(VALID_PID_1);
  await persist.saveNow(VALID_PID_1);
  persist.onConnectionLost('conn_1');

  sent.length = 0;
  await persist.handleHello('conn_2', { t: KP.MSG.HELLO, playerId: VALID_PID_1, token: VALID_TOK_1, nick: 'Operador', version: 1 });
  const resume = sent.find((s) => s.msg.t === KP.MSG.RESUME_OK);
  assert.ok(resume && resume.msg.save, 'Player must resume with saved armor');
  assert.ok(Object.keys(resume.msg.save.equipment).length <= KP.LIMITS.maxSlots);
  assert.equal(resume.msg.save.equipment.helmet, hUid);
  assert.equal(resume.msg.save.equipment.vest, vUid);
  assert.equal(resume.msg.save.items[hUid].armorId, 'helmet_lv3');
  assert.equal(resume.msg.save.items[hUid].durability, 112);
  assert.equal(resume.msg.save.items[hUid].maxDurability, 150);
  assert.equal(resume.msg.save.items[vUid].armorId, 'vest_lv2');
  assert.equal(resume.msg.save.items[vUid].durability, 87);

  // On death, moving armor from player to corpse frees it for looting by another player
  assert.equal(ledger.move(hUid, KP.LOC.player(VALID_PID_1), KP.LOC.corpse('corpse-' + VALID_PID_1)).ok, true);
  assert.equal(ledger.move(hUid, KP.LOC.corpse('corpse-' + VALID_PID_1), KP.LOC.player(VALID_PID_2)).ok, true);
});


