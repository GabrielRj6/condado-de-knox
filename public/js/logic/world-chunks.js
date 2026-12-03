// Condado de Knox — Domínio: Mundo Procedural, Chunks, OSM, Escadas & Telhados Sólidos
// Mantido pelo subagente: world-architect (ver AGENTS.md)

function _ptSegDistSq(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const len2 = abx * abx + abz * abz;
  if (len2 < 1e-8) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2));
  const cx = ax + abx * t, cz = az + abz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/* ============================================================================
   FASE 2 — MUNDO POR CHUNKS DETERMINÍSTICOS + MACRO-MAPA + VALIDAÇÃO DE SPAWN
   (Zero Math.random(), zero Math.sin() — 100% determinístico entre navegadores)
   ============================================================================ */
export const WORLD_SIZE_PRESETS = {
  small:  { key: 'small',  label: 'Pequeno (4×4 km)',  sizeMeters: 4096,  halfMeters: 2048, chunksPerAxis: 64,  cityCount: 6 },
  medium: { key: 'medium', label: 'Médio (8×8 km)',    sizeMeters: 8192,  halfMeters: 4096, chunksPerAxis: 128, cityCount: 9 },
  large:  { key: 'large',  label: 'Grande (16×16 km)', sizeMeters: 16384, halfMeters: 8192, chunksPerAxis: 256, cityCount: 12 }
};

export const KNOX_REGION_CATALOG = [
  { name: 'Cuiabá Central',     tier: 'metropolis', loot: 'Alto',   danger: 'Extremo', radius: 290 },
  { name: 'Fortaleza Sul',      tier: 'metropolis', loot: 'Alto',   danger: 'Alto',    radius: 260 },
  { name: 'Porto Claro',        tier: 'town',       loot: 'Médio',  danger: 'Médio',   radius: 210 },
  { name: 'Vila Aurora',        tier: 'town',       loot: 'Médio',  danger: 'Médio',   radius: 195 },
  { name: 'Serra Dourada',      tier: 'town',       loot: 'Médio',  danger: 'Médio',   radius: 190 },
  { name: 'Ribeirão Alto',      tier: 'town',       loot: 'Médio',  danger: 'Baixo',   radius: 175 },
  { name: 'Campo Verde',        tier: 'rural',      loot: 'Baixo',  danger: 'Baixo',   radius: 145 },
  { name: 'Nova Esperança',     tier: 'town',       loot: 'Médio',  danger: 'Médio',   radius: 185 },
  { name: 'Vale do Sol',        tier: 'rural',      loot: 'Baixo',  danger: 'Baixo',   radius: 140 },
  { name: 'Fazenda Boa Vista',  tier: 'rural',      loot: 'Baixo',  danger: 'Baixo',   radius: 135 },
  { name: 'Ponte Branca',       tier: 'town',       loot: 'Médio',  danger: 'Médio',   radius: 175 },
  { name: 'Estância Norte',     tier: 'rural',      loot: 'Baixo',  danger: 'Baixo',   radius: 145 }
];

export function hashInt32(seed, x, z) {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (x | 0), 0x85ebca6b);
  h = Math.imul(h ^ (z | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x27d4eb2d);
  h ^= h >>> 15;
  return h >>> 0;
}

export function createDeterministicRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function worldToChunk(x, z, chunkSize = 64) {
  return {
    cx: Math.floor(x / chunkSize),
    cz: Math.floor(z / chunkSize)
  };
}

export function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

export function isWithinAOI(cxA, czA, cxB, czB, radiusChunks = 4) {
  return Math.max(Math.abs(cxA - cxB), Math.abs(czA - czB)) <= radiusChunks;
}

// Ruído de valor 2D baseado estritamente em hash inteiro (idêntico em qualquer navegador/CPU)
function _valueNoise2D(seed, x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);

  const n00 = hashInt32(seed, xi, zi) / 4294967295;
  const n10 = hashInt32(seed, xi + 1, zi) / 4294967295;
  const n01 = hashInt32(seed, xi, zi + 1) / 4294967295;
  const n11 = hashInt32(seed, xi + 1, zi + 1) / 4294967295;

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function _fbm2D(seed, x, z) {
  const a = _valueNoise2D(seed, x, z) * 0.62;
  const b = _valueNoise2D(seed + 1013, x * 2.03 + 11.7, z * 2.03 - 7.3) * 0.26;
  const c = _valueNoise2D(seed + 2909, x * 4.11 - 5.1, z * 4.11 + 19.4) * 0.12;
  return a + b + c;
}

/**
 * Gera o Macro-Mapa determinístico completo a partir da seed e do tamanho do mundo.
 * Alimenta os chunks 3D, a tela de escolha de spawn e o mapa tático [M].
 */
