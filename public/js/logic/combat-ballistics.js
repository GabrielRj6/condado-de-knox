// Condado de Knox — Domínio: Combate, Balística, Penetração, Ótica, Hitboxes & Blindagem
// Mantido pelo subagente: combat-ballistics (ver AGENTS.md)

import { packSpatialCellKey } from './zombie-ai.js';

export const PVP_CONFIG = {
  hitFeedbackOnPlayers: false,
  hitFeedbackOnZombies: true,
  showRemoteBloodOnHit: false
};

export const VEHICLE_SHOOTING = {
  motorcycle: {
    driver: false,
    passenger: true,
    passengerArc: { yaw: 160, pitchUp: 35, pitchDown: 40 }
  },
  car: {
    driver: false,
    passenger: true,
    passengerArc: { yaw: 120, pitchUp: 30, pitchDown: 30 }
  }
};

function _normalizeAngleRad(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**

* Restringe ângulos de mira de ocupantes de veículos (garupa de moto / passageiro de carro)
 * em espaço do mundo, respeitando VEHICLE_SHOOTING sem nunca entortar o tronco ou acumular pitch.
 */
export function clampVehicleAimAngles(isMoto, seatIdx, vehYaw, rawYaw, rawPitch, cfg = VEHICLE_SHOOTING) {
  const rules = isMoto ? (cfg.motorcycle || VEHICLE_SHOOTING.motorcycle) : (cfg.car || VEHICLE_SHOOTING.car);
  const canShoot = seatIdx === 0 ? !!rules.driver : !!rules.passenger;
  const arc = rules.passengerArc || { yaw: 140, pitchUp: 35, pitchDown: 35 };

  const deg2rad = Math.PI / 180;
  const maxUp = (arc.pitchUp || 35) * deg2rad;
  const maxDown = (arc.pitchDown || 35) * deg2rad;
  const clampedPitch = Math.max(-maxDown, Math.min(maxUp, rawPitch));

  // Em moto (garupa), arco centrado para trás/laterais ou 160° em cada lado; em carro, focado para o lado da janela
  let centerYaw = vehYaw;
  if (!isMoto && seatIdx > 0) {
    // Assentos ímpares = lado direito (-PI/2), pares > 0 = lado esquerdo (+PI/2)
    const sideSign = (seatIdx % 2 === 1) ? -1 : 1;
    centerYaw = vehYaw + sideSign * (Math.PI * 0.5);
  }
  const halfYawRad = Math.min(Math.PI, ((arc.yaw || 140) * deg2rad));
  const relYaw = _normalizeAngleRad(rawYaw - centerYaw);
  const clampedRelYaw = Math.max(-halfYawRad, Math.min(halfYawRad, relYaw));
  const clampedYaw = _normalizeAngleRad(centerYaw + clampedRelYaw);

  return {
    canShoot,
    yaw: clampedYaw,
    pitch: clampedPitch,
    clamped: Math.abs(relYaw - clampedRelYaw) > 0.001 || Math.abs(rawPitch - clampedPitch) > 0.001
  };
}

/**
 * Recuperação por mola criticamente amortecida para o offset de recuo.
 * Separa aimBase (onde o jogador mira) de recoilOffset (que sempre retorna a 0).
 */
export function stepSpringRecoil(recoilState, dt) {
  const safeDt = Math.min(0.05, Math.max(0, dt || 0));
  if (!recoilState || safeDt <= 0) return recoilState;
  const decayPitch = Math.exp(-(recoilState.recovery || 11.5) * safeDt);
  const decayYaw = Math.exp(-(recoilState.yawRecovery || 13.0) * safeDt);
  const decayKick = Math.exp(-16.0 * safeDt);

  recoilState.pitch = (recoilState.pitch || 0) * decayPitch;
  recoilState.yaw = (recoilState.yaw || 0) * decayYaw;
  recoilState.kick = (recoilState.kick || 0) * decayKick;
  recoilState.posZ = (recoilState.posZ || 0) * Math.exp(-18.0 * safeDt);
  recoilState.roll = (recoilState.roll || 0) * Math.exp(-14.0 * safeDt);

  if (Math.abs(recoilState.pitch) < 0.0002) recoilState.pitch = 0;
  if (Math.abs(recoilState.yaw) < 0.0002) recoilState.yaw = 0;
  if (Math.abs(recoilState.kick) < 0.0002) recoilState.kick = 0;
  if (Math.abs(recoilState.posZ) < 0.0001) recoilState.posZ = 0;
  if (Math.abs(recoilState.roll) < 0.0002) recoilState.roll = 0;
  return recoilState;
}

/**
 * Seleciona 1 entre 6 variantes contextuais de animação de morte (0..5) conforme
 * zona de impacto, tipo de arma, direção do disparo e semente determinística:
 *  0 = Headshot / queda seca para trás
 *  1 = Colapso frontal de joelhos (de bruços)
 *  2 = Giro lateral direito (flanco)
 *  3 = Giro lateral esquerdo (flanco oposto)
 *  4 = Empurrão forte / arremesso curto (espingarda/sniper)
 *  5 = Tropeço por tiro nas pernas
 */
export function selectContextualDeathStyle(hitZone = 'torso', opts = {}) {
  const { isShotgun = false, isSniper = false, isMelee = false, impactSideDot = 0, seed = 1 } = opts;
  const r = Math.abs(Math.floor(seed)) % 100;
  if (isShotgun || (isSniper && hitZone !== 'limb')) return 4;
  if (hitZone === 'head') return (r < 75) ? 0 : 1;
  if (hitZone === 'limb') return 5;
  if (isMelee) return (r < 60) ? 1 : 2;
  if (impactSideDot > 0.42) return 2;
  if (impactSideDot < -0.42) return 3;
  return r % 4; // 0, 1, 2 ou 3
}

/**
 * Calcula queda balística vertical (metros) em função da distância, zeroing e velocidade inicial.
 * Retorna o deslocamento Y real da bala em relação à linha de visada zerada.
 */
export function computeBallisticDrop(distMeters, zeroingMeters = 100, muzzleVelocity = 820, gravity = 9.81) {
  const d = Math.max(0, Number(distMeters) || 0);
  const z = Math.max(25, Number(zeroingMeters) || 100);
  const v = Math.max(120, Number(muzzleVelocity) || 820);
  const t = d / v;
  const tz = z / v;
  // Ângulo de elevação do zeroing compensa exatamente a queda em dist === zeroingMeters
  const dropAtD = 0.5 * gravity * t * t;
  const dropAtZ = 0.5 * gravity * tz * tz;
  const zeroComp = dropAtZ * (d / z);
  return zeroComp - dropAtD; // 0 em d===z, negativo (cai) além do zeroing
}

/**
 * Mede separadamente a lente ocular (traseira, menor X) e a lente objetiva (frontal, maior X)
 * de uma luneta em espaço local do OBJ (+X = cano), evitando que o raio maior da objetiva
 * recorte o tubo central ou o aro ocular traseiro.
 */
export function computeScopePupilMetrics(glassPoints, opts = {}) {
  const pupilRatio = Number.isFinite(opts.pupilRatio) ? opts.pupilRatio : 0.88;
  if (!Array.isArray(glassPoints) || glassPoints.length === 0) {
    return null;
  }

  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < glassPoints.length; i++) {
    const p = glassPoints[i];
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;

  const spanX = maxX - minX;
  const splitTwoLenses = spanX > 0.05;
  const midX = (minX + maxX) * 0.5;

  const measureGroup = (pts) => {
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, xSum = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      xSum += p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
      if (p[2] < z0) z0 = p[2];
      if (p[2] > z1) z1 = p[2];
    }
    const cy = (y0 + y1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const radius = Math.min(y1 - y0, z1 - z0) * 0.5;
    return { x: xSum / pts.length, y: cy, z: cz, radius };
  };

  let rear = null;
  let front = null;
  if (splitTwoLenses) {
    const rearPts = [];
    const frontPts = [];
    for (let i = 0; i < glassPoints.length; i++) {
      const p = glassPoints[i];
      if (!p || !Number.isFinite(p[0])) continue;
      if (p[0] <= midX) rearPts.push(p);
      else frontPts.push(p);
    }
    if (rearPts.length > 0) rear = measureGroup(rearPts);
    if (frontPts.length > 0) front = measureGroup(frontPts);
  }

  if (!rear || !front) {
    const all = measureGroup(glassPoints.filter(p => p && Number.isFinite(p[0])));
    rear = rear || all;
    front = front || all;
  }

  const limitingRadius = Math.max(0.002, Math.min(rear.radius, front.radius));
  const maxAllowedRadius = Number.isFinite(opts.maxTubeRadius) && opts.maxTubeRadius > 0
    ? Math.min(limitingRadius, opts.maxTubeRadius * 0.94)
    : limitingRadius;
  const pupilRadius = Math.max(0.002, maxAllowedRadius * pupilRatio);

  return {
    centerX: rear.x,
    centerY: rear.y,
    centerZ: rear.z,
    frontCenterX: front.x,
    frontCenterY: front.y,
    frontCenterZ: front.z,
    rearRadius: rear.radius,
    frontRadius: front.radius,
    pupilRadius
  };
}

/**
 * Percorre em O(N) via 2D DDA (Amanatides-Woo) todas as células da grade espacial interceptadas
 * por um raio (ox, oz) + t*(dx, dz) até maxDist, independente da distância de renderização gráfica.
 * Retorna chaves empacotadas compatíveis com packSpatialCellKey(gx, gz).
 */
export function collectGridCellsAlongRay(ox, oz, dx, dz, maxDist, cellSize = 32, padCells = 0) {
  const safeCell = Math.max(1, Number(cellSize) || 32);
  const safeDist = Math.max(0, Number(maxDist) || 0);
  const hLen = Math.hypot(dx, dz);

  let gx = Math.floor(ox / safeCell);
  let gz = Math.floor(oz / safeCell);
  const out = [];
  const seen = padCells > 0 ? new Set() : null;

  const pushCell = (cx, cz) => {
    if (padCells <= 0) {
      out.push(packSpatialCellKey(cx, cz));
      return;
    }
    for (let px = -padCells; px <= padCells; px++) {
      for (let pz = -padCells; pz <= padCells; pz++) {
        const k = packSpatialCellKey(cx + px, cz + pz);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(k);
        }
      }
    }
  };

  pushCell(gx, gz);
  if (safeDist <= 1e-4 || hLen <= 1e-6) return out;

  const rdx = dx / hLen;
  const rdz = dz / hLen;
  const horizDist = safeDist * Math.min(1, hLen);

  const stepX = rdx >= 0 ? 1 : -1;
  const stepZ = rdz >= 0 ? 1 : -1;
  const tDeltaX = Math.abs(rdx) > 1e-8 ? Math.abs(safeCell / rdx) : Infinity;
  const tDeltaZ = Math.abs(rdz) > 1e-8 ? Math.abs(safeCell / rdz) : Infinity;

  const nextBoundX = (gx + (stepX > 0 ? 1 : 0)) * safeCell;
  const nextBoundZ = (gz + (stepZ > 0 ? 1 : 0)) * safeCell;
  let tMaxX = Math.abs(rdx) > 1e-8 ? (nextBoundX - ox) / rdx : Infinity;
  let tMaxZ = Math.abs(rdz) > 1e-8 ? (nextBoundZ - oz) / rdz : Infinity;

  const maxSteps = Math.min(256, Math.ceil(horizDist / safeCell) * 3 + 4);
  let t = 0;
  for (let s = 0; s < maxSteps; s++) {
    if (tMaxX < tMaxZ) {
      t = tMaxX;
      if (t > horizDist) break;
      gx += stepX;
      tMaxX += tDeltaX;
    } else {
      t = tMaxZ;
      if (t > horizDist) break;
      gz += stepZ;
      tMaxZ += tDeltaZ;
    }
    pushCell(gx, gz);
  }
  return out;
}

