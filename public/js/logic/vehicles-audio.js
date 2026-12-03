// Condado de Knox — Domínio: Veículos, Rotas Viárias & Áudio Espacial 3D
// Mantido pelo subagente: renderer-perf / world-architect (ver AGENTS.md)

/**
 * Lógica pura compartilhada:
 * - Visibilidade estrita por equipe no mapa/minimapa
 * - Grafo viário e roteamento GPS (A*) para veículos
 * - Seleção otimizada de postes noturnos (zero recompilação WebGL, zero overdraw)
 * - Especificações de física, hitbox e assentos de Carros e Motos (Piloto + Garupa)
 */

export const VEHICLE_CAR_SEAT_OFFSETS = [
  { x: -0.45, y: 0.0, z: -0.22, side: -1, label: 'MOTORISTA' },
  { x:  0.45, y: 0.0, z: -0.22, side:  1, label: 'PASSAGEIRO (FRENTE)' },
  { x: -0.45, y: 0.0, z:  0.60, side: -1, label: 'PASSAGEIRO (TRÁS ESQ)' },
  { x:  0.45, y: 0.0, z:  0.60, side:  1, label: 'PASSAGEIRO (TRÁS DIR)' }
];

export const VEHICLE_MOTO_SEAT_OFFSETS = [
  { x: 0.0, y: 0.28, z: 0.10, side: -1, label: 'PILOTO' },
  { x: 0.0, y: 0.37, z: 0.58, side:  1, label: 'GARUPA' }
];

/**
 * Regra global: um jogador remoto só aparece no mapa/minimapa se estiver no MESMO time.
 */
export function shouldShowPlayerOnMap(localTeamId, remoteTeamId) {
  if (!localTeamId || !remoteTeamId) return false;
  return String(localTeamId).trim().length > 0 && String(localTeamId) === String(remoteTeamId);
}

export function getVehicleSeatsList(isMoto) {
  return isMoto ? VEHICLE_MOTO_SEAT_OFFSETS : VEHICLE_CAR_SEAT_OFFSETS;
}

export function getVehicleSeatMeta(isMoto, seatIdx) {
  const list = getVehicleSeatsList(isMoto);
  const idx = Math.max(0, Math.min(list.length - 1, seatIdx | 0));
  return list[idx];
}

export function getVehiclePhysicsSpec(isMoto) {
  if (isMoto) {
    return {
      isMoto: true,
      maxSeats: 2,
      width: 0.86,
      length: 2.24,
      height: 1.18,
      wheelBase: 0.78,
      trackHalf: 0.24,
      wheelRadius: 0.34,
      capOffsets: [0.68, -0.68],
      capRadius: 0.44,
      stepClearance: 0.28,
      hitLenFront: 1.48,
      hitLenBack: 0.95,
      hitHalfW: 0.64,
      exitOffset: 1.35,
      baseTurnRate: 2.75,
      driftTurnRate: 3.65,
      normalGrip: 9.2,
      driftGrip: 2.35,
      maxReverse: 4.2
    };
  }
  return {
    isMoto: false,
    maxSeats: 4,
    width: 2.02,
    length: 4.65,
    height: 1.52,
    wheelBase: 1.42,
    trackHalf: 0.95,
    wheelRadius: 0.35,
    capOffsets: [1.36, -1.36],
    capRadius: 0.94,
    stepClearance: 0.48,
    hitLenFront: 2.65,
    hitLenBack: 1.30,
    hitHalfW: 1.15,
    exitOffset: 2.15,
    baseTurnRate: 2.25,
    driftTurnRate: 3.55,
    normalGrip: 7.8,
    driftGrip: 1.55,
    maxReverse: 10.5
  };
}

/**
 * Integra velocidade longitudinal de Carro ou Moto garantindo frenagem completa até 0 km/h
 * e marcha ré suave com limite negativo seguro (-Math.abs(maxReverse)).
 */
export function stepVehicleLongitudinalSpeed(fwdVel, thr, handbrake, dt, accel, maxSpeed, maxReverse, isMoto) {
  const revLim = Math.abs(maxReverse || (isMoto ? 4.2 : 10.5));
  let v = fwdVel;

  if (thr > 0) {
    if (v < -0.15) {
      // Saindo da ré: freia primeiro até parar antes de acelerar à frente
      v = Math.min(0, v + accel * 2.1 * dt);
    } else {
      v += accel * (handbrake ? 0.35 : 1.0) * dt;
    }
  } else if (thr < 0) {
    if (v > 0.15) {
      // Frenagem forte e progressiva até 0 km/h real (sem pular direto pra ré no mesmo frame!)
      const brakeRate = accel * (isMoto ? 2.25 : 1.80);
      v = Math.max(0, v - brakeRate * dt);
    } else {
      // Empurra devagar em ré quando já parado
      v -= accel * (isMoto ? 0.42 : 0.72) * dt;
    }
  } else {
    // Desaceleração natural (freio-motor / atrito de rolagem)
    const coastDrag = handbrake ? 4.8 : (isMoto ? 1.15 : 1.05);
    v *= Math.exp(-dt * coastDrag);
    if (Math.abs(v) < 0.12) v = 0;
  }

  if (handbrake) {
    const hbDrag = Math.abs(v) > 5.5 ? (isMoto ? 2.35 : 1.55) : 7.5;
    v *= Math.exp(-dt * hbDrag);
    if (Math.abs(v) < 0.25 && thr <= 0) v = 0;
  }

  return Math.max(-revLim, Math.min(maxSpeed, v));
}

/**
 * Calcula altura e inclinação exatas dos pneus na superfície (contato 2 rodas na moto, 4 no carro)
 * sem folga flutuante nem inclinação falsa de meio-fio lateral na moto.
 */