export function generateWorldMacroMap(worldSeed, sizeKey = 'medium', chunkSize = 64) {
  const preset = WORLD_SIZE_PRESETS[sizeKey] || WORLD_SIZE_PRESETS.medium;
  const seedInt = ((Number(worldSeed) || 1337) >>> 0);
  const rng = createDeterministicRng(hashInt32(seedInt, 77, 313));
  const half = preset.halfMeters;
  const usable = half * 0.78;

  // 1. Lagos naturais determinísticos (evitados pelas cidades e pelo validador de spawn)
  const lakes = [];
  const lakeCount = Math.max(3, Math.round(preset.cityCount * 0.65));
  for (let i = 0; i < lakeCount; i++) {
    const lx = (rng() * 2 - 1) * usable * 0.92;
    const lz = (rng() * 2 - 1) * usable * 0.92;
    const rx = 110 + rng() * 170;
    const rz = 95 + rng() * 155;
    // Deixa uma clareira seca próxima à origem (0,0)
    if (Math.hypot(lx, lz) < rx + 260) continue;
    lakes.push({ x: Math.round(lx), z: Math.round(lz), rx: Math.round(rx), rz: Math.round(rz) });
  }

  // 2. Cidades e Regiões Nomeadas (com espaçamento mínimo garantido)
  const cities = [];
  const minCitySep = Math.max(680, Math.round(preset.sizeMeters / (Math.sqrt(preset.cityCount) * 1.38)));
  for (let i = 0; i < preset.cityCount; i++) {
    const tpl = KNOX_REGION_CATALOG[i % KNOX_REGION_CATALOG.length];
    let cx = 0, cz = 0;
    let placed = false;
    if (i === 0) {
      // Cidade central próxima à origem para referência e ação imediata
      cx = Math.round((rng() - 0.5) * 320);
      cz = Math.round((rng() - 0.5) * 320);
      placed = true;
    } else {
      for (let tries = 0; tries < 60; tries++) {
        const tx = (rng() * 2 - 1) * usable;
        const tz = (rng() * 2 - 1) * usable;
        let ok = true;
        for (let j = 0; j < cities.length; j++) {
          if (Math.hypot(tx - cities[j].x, tz - cities[j].z) < minCitySep) { ok = false; break; }
        }
        if (!ok) continue;
        for (let j = 0; j < lakes.length; j++) {
          if (Math.hypot(tx - lakes[j].x, tz - lakes[j].z) < Math.max(lakes[j].rx, lakes[j].rz) + tpl.radius + 70) { ok = false; break; }
        }
        if (ok) { cx = Math.round(tx); cz = Math.round(tz); placed = true; break; }
      }
    }
    if (!placed) {
      const idxAngle = (i / preset.cityCount) * 6.283185307179586;
      const dist = usable * 0.68;
      // Aproximação polinomial / trig evitada: usa pontos em anel octogonal determinístico
      const oct = [[1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707], [-1, 0], [-0.707, -0.707], [0, -1], [0.707, -0.707]];
      const dir = oct[i % oct.length];
      cx = Math.round(dir[0] * dist + (rng() - 0.5) * 240);
      cz = Math.round(dir[1] * dist + (rng() - 0.5) * 240);
      void idxAngle;
    }
    // Alinha o centro da cidade à grade de chunks (64m) para encaixe perfeito das avenidas!
    cx = Math.round(cx / chunkSize) * chunkSize;
    cz = Math.round(cz / chunkSize) * chunkSize;
    cities.push({
      id: `city-${i}`,
      name: tpl.name,
      tier: tpl.tier,
      loot: tpl.loot,
      danger: tpl.danger,
      x: cx,
      z: cz,
      radius: tpl.radius
    });
  }

  // 3. Rodovias principais ligando todas as cidades (Árvore Geradora Mínima + 2 anéis extras)
  const highways = [];
  const edgeSet = new Set();
  const addHighway = (aIdx, bIdx, kind = 'highway') => {
    const lo = Math.min(aIdx, bIdx), hi = Math.max(aIdx, bIdx);
    const key = `${lo}-${hi}`;
    if (lo === hi || edgeSet.has(key)) return;
    edgeSet.add(key);
    const a = cities[lo], b = cities[hi];
    // Ponto intermediário alinhado (curva suave em L/quebra natural) para estradas parecerem reais
    const midX = Math.round(((a.x + b.x) * 0.5 + (rng() - 0.5) * 140) / chunkSize) * chunkSize;
    const midZ = Math.round(((a.z + b.z) * 0.5 + (rng() - 0.5) * 140) / chunkSize) * chunkSize;
    highways.push({
      name: `Rod. ${a.name.split(' ')[0]}-${b.name.split(' ')[0]}`,
      roadClass: kind,
      width: kind === 'highway' ? 12.0 : 9.0,
      fromCity: a.id,
      toCity: b.id,
      pts: [[a.x, a.z], [midX, midZ], [b.x, b.z]]
    });
  };

  if (cities.length >= 2) {
    // Prim's MST garante que todas as regiões estejam conectadas por rodovia
    const inTree = new Uint8Array(cities.length);
    inTree[0] = 1;
    for (let step = 1; step < cities.length; step++) {
      let bestA = 0, bestB = 1, bestD = Infinity;
      for (let i = 0; i < cities.length; i++) {
        if (!inTree[i]) continue;
        for (let j = 0; j < cities.length; j++) {
          if (inTree[j]) continue;
          const d = Math.hypot(cities[i].x - cities[j].x, cities[i].z - cities[j].z);
          if (d < bestD) { bestD = d; bestA = i; bestB = j; }
        }
      }
      inTree[bestB] = 1;
      addHighway(bestA, bestB, 'highway');
    }
    // Anéis extras ligando cada cidade ao seu 2º vizinho mais próximo
    for (let i = 0; i < cities.length; i++) {
      let bestJ = -1, bestD = Infinity;
      for (let j = 0; j < cities.length; j++) {
        if (i === j) continue;
        const lo = Math.min(i, j), hi = Math.max(i, j);
        if (edgeSet.has(`${lo}-${hi}`)) continue;
        const d = Math.hypot(cities[i].x - cities[j].x, cities[i].z - cities[j].z);
        if (d < bestD) { bestD = d; bestJ = j; }
      }
      if (bestJ >= 0 && bestD < preset.sizeMeters * 0.45) {
        addHighway(i, bestJ, 'avenue');
      }
    }
  }

  return {
    seed: seedInt,
    sizeKey: preset.key,
    sizeLabel: preset.label,
    sizeMeters: preset.sizeMeters,
    halfMeters: preset.halfMeters,
    chunkSize,
    chunksPerAxis: preset.chunksPerAxis,
    cities,
    lakes,
    highways
  };
}

/**
 * Consulta determinística de bioma, água, cidade mais próxima e proximidade de rodovia em (x, z).
 */
export function sampleMacroTerrain(macroMap, x, z) {
  if (!macroMap) {
    return { biome: 'plains', isWater: false, height: 0, nearestCity: null, cityDist: Infinity, highwayDist: Infinity };
  }
  const seed = macroMap.seed;

  // 1. Checa lagos (água)
  let isWater = false;
  for (let i = 0; i < macroMap.lakes.length; i++) {
    const lk = macroMap.lakes[i];
    const nx = (x - lk.x) / lk.rx;
    const nz = (z - lk.z) / lk.rz;
    const n2 = nx * nx + nz * nz;
    if (n2 < 0.88) {
      isWater = true;
      break;
    }
  }

  // 2. Cidade mais próxima
  let nearestCity = null;
  let cityDist = Infinity;
  for (let i = 0; i < macroMap.cities.length; i++) {
    const c = macroMap.cities[i];
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < cityDist) { cityDist = d; nearestCity = c; }
  }

  // 3. Rodovia principal mais próxima
  let highwayDistSq = Infinity;
  for (let i = 0; i < macroMap.highways.length; i++) {
    const pts = macroMap.highways[i].pts;
    for (let k = 1; k < pts.length; k++) {
      const d2 = _ptSegDistSq(x, z, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
      if (d2 < highwayDistSq) highwayDistSq = d2;
    }
  }
  const highwayDist = Math.sqrt(highwayDistSq);

  // 4. Bioma & elevação suave (mantemos y = 0 plano para compatibilidade imediata de física/carros nos chunks)
  const moisture = _fbm2D(seed + 4099, x * 0.0014, z * 0.0014);
  const elevNoise = _fbm2D(seed + 8191, x * 0.0011, z * 0.0011);

  let biome = 'plains';
  if (isWater) {
    biome = 'water';
  } else if (nearestCity && cityDist < nearestCity.radius * 0.72) {
    biome = 'urban';
  } else if (nearestCity && cityDist < nearestCity.radius * 1.18) {
    biome = 'suburb';
  } else if (moisture > 0.54) {
    biome = 'forest';
  } else if (elevNoise > 0.66) {
    biome = 'hills';
  }

  return {
    biome,
    isWater,
    height: isWater ? -0.45 : 0,
    nearestCity,
    cityDist,
    highwayDist
  };
}

