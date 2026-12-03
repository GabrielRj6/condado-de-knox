// Condado de Knox — Domínio: IA de Zumbis, Pathfinding, Animações, LOD & Escadas Verticais
// Mantido pelo subagente: renderer-perf (ver AGENTS.md)

/* ============================================================================
   PATHFINDING TÁTICO 2D DOS ZUMBIS (A* EM GRADE LOCAL + SAÍDA DE CASAS / PORTAS)
   ============================================================================ */

/**
 * Avalia se um ponto (px, pz) expandido por `radius` colide com um colisor sólido (AABB ou OBB)
 * na faixa vertical do tronco do zumbi [footY + 0.48, footY + 1.55].
 * Retorna:
 *   0 = livre
 *   1 = porta fechada arrombável (custo extra transitável)
 *   2 = janela baixa quebrável (custo extra transitável)
 *   3 = parede / obstáculo sólido intransponível
 */
export function classifyZombieObstacleAtPoint(px, pz, footY, radius, b) {
  if (!b) return 0;
  if (b.isStairStep) return 0;
  const isClosedDoor = Boolean(b.isDoorCollider && b.active);
  const isBreakableWin = Boolean(b.isWindowCollider && b.active && b.minY <= footY + 1.08);
  if (!b.active) return 0;
  if (b.maxY <= footY + 0.46 || b.minY >= footY + 1.55) return 0;

  let hit = false;
  if (b.obb) {
    const o = b.obb;
    const dx = px - o.cx, dz = pz - o.cz;
    const lx = dx * o.ux + dz * o.uz;
    const lz = dx * o.vx + dz * o.vz;
    const qx = Math.max(-o.hx, Math.min(lx, o.hx));
    const qz = Math.max(-o.hz, Math.min(lz, o.hz));
    const ex = lx - qx, ez = lz - qz;
    hit = (ex * ex + ez * ez) < (radius * radius);
  } else {
    const cx = Math.max(b.minX, Math.min(px, b.maxX));
    const cz = Math.max(b.minZ, Math.min(pz, b.maxZ));
    const dx = px - cx, dz = pz - cz;
    hit = (dx * dx + dz * dz) < (radius * radius);
  }
  if (!hit) return 0;
  if (isClosedDoor) return 1;
  if (isBreakableWin) return 2;
  return 3;
}

function sampleCellTraversalCode(px, pz, footY, radius, obstacles) {
  let worst = 0;
  for (let i = 0; i < obstacles.length; i++) {
    const code = classifyZombieObstacleAtPoint(px, pz, footY, radius, obstacles[i]);
    if (code === 3) return 3;
    if (code > worst) worst = code;
  }
  return worst;
}

/**
 * Verifica se o segmento reto (x0,z0)->(x1,z1) está 100% desobstruído (sem paredes nem portas fechadas).
 */
export function hasZombieLineOfSight(x0, z0, x1, z1, footY, obstacles, radius = 0.36) {
  const dx = x1 - x0, dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.05) return true;
  const steps = Math.max(2, Math.ceil(dist / 0.42));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const sx = x0 + dx * t;
    const sz = z0 + dz * t;
    for (let i = 0; i < obstacles.length; i++) {
      if (classifyZombieObstacleAtPoint(sx, sz, footY, radius, obstacles[i]) > 0) {
        return false;
      }
    }
  }
  return true;
}

function isWalkableSegment(x0, z0, x1, z1, footY, obstacles, radius = 0.34) {
  const dx = x1 - x0, dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.05) return true;
  const steps = Math.max(2, Math.ceil(dist / 0.45));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const code = sampleCellTraversalCode(x0 + dx * t, z0 + dz * t, footY, radius, obstacles);
    if (code === 3) return false;
  }
  return true;
}

/**
 * Calcula o caminho mais rápido para o zumbi sair de dentro de uma casa ou contornar paredes/prédios
 * até o sobrevivente usando A* 8-direcional + suavização por linha de visada (string-pulling).
 *
 * @returns {{ direct: boolean, waypoints: Array<{x:number, z:number, breach?:boolean}> }}
 */