export function computeVehicleGroundAlignment(isMoto, hCenter, hFL, hFR, hRL, hRR, wheelBase = 0.78, trackHalf = 0.24) {
  const wb2 = Math.max(0.4, wheelBase * 2);
  if (isMoto) {
    const hFront = (hFL + hFR) * 0.5;
    const hRear = (hRL + hRR) * 0.5;
    const lineMid = (hFront + hRear) * 0.5;
    // Só eleva levemente se houver lombada aguda sob o cárter (máx +4cm), mantendo pneus rentes ao piso
    const targetY = hCenter > lineMid + 0.04 ? Math.min(hCenter - 0.02, lineMid + 0.04) : lineMid;
    const pitchSlope = Math.max(-0.44, Math.min(0.44, Math.atan2(hFront - hRear, wb2)));
    return { targetY, pitchSlope, rollSlope: 0 };
  }
  const avgWheels = (hFL + hFR + hRL + hRR) * 0.25;
  const targetY = Math.max(hCenter - 0.02, avgWheels);
  const hFront = (hFL + hFR) * 0.5;
  const hRear = (hRL + hRR) * 0.5;
  const hLeft = (hFL + hRL) * 0.5;
  const hRight = (hFR + hRR) * 0.5;
  const pitchSlope = Math.max(-0.42, Math.min(0.42, Math.atan2(hFront - hRear, wb2)));
  const rollSlope = Math.max(-0.32, Math.min(0.32, Math.atan2(hRight - hLeft, Math.max(0.4, trackHalf * 2))));
  return { targetY, pitchSlope, rollSlope };
}

export function computeVehicleColliderBounds(x, z, yaw, width, length, baseY = 0, height = 1.52) {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const hw = (width * c + length * s) * 0.5;
  const hd = (width * s + length * c) * 0.5;
  return {
    minX: x - hw,
    maxX: x + hw,
    minY: baseY,
    maxY: baseY + height,
    minZ: z - hd,
    maxZ: z + hd
  };
}

/**
 * Seleciona os postes mais próximos para o pool fixo de PointLights (sem alterar .visible)
 * e os cones volumétricos dentro do campo de visão frontal (elimina overdraw de 1.400 cones).
 */
export function selectNightStreetLamps(lamps, px, pz, fwdX, fwdZ, opts = {}) {
  const maxLights = opts.maxLights ?? 4;
  const maxCones = opts.maxCones ?? 28;
  const lightRange = opts.lightRange ?? 64;
  const coneRange = opts.coneRange ?? 92;
  const coneMinCos = opts.coneMinCos ?? 0.20;
  const nearAlwaysDist = opts.nearAlwaysDist ?? 18;

  const lightRangeSq = lightRange * lightRange;
  const coneRangeSq = coneRange * coneRange;
  const nearAlwaysSq = nearAlwaysDist * nearAlwaysDist;

  const lightLamps = [];
  const coneLamps = [];
  if (!Array.isArray(lamps) || lamps.length === 0) {
    return { lightLamps, coneLamps };
  }

  for (let i = 0; i < lamps.length; i++) {
    const lm = lamps[i];
    const dx = lm.lx - px;
    const dz = lm.lz - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 > coneRangeSq && d2 > lightRangeSq) continue;

    let inView = d2 <= nearAlwaysSq;
    if (!inView && d2 > 1e-4) {
      const invD = 1 / Math.sqrt(d2);
      const dot = (dx * fwdX + dz * fwdZ) * invD;
      inView = dot >= coneMinCos;
    }

    if (d2 <= lightRangeSq) {
      // Prioriza postes na frente do jogador (peso menor), mantendo cobertura imediata atrás
      const score = inView ? d2 : d2 * 1.45;
      insertTopK(lightLamps, { lm, d2, score }, maxLights);
    }

    if (inView && d2 <= coneRangeSq) {
      insertTopK(coneLamps, { lm, d2, score: d2 }, maxCones);
    }
  }

  return { lightLamps, coneLamps };
}

function insertTopK(arr, item, k) {
  if (k <= 0) return;
  if (arr.length < k) {
    arr.push(item);
    for (let j = arr.length - 1; j > 0 && arr[j].score < arr[j - 1].score; j--) {
      const tmp = arr[j];
      arr[j] = arr[j - 1];
      arr[j - 1] = tmp;
    }
  } else if (item.score < arr[k - 1].score) {
    arr[k - 1] = item;
    for (let j = k - 1; j > 0 && arr[j].score < arr[j - 1].score; j--) {
      const tmp = arr[j];
      arr[j] = arr[j - 1];
      arr[j - 1] = tmp;
    }
  }
}

/**
 * Constrói grafo viário conectando vértices e cruzamentos próximos das ruas do mapa.
 */