/**
 * Gera o blueprint 100% determinístico de um chunk (cx, cz) a partir do Macro-Mapa + hash inteiro.
 * Mesmos prédios, ruas, postes, árvores e pontos de loot para todos os jogadores na mesma seed!
 */
export function generateChunkBlueprint(macroMap, cx, cz) {
  const cs = macroMap.chunkSize || 64;
  const originX = cx * cs;
  const originZ = cz * cs;
  const centerX = originX + cs * 0.5;
  const centerZ = originZ + cs * 0.5;
  const key = chunkKey(cx, cz);
  const chunkSeed = hashInt32(macroMap.seed, cx, cz);
  const rng = createDeterministicRng(chunkSeed);

  const sample = sampleMacroTerrain(macroMap, centerX, centerZ);
  const isUrban = sample.biome === 'urban';
  const isSuburb = sample.biome === 'suburb';
  const isForest = sample.biome === 'forest';
  const isWater = sample.isWater;

  const roads = [];
  const buildings = [];
  const trees = [];
  const lamps = [];
  const lootSpots = [];
  const vehicleSpots = [];
  const zombieSpots = [];

  if (isWater) {
    return { cx, cz, key, chunkSeed, originX, originZ, centerX, centerZ, biome: 'water', isWater: true, roads, buildings, trees, lamps, lootSpots, vehicleSpots, zombieSpots };
  }

  // 1. Malha viária local do chunk:
  // Em áreas urbanas/suburbanas, todo chunk tem ruas limpas nas bordas (ou cruzamento central) conectando perfeitamente com os chunks vizinhos!
  const hasNsRoad = isUrban || isSuburb || (cx % 3 === 0);
  const hasEwRoad = isUrban || isSuburb || (cz % 3 === 0);
  const roadW = isUrban ? 10.0 : (isSuburb ? 8.2 : 7.6);
  const sideW = isUrban ? 1.8 : (isSuburb ? 1.4 : 0);

  if (hasNsRoad) {
    roads.push({ axis: 'ns', x: centerX, z: centerZ, len: cs, width: roadW, sideW });
  }
  if (hasEwRoad) {
    roads.push({ axis: 'ew', x: centerX, z: centerZ, len: cs, width: roadW, sideW });
  }

  // Checa se alguma rodovia do macro-mapa cruza este chunk
  const halfDiag = cs * 0.75;
  for (let i = 0; i < macroMap.highways.length; i++) {
    const hw = macroMap.highways[i];
    for (let k = 1; k < hw.pts.length; k++) {
      const a = hw.pts[k - 1], b = hw.pts[k];
      const d2 = _ptSegDistSq(centerX, centerZ, a[0], a[1], b[0], b[1]);
      if (d2 <= halfDiag * halfDiag) {
        roads.push({ axis: 'macro', ax: a[0], az: a[1], bx: b[0], bz: b[1], width: hw.width || 11.0, name: hw.name });
        break;
      }
    }
  }

  // 2. Postes de iluminação nas calçadas das ruas urbanas/suburbanas
  if (isUrban || isSuburb) {
    const off = roadW * 0.5 + 0.65;
    if (hasNsRoad) {
      lamps.push({ x: centerX - off, y: 0.14, z: originZ + 14, yaw: Math.PI * 0.5 });
      lamps.push({ x: centerX + off, y: 0.14, z: originZ + cs - 14, yaw: -Math.PI * 0.5 });
    }
    if (hasEwRoad) {
      lamps.push({ x: originX + 14, y: 0.14, z: centerZ - off, yaw: 0 });
      lamps.push({ x: originX + cs - 14, y: 0.14, z: centerZ + off, yaw: Math.PI });
    }
  }

  // 3. Construções nos 4 quadrantes do chunk (alinhadas às ruas, sem nunca invadir o asfalto!)
  const quadOffsets = [
    { qx: -1, qz: -1, dirToNs: 1, dirToEw: 0 },
    { qx:  1, qz: -1, dirToNs: 3, dirToEw: 0 },
    { qx: -1, qz:  1, dirToNs: 1, dirToEw: 2 },
    { qx:  1, qz:  1, dirToNs: 3, dirToEw: 2 }
  ];
  const CARDINAL_YAWS_LOCAL = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5];
  const cityLabel = sample.nearestCity ? sample.nearestCity.name.toUpperCase() : 'KNOX';

  for (let qi = 0; qi < quadOffsets.length; qi++) {
    const q = quadOffsets[qi];
    const bx = centerX + q.qx * 18.5;
    const bz = centerZ + q.qz * 18.5;
    const densityChance = isUrban ? 0.88 : (isSuburb ? 0.62 : (isForest ? 0.08 : 0.16));
    if (rng() > densityChance) continue;

    const dir = (hasNsRoad && (!hasEwRoad || rng() < 0.5)) ? q.dirToNs : q.dirToEw;
    const rotY = CARDINAL_YAWS_LOCAL[dir];
    const roll = rng();
    let prefab = 'house';
    let label = '';

    if (isUrban) {
      if (roll < 0.04) { prefab = 'hospital'; label = `HOSPITAL ${cityLabel}`; }
      else if (roll < 0.08) { prefab = 'police'; label = `DELEGACIA ${cityLabel}`; }
      else if (roll < 0.13) { prefab = 'supermarket'; label = `MERCADO ${cityLabel}`; }
      else if (roll < 0.18) { prefab = 'pharmacy'; label = 'FARMÁCIA 24H'; }
      else if (roll < 0.22) { prefab = 'bank'; label = 'BANCO KNOX'; }
      else if (roll < 0.26) { prefab = 'gas'; label = 'POSTO KNOX'; }
      else if (roll < 0.30) { prefab = 'church'; label = 'IGREJA LOCAL'; }
      else if (roll < 0.34) { prefab = 'public'; label = `PREFEITURA ${cityLabel}`; }
      else if (roll < 0.54) { prefab = 'building'; label = `EDIFÍCIO ${cityLabel}`; }
      else if (roll < 0.72) { prefab = 'shop'; label = 'COMÉRCIO'; }
      else { prefab = 'house'; }
    } else if (isSuburb) {
      if (roll < 0.08) { prefab = 'shop'; label = 'MERCEARIA'; }
      else if (roll < 0.13) { prefab = 'gas'; label = 'POSTO LOCAL'; }
      else if (roll < 0.18) { prefab = 'pharmacy'; label = 'DROGARIA'; }
      else if (roll < 0.24) { prefab = 'building'; label = 'RESIDENCIAL'; }
      else { prefab = 'house'; }
    } else {
      prefab = roll < 0.18 ? 'gas' : 'house';
      if (prefab === 'gas') label = 'POSTO DE ESTRADA';
    }

    buildings.push({
      id: `b_${cx}_${cz}_${qi}`,
      x: +bx.toFixed(1),
      z: +bz.toFixed(1),
      dir,
      rotY,
      prefab,
      floors: prefab === 'building' ? (2 + ((rng() * 2) | 0)) : (rng() < 0.3 ? 2 : 1),
      highTier: isUrban || prefab === 'police' || prefab === 'hospital' || rng() < 0.25,
      seed: ((rng() * 999999) | 0) + 1,
      name: label
    });
  }

  // 4. Árvores (densas em floresta, moderadas em planícies/subúrbios, nunca sobre estradas/casas)
  const treeTarget = isForest ? 14 : (sample.biome === 'plains' || sample.biome === 'hills' ? 7 : (isSuburb ? 4 : 2));
  for (let ti = 0; ti < treeTarget; ti++) {
    const tx = originX + 5 + rng() * (cs - 10);
    const tz = originZ + 5 + rng() * (cs - 10);
    if (hasNsRoad && Math.abs(tx - centerX) < roadW * 0.5 + sideW + 3.2) continue;
    if (hasEwRoad && Math.abs(tz - centerZ) < roadW * 0.5 + sideW + 3.2) continue;
    let blocked = false;
    for (let bi = 0; bi < buildings.length; bi++) {
      if (Math.hypot(tx - buildings[bi].x, tz - buildings[bi].z) < 12.5) { blocked = true; break; }
    }
    if (blocked) continue;
    trees.push({ x: +tx.toFixed(1), z: +tz.toFixed(1), scale: +(0.85 + rng() * 0.6).toFixed(2), kind: rng() < 0.55 ? 1 : 0 });
  }

  // 5. Pontos de loot de rua/calçada (determinísticos, com UID estável por chunk para diffs persistentes!)
  const lootCount = isUrban ? 3 : (isSuburb ? 2 : (buildings.length > 0 ? 1 : 0));
  for (let li = 0; li < lootCount; li++) {
    const side = li % 2 === 0 ? -1 : 1;
    const lx = hasNsRoad ? (centerX + side * (roadW * 0.5 + 0.9)) : (originX + 16 + rng() * 32);
    const lz = originZ + 12 + rng() * (cs - 24);
    lootSpots.push({
      uid: `ch_${cx}_${cz}_l${li}`,
      x: +lx.toFixed(1),
      y: 0.06,
      z: +lz.toFixed(1),
      highTier: isUrban && li === 0
    });
  }

  // 6. Veículo estacionado ocasional na via (1 em cada ~5 chunks urbanos/rodoviários)
  if ((hasNsRoad || hasEwRoad) && rng() < (isUrban ? 0.24 : 0.14)) {
    const styleIdx = (rng() * 6) | 0; // inclui carros e motos!
    const vx = hasNsRoad ? (centerX + (rng() < 0.5 ? -2.6 : 2.6)) : (originX + 18 + rng() * 28);
    const vz = hasNsRoad ? (originZ + 16 + rng() * 32) : (centerZ + (rng() < 0.5 ? -2.6 : 2.6));
    const vyaw = hasNsRoad ? (rng() < 0.5 ? 0 : Math.PI) : (rng() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5);
    vehicleSpots.push({ id: `veh_${cx}_${cz}`, x: +vx.toFixed(1), z: +vz.toFixed(1), yaw: vyaw, styleIdx });
  }

  // 7. Spawns de zumbis proporcionais ao risco da região (cidade grande = mais zumbis; interior = calmo)
  const zTarget = isUrban ? (2 + ((rng() * 3) | 0)) : (isSuburb ? (1 + ((rng() * 2) | 0)) : (rng() < 0.35 ? 1 : 0));
  for (let zi = 0; zi < zTarget; zi++) {
    const zx = centerX + (rng() - 0.5) * 28;
    const zz = centerZ + (rng() - 0.5) * 28;
    zombieSpots.push({ id: `zc_${cx}_${cz}_${zi}`, x: +zx.toFixed(1), z: +zz.toFixed(1) });
  }

  return {
    cx, cz, key, chunkSeed, originX, originZ, centerX, centerZ,
    biome: sample.biome,
    isWater: false,
    roads, buildings, trees, lamps, lootSpots, vehicleSpots, zombieSpots
  };
}