/**
 * Classifica o material físico de cobertura balística para cálculo realista de penetração.
 */
export function classifyCoverMaterial(surface, opts = {}) {
  if (opts.isGlass) return 'glass';
  if (opts.isDoor) return 'wood';
  const s = String(surface || 'concrete').toLowerCase();
  if (s === 'grass' || s === 'dirt' || s === 'asphalt' || s === 'terrain' || s === 'road' || s === 'ground') return 'ground';
  if (s.includes('glass') || s.includes('window')) return 'glass';
  if (s.includes('foliage') || s.includes('leaf') || s.includes('leaves') || s.includes('bush')) return 'foliage';
  if (s.includes('wood') || s.includes('plank') || s.includes('fence') || s.includes('timber') || s.includes('door')) return 'wood';
  if (s.includes('drywall') || s.includes('plaster') || s.includes('stucco') || s.includes('gypsum')) return 'plaster';
  if (s.includes('metal') || s.includes('steel') || s.includes('iron') || s.includes('vehicle') || s.includes('armor')) return 'metal';
  return 'concrete';
}

/**
 * Calcula penetração balística por material e espessura real (metros) entre entrada e saída.
 * - Vidro atravessa com custo zero;
 * - Madeira fina/porta (<= 0.20m) é vazada por 5.56 / 7.62 / .308 / .50;
 * - Concreto grosso (> 0.45m) para calibres comuns;
 * - Metal grosso exige poder antimaterial (.50 BMG).
 */