export function buildRoadGraph(roads, snapCell = 5.5) {
  const nodes = [];
  const adj = [];
  const cellMap = new Map();

  if (!Array.isArray(roads) || roads.length === 0) {
    return { nodes, adj };
  }

  const getOrCreateNode = (x, z) => {
    const gx = Math.round(x / snapCell);
    const gz = Math.round(z / snapCell);
    let bestIdx = -1;
    let bestD2 = snapCell * snapCell;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const key = `${gx + ox},${gz + oz}`;
        const bucket = cellMap.get(key);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const nd = nodes[idx];
          const d2 = (nd.x - x) * (nd.x - x) + (nd.z - z) * (nd.z - z);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = idx;
          }
        }
      }
    }
    if (bestIdx >= 0) return bestIdx;

    const idx = nodes.length;
    nodes.push({ x, z });
    adj.push([]);
    const key = `${gx},${gz}`;
    let bucket = cellMap.get(key);
    if (!bucket) {
      bucket = [];
      cellMap.set(key, bucket);
    }
    bucket.push(idx);
    return idx;
  };

  const addEdge = (a, b, dist, weightMult = 1.0) => {
    if (a === b || dist <= 0.1) return;
    const cost = dist * weightMult;
    const listA = adj[a];
    for (let i = 0; i < listA.length; i++) {
      if (listA[i].to === b) {
        if (cost < listA[i].cost) {
          listA[i].cost = cost;
          listA[i].dist = dist;
        }
        return;
      }
    }
    listA.push({ to: b, cost, dist });
  };

  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (!r || !Array.isArray(r.pts) || r.pts.length < 2) continue;
    const cls = r.roadClass || 'street';
    // Rodovias e avenidas têm leve preferência de custo (velocidade média maior)
    const speedBias = cls === 'highway' ? 0.78 : (cls === 'avenue' ? 0.88 : (cls === 'passage' ? 1.18 : 1.0));

    let prevNode = -1;
    for (let j = 0; j < r.pts.length; j++) {
      const pt = r.pts[j];
      const px = Array.isArray(pt) ? pt[0] : pt.x;
      const pz = Array.isArray(pt) ? pt[1] : pt.z;
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;

      // Subdivide segmentos longos (> 28m) para facilitar conexão com ruas transversais e pontos de início/fim
      if (prevNode >= 0) {
        const prev = nodes[prevNode];
        const segLen = Math.hypot(px - prev.x, pz - prev.z);
        if (segLen > 28) {
          const steps = Math.min(12, Math.ceil(segLen / 22));
          for (let s = 1; s < steps; s++) {
            const f = s / steps;
            const mx = prev.x + (px - prev.x) * f;
            const mz = prev.z + (pz - prev.z) * f;
            const midNode = getOrCreateNode(mx, mz);
            const dStep = Math.hypot(nodes[midNode].x - nodes[prevNode].x, nodes[midNode].z - nodes[prevNode].z);
            addEdge(prevNode, midNode, dStep, speedBias);
            addEdge(midNode, prevNode, dStep, speedBias);
            prevNode = midNode;
          }
        }
      }

      const curNode = getOrCreateNode(px, pz);
      if (prevNode >= 0 && prevNode !== curNode) {
        const d = Math.hypot(nodes[curNode].x - nodes[prevNode].x, nodes[curNode].z - nodes[prevNode].z);
        addEdge(prevNode, curNode, d, speedBias);
        addEdge(curNode, prevNode, d, speedBias);
      }
      prevNode = curNode;
    }
  }

  // Conecta nós vizinhos bem próximos (< 12m) que pertençam a ruas que se cruzam sem vértice compartilhado
  const linkRadius = 11.5;
  const linkRadiusSq = linkRadius * linkRadius;
  const linkCell = 12;
  const linkGrid = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const gx = Math.floor(nodes[i].x / linkCell);
    const gz = Math.floor(nodes[i].z / linkCell);
    const k = `${gx},${gz}`;
    let b = linkGrid.get(k);
    if (!b) { b = []; linkGrid.set(k, b); }
    b.push(i);
  }
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const gx = Math.floor(a.x / linkCell);
    const gz = Math.floor(a.z / linkCell);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = linkGrid.get(`${gx + ox},${gz + oz}`);
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const j = bucket[bi];
          if (j <= i) continue;
          const b = nodes[j];
          const d2 = (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);
          if (d2 <= linkRadiusSq && d2 > 0.25) {
            const d = Math.sqrt(d2);
            addEdge(i, j, d, 1.05);
            addEdge(j, i, d, 1.05);
          }
        }
      }
    }
  }

  return { nodes, adj };
}

/**
 * Calcula rota GPS mais curta pelas ruas usando A* com fallback gracioso para vetor direto.
 */