export function findZombieTacticalPath(startX, startZ, goalX, goalZ, footY, obstacles, opts = {}) {
  const radius = opts.radius ?? 0.35;
  if (!obstacles || obstacles.length === 0 || hasZombieLineOfSight(startX, startZ, goalX, goalZ, footY, obstacles, radius)) {
    return { direct: true, waypoints: [{ x: goalX, z: goalZ }] };
  }

  const cell = opts.cellSize ?? 1.05;
  const halfGrid = opts.halfGridCells ?? 26; // Janela ~54m x 54m centrada no zumbi
  const gridSpan = halfGrid * 2 + 1;
  const maxExpanded = opts.maxExpanded ?? 560;

  // Clampa o alvo na borda da janela caso o jogador esteja muito longe (> 27m)
  const rawGdx = goalX - startX, rawGdz = goalZ - startZ;
  let gx = Math.round(rawGdx / cell);
  let gz = Math.round(rawGdz / cell);
  const maxCoord = halfGrid - 1;
  if (Math.abs(gx) > maxCoord || Math.abs(gz) > maxCoord) {
    const scale = maxCoord / Math.max(Math.abs(gx), Math.abs(gz));
    gx = Math.round(gx * scale);
    gz = Math.round(gz * scale);
  }

  const toIdx = (ix, iz) => (iz + halfGrid) * gridSpan + (ix + halfGrid);
  const worldX = (ix) => startX + ix * cell;
  const worldZ = (iz) => startZ + iz * cell;

  // Cache preguiçoso de código de colisão por célula
  const cellCache = new Int8Array(gridSpan * gridSpan);
  cellCache.fill(-1);
  const getCellCode = (ix, iz) => {
    if (ix === 0 && iz === 0) return 0; // célula inicial sempre liberada para permitir sair se encostado na parede
    const id = toIdx(ix, iz);
    let c = cellCache[id];
    if (c === -1) {
      c = sampleCellTraversalCode(worldX(ix), worldZ(iz), footY, radius, obstacles);
      cellCache[id] = c;
    }
    return c;
  };

  // Se a célula final cair exatamente dentro de uma parede grossa, procura a célula vizinha livre mais próxima
  if (getCellCode(gx, gz) === 3) {
    let foundNear = false;
    for (let r = 1; r <= 3 && !foundNear; r++) {
      let bestD = Infinity, bIx = gx, bIz = gz;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx, nz = gz + dz;
          if (nx < -halfGrid || nx > halfGrid || nz < -halfGrid || nz > halfGrid) continue;
          if (getCellCode(nx, nz) < 3) {
            const d2 = (worldX(nx) - goalX) ** 2 + (worldZ(nz) - goalZ) ** 2;
            if (d2 < bestD) { bestD = d2; bIx = nx; bIz = nz; foundNear = true; }
          }
        }
      }
      if (foundNear) { gx = bIx; gz = bIz; }
    }
  }

  const totalCells = gridSpan * gridSpan;
  const gScore = new Float32Array(totalCells);
  gScore.fill(1e9);
  const parent = new Int32Array(totalCells);
  parent.fill(-1);
  const closed = new Uint8Array(totalCells);

  // Min-heap binário enxuto sobre índices de célula
  const heapNodes = [];
  const heapF = [];
  const heapPush = (nodeIdx, fVal) => {
    let i = heapNodes.length;
    heapNodes.push(nodeIdx);
    heapF.push(fVal);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= fVal) break;
      heapNodes[i] = heapNodes[p]; heapF[i] = heapF[p];
      i = p;
    }
    heapNodes[i] = nodeIdx; heapF[i] = fVal;
  };
  const heapPop = () => {
    const top = heapNodes[0];
    const lastN = heapNodes.pop();
    const lastF = heapF.pop();
    const len = heapNodes.length;
    if (len > 0) {
      let i = 0;
      while (true) {
        const l = (i << 1) + 1, r = l + 1;
        let sm = i;
        if (l < len && heapF[l] < (sm === i ? lastF : heapF[sm])) sm = l;
        if (r < len && heapF[r] < (sm === i ? lastF : heapF[sm])) sm = r;
        if (sm === i) break;
        heapNodes[i] = heapNodes[sm]; heapF[i] = heapF[sm];
        i = sm;
      }
      heapNodes[i] = lastN; heapF[i] = lastF;
    }
    return top;
  };

  const heuristic = (ix, iz) => Math.hypot(goalX - worldX(ix), goalZ - worldZ(iz)) / cell;
  const startIdx = toIdx(0, 0);
  const goalIdx = toIdx(gx, gz);
  gScore[startIdx] = 0;
  heapPush(startIdx, heuristic(0, 0));

  let bestPartialIdx = startIdx;
  let bestPartialH = heuristic(0, 0);
  let expanded = 0;
  let reachedGoal = false;

  const DIRS = [
    [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
    [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]
  ];

  while (heapNodes.length > 0 && expanded < maxExpanded) {
    const cur = heapPop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;

    if (cur === goalIdx) {
      reachedGoal = true;
      bestPartialIdx = cur;
      break;
    }

    const czIdx = Math.floor(cur / gridSpan) - halfGrid;
    const cxIdx = (cur % gridSpan) - halfGrid;
    const curH = heuristic(cxIdx, czIdx);
    if (cur !== startIdx && curH < bestPartialH) {
      bestPartialH = curH;
      bestPartialIdx = cur;
    }

    const baseG = gScore[cur];
    for (let d = 0; d < 8; d++) {
      const dx = DIRS[d][0], dz = DIRS[d][1];
      const nx = cxIdx + dx, nz = czIdx + dz;
      if (nx < -halfGrid || nx > halfGrid || nz < -halfGrid || nz > halfGrid) continue;
      const nIdx = toIdx(nx, nz);
      if (closed[nIdx]) continue;

      const code = getCellCode(nx, nz);
      if (code === 3) continue;

      // Impede cortar quina diagonal atravessando parede sólida adjacente!
      if (dx !== 0 && dz !== 0) {
        if (getCellCode(cxIdx + dx, czIdx) === 3 || getCellCode(cxIdx, czIdx + dz) === 3) continue;
      }

      // Porta fechada tem leve penalidade (+2.4 células) -> prefere porta aberta próxima, mas usa porta fechada se for o jeito rápido de sair!
      // Janela baixa tem penalidade (+3.6 células) -> prefere portas, mas estilhaça janela se trancado!
      const penalty = code === 1 ? 2.4 : (code === 2 ? 3.6 : 0.0);
      const tentativeG = baseG + DIRS[d][2] + penalty;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        parent[nIdx] = cur;
        heapPush(nIdx, tentativeG + heuristic(nx, nz) * 1.08);
      }
    }
  }

  if (bestPartialIdx === startIdx) {
    return { direct: false, waypoints: [{ x: goalX, z: goalZ }] };
  }

  // Reconstrói cadeia bruta de células do destino até a origem
  const rawPts = [];
  let trace = bestPartialIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tz = Math.floor(trace / gridSpan) - halfGrid;
    const tx = (trace % gridSpan) - halfGrid;
    const cCode = cellCache[trace];
    rawPts.push({ x: worldX(tx), z: worldZ(tz), breach: cCode === 1 || cCode === 2 });
    trace = parent[trace];
  }
  rawPts.reverse();
  if (reachedGoal && Math.hypot(goalX - worldX(gx), goalZ - worldZ(gz)) < cell * 2.2) {
    rawPts.push({ x: goalX, z: goalZ, breach: false });
  }

  // String-pulling (suavização): conecta waypoints distantes em linha reta quando não há parede sólida nem porta fechada no meio
  const smooth = [];
  let anchorX = startX, anchorZ = startZ;
  let i = 0;
  while (i < rawPts.length) {
    if (rawPts[i].breach) {
      smooth.push(rawPts[i]);
      anchorX = rawPts[i].x;
      anchorZ = rawPts[i].z;
      i++;
      continue;
    }
    let furthest = i;
    for (let j = i + 1; j < rawPts.length; j++) {
      if (rawPts[j].breach) break;
      if (isWalkableSegment(anchorX, anchorZ, rawPts[j].x, rawPts[j].z, footY, obstacles, radius * 0.92)
          && hasZombieLineOfSight(anchorX, anchorZ, rawPts[j].x, rawPts[j].z, footY, obstacles, radius * 0.88)) {
        furthest = j;
      }
    }
    smooth.push(rawPts[furthest]);
    anchorX = rawPts[furthest].x;
    anchorZ = rawPts[furthest].z;
    i = furthest + 1;
  }

  return { direct: false, waypoints: smooth.length > 0 ? smooth : [{ x: goalX, z: goalZ }] };
}