/**
 * Valida e ajusta um ponto de nascimento no mapa (garante terra firme, fora de água/prédios,
 * dentro dos limites e opcionalmente respeitando distância mínima de jogadores não aliados).
 */
export function validateSpawnPoint(macroMap, rawX, rawZ, opts = {}) {
  const halfLim = macroMap ? (macroMap.halfMeters - 48) : (opts.halfMeters || 450);
  const clamp = (v) => Math.max(-halfLim, Math.min(halfLim, v));
  const buildings = opts.buildings || [];
  const enemySpawns = opts.enemySpawns || [];
  const minEnemyDist = opts.minEnemyDist || 0;
  const minEnemySq = minEnemyDist * minEnemyDist;

  const isSpotSafe = (x, z) => {
    if (Math.abs(x) > halfLim || Math.abs(z) > halfLim) return false;
    if (macroMap) {
      const s = sampleMacroTerrain(macroMap, x, z);
      if (s.isWater) return false;
      // Verifica prédios determinísticos do chunk onde o ponto cai
      const { cx, cz } = worldToChunk(x, z, macroMap.chunkSize || 64);
      const bp = generateChunkBlueprint(macroMap, cx, cz);
      for (let i = 0; i < bp.buildings.length; i++) {
        const b = bp.buildings[i];
        if ((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z) < 12.5 * 12.5) return false;
      }
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const rad = (b.r || 9) + 3.0;
      if ((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z) < rad * rad) return false;
    }
    if (minEnemyDist > 0) {
      for (let i = 0; i < enemySpawns.length; i++) {
        const e = enemySpawns[i];
        if ((x - e.x) * (x - e.x) + (z - e.z) * (z - e.z) < minEnemySq) return false;
      }
    }
    return true;
  };

  const sx = clamp(Number(rawX) || 0);
  const sz = clamp(Number(rawZ) || 0);
  if (isSpotSafe(sx, sz)) {
    const info = macroMap ? sampleMacroTerrain(macroMap, sx, sz) : null;
    return { x: +sx.toFixed(1), z: +sz.toFixed(1), adjusted: false, region: info?.nearestCity?.name || 'Área Aberta', biome: info?.biome || 'urban' };
  }

  // Busca em espiral determinística o ponto válido mais próximo
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [0.707, 0.707], [-0.707, 0.707], [-0.707, -0.707], [0.707, -0.707]];
  for (let rad = 14; rad <= 420; rad += 16) {
    for (let di = 0; di < dirs.length; di++) {
      const tx = clamp(sx + dirs[di][0] * rad);
      const tz = clamp(sz + dirs[di][1] * rad);
      if (isSpotSafe(tx, tz)) {
        const info = macroMap ? sampleMacroTerrain(macroMap, tx, tz) : null;
        return { x: +tx.toFixed(1), z: +tz.toFixed(1), adjusted: true, region: info?.nearestCity?.name || 'Área Aberta', biome: info?.biome || 'urban' };
      }
    }
  }

  // Último fallback seguro: centro da primeira cidade (eixo de rua)
  const fx = macroMap && macroMap.cities[0] ? macroMap.cities[0].x : 0;
  const fz = macroMap && macroMap.cities[0] ? macroMap.cities[0].z : 0;
  return { x: fx, z: fz, adjusted: true, region: macroMap?.cities[0]?.name || 'Centro', biome: 'urban' };
}