export function computePenetrationStep({
  surface = 'concrete',
  thicknessM = 0.25,
  penPower = 0,
  currentDmg = 0,
  isHeavySniper = false,
  isDoor = false,
  isGlass = false,
  normalY = 0
} = {}) {
  const materialClass = classifyCoverMaterial(surface, { isDoor, isGlass });
  const thick = Math.max(0.02, Math.min(4.0, Number.isFinite(thicknessM) ? thicknessM : 0.25));

  if (materialClass === 'glass') {
    return {
      penetrated: true,
      remainingPen: penPower,
      nextDmg: Math.max(1, currentDmg * 0.96),
      cost: 0,
      materialClass
    };
  }

  if (materialClass === 'ground' || normalY > 0.78) {
    return {
      penetrated: false,
      remainingPen: 0,
      nextDmg: 0,
      cost: Infinity,
      materialClass: 'ground'
    };
  }

  let cost = 2.0;
  let dmgRetain = 0.55;

  if (materialClass === 'foliage') {
    cost = 0.20;
    dmgRetain = 0.92;
  } else if (materialClass === 'wood') {
    cost = 0.55 + thick * 1.45;
    dmgRetain = Math.max(0.45, Math.min(0.84, 0.84 - thick * 0.45));
  } else if (materialClass === 'plaster') {
    cost = 0.70 + thick * 1.90;
    dmgRetain = Math.max(0.40, Math.min(0.78, 0.78 - thick * 0.55));
  } else if (materialClass === 'concrete') {
    cost = 1.45 + thick * 3.60;
    dmgRetain = Math.max(0.24, Math.min(isHeavySniper ? 0.72 : 0.56, (isHeavySniper ? 0.72 : 0.56) - thick * 0.55));
  } else if (materialClass === 'metal') {
    cost = 1.75 + thick * 4.50;
    dmgRetain = Math.max(0.20, Math.min(isHeavySniper ? 0.68 : 0.50, (isHeavySniper ? 0.68 : 0.50) - thick * 0.60));
  }

  if (penPower < cost || currentDmg <= 1) {
    return {
      penetrated: false,
      remainingPen: 0,
      nextDmg: 0,
      cost,
      materialClass
    };
  }

  const nextPen = Math.max(0, +(penPower - cost).toFixed(3));
  const nextDmg = Math.max(1, currentDmg * dmgRetain);
  return {
    penetrated: true,
    remainingPen: nextPen,
    nextDmg,
    cost,
    materialClass
  };
}

// ============================================================================
// ATUALIZAÇÃO 7 — FASE 2: BALÍSTICA, HITBOXES EM CÁPSULAS NOS OSSOS & LAG COMP
// ============================================================================

export const REQUIRED_RIG_BONES = Object.freeze([
  'head',
  'chest',
  'abdomen',
  'upperArmL',
  'lowerArmL',
  'upperArmR',
  'lowerArmR',
  'upperLegL',
  'lowerLegL',
  'upperLegR',
  'lowerLegR'
]);