export function computeRoadRoute(graph, startX, startZ, endX, endZ, avgSpeedMps = 22) {
  const directDist = Math.hypot(endX - startX, endZ - startZ);
  if (!graph || !graph.nodes || graph.nodes.length < 2 || directDist < 12) {
    return {
      points: [[startX, startZ], [endX, endZ]],
      totalMeters: Math.round(directDist),
      etaSeconds: Math.max(1, Math.round(directDist / Math.max(5, avgSpeedMps))),
      viaRoads: false
    };
  }

  const { nodes, adj } = graph;
  let startIdx = -1, startD2 = Infinity;
  let endIdx = -1, endD2 = Infinity;

  for (let i = 0; i < nodes.length; i++) {
    if (adj[i].length === 0) continue;
    const nd = nodes[i];
    const ds = (nd.x - startX) * (nd.x - startX) + (nd.z - startZ) * (nd.z - startZ);
    if (ds < startD2) { startD2 = ds; startIdx = i; }
    const de = (nd.x - endX) * (nd.x - endX) + (nd.z - endZ) * (nd.z - endZ);
    if (de < endD2) { endD2 = de; endIdx = i; }
  }

  if (startIdx < 0 || endIdx < 0 || Math.sqrt(startD2) > 160 || Math.sqrt(endD2) > 160) {
    return {
      points: [[startX, startZ], [endX, endZ]],
      totalMeters: Math.round(directDist),
      etaSeconds: Math.max(1, Math.round(directDist / Math.max(5, avgSpeedMps))),
      viaRoads: false
    };
  }

  if (startIdx === endIdx) {
    const pts = [[startX, startZ], [nodes[startIdx].x, nodes[startIdx].z], [endX, endZ]];
    const total = Math.hypot(nodes[startIdx].x - startX, nodes[startIdx].z - startZ) +
      Math.hypot(endX - nodes[startIdx].x, endZ - nodes[startIdx].z);
    return {
      points: pts,
      totalMeters: Math.round(total),
      etaSeconds: Math.max(1, Math.round(total / Math.max(5, avgSpeedMps))),
      viaRoads: true
    };
  }

  const n = nodes.length;
  const gScore = new Float64Array(n);
  const fScore = new Float64Array(n);
  const cameFrom = new Int32Array(n);
  const closed = new Uint8Array(n);
  gScore.fill(Infinity);
  fScore.fill(Infinity);
  cameFrom.fill(-1);

  const goalNode = nodes[endIdx];
  const heuristic = (idx) => Math.hypot(nodes[idx].x - goalNode.x, nodes[idx].z - goalNode.z) * 0.78;

  // Min-heap simples de índices para A* ultrarrápido (< 2ms mesmo em 2.500 nós!)
  const heap = [];
  const heapPush = (nodeIdx, f) => {
    heap.push({ idx: nodeIdx, f });
    let pos = heap.length - 1;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (heap[parent].f <= heap[pos].f) break;
      const tmp = heap[parent]; heap[parent] = heap[pos]; heap[pos] = tmp;
      pos = parent;
    }
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last) {
      heap[0] = last;
      let pos = 0;
      const len = heap.length;
      while (true) {
        let best = pos;
        const l = (pos << 1) + 1;
        const r = l + 1;
        if (l < len && heap[l].f < heap[best].f) best = l;
        if (r < len && heap[r].f < heap[best].f) best = r;
        if (best === pos) break;
        const tmp = heap[pos]; heap[pos] = heap[best]; heap[best] = tmp;
        pos = best;
      }
    }
    return top;
  };

  gScore[startIdx] = 0;
  fScore[startIdx] = heuristic(startIdx);
  heapPush(startIdx, fScore[startIdx]);

  let found = false;
  let expanded = 0;
  const maxExpansions = Math.min(8000, n * 3 + 200);

  while (heap.length > 0 && expanded < maxExpansions) {
    const cur = heapPop();
    const u = cur.idx;
    if (closed[u]) continue;
    if (u === endIdx) { found = true; break; }
    closed[u] = 1;
    expanded++;

    const edges = adj[u];
    const gu = gScore[u];
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (closed[e.to]) continue;
      const tentative = gu + e.cost;
      if (tentative < gScore[e.to]) {
        cameFrom[e.to] = u;
        gScore[e.to] = tentative;
        const f = tentative + heuristic(e.to);
        fScore[e.to] = f;
        heapPush(e.to, f);
      }
    }
  }

  if (!found) {
    return {
      points: [[startX, startZ], [endX, endZ]],
      totalMeters: Math.round(directDist),
      etaSeconds: Math.max(1, Math.round(directDist / Math.max(5, avgSpeedMps))),
      viaRoads: false
    };
  }

  const rev = [];
  let cur = endIdx;
  while (cur !== -1) {
    rev.push(cur);
    cur = cameFrom[cur];
  }
  rev.reverse();

  const points = [[startX, startZ]];
  for (let i = 0; i < rev.length; i++) {
    const nd = nodes[rev[i]];
    const last = points[points.length - 1];
    if (Math.hypot(nd.x - last[0], nd.z - last[1]) > 1.5) {
      points.push([nd.x, nd.z]);
    }
  }
  const lastPt = points[points.length - 1];
  if (Math.hypot(endX - lastPt[0], endZ - lastPt[1]) > 1.5) {
    points.push([endX, endZ]);
  }

  let totalMeters = 0;
  for (let i = 1; i < points.length; i++) {
    totalMeters += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }

  return {
    points,
    totalMeters: Math.round(totalMeters),
    etaSeconds: Math.max(1, Math.round(totalMeters / Math.max(5, avgSpeedMps))),
    viaRoads: true
  };
}

/**
 * Calcula parâmetros acústicos 3D reais para qualquer som no mundo (tiros, veículos, zumbis, explosões):
 * - pan (-1 esquerda .. +1 direita)
 * - frontDot (+1 frente .. -1 atrás)
 * - gain (atenuação suave por distância: forte de perto, mais suave mas direcional de longe!)
 * - lowpassHz (absorção atmosférica por distância + escurecimento pinna quando vem por trás!)
 * - delaySec (atraso real da velocidade do som para tiros/explosões distantes)
 */