/* ============================================================================
   ATUALIZAÇÃO 2 & 3 — REGRAS CONFIGURÁVEIS, SÍNTESE OSM, MERGE DE POIs MÉDICOS,
   PVP DAYZ, MIRA EM VEÍCULOS, RECUO POR MOLA, MORTES CONTEXTUAIS & BALÍSTICA
   ============================================================================ */

export const FILL_RULES = {
  fillBuildingsOnStreetsOnly: true,
  fillCellSize: 100,
  minStreetLengthPerCell: 60,
  keepOsmBuildingsUntouched: true,
  buildingMix: { house: 0.60, building: 0.25, shop: 0.10, warehouse: 0.05 }
};

export const POI_MERGE = {
  hospital: {
    tags: ['hospital', 'upa', 'clinic_emergency', 'pronto_socorro'],
    radius: 150,
    minCount: 3,
    maxScale: 2.5
  },
  pharmacy: {
    tags: ['pharmacy', 'drugstore', 'farmacia'],
    radius: 120,
    minCount: 3,
    maxScale: 2.0
  }
};

/**
 * Classifica um prédio/POI bruto em categoria médica de POI_MERGE ('hospital' | 'pharmacy' | null).
 */
function _resolveMedicalPoiCategory(rb, mergeCfg) {
  if (!rb) return null;
  const pref = String(rb.prefab || '').toLowerCase();
  const nm = String(rb.name || '').toLowerCase();
  const tag = String(rb.amenity || rb.healthcare || rb.osmTag || '').toLowerCase();

  if (mergeCfg.hospital) {
    if (pref === 'hospital') return 'hospital';
    for (let i = 0; i < mergeCfg.hospital.tags.length; i++) {
      const t = mergeCfg.hospital.tags[i];
      if (tag === t || nm.includes(t) || nm.includes('upa ') || nm.startsWith('upa') || nm.includes('pronto socorro') || nm.includes('pronto-socorro')) {
        return 'hospital';
      }
    }
  }
  if (mergeCfg.pharmacy) {
    if (pref === 'pharmacy') return 'pharmacy';
    for (let i = 0; i < mergeCfg.pharmacy.tags.length; i++) {
      const t = mergeCfg.pharmacy.tags[i];
      if (tag === t || nm.includes(t) || nm.includes('drogaria') || nm.includes('farmácia') || nm.includes('farmacia')) {
        return 'pharmacy';
      }
    }
  }
  return null;
}

/**
 * Agrupa hospitais/UPAs e farmácias muito próximos (Union-Find determinístico)
 * em um único POI maior e central quando o grupo atinge minCount (padrão >= 3).
 * Unidades isoladas (1 ou 2) permanecem intactas.
 */