/**
 * Seleciona o clip esquelético e modo de animação de um zumbi vivo.
 * Regra invariante: se `legHit` for verdadeiro (zumbi rastejando no chão),
 * ele NUNCA retorna clip em pé ('attack', 'hit', 'idle', 'walk', 'run') —
 * permanece sempre em 'crawl' e usa overlay procedural no chão para atacar/sofrer dano.
 */
export function selectZombieAnimState({
  legHit = false,
  atkAnimT = 0,
  stagger = 0,
  moveSpd = 0,
  isChasing = false,
  archetype = 0
} = {}) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (legHit) {
    if (atkAnimT > 0) {
      return { clip: 'crawl', mode: 'crawl_attack', fade: 0.12, timeScale: 0.25 };
    }
    if (stagger > 0) {
      return { clip: 'crawl', mode: 'crawl_hit', fade: 0.10, timeScale: 0.14 };
    }
    if (moveSpd > 0.08) {
      return { clip: 'crawl', mode: 'crawl_move', fade: 0.16, timeScale: clamp(moveSpd / 0.95, 0.75, 1.65) };
    }
    return { clip: 'crawl', mode: 'crawl_idle', fade: 0.18, timeScale: 0.08 };
  }

  if (atkAnimT > 0) {
    return { clip: 'attack', mode: 'attack', fade: 0.08, timeScale: 1.25 };
  }
  if (stagger > 0) {
    return { clip: 'hit', mode: 'hit', fade: 0.06, timeScale: 1.3 };
  }
  if (moveSpd > 0.25 && isChasing) {
    const useRun = archetype === 1 || moveSpd > 1.45;
    return {
      clip: useRun ? 'run' : 'walk',
      mode: useRun ? 'run' : 'walk',
      fade: 0.14,
      timeScale: clamp(moveSpd / (useRun ? 2.5 : 1.35), 0.78, 1.85)
    };
  }
  if (moveSpd > 0.12) {
    return { clip: 'walk', mode: 'walk', fade: 0.18, timeScale: clamp(moveSpd / 1.25, 0.55, 1.35) };
  }
  return { clip: 'idle', mode: 'idle', fade: 0.22, timeScale: 1.0 };
}