export function computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, sourcePos, opts = {}) {
  const refDist = opts.refDist ?? 14;
  const maxDist = opts.maxDist ?? 420;
  const rolloff = opts.rolloff ?? 1.25;
  const maxLowpass = opts.maxLowpass ?? 16000;
  const minLowpass = opts.minLowpass ?? 900;
  const speedOfSound = opts.speedOfSound ?? 343;

  const dx = (sourcePos.x || 0) - (listenerPos.x || 0);
  const dy = (sourcePos.y || 0) - (listenerPos.y || 0);
  const dz = (sourcePos.z || 0) - (listenerPos.z || 0);
  const dist = Math.hypot(dx, dy, dz);

  if (dist >= maxDist) {
    return {
      audible: false,
      dist,
      pan: 0,
      frontDot: 0,
      gain: 0,
      lowpassHz: minLowpass,
      delaySec: 0,
      direction: 'out-of-range'
    };
  }

  let dirX = 0, dirY = 0, dirZ = 0;
  if (dist > 1e-4) {
    const inv = 1 / dist;
    dirX = dx * inv;
    dirY = dy * inv;
    dirZ = dz * inv;
  }

  // Normaliza vetores horizontais/3D do ouvinte para projeção exata esquerda/direita e frente/trás
  const rLen = Math.hypot(listenerRight.x || 0, listenerRight.y || 0, listenerRight.z || 0) || 1;
  const rx = (listenerRight.x || 0) / rLen, ry = (listenerRight.y || 0) / rLen, rz = (listenerRight.z || 0) / rLen;

  const fLen = Math.hypot(listenerFwd.x || 0, listenerFwd.y || 0, listenerFwd.z || 0) || 1;
  const fx = (listenerFwd.x || 0) / fLen, fy = (listenerFwd.y || 0) / fLen, fz = (listenerFwd.z || 0) / fLen;

  const pan = dist < 0.35 ? 0 : Math.max(-1, Math.min(1, dirX * rx + dirY * ry + dirZ * rz));
  const frontDot = dist < 0.35 ? 1 : Math.max(-1, Math.min(1, dirX * fx + dirY * fy + dirZ * fz));

  // Atenuação inversa suave com cauda macia até maxDist (tiros distantes continuam audíveis e direcionais!)
  let distGain = 1.0;
  if (dist > refDist) {
    const invCurve = refDist / (refDist + rolloff * (dist - refDist));
    const edgeT = Math.max(0, Math.min(1, (dist - refDist) / Math.max(1, maxDist - refDist)));
    const smoothTail = 1 - edgeT * edgeT;
    distGain = invCurve * smoothTail;
  }

  // Escurecimento acústico anatômico (pinna) quando o som vem de TRÁS: permite diferenciar frente vs trás claramente!
  const rearAlpha = Math.max(0, -frontDot); // 0 na frente/lados, 1 exatamente atrás
  const rearGainMult = 1 - rearAlpha * 0.16; // leve sombra traseira (~-1.5dB)
  const gain = Math.max(0, Math.min(1, distGain * rearGainMult));

  // Absorção atmosférica de agudos pela distância + filtro de orelha (pinna) para som vindo de trás
  const distNorm = Math.max(0, Math.min(1, (dist - refDist * 0.5) / Math.max(1, maxDist - refDist * 0.5)));
  const distLp = maxLowpass * Math.pow(minLowpass / maxLowpass, Math.pow(distNorm, 0.72));
  const rearLpMult = 1 - rearAlpha * 0.56; // atrás reduz agudos em até 56% -> timbre inconfundível de costas!
  const lowpassHz = Math.max(520, Math.min(maxLowpass, Math.round(distLp * rearLpMult)));

  const delaySec = opts.useSpeedOfSound ? Math.min(0.85, dist / speedOfSound) : 0;

  // Classificação legível da direção percebida
  let direction = 'center';
  if (dist >= 0.35) {
    const absPan = Math.abs(pan);
    const absFront = Math.abs(frontDot);
    if (absFront >= 0.72 && absPan < 0.45) {
      direction = frontDot >= 0 ? 'front' : 'back';
    } else if (absPan >= 0.72 && absFront < 0.45) {
      direction = pan >= 0 ? 'right' : 'left';
    } else {
      direction = `${frontDot >= 0 ? 'front' : 'back'}-${pan >= 0 ? 'right' : 'left'}`;
    }
  }

  return {
    audible: gain > 0.008,
    dist,
    pan,
    frontDot,
    gain,
    lowpassHz,
    delaySec,
    direction
  };
}

/**
 * Calcula perfil acústico contínuo de motor para Carros (V6/I4) e Motos (Trail 450 monocilíndrica / Street 600 esportiva).
 */
export function computeVehicleEngineProfile(isMoto, motoStyle, speedMps, throttle = 0, isOccupied = false, maxSpeed = 30) {
  const spd = Math.abs(speedMps || 0);
  const active = isOccupied || spd > 0.35;
  if (!active) {
    return { active: false, rpmNorm: 0, gear: 1, baseFreq: 45, overtoneFreq: 90, filterHz: 220, gain: 0, pulseHz: 0 };
  }

  const speedNorm = Math.max(0, Math.min(1.12, spd / Math.max(8, maxSpeed)));
  const gearCount = isMoto ? (motoStyle === 'street' ? 5 : 4) : 4;
  const scaled = speedNorm * gearCount;
  const gear = Math.max(1, Math.min(gearCount, Math.floor(scaled) + 1));
  const gearFrac = gear >= gearCount ? Math.min(1, scaled - (gearCount - 1)) : (scaled - Math.floor(scaled));

  const thrBoost = Math.max(0, throttle) * 0.22;
  const idleRpm = isMoto ? 0.19 : 0.16;
  const rpmNorm = Math.max(idleRpm, Math.min(1.0, idleRpm + gearFrac * 0.68 + speedNorm * 0.18 + thrBoost));

  if (isMoto) {
    if (motoStyle === 'street') {
      // Moto Street 600: motor 4 cilindros esportivo agudo e contínuo
      const baseFreq = 98 + rpmNorm * 265;
      return {
        active: true,
        rpmNorm,
        gear,
        baseFreq,
        overtoneFreq: baseFreq * 2.0,
        filterHz: 680 + rpmNorm * 3100,
        gain: 0.075 + rpmNorm * 0.115 + Math.max(0, throttle) * 0.035,
        pulseHz: 18 + rpmNorm * 42
      };
    }
    // Moto Trail 450: monocilíndrica grave com batida ("brap-brap") marcante
    const baseFreq = 58 + rpmNorm * 142;
    return {
      active: true,
      rpmNorm,
      gear,
      baseFreq,
      overtoneFreq: baseFreq * 1.5,
      filterHz: 420 + rpmNorm * 2100,
      gain: 0.085 + rpmNorm * 0.125 + Math.max(0, throttle) * 0.04,
      pulseHz: 13 + rpmNorm * 34
    };
  }

  // Carro (Sedan / Sheriff / Ranger 4x4): ronco grave encorpado V6/I4
  const baseFreq = 44 + rpmNorm * 108;
  return {
    active: true,
    rpmNorm,
    gear,
    baseFreq,
    overtoneFreq: baseFreq * 2.0,
    filterHz: 230 + rpmNorm * 1180,
    gain: 0.08 + rpmNorm * 0.11 + Math.max(0, throttle) * 0.035,
    pulseHz: 8 + rpmNorm * 22
  };
}