export function mergeNearbyMedicalPois(rawBuildings, opts = {}) {
  const list = Array.isArray(rawBuildings) ? rawBuildings : [];
  if (list.length < 2) {
    return { buildings: list.slice(), mergedGroups: 0, absorbedCount: 0 };
  }
  const cfg = {
    hospital: { ...POI_MERGE.hospital, ...(opts.hospital || {}) },
    pharmacy: { ...POI_MERGE.pharmacy, ...(opts.pharmacy || {}) }
  };

  // Ordenação determinística por coordenadas antes do Union-Find (mesmo resultado em qualquer cliente)
  const indexed = list.map((b, idx) => ({
    b,
    idx,
    cat: _resolveMedicalPoiCategory(b, cfg),
    x: Number(b.x) || 0,
    z: Number(b.z) || 0
  }));

  const removedIndices = new Set();
  const mergedResults = [];
  let mergedGroups = 0;
  let absorbedCount = 0;

  for (const catKey of ['hospital', 'pharmacy']) {
    const rule = cfg[catKey];
    if (!rule || rule.minCount < 2) continue;
    const members = indexed
      .filter((it) => it.cat === catKey)
      .sort((a, b) => (a.x - b.x) || (a.z - b.z) || (a.idx - b.idx));
    if (members.length < rule.minCount) continue;

    const n = members.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (i) => {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    };
    const unite = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) {
        if (ra < rb) parent[rb] = ra;
        else parent[ra] = rb;
      }
    };

    const rSq = rule.radius * rule.radius;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = members[i].x - members[j].x;
        const dz = members[i].z - members[j].z;
        if (dx * dx + dz * dz <= rSq) unite(i, j);
      }
    }

    const clusters = new Map();
    for (let i = 0; i < n; i++) {
      const root = find(i);
      let arr = clusters.get(root);
      if (!arr) { arr = []; clusters.set(root, arr); }
      arr.push(members[i]);
    }

    for (const cluster of clusters.values()) {
      if (cluster.length < rule.minCount) continue;
      mergedGroups++;
      absorbedCount += (cluster.length - 1);

      let sumX = 0, sumZ = 0;
      for (const m of cluster) { sumX += m.x; sumZ += m.z; }
      const cx = sumX / cluster.length;
      const cz = sumZ / cluster.length;

      // Escolhe o membro mais central (desempate por nome preenchido e tamanho/andares)
      let primary = cluster[0];
      let bestScore = Infinity;
      for (const m of cluster) {
        const d = Math.hypot(m.x - cx, m.z - cz);
        const nameBonus = (m.b.name && String(m.b.name).trim().length > 2) ? -12 : 0;
        const floorBonus = (Number(m.b.floors) || 1) * -4;
        const sc = d + nameBonus + floorBonus;
        if (sc < bestScore) { bestScore = sc; primary = m; }
      }

      for (const m of cluster) removedIndices.add(m.idx);

      const scaleFactor = Math.min(
        rule.maxScale,
        +(1 + (cluster.length - 1) * (catKey === 'hospital' ? 0.32 : 0.25)).toFixed(2)
      );
      const baseFloors = Number(primary.b.floors) || (catKey === 'hospital' ? 2 : 1);
      const mergedFloors = Math.min(catKey === 'hospital' ? 4 : 2, baseFloors + Math.min(2, Math.floor((cluster.length - 1) / 2)));
      const defaultName = catKey === 'hospital'
        ? `Complexo Hospitalar (${cluster.length} unid.)`
        : `Mega Farmácia Central (${cluster.length} unid.)`;
      const primaryName = (primary.b.name && String(primary.b.name).trim())
        ? `${String(primary.b.name).trim()}`
        : defaultName;

      mergedResults.push({
        ...primary.b,
        x: +primary.x.toFixed(1),
        z: +primary.z.toFixed(1),
        prefab: catKey,
        floors: mergedFloors,
        highTier: true,
        mergedCount: cluster.length,
        poiScale: scaleFactor,
        name: primaryName
      });
    }
  }

  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (!removedIndices.has(i)) out.push(list[i]);
  }
  for (let i = 0; i < mergedResults.length; i++) out.push(mergedResults[i]);
  return { buildings: out, mergedGroups, absorbedCount };
}

/**
 * Detecta células urbanas (ex: 100x100m) com ruas mapeadas no OSM mas ZERO construções OSM,
 * e gera lotes determinísticos alinhados às ruas sem NUNCA alterar células que já possuem
 * construções OSM. Ignora rodovias/pontes/túneis/trilhas isoladas.
 */
