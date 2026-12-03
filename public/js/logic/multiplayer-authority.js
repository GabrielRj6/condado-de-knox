// Condado de Knox — Domínio: Autoridade PvP no Host, Lag Compensation & Reposição de Loot
// Mantido pelo subagente: multiplayer-sync (ver AGENTS.md)

import { PVP_CONFIG, computeArmorDamage } from "./combat-ballistics.js";

/**
 * Autoridade PvP do Host: valida identidade do atirador, equipe (fogo amigo),
 * estado vivo/conectado, cadência por arma, alcance máximo, deduplicação por shotId+targetId
 * e calcula o dano autoritativo a partir da ficha da arma (impede spoofing de dano ou aplicação dupla).
 */
export function createHostPvpAuthority(weaponCatalog = {}, opts = {}) {
  const maxHistory = Math.max(64, opts.maxShotHistory || 512);
  const processedShotTargets = new Map(); // `${shotId}:${targetId}` -> timestamp
  const lastShotByAttacker = new Map();   // attackerId -> { groupId, atMs }

  const pruneHistory = (nowMs) => {
    if (processedShotTargets.size <= maxHistory) return;
    const cutoff = nowMs - 15000;
    for (const [k, ts] of processedShotTargets.entries()) {
      if (ts < cutoff || processedShotTargets.size > maxHistory) {
        processedShotTargets.delete(k);
      } else {
        break;
      }
    }
  };

  function validateHit(pkt, ctx = {}) {
    const nowMs = Number.isFinite(ctx.nowMs) ? ctx.nowMs : Date.now();
    if (!pkt || typeof pkt !== 'object') return { ok: false, reason: 'invalid_packet' };

    const targetId = String(pkt.targetId || '').trim();
    const attackerId = String(pkt.attackerId || '').trim();
    if (!targetId || !attackerId) return { ok: false, reason: 'missing_ids' };

    // Impede que um cliente envie pvp_hit falsificando attackerId de outro jogador
    if (ctx.senderPlayerId && String(ctx.senderPlayerId) !== attackerId) {
      return { ok: false, reason: 'spoofed_attacker' };
    }

    const isExplosion = !!pkt.isExplosion;
    const isVehicle = !!pkt.isVehicle;
    if (attackerId === targetId && !isExplosion) {
      return { ok: false, reason: 'self_hit' };
    }

    const attacker = ctx.attackerState || null;
    const target = ctx.targetState || null;
    if (attacker && attacker.dead) return { ok: false, reason: 'attacker_dead' };
    if (target && target.dead) return { ok: false, reason: 'target_dead' };

    // Validação autoritativa de equipe no Host (fogo amigo bloqueado)
    if (attacker && target && attacker.teamId && target.teamId && String(attacker.teamId) === String(target.teamId)) {
      return { ok: false, reason: 'friendly_fire' };
    }

    const rawShotId = String(pkt.shotId || '').trim();
    const shotId = rawShotId || `${attackerId}:${pkt.weaponId || 'raw'}:${Math.floor(nowMs / 50)}`;
    const dedupeKey = `${shotId}:${targetId}`;
    if (processedShotTargets.has(dedupeKey)) {
      return { ok: false, reason: 'duplicate_shot' };
    }

    const rawZone = String(pkt.zone || 'torso');
    const GRANULAR_ZONES = new Set(['head', 'neck', 'chest', 'abdomen', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'torso', 'limb']);
    const zone = GRANULAR_ZONES.has(rawZone) ? rawZone : 'torso';

    // Casos especiais: explosão (foguete/granada) ou atropelamento por veículo
    if (isExplosion || isVehicle) {
      const cap = isExplosion ? 320 : 220;
      const clampedDmg = Math.max(1, Math.min(cap, Math.round(Number(pkt.dmg) || 0)));
      processedShotTargets.set(dedupeKey, nowMs);
      pruneHistory(nowMs);
      return {
        ok: true,
        reason: 'ok',
        shotId,
        weaponId: pkt.weaponId || (isExplosion ? 'explosion' : 'vehicle'),
        zone,
        damage: clampedDmg
      };
    }

    const weaponId = String(pkt.weaponId || '').trim();
    const wDef = weaponId ? weaponCatalog[weaponId] : null;
    if (!wDef) {
      return { ok: false, reason: 'unknown_weapon' };
    }

    // Validação de cadência por grupo de disparo (pellets de escopeta compartilham o mesmo shotGroupId)
    const shotGroupId = String(pkt.shotGroupId || shotId.split('#')[0]);
    const prevShot = lastShotByAttacker.get(attackerId);
    const minIntervalMs = Math.max(30, (Number(wDef.delay) || 0.08) * 1000 * 0.52);
    if (prevShot && prevShot.groupId !== shotGroupId && (nowMs - prevShot.atMs) < minIntervalMs) {
      return { ok: false, reason: 'fire_rate_exceeded' };
    }

    // Validação de alcance com compensação de atraso limitada (histórico curto no Host, até 250ms)
    let evalTargetPos = target && target.pos ? target.pos : null;
    let lagCompUsedMs = 0;
    const maxLagCompMs = Math.max(0, Math.min(350, Number(opts.maxLagCompMs) || 250));
    if (ctx.lagCompBuffer && typeof ctx.lagCompBuffer.sampleAt === 'function' && Number.isFinite(pkt.shotAtMs)) {
      const requestedLag = Math.max(0, nowMs - pkt.shotAtMs);
      const clampedLag = Math.min(maxLagCompMs, requestedLag);
      const histPos = ctx.lagCompBuffer.sampleAt(targetId, nowMs - clampedLag);
      if (histPos) {
        evalTargetPos = histPos;
        lagCompUsedMs = Math.round(clampedLag);
      }
    }

    if (attacker && attacker.pos && evalTargetPos && Number.isFinite(wDef.range)) {
      const dx = (evalTargetPos.x || 0) - (attacker.pos.x || 0);
      const dy = (evalTargetPos.y || 0) - (attacker.pos.y || 0);
      const dz = (evalTargetPos.z || 0) - (attacker.pos.z || 0);
      const dist = Math.hypot(dx, dy, dz);
      const maxAllowed = wDef.range * 1.18 + 8.0;
      if (dist > maxAllowed) {
        return { ok: false, reason: 'out_of_range' };
      }
    }

    // Cálculo autoritativo de dano no Host com base na arma, zona e atenuação de penetração (0..1)
    const baseDmg = Math.max(1, Number(wDef.dmg) || 25);
    const zoneMult = wDef.melee
      ? (zone === 'head' ? 2.2 : (zone === 'neck' ? 1.5 : 1.0))
      : (zone === 'head' ? 3.0
        : (zone === 'neck' ? 1.8
          : (zone === 'abdomen' ? 0.95
            : (zone === 'chest' || zone === 'torso' ? 1.0 : 0.75))));
    const rawPenMult = Number.isFinite(pkt.penMult) ? pkt.penMult : 1.0;
    const clampedPenMult = Math.max(0.15, Math.min(1.0, rawPenMult));
    const maxAuthoritative = Math.max(1, Math.round(baseDmg * zoneMult * clampedPenMult));
    const reportedDmg = Number.isFinite(pkt.dmg) && pkt.dmg > 0 ? Math.round(pkt.dmg) : maxAuthoritative;
    // Nunca permite dano acima do teto autoritativo da arma/zona/penetração
    const rawFinalDamage = Math.max(1, Math.min(maxAuthoritative, reportedDmg));

    // Fase 3: Host é a autoridade do cálculo de proteção de capacete/colete
    let finalDamage = rawFinalDamage;
    let armorResult = null;
    if (ctx.targetArmor && typeof ctx.targetArmor === 'object') {
      const ar = computeArmorDamage({
        rawDamage: rawFinalDamage,
        hitZone: zone,
        helmet: ctx.targetArmor.helmet || null,
        vest: ctx.targetArmor.vest || null,
        weaponId,
        ammoType: wDef.ammoType || '',
        isZombie: false
      });
      finalDamage = ar.finalDamage;
      armorResult = ar;
    }

    lastShotByAttacker.set(attackerId, { groupId: shotGroupId, atMs: nowMs });
    processedShotTargets.set(dedupeKey, nowMs);
    pruneHistory(nowMs);

    return {
      ok: true,
      reason: 'ok',
      shotId,
      weaponId,
      zone,
      rawDamage: rawFinalDamage,
      damage: finalDamage,
      armorResult,
      lagCompUsedMs
    };
  }

  return {
    validateHit,
    reset() {
      processedShotTargets.clear();
      lastShotByAttacker.clear();
    }
  };
}