/* ============================================================================
   SINTETIZADOR DE RUAS INTERNAS PARA CONDOMÍNIOS / VILAS SEM VIA NO OSM
   ============================================================================ */
function _ptSegDistSq(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  let t = ((px - ax) * vx + (pz - az) * vz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = px - (ax + vx * t);
  const dz = pz - (az + vz * t);
  return dx * dx + dz * dz;
}

function _nearestSegOnList(x, z, segs) {
  let bestD2 = Infinity;
  let best = null;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const vx = s.bx - s.ax, vz = s.bz - s.az;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-4) continue;
    let t = ((x - s.ax) * vx + (z - s.az) * vz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const projX = s.ax + vx * t;
    const projZ = s.az + vz * t;
    const d2 = (x - projX) * (x - projX) + (z - projZ) * (z - projZ);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = { seg: s, projX, projZ, dist: Math.sqrt(d2) };
    }
  }
  return best;
}

/**
 * Prioriza vias mantendo ruas residenciais e travessas (limite ampliado para 950 vias)
 * para evitar cortes de bairros inteiros no OpenStreetMap.
 */
export function mergeAndPrioritizeRoads(rawRoads, maxRoads = 950) {
  const classPriority = { highway: 0, avenue: 1, street: 2, residential: 3, passage: 4, service: 5 };
  return (rawRoads || [])
    .filter(r => r && Array.isArray(r.pts) && r.pts.length >= 2)
    .sort((a, b) => (classPriority[a.roadClass] ?? 3) - (classPriority[b.roadClass] ?? 3))
    .slice(0, maxRoads)
    .map(r => {
      const roadClass = r.roadClass || 'street';
      const defaultW = roadClass === 'highway' ? 16.0 : (roadClass === 'avenue' ? 12.4 : (roadClass === 'passage' || roadClass === 'service' ? 5.8 : 8.2));
      return {
        name: String(r.name || '').slice(0, 36),
        roadClass,
        width: +(r.width || defaultW).toFixed(1),
        oneway: r.oneway === 1 ? 1 : 0,
        lanes: Number.isFinite(r.lanes) ? r.lanes : 0,
        pts: r.pts.map(p => Array.isArray(p) ? [+(p[0]).toFixed(1), +(p[1]).toFixed(1)] : [+(p.x).toFixed(1), +(p.z).toFixed(1)])
      };
    });
}

/**
 * Detecta aglomerados de casas/prédios sem rua próxima (condomínios fechados, vilas ou quadras sem
 * vias mapeadas no OpenStreetMap) e gera automaticamente alamedas/ruas internas alinhadas entre as
 * construções, conectando-as diretamente à malha viária real mais próxima.
 */