/**
 * Valida o mapa de ossos de um modelo humanóide (jogador ou zumbi).
 * Nunca falha em silêncio: retorna lista explícita de ossos obrigatórios ausentes.
 */
export function validateRigBoneMap(bones, modelId = 'unknown') {
  const b = bones && typeof bones === 'object' ? bones : {};
  const missing = [];
  const warnings = [];
  const has = (k) => Boolean(b[k]);

  if (!has('head')) missing.push('head');
  if (!has('chest') && !has('torso') && !has('spine')) missing.push('chest');
  if (!has('abdomen') && !has('hips') && !has('body') && !has('spine')) missing.push('abdomen');
  if (!has('neck')) warnings.push('neck (fallback interpolado chest->head)');

  for (const k of ['upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR', 'upperLegL', 'lowerLegL', 'upperLegR', 'lowerLegR']) {
    if (!has(k)) missing.push(k);
  }

  return {
    valid: missing.length === 0,
    modelId: String(modelId || 'unknown'),
    missing,
    warnings
  };
}

/**
 * Interseção exata entre segmento [A -> B] e esfera (C, radius).
 * Retorna o primeiro contato t ∈ [0, 1], ponto de impacto, normal e distância ao longo do segmento.
 */
export function intersectSegmentSphere(ax, ay, az, bx, by, bz, cx, cy, cz, radius) {
  const r = Number(radius);
  if (!(r > 0)) return null;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const segLenSq = dx * dx + dy * dy + dz * dz;
  const fx = ax - cx;
  const fy = ay - cy;
  const fz = az - cz;

  if (segLenSq < 1e-12) {
    const d2 = fx * fx + fy * fy + fz * fz;
    if (d2 > r * r) return null;
    const d = Math.sqrt(d2) || 1;
    return { t: 0, dist: 0, point: { x: ax, y: ay, z: az }, normal: { x: fx / d, y: fy / d, z: fz / d } };
  }

  const a = segLenSq;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = (fx * fx + fy * fy + fz * fz) - r * r;

  // Origem já dentro da esfera
  if (c <= 0) {
    const d = Math.sqrt(fx * fx + fy * fy + fz * fz);
    const inv = d > 1e-6 ? 1 / d : 0;
    return {
      t: 0,
      dist: 0,
      point: { x: ax, y: ay, z: az },
      normal: d > 1e-6 ? { x: fx * inv, y: fy * inv, z: fz * inv } : { x: 0, y: 1, z: 0 }
    };
  }

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t = (-b - sqrtD) / (2 * a);
  if (t < 0 || t > 1) return null;

  const px = ax + dx * t;
  const py = ay + dy * t;
  const pz = az + dz * t;
  const nx = (px - cx) / r;
  const ny = (py - cy) / r;
  const nz = (pz - cz) / r;
  return {
    t,
    dist: Math.sqrt(segLenSq) * t,
    point: { x: px, y: py, z: pz },
    normal: { x: nx, y: ny, z: nz }
  };
}

/**
 * Interseção exata entre segmento de bala [A -> B] e cápsula definida por eixo [P0 -> P1] e raio R.
 * Trata cilindro infinito limitado + hemisférios das pontas + caso degenerado (esfera).
 * Garante que projéteis rápidos nunca atravessem alvos finos em frames longos.
 */
export function intersectSegmentCapsule(ax, ay, az, bx, by, bz, p0x, p0y, p0z, p1x, p1y, p1z, radius) {
  const r = Number(radius);
  if (!(r > 0)) return null;

  const ux = p1x - p0x;
  const uy = p1y - p0y;
  const uz = p1z - p0z;
  const uLenSq = ux * ux + uy * uy + uz * uz;
  if (uLenSq < 1e-10) {
    return intersectSegmentSphere(ax, ay, az, bx, by, bz, p0x, p0y, p0z, r);
  }

  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const segLenSq = dx * dx + dy * dy + dz * dz;
  if (segLenSq < 1e-12) {
    // Ponto A contra segmento P0->P1
    const s = Math.max(0, Math.min(1, ((ax - p0x) * ux + (ay - p0y) * uy + (az - p0z) * uz) / uLenSq));
    const qx = p0x + ux * s, qy = p0y + uy * s, qz = p0z + uz * s;
    const vx = ax - qx, vy = ay - qy, vz = az - qz;
    const d2 = vx * vx + vy * vy + vz * vz;
    if (d2 > r * r) return null;
    const d = Math.sqrt(d2);
    return {
      t: 0,
      dist: 0,
      point: { x: ax, y: ay, z: az },
      normal: d > 1e-6 ? { x: vx / d, y: vy / d, z: vz / d } : { x: 0, y: 1, z: 0 }
    };
  }

  let best = null;
  const consider = (cand) => {
    if (!cand) return;
    if (!best || cand.t < best.t) best = cand;
  };

  // Verifica se o ponto inicial A já está dentro da cápsula
  const s0 = Math.max(0, Math.min(1, ((ax - p0x) * ux + (ay - p0y) * uy + (az - p0z) * uz) / uLenSq));
  const c0x = p0x + ux * s0, c0y = p0y + uy * s0, c0z = p0z + uz * s0;
  const initDx = ax - c0x, initDy = ay - c0y, initDz = az - c0z;
  const initD2 = initDx * initDx + initDy * initDy + initDz * initDz;
  if (initD2 <= r * r) {
    const d = Math.sqrt(initD2);
    return {
      t: 0,
      dist: 0,
      point: { x: ax, y: ay, z: az },
      normal: d > 1e-6 ? { x: initDx / d, y: initDy / d, z: initDz / d } : { x: 0, y: 1, z: 0 }
    };
  }

  // 1) Interseção com a superfície cilíndrica finita entre s ∈ [0, 1]
  const uLen = Math.sqrt(uLenSq);
  const wx = ux / uLen, wy = uy / uLen, wz = uz / uLen;
  const mx = ax - p0x, my = ay - p0y, mz = az - p0z;

  const dDotW = dx * wx + dy * wy + dz * wz;
  const mDotW = mx * wx + my * wy + mz * wz;

  const dPerpX = dx - dDotW * wx;
  const dPerpY = dy - dDotW * wy;
  const dPerpZ = dz - dDotW * wz;

  const mPerpX = mx - mDotW * wx;
  const mPerpY = my - mDotW * wy;
  const mPerpZ = mz - mDotW * wz;

  const qa = dPerpX * dPerpX + dPerpY * dPerpY + dPerpZ * dPerpZ;
  const qb = 2 * (mPerpX * dPerpX + mPerpY * dPerpY + mPerpZ * dPerpZ);
  const qc = (mPerpX * mPerpX + mPerpY * mPerpY + mPerpZ * mPerpZ) - r * r;

  if (qa > 1e-12) {
    const disc = qb * qb - 4 * qa * qc;
    if (disc >= 0) {
      const t = (-qb - Math.sqrt(disc)) / (2 * qa);
      if (t >= 0 && t <= 1) {
        const sProj = mDotW + t * dDotW;
        if (sProj >= 0 && sProj <= uLen) {
          const px = ax + dx * t;
          const py = ay + dy * t;
          const pz = az + dz * t;
          const cx = p0x + wx * sProj;
          const cy = p0y + wy * sProj;
          const cz = p0z + wz * sProj;
          consider({
            t,
            dist: Math.sqrt(segLenSq) * t,
            point: { x: px, y: py, z: pz },
            normal: { x: (px - cx) / r, y: (py - cy) / r, z: (pz - cz) / r }
          });
        }
      }
    }
  }

  // 2) Hemisférios das extremidades P0 e P1
  consider(intersectSegmentSphere(ax, ay, az, bx, by, bz, p0x, p0y, p0z, r));
  consider(intersectSegmentSphere(ax, ay, az, bx, by, bz, p1x, p1y, p1z, r));

  return best;
}