export function synthesizeStreetOnlyBuildings(roads, osmBuildings, opts = {}) {
  const rules = { ...FILL_RULES, ...(opts.rules || opts) };
  const halfM = Number(opts.halfM) || 500;
  const worldSeed = Number(opts.worldSeed) || 1337;
  const maxGenerated = Number(opts.maxGenerated) || 260;

  if (!rules.fillBuildingsOnStreetsOnly || !Array.isArray(roads) || roads.length === 0) {
    return { generated: [], filledCells: 0, skippedOsmCells: 0 };
  }

  const cellSize = Math.max(40, Number(rules.fillCellSize) || 100);
  const minStreetLen = Math.max(15, Number(rules.minStreetLengthPerCell) || 60);
  const existing = Array.isArray(osmBuildings) ? osmBuildings : [];

  // 1. Marca TODAS as células que já possuem qualquer construção OSM (intocáveis!)
  const osmCells = new Set();
  for (let i = 0; i < existing.length; i++) {
    const b = existing[i];
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
    const cx = Math.floor(b.x / cellSize);
    const cz = Math.floor(b.z / cellSize);
    osmCells.add(`${cx},${cz}`);
  }

  // 2. Acumula segmentos de ruas elegíveis por célula (ignora rodovias/pontes/túneis/trilhas/estacionamentos)
  const ignoredClasses = new Set(['highway', 'motorway', 'trunk', 'footway', 'cycleway', 'path', 'track', 'bridleway', 'parking']);
  const cellRoadLen = new Map();
  const cellSegs = new Map();
  const allSegs = [];

  for (let ri = 0; ri < roads.length; ri++) {
    const rd = roads[ri];
    if (!rd || !Array.isArray(rd.pts) || rd.pts.length < 2) continue;
    const cls = String(rd.roadClass || 'street').toLowerCase();
    if (ignoredClasses.has(cls) || rd.bridge || rd.tunnel) continue;
    const hw = (Number(rd.width) || 8.2) * 0.5;
    const swW = cls === 'avenue' ? 2.4 : (cls === 'service' || cls === 'passage' ? 1.15 : 1.85);
    const landuse = String(rd.landuse || '').toLowerCase();

    for (let i = 1; i < rd.pts.length; i++) {
      const pA = rd.pts[i - 1], pB = rd.pts[i];
      const ax = Array.isArray(pA) ? pA[0] : pA.x;
      const az = Array.isArray(pA) ? pA[1] : pA.z;
      const bx = Array.isArray(pB) ? pB[0] : pB.x;
      const bz = Array.isArray(pB) ? pB[1] : pB.z;
      const len = Math.hypot(bx - ax, bz - az);
      if (!Number.isFinite(len) || len < 4) continue;

      const seg = {
        ax, az, bx, bz, len,
        tx: (bx - ax) / len, tz: (bz - az) / len,
        hw, swW, roadClass: cls, landuse
      };
      allSegs.push(seg);

      const midX = (ax + bx) * 0.5;
      const midZ = (az + bz) * 0.5;
      const cx = Math.floor(midX / cellSize);
      const cz = Math.floor(midZ / cellSize);
      const k = `${cx},${cz}`;
      cellRoadLen.set(k, (cellRoadLen.get(k) || 0) + len);
      let arr = cellSegs.get(k);
      if (!arr) { arr = []; cellSegs.set(k, arr); }
      arr.push(seg);
    }
  }

  // 3. Para cada célula SEM construções OSM e com >= minStreetLengthPerCell de rua, gera lotes ao longo da via
  const generated = [];
  let filledCells = 0;
  let skippedOsmCells = 0;

  const isBlocked = (x, z, rNeed) => {
    if (Math.abs(x) > halfM - 16 || Math.abs(z) > halfM - 16) return true;
    // Não pode invadir nenhuma via
    for (let i = 0; i < allSegs.length; i++) {
      const s = allSegs[i];
      const clear = s.hw + s.swW + rNeed * 0.62;
      const vx = s.bx - s.ax, vz = s.bz - s.az;
      const l2 = vx * vx + vz * vz;
      const t = l2 > 1e-4 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / l2)) : 0;
      const dx = x - (s.ax + t * vx), dz = z - (s.az + t * vz);
      if (dx * dx + dz * dz < clear * clear) return true;
    }
    // Não pode sobrepor construção OSM existente
    for (let i = 0; i < existing.length; i++) {
      const eb = existing[i];
      const minD = rNeed + (eb.r || 7.2);
      if ((x - eb.x) * (x - eb.x) + (z - eb.z) * (z - eb.z) < minD * minD) return true;
    }
    // Não pode sobrepor construção gerada anteriormente
    for (let i = 0; i < generated.length; i++) {
      const gb = generated[i];
      const minD = (rNeed + gb.r) * 0.90;
      if ((x - gb.x) * (x - gb.x) + (z - gb.z) * (z - gb.z) < minD * minD) return true;
    }
    return false;
  };

  // Ordena chaves de células para determinismo absoluto
  const sortedCellKeys = Array.from(cellRoadLen.keys()).sort();
  for (let ci = 0; ci < sortedCellKeys.length && generated.length < maxGenerated; ci++) {
    const k = sortedCellKeys[ci];
    if (rules.keepOsmBuildingsUntouched && osmCells.has(k)) {
      skippedOsmCells++;
      continue;
    }
    const totalLen = cellRoadLen.get(k) || 0;
    if (totalLen < minStreetLen) continue;

    const segs = cellSegs.get(k);
    if (!segs || segs.length === 0) continue;
    const [cxStr, czStr] = k.split(',');
    const cx = Number(cxStr) || 0;
    const cz = Number(czStr) || 0;
    const cellRng = createDeterministicRng(hashInt32(worldSeed ^ 0x4b1d, cx, cz));

    const isDenseUrban = totalLen > minStreetLen * 2.8 || Math.hypot(cx * cellSize, cz * cellSize) < halfM * 0.35;
    let addedInCell = 0;

    for (let si = 0; si < segs.length && generated.length < maxGenerated; si++) {
      const seg = segs[si];
      const lotStep = seg.roadClass === 'avenue' ? 21 : 18.5;
      const samples = Math.max(1, Math.min(6, Math.floor(seg.len / lotStep)));
      const nx = -seg.tz, nz = seg.tx;

      for (let sIdx = 0; sIdx < samples && generated.length < maxGenerated; sIdx++) {
        const frac = (sIdx + 0.5) / samples;
        const mx = seg.ax + (seg.bx - seg.ax) * frac;
        const mz = seg.az + (seg.bz - seg.az) * frac;

        for (const side of [-1, 1]) {
          if (generated.length >= maxGenerated) break;
          // Variedade orgânica: deixa alguns lotes abertos (quintais/terrenos)
          if (cellRng() < 0.18) continue;

          const roll = cellRng();
          let prefab = 'house';
          if (seg.landuse === 'industrial') {
            prefab = roll < 0.55 ? 'shop' : (roll < 0.85 ? 'building' : 'house');
          } else if (seg.roadClass === 'avenue' || isDenseUrban) {
            prefab = roll < 0.42 ? 'building' : (roll < 0.72 ? 'shop' : 'house');
          } else {
            const mix = rules.buildingMix || FILL_RULES.buildingMix;
            const cHouse = mix.house ?? 0.6;
            const cApt = cHouse + (mix.building ?? mix.apartment ?? 0.25);
            const cShop = cApt + (mix.shop ?? 0.1);
            prefab = roll < cHouse ? 'house' : (roll < cApt ? 'building' : (roll < cShop ? 'shop' : 'shop'));
          }

          const rNeed = prefab === 'building' ? 8.6 : (prefab === 'shop' ? 7.4 : 6.4);
          const frontD = prefab === 'building' ? 5.8 : (prefab === 'shop' ? 4.9 : 4.8);
          const distOff = seg.hw + seg.swW + frontD + 0.65 + cellRng() * 1.15;
          const bx = +(mx + nx * side * distOff).toFixed(1);
          const bz = +(mz + nz * side * distOff).toFixed(1);

          // Garante que o lote gerado não vaze para dentro de uma célula que tem casas OSM
          const lotCellKey = `${Math.floor(bx / cellSize)},${Math.floor(bz / cellSize)}`;
          if (rules.keepOsmBuildingsUntouched && osmCells.has(lotCellKey)) continue;
          if (isBlocked(bx, bz, rNeed)) continue;

          const faceDx = -nx * side, faceDz = -nz * side;
          const rotY = +Math.atan2(faceDx, faceDz).toFixed(4);
          const dir = Math.abs(faceDx) > Math.abs(faceDz) ? (faceDx > 0 ? 1 : 3) : (faceDz > 0 ? 0 : 2);
          const floors = prefab === 'building'
            ? (2 + ((cellRng() * 3) | 0))
            : (prefab === 'shop' ? (cellRng() < 0.45 ? 2 : 1) : (cellRng() < 0.28 ? 2 : 1));

          generated.push({
            x: bx,
            z: bz,
            r: rNeed,
            dir,
            rotY,
            prefab,
            floors,
            highTier: prefab === 'building' || cellRng() < 0.22,
            seed: hashInt32(worldSeed, Math.round(bx * 10), Math.round(bz * 10)),
            name: prefab === 'building' ? 'Edifício Residencial' : (prefab === 'shop' ? 'Comércio Local' : ''),
            generated: true
          });
          addedInCell++;
        }
      }
    }
    if (addedInCell > 0) filledCells++;
  }

  return { generated, filledCells, skippedOsmCells };
}