export function synthesizeCondoAccessRoads(roads, rawBuildings, opts = {}) {
  const orphanThreshold = opts.orphanThreshold ?? 22;
  const clusterRadius = opts.clusterRadius ?? 46;
  const laneSpacing = opts.laneSpacing ?? 28;
  const halfM = opts.halfM ?? 1500;
  const maxNewRoads = opts.maxNewRoads ?? 140;

  if (!Array.isArray(rawBuildings) || rawBuildings.length === 0) {
    return { roads: Array.isArray(roads) ? roads.slice() : [], addedRoads: [], clusterCount: 0, orphanCount: 0 };
  }

  const outRoads = Array.isArray(roads) ? roads.slice() : [];
  const segs = [];
  const pushRoadSegs = (rd) => {
    const pts = rd.pts || [];
    for (let i = 1; i < pts.length; i++) {
      const ax = Array.isArray(pts[i - 1]) ? pts[i - 1][0] : pts[i - 1].x;
      const az = Array.isArray(pts[i - 1]) ? pts[i - 1][1] : pts[i - 1].z;
      const bx = Array.isArray(pts[i]) ? pts[i][0] : pts[i].x;
      const bz = Array.isArray(pts[i]) ? pts[i][1] : pts[i].z;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1.2) continue;
      segs.push({ ax, az, bx, bz, tx: (bx - ax) / len, tz: (bz - az) / len, len });
    }
  };
  for (let i = 0; i < outRoads.length; i++) pushRoadSegs(outRoads[i]);

  // 1. Filtra construções "órfãs" (distantes de qualquer rua existente)
  const orphans = [];
  const threshSq = orphanThreshold * orphanThreshold;
  for (let i = 0; i < rawBuildings.length; i++) {
    const b = rawBuildings[i];
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
    if (b.prefab === 'park' || b.prefab === 'cemetery') continue;
    if (Math.abs(b.x) > halfM - 16 || Math.abs(b.z) > halfM - 16) continue;
    let minD2 = Infinity;
    for (let s = 0; s < segs.length; s++) {
      const d2 = _ptSegDistSq(b.x, b.z, segs[s].ax, segs[s].az, segs[s].bx, segs[s].bz);
      if (d2 < minD2) {
        minD2 = d2;
        if (minD2 < threshSq) break;
      }
    }
    if (minD2 >= threshSq) {
      orphans.push({ x: b.x, z: b.z, idx: i });
    }
  }

  if (orphans.length === 0) {
    return { roads: outRoads, addedRoads: [], clusterCount: 0, orphanCount: 0 };
  }

  // 2. Agrupa casas órfãs em clusters espaciais (condomínios / vilas) via BFS
  const cell = clusterRadius;
  const grid = new Map();
  for (let i = 0; i < orphans.length; i++) {
    const k = `${Math.floor(orphans[i].x / cell)},${Math.floor(orphans[i].z / cell)}`;
    let arr = grid.get(k);
    if (!arr) { arr = []; grid.set(k, arr); }
    arr.push(i);
  }

  const visited = new Uint8Array(orphans.length);
  const clusters = [];
  const radSq = clusterRadius * clusterRadius;
  for (let i = 0; i < orphans.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const q = [i];
    const members = [];
    while (q.length > 0) {
      const cur = q.pop();
      const o = orphans[cur];
      members.push(o);
      const gx = Math.floor(o.x / cell);
      const gz = Math.floor(o.z / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = grid.get(`${gx + ox},${gz + oz}`);
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const ni = arr[k];
            if (visited[ni]) continue;
            const nb = orphans[ni];
            const d2 = (nb.x - o.x) * (nb.x - o.x) + (nb.z - o.z) * (nb.z - o.z);
            if (d2 <= radSq) {
              visited[ni] = 1;
              q.push(ni);
            }
          }
        }
      }
    }
    clusters.push(members);
  }

  // Ordena clusters por tamanho decrescente (maiores condomínios primeiro)
  clusters.sort((a, b) => b.length - a.length);

  const addedRoads = [];
  const clampB = (v) => Math.max(-(halfM - 10), Math.min(halfM - 10, v));
  const addSynthesizedRoad = (name, pts, width = 6.4, roadClass = 'residential') => {
    if (addedRoads.length >= maxNewRoads || pts.length < 2) return;
    const cleanPts = [];
    for (let i = 0; i < pts.length; i++) {
      const px = +clampB(pts[i][0]).toFixed(1);
      const pz = +clampB(pts[i][1]).toFixed(1);
      if (cleanPts.length === 0 || Math.hypot(px - cleanPts[cleanPts.length - 1][0], pz - cleanPts[cleanPts.length - 1][1]) >= 2.5) {
        cleanPts.push([px, pz]);
      }
    }
    if (cleanPts.length < 2) return;
    const rd = { name, roadClass, width, oneway: 0, lanes: 2, pts: cleanPts, synthesized: true };
    outRoads.push(rd);
    addedRoads.push(rd);
    pushRoadSegs(rd);
  };

  let condoIdx = 1;
  for (let ci = 0; ci < clusters.length && addedRoads.length < maxNewRoads; ci++) {
    const members = clusters[ci];
    let cx = 0, cz = 0;
    for (let i = 0; i < members.length; i++) { cx += members[i].x; cz += members[i].z; }
    cx /= members.length;
    cz /= members.length;

    const nearExt = _nearestSegOnList(cx, cz, segs);

    // Casa isolada muito distante (> 30m): puxa uma travessa de acesso curta até a rua mais próxima
    if (members.length === 1) {
      if (nearExt && nearExt.dist > 28 && nearExt.dist < 140) {
        const dx = cx - nearExt.projX;
        const dz = cz - nearExt.projZ;
        const d = Math.hypot(dx, dz) || 1;
        const stopX = cx - (dx / d) * 9.5;
        const stopZ = cz - (dz / d) * 9.5;
        if (Math.hypot(stopX - nearExt.projX, stopZ - nearExt.projZ) >= 8) {
          addSynthesizedRoad('Acesso Residencial', [[nearExt.projX, nearExt.projZ], [stopX, stopZ]], 5.8, 'passage');
        }
      }
      continue;
    }

    // Eixo local do condomínio: alinha à rua real mais próxima (se estiver perto) ou ao eixo principal do cluster
    let ux = 1, uz = 0;
    if (nearExt && nearExt.dist < 220) {
      ux = nearExt.seg.tx;
      uz = nearExt.seg.tz;
    } else {
      let sxx = 0, szz = 0, sxz = 0;
      for (let i = 0; i < members.length; i++) {
        const dx = members[i].x - cx, dz = members[i].z - cz;
        sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
      }
      const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
      ux = Math.cos(ang);
      uz = Math.sin(ang);
    }
    const vx = -uz, vz = ux; // perpendicular

    // Projeta todas as casas do condomínio no referencial local (u, v)
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    const proj = members.map(m => {
      const dx = m.x - cx, dz = m.z - cz;
      const u = dx * ux + dz * uz;
      const v = dx * vx + dz * vz;
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
      return { u, v };
    });

    const spanU = maxU - minU;
    const spanV = maxV - minV;
    const toWorld = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];

    // Escolhe deslocamento de faixa que minimize sobreposição direta sobre centros de casas (corredor limpo entre fileiras)
    const findCleanLaneCoord = (targetCoord, axisKey, searchSpan = 6.5) => {
      let bestCoord = targetCoord;
      let bestPenalty = Infinity;
      for (let off = -searchSpan; off <= searchSpan + 0.01; off += 2.15) {
        const c = targetCoord + off;
        let pen = Math.abs(off) * 0.08;
        for (let i = 0; i < proj.length; i++) {
          const d = Math.abs(proj[i][axisKey] - c);
          if (d < 8.5) pen += (8.5 - d) * (8.5 - d);
        }
        if (pen < bestPenalty) {
          bestPenalty = pen;
          bestCoord = c;
        }
      }
      return bestCoord;
    };

    const padU = Math.min(12, Math.max(6, spanU * 0.08));
    const padV = Math.min(12, Math.max(6, spanV * 0.08));
    const uStart = minU - padU;
    const uEnd = maxU + padU;
    const vStart = minV - padV;
    const vEnd = maxV + padV;

    // Gera alamedas paralelas ao eixo U (espaçadas a cada ~laneSpacing m)
    const uLanesV = [];
    const numULanes = Math.max(1, Math.min(6, Math.round(spanV / laneSpacing) + 1));
    if (numULanes === 1) {
      uLanesV.push(findCleanLaneCoord((minV + maxV) * 0.5, 'v'));
    } else {
      const stepV = spanV / numULanes;
      for (let li = 0; li < numULanes; li++) {
        const baseV = minV + (li + 0.5) * stepV;
        uLanesV.push(findCleanLaneCoord(baseV, 'v'));
      }
    }

    const labelBase = members.length >= 8 ? `Alameda Cond. ${condoIdx}` : `Vila Interna ${condoIdx}`;
    condoIdx++;

    for (let li = 0; li < uLanesV.length; li++) {
      const lv = uLanesV[li];
      const pA = toWorld(uStart, lv);
      const pB = toWorld(uEnd, lv);
      if (Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) >= 10) {
        addSynthesizedRoad(
          li === 0 ? labelBase : `${labelBase} · Trav. ${li}`,
          [pA, toWorld((uStart + uEnd) * 0.5, lv), pB],
          6.4,
          'residential'
        );
      }
    }

    // Gera ruas transversais ao eixo V quando o condomínio tem largura suficiente ou múltiplas alamedas
    const crossUs = [];
    if (uLanesV.length >= 2 || spanU > 38) {
      const numCross = Math.max(1, Math.min(5, Math.floor(spanU / (laneSpacing * 1.15)) + 1));
      if (numCross === 1) {
        crossUs.push(findCleanLaneCoord((minU + maxU) * 0.5, 'u'));
      } else {
        const stepU = spanU / numCross;
        for (let ci2 = 0; ci2 < numCross; ci2++) {
          const baseU = minU + (ci2 + 0.5) * stepU;
          crossUs.push(findCleanLaneCoord(baseU, 'u'));
        }
      }
      const vLo = Math.min(vStart, ...uLanesV);
      const vHi = Math.max(vEnd, ...uLanesV);
      for (let k = 0; k < crossUs.length; k++) {
        const cu = crossUs[k];
        const pA = toWorld(cu, vLo);
        const pB = toWorld(cu, vHi);
        if (Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) >= 12) {
          addSynthesizedRoad(`${labelBase} · Acesso`, [pA, toWorld(cu, (vLo + vHi) * 0.5), pB], 6.2, 'residential');
        }
      }
    }

    // Conecta a malha interna do condomínio diretamente à rua externa real mais próxima (portaria / entrada)
    if (nearExt && nearExt.dist < 240) {
      // Escolhe a extremidade mais próxima da malha interna para ligar à rua externa
      const anchors = [];
      for (let li = 0; li < uLanesV.length; li++) {
        anchors.push(toWorld(uStart, uLanesV[li]), toWorld(uEnd, uLanesV[li]));
      }
      for (let k = 0; k < crossUs.length; k++) {
        anchors.push(toWorld(crossUs[k], vStart), toWorld(crossUs[k], vEnd));
      }
      let bestAnchor = anchors[0] || [cx, cz];
      let bestConn = nearExt;
      let bestConnDist = Infinity;
      // Usa apenas segmentos originais (externos) para garantir ligação com a cidade fora do condomínio
      const extSegCount = segs.length - addedRoads.reduce((acc, r) => acc + Math.max(0, r.pts.length - 1), 0);
      const extSegs = extSegCount > 0 ? segs.slice(0, extSegCount) : segs;
      for (let ai = 0; ai < anchors.length; ai++) {
        const a = anchors[ai];
        const n = _nearestSegOnList(a[0], a[1], extSegs);
        if (n && n.dist < bestConnDist) {
          bestConnDist = n.dist;
          bestAnchor = a;
          bestConn = n;
        }
      }
      if (bestConn && bestConnDist >= 3.5 && bestConnDist < 220) {
        addSynthesizedRoad(`Entrada ${labelBase}`, [bestAnchor, [bestConn.projX, bestConn.projZ]], 6.8, 'residential');
      }
    }
  }

  return {
    roads: outRoads,
    addedRoads,
    clusterCount: clusters.length,
    orphanCount: orphans.length
  };
}

// === DETECÇÃO DE ATROPELAMENTO POR VARREDURA DE SEGMENTO ===
// Teste de segmento contra o volume horizontal expandido pelo raio do zumbi.
export function sweptVehicleContact(fromX, fromZ, toX, toZ, target, forwardX, forwardZ, spec, radius) {
  const dx = toX - fromX, dz = toZ - fromZ;
  const x = target.x - fromX, z = target.z - fromZ;
  const axes = [
    [x * forwardX + z * forwardZ, dx * forwardX + dz * forwardZ, -spec.hitLenBack - radius, spec.hitLenFront + radius],
    [-x * forwardZ + z * forwardX, -dx * forwardZ + dz * forwardX, -spec.hitHalfW - radius, spec.hitHalfW + radius]
  ];
  let enter = 0, exit = 1;
  for (const [origin, speed, min, max] of axes) {
    if (Math.abs(speed) < 1e-8) {
      if (origin < min || origin > max) return false;
      continue;
    }
    const a = (origin - max) / speed, b = (origin - min) / speed;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  return true;
}