const ZONE_PRIORITY = Object.freeze({
  head: 0,
  neck: 1,
  chest: 2,
  abdomen: 3,
  leftArm: 4,
  rightArm: 4,
  leftLeg: 5,
  rightLeg: 5
});

export function toCoarseHitZone(zone) {
  if (zone === 'head') return 'head';
  if (zone === 'neck' || zone === 'chest' || zone === 'abdomen' || zone === 'torso') return 'torso';
  return 'limb';
}

function _lerpPt(a, b, f) {
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f
  };
}

function _offsetAlong(from, to, extraLen) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return { x: to.x, y: to.y + extraLen, z: to.z };
  const s = extraLen / len;
  return { x: to.x + dx * s, y: to.y + dy * s, z: to.z + dz * s };
}

/**
 * Constrói cápsulas/esferas anatômicas presas aos ossos do modelo em coordenadas de mundo.
 * Mesma regra unificada para zumbis (todas variantes/escalas/poses) e jogadores (em pé, agachado, deitado).
 * Cabeça sempre conta como 'head' mesmo com capacete (proteção entra só no cálculo de dano).
 */
export function buildHumanoidHitboxCapsules(bonePos, opts = {}) {
  const bp = bonePos && typeof bonePos === 'object' ? bonePos : null;
  if (!bp) return [];
  const scale = Math.max(0.45, Math.min(3.5, Number(opts.scale) || 1.0));
  const isBrute = opts.archetype === 2 || opts.variant === 'brute' || opts.variant === 'giant';
  const widthMult = isBrute ? 1.14 : 1.0;

  const capsules = [];
  const pushCap = (zone, p0, p1, radius) => {
    if (!p0 || !p1) return;
    if (!Number.isFinite(p0.x) || !Number.isFinite(p1.x)) return;
    capsules.push({
      zone,
      coarseZone: toCoarseHitZone(zone),
      p0: { x: p0.x, y: p0.y, z: p0.z },
      p1: { x: p1.x, y: p1.y, z: p1.z },
      radius: Math.max(0.03, radius)
    });
  };

  const hips = bp.hips || bp.body || bp.abdomen;
  const abdomen = bp.abdomen || bp.spine || hips;
  const chest = bp.chest || bp.torso || bp.spine || abdomen;
  const head = bp.head;
  const neck = bp.neck || (chest && head ? _lerpPt(chest, head, 0.58) : null);

  // 1) Cabeça: cápsula curta do topo do pescoço até o crânio (cobre rosto, queixo e topo da cabeça)
  if (head) {
    const refBase = neck || chest || { x: head.x, y: head.y - 0.16 * scale, z: head.z };
    const headBase = _offsetAlong(refBase, head, 0.02 * scale);
    const headCrown = _offsetAlong(refBase, head, 0.155 * scale);
    pushCap('head', headBase, headCrown, 0.132 * scale * (isBrute ? 1.06 : 1.0));
  }

  // 2) Pescoço (desprotegido por capacete e colete)
  if (neck && head) {
    const neckBot = chest ? _lerpPt(chest, neck, 0.45) : neck;
    const neckTop = _lerpPt(neck, head, 0.72);
    pushCap('neck', neckBot, neckTop, 0.068 * scale * widthMult);
  }

  // 3) Tórax (protegido por colete lv1/lv2/lv3)
  if (chest && (neck || head)) {
    const upperRef = neck || head;
    const chestBot = abdomen ? _lerpPt(abdomen, chest, 0.40) : chest;
    const chestTop = _lerpPt(chest, upperRef, 0.62);
    pushCap('chest', chestBot, chestTop, 0.175 * scale * widthMult);
  }

  // 4) Abdômen (protegido por colete lv2/lv3)
  if (hips && chest) {
    const abdTop = abdomen ? _lerpPt(abdomen, chest, 0.35) : _lerpPt(hips, chest, 0.55);
    pushCap('abdomen', hips, abdTop, 0.158 * scale * widthMult);
  }

  // 5) Braços (desprotegidos)
  if (bp.upperArmL && bp.lowerArmL) {
    pushCap('leftArm', bp.upperArmL, bp.lowerArmL, 0.072 * scale * widthMult);
    const handL = bp.leftHand || _offsetAlong(bp.upperArmL, bp.lowerArmL, 0.24 * scale);
    pushCap('leftArm', bp.lowerArmL, handL, 0.064 * scale * widthMult);
  }
  if (bp.upperArmR && bp.lowerArmR) {
    pushCap('rightArm', bp.upperArmR, bp.lowerArmR, 0.072 * scale * widthMult);
    const handR = bp.rightHand || _offsetAlong(bp.upperArmR, bp.lowerArmR, 0.24 * scale);
    pushCap('rightArm', bp.lowerArmR, handR, 0.064 * scale * widthMult);
  }

  // 6) Pernas (desprotegidas; acerto em zumbi dispara legHit/rastejar)
  if (bp.upperLegL && bp.lowerLegL) {
    pushCap('leftLeg', bp.upperLegL, bp.lowerLegL, 0.088 * scale * widthMult);
    const footL = bp.footL || _offsetAlong(bp.upperLegL, bp.lowerLegL, 0.38 * scale);
    pushCap('leftLeg', bp.lowerLegL, footL, 0.074 * scale * widthMult);
  }
  if (bp.upperLegR && bp.lowerLegR) {
    pushCap('rightLeg', bp.upperLegR, bp.lowerLegR, 0.088 * scale * widthMult);
    const footR = bp.footR || _offsetAlong(bp.upperLegR, bp.lowerLegR, 0.38 * scale);
    pushCap('rightLeg', bp.lowerLegR, footR, 0.074 * scale * widthMult);
  }

  return capsules;
}