/**

*/
export function computeStairwellSlabLayout({
  W,
  D,
  wT = 0.22,
  stairX,
  stairW,
  stairZStart,
  stepCount,
  stepDepth,
  wellPadX = 0.10,
  headroomLeadZ = -0.02
}) {
  const innerMinX = -W * 0.5 + wT;
  const innerMaxX = W * 0.5 - wT;
  const innerMinZ = -D * 0.5 + wT;
  const innerMaxZ = D * 0.5 - wT;
  const innerD = Math.max(0.5, innerMaxZ - innerMinZ);

  const stairZEnd = stairZStart - stepCount * stepDepth;
  const wellMinX = innerMinX;
  const wellMaxX = Math.min(innerMaxX - 0.8, Math.max(wellMinX + stairW + 0.04, stairX + stairW * 0.5 + wellPadX));
  // O patamar traseiro encosta exatamente no topo do último degrau (zero vão aberto para cair!)
  const wellMinZ = Math.max(innerMinZ + 0.75, Math.min(innerMaxZ - 1.2, stairZEnd + 0.02));
  // O patamar dianteiro termina rente ao degrau 0 do lance seguinte (>2.5m de pé-direito livre abaixo e zero fresta entre andares 2->3!)
  const wellMaxZ = Math.min(innerMaxZ, Math.max(wellMinZ + 1.4, stairZStart + headroomLeadZ));

  const rightSlabW = innerMaxX - wellMaxX;
  const rightSlab = rightSlabW > 0.15
    ? {
        cx: wellMaxX + rightSlabW * 0.5,
        cz: 0,
        w: rightSlabW,
        d: innerD
      }
    : null;

  const wellW = wellMaxX - wellMinX;
  const wellCx = (wellMinX + wellMaxX) * 0.5;

  const backLandingD = wellMinZ - innerMinZ;
  const backLanding = backLandingD > 0.15
    ? {
        cx: wellCx,
        cz: innerMinZ + backLandingD * 0.5,
        w: wellW,
        d: backLandingD
      }
    : null;

  const frontLandingD = innerMaxZ - wellMaxZ;
  const frontLanding = frontLandingD > 0.22
    ? {
        cx: wellCx,
        cz: wellMaxZ + frontLandingD * 0.5,
        w: wellW,
        d: frontLandingD
      }
    : null;

  const entryZ = Math.min(innerMaxZ - 0.50, stairZStart + 0.62);
  const exitZ = Math.max(innerMinZ + 0.45, stairZEnd - 0.55);

  return {
    well: { minX: wellMinX, maxX: wellMaxX, minZ: wellMinZ, maxZ: wellMaxZ },
    rightSlab,
    backLanding,
    frontLanding,
    stairZStart,
    stairZEnd,
    stairwayLocal: {
      entryX: stairX,
      entryZ,
      bottomX: stairX,
      bottomZ: stairZStart,
      topX: stairX,
      topZ: exitZ,
      stairW
    }
  };
}

/**
 * Testa se o ponto (x, z) expandido por `radius` projeta sobre o colisor AABB ou OBB no plano XZ.
 */
function _pointInColliderSupportXZ(b, x, z, radius) {
  if (b.obb) {
    const o = b.obb;
    const dx = x - o.cx;
    const dz = z - o.cz;
    const lx = dx * o.ux + dz * o.uz;
    const lz = dx * o.vx + dz * o.vz;
    return Math.abs(lx) <= (o.hx + radius) && Math.abs(lz) <= (o.hz + radius);
  }
  return x >= (b.minX - radius) && x <= (b.maxX + radius) && z >= (b.minZ - radius) && z <= (b.maxZ + radius);
}

/**
 * Resolve a altura de piso suportada por terreno + degraus + lajes superiores para qualquer entidade
 * (zumbis, NPCs), respeitando `stepH` para subir escadas sem teleportar através de tetos!
 */
export function computeEntitySupportedFloorY({
  curY = 0,
  terrainY = 0,
  colliders = [],
  x = 0,
  z = 0,
  radius = 0.28,
  stepH = 0.54,
  ignoreVehicleId = null
} = {}) {
  let floorH = Number.isFinite(terrainY) ? terrainY : 0;
  const maxStepY = (Number.isFinite(curY) ? curY : floorH) + stepH + 0.08;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (!b || !b.active) continue;
    if (ignoreVehicleId && b.isVehicleId === ignoreVehicleId) continue;
    if (b.isDoorCollider || b.isWindowCollider) continue;
    if (b.maxY > maxStepY || b.maxY < floorH) continue;
    if (_pointInColliderSupportXZ(b, x, z, radius)) {
      floorH = b.maxY;
    }
  }
  return floorH;
}

/**
 * Gera colisores sólidos em degraus para telhados de duas águas + laje de forro de segurança,
 * garantindo que jogadores possam caminhar por cima de qualquer telhado inclinado sem cair para dentro.
 */
export function computePitchedRoofStepColliders({
  w = 10,
  d = 8,
  topY = 3.5,
  pitch = 0.42,
  steps = 6,
  overhangX = 0.45,
  overhangZ = 0.45
} = {}) {
  const safeSteps = Math.max(3, Math.min(10, Math.floor(steps || 6)));
  const hSpan = (w * 0.5) + overhangX;
  const zLen = d + overhangZ * 2;
  const tanP = Math.tan(Math.max(0.08, pitch));
  const boxes = [];

  // 1) Laje base sólida no forro (impede queda por beiral, empena ou junção de telhado)
  boxes.push({
    x: 0,
    y: topY - 0.02,
    z: 0,
    w: w + overhangX * 2,
    h: 0.24,
    d: zLen,
    role: 'attic_slab'
  });

  // 2) Degraus simétricos subindo ambas as águas até a cumeeira (cada degrau <= 0.42m para passo suave)
  const stripW = hSpan / safeSteps;
  for (let i = 0; i < safeSteps; i++) {
    const innerEdge = hSpan - (i + 1) * stripW;
    const outerEdge = hSpan - i * stripW;
    const midFromEave = (i + 0.5) * stripW;
    const stepTopY = topY + 0.14 + midFromEave * tanP;
    const stepH = 0.28;
    const cxMag = (innerEdge + outerEdge) * 0.5;
    const overlapW = stripW + 0.14;
    boxes.push({
      x: -cxMag,
      y: stepTopY - stepH * 0.5,
      z: 0,
      w: overlapW,
      h: stepH,
      d: zLen,
      role: 'roof_slope_l'
    });
    boxes.push({
      x: cxMag,
      y: stepTopY - stepH * 0.5,
      z: 0,
      w: overlapW,
      h: stepH,
      d: zLen,
      role: 'roof_slope_r'
    });
  }

  return boxes;
}