/**
 * Empacota coordenadas de célula inteiras (gx, gz) em chave numérica inteira livre de alocação de string.
 * Suporta coordenadas de -32768 até +32767 em cada eixo (cobre > 1.500 km de mundo).
 */
export function packSpatialCellKey(gx, gz) {
  return ((gx | 0) + 32768) * 65536 + ((gz | 0) + 32768);
}

/**
 * Calcula a política de simulação, animação esquelética, sombras e hitbox de um zumbi vivo
 * de acordo com distância e visibilidade na câmera.
 * Invariante: nenhum zumbi visível dentro do alcance de visão/luneta fica congelado (sempre recebe
 * passo de movimento leve e atualização esquelética escalonada).
 */
export function computeZombieUpdatePolicy({
  dist = 0,
  drawDist = 220,
  isVisible = true,
  isChasing = false,
  isStaggered = false,
  fullAnimDist = 24,
  shadowDist = 36,
  isScoped = false
} = {}) {
  const safeDist = Number.isFinite(dist) ? Math.max(0, dist) : 0;
  const maxVisSimDist = Math.min(480, Math.max((drawDist || 220) * 1.08, isScoped ? 480 : 280));
  const bgAiDist = 155;

  const urgent = !!(isChasing || isStaggered);
  const simulate = urgent || safeDist <= bgAiDist || (isVisible && safeDist <= maxVisSimDist);

  if (!simulate) {
    return {
      simulate: false,
      tier: 'sleep',
      physStep: 0.25,
      animStep: 0.25,
      allowFullAi: false,
      allowCollisions: false,
      allowShadows: false,
      simplifiedHitbox: true,
      maxVisSimDist
    };
  }

  const allowShadows = isVisible && safeDist <= Math.max(16, shadowDist || 36);
  const allowFullAi = urgent || safeDist <= 58;
  const allowCollisions = urgent || safeDist <= 140;
  const simplifiedHitbox = !urgent && safeDist > 52;

  if (urgent || safeDist <= Math.max(14, fullAnimDist || 24)) {
    return {
      simulate: true,
      tier: 'near',
      physStep: 0,
      animStep: 0,
      allowFullAi: true,
      allowCollisions: true,
      allowShadows,
      simplifiedHitbox: false,
      maxVisSimDist
    };
  }

  if (safeDist <= 58) {
    return {
      simulate: true,
      tier: 'mid',
      physStep: 0,
      animStep: safeDist <= 42 ? 0.042 : 0.066,
      allowFullAi: true,
      allowCollisions: true,
      allowShadows,
      simplifiedHitbox,
      maxVisSimDist
    };
  }

  if (safeDist <= 140) {
    return {
      simulate: true,
      tier: 'far',
      physStep: 0.066,
      animStep: safeDist <= 95 ? 0.085 : 0.11,
      allowFullAi: false,
      allowCollisions: true,
      allowShadows: false,
      simplifiedHitbox: true,
      maxVisSimDist
    };
  }

  // Zumbis distantes visíveis (140m .. 480m): patrulha leve sem colisão cara, mas SEMPRE caminhando e animados!
  return {
    simulate: true,
    tier: 'horizon',
    physStep: safeDist <= 260 ? 0.10 : 0.14,
    animStep: safeDist <= 260 ? 0.12 : 0.16,
    allowFullAi: false,
    allowCollisions: false,
    allowShadows: false,
    simplifiedHitbox: true,
    maxVisSimDist
  };
}