// ============================================================================

/**
 * Histórico curto de posições no Host para compensação de atraso limitada (lag compensation).
 * Mantém amostras com timestamp por entidade e interpola a posição passada no instante do disparo.
 */
export function createLagCompensationBuffer(opts = {}) {
  const maxAgeMs = Math.max(100, Number(opts.maxAgeMs) || 500);
  const maxSamples = Math.max(4, Number(opts.maxSamples) || 24);
  const tracks = new Map(); // entityId -> [{ t, x, y, z }]

  function record(entityId, pos, timestampMs) {
    const id = String(entityId || '').trim();
    if (!id || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const t = Number.isFinite(timestampMs) ? timestampMs : Date.now();
    let arr = tracks.get(id);
    if (!arr) {
      arr = [];
      tracks.set(id, arr);
    }
    const last = arr[arr.length - 1];
    if (last && t <= last.t) {
      last.x = pos.x;
      last.y = Number.isFinite(pos.y) ? pos.y : 0;
      last.z = pos.z;
      last.t = t;
    } else {
      arr.push({ t, x: pos.x, y: Number.isFinite(pos.y) ? pos.y : 0, z: pos.z });
    }
    const cutoff = t - maxAgeMs;
    while (arr.length > maxSamples || (arr.length > 2 && arr[0].t < cutoff)) {
      arr.shift();
    }
  }

  function sampleAt(entityId, targetTimeMs) {
    const id = String(entityId || '').trim();
    const arr = tracks.get(id);
    if (!arr || arr.length === 0) return null;
    const t = Number.isFinite(targetTimeMs) ? targetTimeMs : arr[arr.length - 1].t;
    if (t <= arr[0].t) return { x: arr[0].x, y: arr[0].y, z: arr[0].z };
    const last = arr[arr.length - 1];
    if (t >= last.t) return { x: last.x, y: last.y, z: last.z };
    for (let i = arr.length - 1; i > 0; i--) {
      const b = arr[i];
      const a = arr[i - 1];
      if (t >= a.t && t <= b.t) {
        const span = Math.max(1e-4, b.t - a.t);
        const f = Math.max(0, Math.min(1, (t - a.t) / span));
        return {
          x: a.x + (b.x - a.x) * f,
          y: a.y + (b.y - a.y) * f,
          z: a.z + (b.z - a.z) * f
        };
      }
    }
    return { x: last.x, y: last.y, z: last.z };
  }

  return {
    record,
    sampleAt,
    remove(entityId) { tracks.delete(String(entityId || '').trim()); },
    clear() { tracks.clear(); }
  };
}

/**
 * Gerenciador determinístico de reposição automática de armas, munição, kits médicos e coletes no mapa.
 * Usado pelo Host (e Solo) para garantir que áreas de combate nunca fiquem sem loot.
 */
export function createLootRespawnManager({
  defaultRespawnMs = 75000,
  arenaRespawnMs = 20000
} = {}) {
  const anchors = new Map();
  const uidToAnchor = new Map();

  function registerAnchor({
    anchorId,
    uid = null,
    x = 0,
    y = 0,
    z = 0,
    category = 'any',
    highTier = false,
    chunkKey = null,
    respawnMs = null
  } = {}) {
    if (!anchorId) return null;
    const existing = anchors.get(anchorId);
    const delay = Number.isFinite(respawnMs) && respawnMs > 0
      ? respawnMs
      : (existing ? existing.respawnMs : defaultRespawnMs);
    const rec = {
      anchorId: String(anchorId),
      x: Number(x) || 0,
      y: Number(y) || 0,
      z: Number(z) || 0,
      category: String(category || 'any'),
      highTier: Boolean(highTier),
      chunkKey: chunkKey || null,
      respawnMs: delay,
      activeUid: uid ? String(uid) : null,
      takenAtMs: uid ? null : Date.now(),
      respawnCount: existing ? existing.respawnCount : 0
    };
    if (existing && existing.activeUid && existing.activeUid !== rec.activeUid) {
      uidToAnchor.delete(existing.activeUid);
    }
    anchors.set(rec.anchorId, rec);
    if (rec.activeUid) uidToAnchor.set(rec.activeUid, rec.anchorId);
    return rec;
  }

  function markTaken(uid, nowMs = Date.now()) {
    if (!uid) return false;
    const key = String(uid);
    const anchorId = uidToAnchor.get(key);
    if (!anchorId) return false;
    const rec = anchors.get(anchorId);
    uidToAnchor.delete(key);
    if (!rec) return false;
    rec.activeUid = null;
    rec.takenAtMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    return true;
  }

  function collectDueRespawns(nowMs = Date.now(), playerPositions = [], minClearDist = 4.0) {
    const due = [];
    const players = Array.isArray(playerPositions) ? playerPositions : [];
    const minDistSq = minClearDist * minClearDist;

    for (const rec of anchors.values()) {
      if (rec.activeUid !== null || rec.takenAtMs === null) continue;
      const elapsed = nowMs - rec.takenAtMs;
      if (elapsed < rec.respawnMs) continue;

      let blocked = false;
      if (elapsed < rec.respawnMs * 1.6 && minClearDist > 0) {
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (!p) continue;
          const dx = (p.x || 0) - rec.x;
          const dz = (p.z || 0) - rec.z;
          const dy = Math.abs((p.y || 0) - rec.y);
          if ((dx * dx + dz * dz) < minDistSq && dy < 2.2) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) due.push({ ...rec });
    }
    return due;
  }

  function markRespawned(anchorId, newUid) {
    const rec = anchors.get(String(anchorId));
    if (!rec || !newUid) return false;
    rec.activeUid = String(newUid);
    rec.takenAtMs = null;
    rec.respawnCount += 1;
    uidToAnchor.set(rec.activeUid, rec.anchorId);
    return true;
  }

  function removeChunkAnchors(chunkKey) {
    if (!chunkKey) return 0;
    let removed = 0;
    for (const [id, rec] of anchors.entries()) {
      if (rec.chunkKey === chunkKey) {
        if (rec.activeUid) uidToAnchor.delete(rec.activeUid);
        anchors.delete(id);
        removed++;
      }
    }
    return removed;
  }

  function clear() {
    anchors.clear();
    uidToAnchor.clear();
  }

  function getStats() {
    let active = 0;
    let pending = 0;
    for (const rec of anchors.values()) {
      if (rec.activeUid !== null) active++;
      else pending++;
    }
    return { total: anchors.size, active, pending, defaultRespawnMs, arenaRespawnMs };
  }

  return {
    registerAnchor,
    markTaken,
    collectDueRespawns,
    markRespawned,
    removeChunkAnchors,
    clear,
    getStats,
    defaultRespawnMs,
    arenaRespawnMs
  };
}

/**
 * Resolve dano e morte PvP de forma autoritativa no Host mesmo quando o alvo está em Alt-Tab
 * ou com o menu F1 aberto (evitando o bug de invencibilidade enquanto a aba está pausada).
 */
export function applyAuthoritativePvpDamage(targetState, damage, opts = {}) {
  const dmg = Math.max(0, Math.round(Number(damage) || 0));
  const maxHp = Math.max(1, Number(targetState?.maxHp) || 200);
  const curHp = Number.isFinite(targetState?.hp) ? targetState.hp : maxHp;
  const alreadyDead = Boolean(targetState?.dead) || curHp <= 0;

  if (alreadyDead) {
    return {
      applied: false,
      prevHp: 0,
      hp: 0,
      dead: true,
      justDied: false,
      deathStyle: targetState?.deathStyle || null
    };
  }
  if (dmg <= 0) {
    return {
      applied: false,
      prevHp: curHp,
      hp: curHp,
      dead: false,
      justDied: false,
      deathStyle: null
    };
  }

  const nextHp = Math.max(0, curHp - dmg);
  const dead = nextHp <= 0;
  return {
    applied: true,
    prevHp: curHp,
    hp: nextHp,
    dead,
    justDied: dead,
    deathStyle: dead ? (opts.deathStyle || 'crumple') : null
  };
}