/**
 * Testa um segmento de bala [segStart -> segEnd] contra todas as cápsulas de um alvo.
 * Vale o primeiro contato; em empate técnico (< 1.5 cm), prioriza cabeça > pescoço > tórax > abdômen > membros.
 */
export function resolveSegmentHitboxes(segStart, segEnd, capsules, opts = {}) {
  if (!segStart || !segEnd || !Array.isArray(capsules) || capsules.length === 0) return null;
  const maxT = Number.isFinite(opts.maxT) ? opts.maxT : 1.0;
  const tieEpsM = Number.isFinite(opts.tieEpsM) ? opts.tieEpsM : 0.015;

  let best = null;
  for (let i = 0; i < capsules.length; i++) {
    const cap = capsules[i];
    const hit = intersectSegmentCapsule(
      segStart.x, segStart.y, segStart.z,
      segEnd.x, segEnd.y, segEnd.z,
      cap.p0.x, cap.p0.y, cap.p0.z,
      cap.p1.x, cap.p1.y, cap.p1.z,
      cap.radius
    );
    if (!hit || hit.t > maxT) continue;
    const prio = ZONE_PRIORITY[cap.zone] ?? 9;
    if (!best) {
      best = { ...hit, zone: cap.zone, coarseZone: cap.coarseZone, capsuleIndex: i, _prio: prio };
    } else if (hit.dist < best.dist - tieEpsM) {
      best = { ...hit, zone: cap.zone, coarseZone: cap.coarseZone, capsuleIndex: i, _prio: prio };
    } else if (Math.abs(hit.dist - best.dist) <= tieEpsM && prio < best._prio) {
      best = { ...hit, zone: cap.zone, coarseZone: cap.coarseZone, capsuleIndex: i, _prio: prio };
    }
  }
  if (!best) return null;
  delete best._prio;
  return best;
}

/**
 * Avalia o ponto exato na trajetória balística a uma distância d (metros) com zeragem em zeroingMeters.
 * Em d === zeroingMeters, o desvio vertical em relação à linha do retículo é exatamente 0.0m.
 */
export function evaluateBallisticPointAtDist(origin, aimDir, distMeters, zeroingMeters = 100, muzzleVelocity = 820, gravity = 9.81) {
  const d = Math.max(0, Number(distMeters) || 0);
  const len = Math.hypot(aimDir.x, aimDir.y, aimDir.z) || 1;
  const dx = aimDir.x / len;
  const dy = aimDir.y / len;
  const dz = aimDir.z / len;
  const dropY = computeBallisticDrop(d, zeroingMeters, muzzleVelocity, gravity);
  return {
    x: origin.x + dx * d,
    y: origin.y + dy * d + dropY,
    z: origin.z + dz * d,
    dropY
  };
}

/**
 * Gera os segmentos lineares consecutivos da trajetória balística com gravidade e zeragem da luneta.
 * Armas curtas sem queda relevante (ou muzzleVelocity <= 0) geram 1 único segmento reto.
 */