/**

*/
export function selectZombieVerticalWaypoint(zombiePos, targetPos, stairways) {
  if (!zombiePos || !targetPos || !Array.isArray(stairways) || stairways.length === 0) return null;
  const dy = targetPos.y - zombiePos.y;
  if (Math.abs(dy) <= 1.35) return null;
  const goingUp = dy > 0;

  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < stairways.length; i++) {
    const sw = stairways[i];
    if (!sw || !sw.bottom || !sw.top) continue;
    const startPt = goingUp ? sw.bottom : sw.top;
    const endPt = goingUp ? sw.top : sw.bottom;
    const entryPt = goingUp ? (sw.entry || sw.bottom) : sw.top;

    // Garante que o lance realmente leve o zumbi na direção vertical necessária (evita travar no lance inferior no 2º->3º andar!)
    if (goingUp && endPt.y <= zombiePos.y + 0.75) continue;
    if (!goingUp && endPt.y >= zombiePos.y - 0.75) continue;

    // Verifica se o lance de escada está acessível a partir do andar atual do zumbi
    const floorDiffStart = Math.abs(startPt.y - zombiePos.y);
    const onThisFlight = goingUp
      ? (zombiePos.y >= (sw.minY - 0.55) && zombiePos.y < (sw.maxY - 0.55))
      : (zombiePos.y <= (sw.maxY + 0.55) && zombiePos.y > (sw.minY + 0.55));
    if (floorDiffStart > 1.55 && !onThisFlight) continue;

    // Distância até o pé da escada + distância do topo da escada até o alvo (garante escolher o prédio certo!)
    const dToEntry = Math.hypot(entryPt.x - zombiePos.x, entryPt.z - zombiePos.z);
    const dExitToTarget = Math.hypot(targetPos.x - endPt.x, targetPos.z - endPt.z);
    if (dToEntry > 44 || dExitToTarget > 38) continue;

    // Projeta posição do zumbi no eixo da escada para detectar se ele já está subindo/descendo o lance
    const segX = endPt.x - startPt.x;
    const segZ = endPt.z - startPt.z;
    const segLenSq = segX * segX + segZ * segZ;
    const segLen = Math.sqrt(segLenSq) || 1;
    const relX = zombiePos.x - startPt.x;
    const relZ = zombiePos.z - startPt.z;
    const projT = segLenSq > 1e-4 ? (relX * segX + relZ * segZ) / segLenSq : 0;
    const clampedT = Math.max(0, Math.min(1, projT));
    const closestX = startPt.x + segX * clampedT;
    const closestZ = startPt.z + segZ * clampedT;
    const lateralDist = Math.hypot(zombiePos.x - closestX, zombiePos.z - closestZ);
    const halfStairW = Math.max(0.75, (sw.stairW || 1.45) * 0.55);

    const alreadyClimbing = projT >= -0.18 && projT <= 1.08 && lateralDist <= halfStairW + 0.35 && onThisFlight;
    const score = (alreadyClimbing ? -8 : 0) + dToEntry + dExitToTarget * 0.85;

    if (score < bestScore) {
      bestScore = score;
      if (alreadyClimbing) {
        // Mira um ponto à frente no eixo central da escada (evita escorregar para o lado)
        const aheadT = Math.min(1.0, Math.max(0.12, projT + (1.35 / segLen)));
        const aimX = startPt.x + segX * aheadT;
        const aimZ = startPt.z + segZ * aheadT;
        const aimY = startPt.y + (endPt.y - startPt.y) * aheadT;
        best = { x: aimX, z: aimZ, y: aimY, phase: 'climb', direct: true, goingUp, stairway: sw };
      } else if (dToEntry < 1.25 && floorDiffStart <= 1.15) {
        best = { x: endPt.x, z: endPt.z, y: endPt.y, phase: 'climb', direct: true, goingUp, stairway: sw };
      } else {
        best = { x: entryPt.x, z: entryPt.z, y: entryPt.y, phase: 'approach', direct: false, goingUp, stairway: sw };
      }
    }
  }

  return best;
}