export function computeBallisticTrajectorySegments(origin, aimDir, opts = {}) {
  const maxRange = Math.max(1, Number(opts.maxRange) || 160);
  const useGravity = opts.useGravity !== false && Number(opts.muzzleVelocity) > 0;
  const len = Math.hypot(aimDir.x, aimDir.y, aimDir.z) || 1;
  const dir = { x: aimDir.x / len, y: aimDir.y / len, z: aimDir.z / len };

  if (!useGravity) {
    return [{
      start: { x: origin.x, y: origin.y, z: origin.z },
      end: { x: origin.x + dir.x * maxRange, y: origin.y + dir.y * maxRange, z: origin.z + dir.z * maxRange },
      distStart: 0,
      distEnd: maxRange,
      dropY: 0
    }];
  }

  const zeroingM = Math.max(25, Number(opts.zeroingM) || 100);
  const muzzleVelocity = Math.max(40, Number(opts.muzzleVelocity) || 820);
  const gravity = Number.isFinite(opts.gravity) ? opts.gravity : 9.81;
  const stepM = Math.max(10, Math.min(60, Number(opts.stepM) || 25));

  const segments = [];
  let prevD = 0;
  let prevPt = { x: origin.x, y: origin.y, z: origin.z };
  while (prevD < maxRange - 1e-4) {
    const nextD = Math.min(maxRange, prevD + stepM);
    const nextEval = evaluateBallisticPointAtDist(origin, dir, nextD, zeroingM, muzzleVelocity, gravity);
    const nextPt = { x: nextEval.x, y: nextEval.y, z: nextEval.z };
    segments.push({
      start: prevPt,
      end: nextPt,
      distStart: prevD,
      distEnd: nextD,
      dropY: nextEval.dropY
    });
    prevD = nextD;
    prevPt = nextPt;
  }
  return segments;
}

// ============================================================================
// ATUALIZAÇÃO 7 — FASE 3: COLETES E CAPACETES (TABELA ÚNICA + DANO + PESO)
// ============================================================================

export const ARMOR_CATALOG = Object.freeze({
  helmet_lv1: Object.freeze({
    id: 'helmet_lv1',
    slot: 'helmet',
    level: 1,
    name: 'Capacete de Moto / Boné Tático',
    shortName: 'Capacete Nv.1',
    protects: Object.freeze(['head']),
    reduction: 0.20,
    maxDurability: 60,
    weightKg: 0.7,
    weightClass: 'baixo',
    lootTier: 'civilian',
    color: 0x3b444f
  }),
  helmet_lv2: Object.freeze({
    id: 'helmet_lv2',
    slot: 'helmet',
    level: 2,
    name: 'Capacete Policial PASGT',
    shortName: 'Capacete Nv.2',
    protects: Object.freeze(['head']),
    reduction: 0.40,
    maxDurability: 100,
    weightKg: 1.4,
    weightClass: 'médio',
    lootTier: 'police',
    color: 0x1e2c3e
  }),
  helmet_lv3: Object.freeze({
    id: 'helmet_lv3',
    slot: 'helmet',
    level: 3,
    name: 'Capacete Militar FAST Balístico',
    shortName: 'Capacete Nv.3',
    protects: Object.freeze(['head']),
    reduction: 0.55,
    maxDurability: 150,
    weightKg: 2.2,
    weightClass: 'alto',
    lootTier: 'military',
    color: 0x3a4632
  }),
  vest_lv1: Object.freeze({
    id: 'vest_lv1',
    slot: 'vest',
    level: 1,
    name: 'Colete Leve Kevlar',
    shortName: 'Colete Nv.1',
    protects: Object.freeze(['chest']),
    reduction: 0.20,
    maxDurability: 80,
    weightKg: 1.8,
    weightClass: 'baixo',
    lootTier: 'civilian',
    color: 0x45494e
  }),
  vest_lv2: Object.freeze({
    id: 'vest_lv2',
    slot: 'vest',
    level: 2,
    name: 'Colete Policial Tático',
    shortName: 'Colete Nv.2',
    protects: Object.freeze(['chest', 'abdomen']),
    reduction: 0.35,
    maxDurability: 130,
    weightKg: 3.6,
    weightClass: 'médio',
    lootTier: 'police',
    color: 0x1c2838
  }),
  vest_lv3: Object.freeze({
    id: 'vest_lv3',
    slot: 'vest',
    level: 3,
    name: 'Colete Militar Plate Carrier',
    shortName: 'Colete Nv.3',
    protects: Object.freeze(['chest', 'abdomen']),
    reduction: 0.50,
    maxDurability: 200,
    weightKg: 6.2,
    weightClass: 'alto',
    lootTier: 'military',
    color: 0x3d4934
  })
});

export function getArmorDef(armorId) {
  if (!armorId || typeof armorId !== 'string') return null;
  return ARMOR_CATALOG[armorId] || null;
}

export function normalizeArmorZone(zone) {
  const z = String(zone || 'chest');
  if (z === 'torso') return 'chest';
  if (z === 'head' || z === 'neck' || z === 'chest' || z === 'abdomen') return z;
  return z; // leftArm, rightArm, leftLeg, rightLeg, arm, leg, limb -> desprotegidos
}

/**
 * Fração de blindagem ignorada por munição perfurante, sniper ou antimaterial.
 */
export function getArmorPiercingBypass(weaponId = '', ammoType = '', isZombie = false) {
  if (isZombie) return 0;
  const w = String(weaponId || '').toLowerCase();
  const a = String(ammoType || '').toLowerCase();
  if (w === 'heavy_sniper' || a === '50bmg' || a === 'antimaterial') return 0.78;
  if (w === 'sniper_rifle' || w === 'dmr_m110' || w === 'plasma_rifle' || a === '308' || a === 'plasma' || a === 'ap') return 0.38;
  if (w === 'ak_rifle' || w === 'mdr_rifle' || w === 'heavy_lmg' || a === '762') return 0.20;
  if (w === 'assault_rifle' || a === '556') return 0.12;
  return 0;
}

/**
 * Calcula dano final após capacete/colete, desgaste de durabilidade e quebra em 0.
 * Regras:
 * - Pescoço, braços e pernas NÃO são protegidos.
 * - Durabilidade reduz a proteção efetiva proporcionalmente e quebra o item ao atingir 0.
 * - Munição perfurante/sniper/antimaterial ignora parte da proteção; Barrett (.50) na cabeça/tórax continua letal.
 * - Ataques de zumbi também têm dano reduzido em áreas protegidas.
 */
export function computeArmorDamage({
  rawDamage = 0,
  hitZone = 'chest',
  helmet = null,
  vest = null,
  weaponId = '',
  ammoType = '',
  isZombie = false
} = {}) {
  const dmgIn = Math.max(0, Number(rawDamage) || 0);
  const zone = normalizeArmorZone(hitZone);
  if (dmgIn <= 0) {
    return {
      finalDamage: 0,
      absorbed: 0,
      armorSlotHit: null,
      armorId: null,
      prevDurability: 0,
      newDurability: 0,
      broken: false,
      effectiveReduction: 0,
      zone
    };
  }

  // Pescoço, braços e pernas nunca são protegidos
  let piece = null;
  let slotHit = null;
  if (zone === 'head' && helmet && helmet.id) {
    piece = helmet;
    slotHit = 'helmet';
  } else if ((zone === 'chest' || zone === 'abdomen') && vest && vest.id) {
    piece = vest;
    slotHit = 'vest';
  }

  const def = piece ? getArmorDef(piece.id) : null;
  if (!def || !def.protects.includes(zone)) {
    return {
      finalDamage: Math.max(1, Math.round(dmgIn)),
      absorbed: 0,
      armorSlotHit: null,
      armorId: null,
      prevDurability: 0,
      newDurability: 0,
      broken: false,
      effectiveReduction: 0,
      zone
    };
  }

  const maxDur = Math.max(1, Number(piece.maxDurability) || def.maxDurability);
  const prevDur = Math.max(0, Math.min(maxDur, Number.isFinite(piece.durability) ? piece.durability : maxDur));
  if (prevDur <= 0) {
    return {
      finalDamage: Math.max(1, Math.round(dmgIn)),
      absorbed: 0,
      armorSlotHit: null,
      armorId: def.id,
      prevDurability: 0,
      newDurability: 0,
      broken: false,
      effectiveReduction: 0,
      zone
    };
  }

  const durRatio = prevDur / maxDur;
  const apBypass = getArmorPiercingBypass(weaponId, ammoType, isZombie);
  // Proteção cai conforme a durabilidade diminui (45%..100% da redução nominal)
  const conditionFactor = 0.45 + 0.55 * durRatio;
  const effectiveReduction = Math.max(0, Math.min(0.85, def.reduction * conditionFactor * (1 - apBypass)));

  let finalDamage = Math.max(1, Math.round(dmgIn * (1 - effectiveReduction)));

  // Regra explícita: Barrett (.50 BMG / heavy_sniper) na cabeça ou no tórax continua letal (>= 205 contra player 200 HP)
  if (!isZombie && String(weaponId || '') === 'heavy_sniper' && (zone === 'head' || zone === 'chest') && dmgIn >= 200) {
    finalDamage = Math.max(finalDamage, 205);
  }

  const absorbed = Math.max(0, Math.round(dmgIn) - finalDamage);
  const wearScale = isZombie ? 0.55 : (1 + apBypass * 0.75);
  const durLoss = Math.max(1, Math.round((absorbed * 0.75 + dmgIn * 0.22) * wearScale));
  const newDurability = Math.max(0, prevDur - durLoss);
  const broken = newDurability <= 0;

  return {
    finalDamage,
    absorbed,
    armorSlotHit: slotHit,
    armorId: def.id,
    prevDurability: prevDur,
    newDurability,
    broken,
    effectiveReduction: +effectiveReduction.toFixed(4),
    zone
  };
}

/**
 * Efeito do peso somado do capacete + colete na stamina e na velocidade de corrida.
 */
export function computeArmorWeightEffects(helmet = null, vest = null) {
  const hDef = (helmet && helmet.id && (helmet.durability === undefined || helmet.durability > 0)) ? getArmorDef(helmet.id) : null;
  const vDef = (vest && vest.id && (vest.durability === undefined || vest.durability > 0)) ? getArmorDef(vest.id) : null;
  const totalWeightKg = +((hDef ? hDef.weightKg : 0) + (vDef ? vDef.weightKg : 0)).toFixed(2);
  // Peso máximo combinado = 2.2 + 6.2 = 8.4 kg -> +29% gasto stamina, -15% regen, -10% sprint
  const staminaDrainMult = +(1 + totalWeightKg * 0.035).toFixed(3);
  const staminaRegenMult = +Math.max(0.75, 1 - totalWeightKg * 0.018).toFixed(3);
  const sprintSpeedMult = +Math.max(0.86, 1 - totalWeightKg * 0.012).toFixed(3);
  return {
    totalWeightKg,
    staminaDrainMult,
    staminaRegenMult,
    sprintSpeedMult
  };
}
