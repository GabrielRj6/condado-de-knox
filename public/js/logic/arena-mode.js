// Condado de Knox — Domínio: Modo Arena PvP Compacta Interligada & Spawn Inteligente
// Mantido pelo subagente: world-architect (ver AGENTS.md)

/**
 * Gera o layout determinístico completo do modo Arena PvP (Mata-Mata):
 * Mapa compacto 104×104m totalmente interligado em dois níveis (térreo + passarelas/tetos superiores),
 * sem becos sem saída, com 4 compostos de canto, plataforma central elevada com 4 rampas,
 * 4 passarelas periféricas, 4 pontes de ligação ao centro, coberturas táticas,
 * 8 pontos de spawn anti-camp e 28 pontos de reposição rápida de armas/munição/kits.
 */
export function generateArenaLayout(seed = 7777) {
  const sizeM = 104;
  const half = sizeM * 0.5;
  const deckY = 3.2;
  const wallH = 5.8;

  const structures = [];
  const ramps = [];
  const bridges = [];
  const cover = [];
  const spawnPoints = [];
  const lootPads = [];
  const lights = [];

  // 1) Muros perimetrais fechados (4 lados)
  structures.push(
    { kind: 'perimeter', x: 0, y: wallH * 0.5, z: -half, w: sizeM + 1.2, h: wallH, d: 1.0, mat: 'concrete' },
    { kind: 'perimeter', x: 0, y: wallH * 0.5, z:  half, w: sizeM + 1.2, h: wallH, d: 1.0, mat: 'concrete' },
    { kind: 'perimeter', x: -half, y: wallH * 0.5, z: 0, w: 1.0, h: wallH, d: sizeM + 1.2, mat: 'concrete' },
    { kind: 'perimeter', x:  half, y: wallH * 0.5, z: 0, w: 1.0, h: wallH, d: sizeM + 1.2, mat: 'concrete' }
  );

  // 2) Plataforma Central Killhouse (14×14m em y=3.2m, aberta por baixo nas 4 direções!)
  const cSize = 14;
  structures.push(
    { kind: 'central_deck', x: 0, y: deckY - 0.16, z: 0, w: cSize, h: 0.32, d: cSize, mat: 'concrete', roof: true }
  );
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      structures.push({
        kind: 'column',
        x: sx * (cSize * 0.5 - 0.7),
        y: (deckY - 0.32) * 0.5,
        z: sz * (cSize * 0.5 - 0.7),
        w: 1.2,
        h: deckY - 0.32,
        d: 1.2,
        mat: 'metal'
      });
      cover.push(
        { kind: 'parapet', x: sx * (cSize * 0.5 - 1.6), y: deckY + 0.55, z: sz * (cSize * 0.5 - 0.25), w: 2.8, h: 1.1, d: 0.35, mat: 'concrete' },
        { kind: 'parapet', x: sx * (cSize * 0.5 - 0.25), y: deckY + 0.55, z: sz * (cSize * 0.5 - 1.6), w: 0.35, h: 1.1, d: 2.8, mat: 'concrete' }
      );
    }
  }
  cover.push(
    { kind: 'crate', x: 0, y: deckY + 0.65, z: 0, w: 2.2, h: 1.3, d: 2.2, mat: 'wood' },
    { kind: 'barrier', x: -2.6, y: 0.55, z: 0, w: 0.55, h: 1.1, d: 3.4, mat: 'concrete' },
    { kind: 'barrier', x:  2.6, y: 0.55, z: 0, w: 0.55, h: 1.1, d: 3.4, mat: 'concrete' }
  );

  // 4 Rampas escalonadas largas subindo do chão para a Plataforma Central pelos 4 lados (N, S, L, O)
  ramps.push(
    { id: 'center_n', x: 0, zStart: -14.2, zEnd: -cSize * 0.5, yStart: 0, yEnd: deckY, width: 3.2, axis: 'z', steps: 11 },
    { id: 'center_s', x: 0, zStart:  14.2, zEnd:  cSize * 0.5, yStart: 0, yEnd: deckY, width: 3.2, axis: 'z', steps: 11 },
    { id: 'center_w', z: 0, xStart: -14.2, xEnd: -cSize * 0.5, yStart: 0, yEnd: deckY, width: 3.2, axis: 'x', steps: 11 },
    { id: 'center_e', z: 0, xStart:  14.2, xEnd:  cSize * 0.5, yStart: 0, yEnd: deckY, width: 3.2, axis: 'x', steps: 11 }
  );

  // 3) 4 Compostos Táticos de Canto (NW, NE, SW, SE em ±28m) — todos interligados no térreo e no teto!
  const cornerDefs = [
    { id: 'nw', name: 'Bunker Noroeste', cx: -28, cz: -28, inX:  1, inZ:  1, colorTag: 'blue' },
    { id: 'ne', name: 'Bunker Nordeste', cx:  28, cz: -28, inX: -1, inZ:  1, colorTag: 'red' },
    { id: 'sw', name: 'Bunker Sudoeste', cx: -28, cz:  28, inX:  1, inZ: -1, colorTag: 'amber' },
    { id: 'se', name: 'Bunker Sudeste',  cx:  28, cz:  28, inX: -1, inZ: -1, colorTag: 'green' }
  ];
  const compSize = 15;
  const compHalf = compSize * 0.5;

  for (const c of cornerDefs) {
    structures.push({
      kind: 'compound_roof',
      id: c.id,
      x: c.cx,
      y: deckY - 0.16,
      z: c.cz,
      w: compSize,
      h: 0.32,
      d: compSize,
      mat: 'concrete',
      roof: true,
      colorTag: c.colorTag
    });

    const wallT = 0.4;
    const wallFullH = deckY - 0.32;
    const segLen = 5.0;
    for (const side of [-1, 1]) {
      structures.push(
        { kind: 'wall', x: c.cx - (compHalf - segLen * 0.5), y: wallFullH * 0.5, z: c.cz + side * (compHalf - wallT * 0.5), w: segLen, h: wallFullH, d: wallT, mat: 'brick', colorTag: c.colorTag },
        { kind: 'wall', x: c.cx + (compHalf - segLen * 0.5), y: wallFullH * 0.5, z: c.cz + side * (compHalf - wallT * 0.5), w: segLen, h: wallFullH, d: wallT, mat: 'brick', colorTag: c.colorTag }
      );
      structures.push(
        { kind: 'wall', x: c.cx + side * (compHalf - wallT * 0.5), y: wallFullH * 0.5, z: c.cz - (compHalf - segLen * 0.5), w: wallT, h: wallFullH, d: segLen, mat: 'brick', colorTag: c.colorTag },
        { kind: 'wall', x: c.cx + side * (compHalf - wallT * 0.5), y: wallFullH * 0.5, z: c.cz + (compHalf - segLen * 0.5), w: wallT, h: wallFullH, d: segLen, mat: 'brick', colorTag: c.colorTag }
      );
    }

    cover.push(
      { kind: 'parapet', x: c.cx - c.inX * (compHalf - 0.25), y: deckY + 0.55, z: c.cz, w: 0.35, h: 1.1, d: compSize - 2.0, mat: 'concrete' },
      { kind: 'parapet', x: c.cx, y: deckY + 0.55, z: c.cz - c.inZ * (compHalf - 0.25), w: compSize - 2.0, h: 1.1, d: 0.35, mat: 'concrete' },
      { kind: 'crate', x: c.cx, y: 0.65, z: c.cz, w: 2.0, h: 1.3, d: 2.0, mat: 'wood' }
    );

    ramps.push({
      id: `ramp_${c.id}`,
      x: c.cx + c.inX * (compHalf + 1.8),
      zStart: c.cz - c.inZ * 4.2,
      zEnd: c.cz + c.inZ * 3.8,
      yStart: 0,
      yEnd: deckY,
      width: 2.8,
      axis: 'z',
      steps: 11
    });

    lights.push({ x: c.cx, y: deckY + 2.8, z: c.cz, color: c.colorTag });
  }

  // 4) Passarelas Elevadas (Skybridges) ligando os 4 compostos em anel + 4 pontes para o Centro!
  const bridgeW = 3.4;
  const ringSpan = (28 - compHalf) * 2;
  bridges.push(
    { id: 'bridge_n', x: 0, y: deckY - 0.14, z: -28, w: ringSpan + 0.4, h: 0.28, d: bridgeW, mat: 'metal' },
    { id: 'bridge_s', x: 0, y: deckY - 0.14, z:  28, w: ringSpan + 0.4, h: 0.28, d: bridgeW, mat: 'metal' },
    { id: 'bridge_w', x: -28, y: deckY - 0.14, z: 0, w: bridgeW, h: 0.28, d: ringSpan + 0.4, mat: 'metal' },
    { id: 'bridge_e', x:  28, y: deckY - 0.14, z: 0, w: bridgeW, h: 0.28, d: ringSpan + 0.4, mat: 'metal' }
  );
  const spokeLen = (28 - bridgeW * 0.5) - (cSize * 0.5);
  const spokeMid = (cSize * 0.5) + spokeLen * 0.5;
  bridges.push(
    { id: 'spoke_n', x: -4.8, y: deckY - 0.14, z: -spokeMid, w: 2.6, h: 0.28, d: spokeLen + 0.4, mat: 'metal' },
    { id: 'spoke_s', x:  4.8, y: deckY - 0.14, z:  spokeMid, w: 2.6, h: 0.28, d: spokeLen + 0.4, mat: 'metal' },
    { id: 'spoke_w', x: -spokeMid, y: deckY - 0.14, z:  4.8, w: spokeLen + 0.4, h: 0.28, d: 2.6, mat: 'metal' },
    { id: 'spoke_e', x:  spokeMid, y: deckY - 0.14, z: -4.8, w: spokeLen + 0.4, h: 0.28, d: 2.6, mat: 'metal' }
  );

  for (const [bx, bz] of [[0, -28], [0, 28], [-28, 0], [28, 0]]) {
    structures.push({ kind: 'column', x: bx, y: (deckY - 0.28) * 0.5, z: bz, w: 0.9, h: deckY - 0.28, d: 0.9, mat: 'metal' });
    cover.push({
      kind: 'barrier',
      x: bx,
      y: deckY + 0.5,
      z: bz,
      w: bx === 0 ? 0.45 : 1.8,
      h: 1.0,
      d: bz === 0 ? 0.45 : 1.8,
      mat: 'concrete'
    });
  }

  // 5) Coberturas Táticas nos corredores de combate (containers caminháveis + barreiras)
  const containerCoords = [
    { x: -16, z: -16, w: 2.6, h: 2.6, d: 6.2, color: 'blue' },
    { x:  16, z:  16, w: 2.6, h: 2.6, d: 6.2, color: 'red' },
    { x:  16, z: -16, w: 6.2, h: 2.6, d: 2.6, color: 'amber' },
    { x: -16, z:  16, w: 6.2, h: 2.6, d: 2.6, color: 'green' }
  ];
  for (const ct of containerCoords) {
    cover.push({ kind: 'container', x: ct.x, y: ct.h * 0.5, z: ct.z, w: ct.w, h: ct.h, d: ct.d, mat: 'metal', colorTag: ct.color });
  }
  const barrierCoords = [
    { x: 0, z: -38, w: 5.5, h: 1.25, d: 0.7 },
    { x: 0, z:  38, w: 5.5, h: 1.25, d: 0.7 },
    { x: -38, z: 0, w: 0.7, h: 1.25, d: 5.5 },
    { x:  38, z: 0, w: 0.7, h: 1.25, d: 5.5 },
    { x: -12, z: -38, w: 3.4, h: 1.15, d: 0.65 },
    { x:  12, z:  38, w: 3.4, h: 1.15, d: 0.65 },
    { x:  38, z: -12, w: 0.65, h: 1.15, d: 3.4 },
    { x: -38, z:  12, w: 0.65, h: 1.15, d: 3.4 }
  ];
  for (const b of barrierCoords) {
    cover.push({ kind: 'barrier', x: b.x, y: b.h * 0.5, z: b.z, w: b.w, h: b.h, d: b.d, mat: 'concrete' });
  }

  // 6) 8 Pontos de Spawn Táticos Interligados
  spawnPoints.push(
    { id: 'arena_sp_n',  name: 'Setor Norte',      x:   0, y: 0.1, z: -45, yaw: 0 },
    { id: 'arena_sp_s',  name: 'Setor Sul',        x:   0, y: 0.1, z:  45, yaw: Math.PI },
    { id: 'arena_sp_w',  name: 'Setor Oeste',      x: -45, y: 0.1, z:   0, yaw: Math.PI * 0.5 },
    { id: 'arena_sp_e',  name: 'Setor Leste',      x:  45, y: 0.1, z:   0, yaw: -Math.PI * 0.5 },
    { id: 'arena_sp_nw', name: 'Flanco Noroeste',  x: -43, y: 0.1, z: -43, yaw: Math.PI * 0.25 },
    { id: 'arena_sp_ne', name: 'Flanco Nordeste',  x:  43, y: 0.1, z: -43, yaw: -Math.PI * 0.25 },
    { id: 'arena_sp_sw', name: 'Flanco Sudoeste',  x: -43, y: 0.1, z:  43, yaw: Math.PI * 0.75 },
    { id: 'arena_sp_se', name: 'Flanco Sudeste',   x:  43, y: 0.1, z:  43, yaw: -Math.PI * 0.75 }
  );

  // 7) 28 Pontos de Loot & Reposição Rápida
  const padDefs = [
    { x:  0, y: deckY + 0.05, z: -3.2, category: 'weapon', highTier: true },
    { x:  0, y: deckY + 0.05, z:  3.2, category: 'armor',  highTier: true },
    { x: -3.2, y: deckY + 0.05, z: 0,  category: 'ammo',   highTier: true },
    { x:  3.2, y: deckY + 0.05, z: 0,  category: 'medkit', highTier: true },
    { x:  0, y: 0.05, z: -2.2,         category: 'weapon', highTier: true },
    { x:  0, y: 0.05, z:  2.2,         category: 'ammo',   highTier: true },
    ...cornerDefs.flatMap((c) => [
      { x: c.cx + c.inX * 3.5, y: 0.05,         z: c.cz,               category: 'weapon', highTier: true },
      { x: c.cx,               y: 0.05,         z: c.cz + c.inZ * 3.5, category: 'ammo',   highTier: false },
      { x: c.cx - c.inX * 3.0, y: 0.05,         z: c.cz - c.inZ * 3.0, category: 'medkit', highTier: false },
      { x: c.cx,               y: deckY + 0.05, z: c.cz,               category: 'weapon', highTier: true }
    ]),
    { x:   0, y: deckY + 0.05, z: -28, category: 'armor',  highTier: true },
    { x:   0, y: deckY + 0.05, z:  28, category: 'armor',  highTier: true },
    { x: -28, y: deckY + 0.05, z:   0, category: 'ammo',   highTier: true },
    { x:  28, y: deckY + 0.05, z:   0, category: 'ammo',   highTier: true },
    { x:   0, y: 0.05, z: -36,         category: 'weapon', highTier: false },
    { x:   0, y: 0.05, z:  36,         category: 'weapon', highTier: false }
  ];
  padDefs.forEach((p, idx) => {
    lootPads.push({ id: `arena_pad_${idx + 1}`, ...p });
  });

  return {
    seed: Number(seed) || 7777,
    sizeM,
    half,
    deckY,
    wallH,
    structures,
    ramps,
    bridges,
    cover,
    spawnPoints,
    lootPads,
    lights
  };
}

/**
 * Seleciona o ponto de spawn na Arena que maximiza a distância mínima até qualquer adversário ativo.
 */
export function selectBestArenaSpawn(spawnPoints, enemyPositions = []) {
  if (!Array.isArray(spawnPoints) || spawnPoints.length === 0) return null;
  const enemies = Array.isArray(enemyPositions) ? enemyPositions.filter(Boolean) : [];
  if (enemies.length === 0) return spawnPoints[0];

  let best = spawnPoints[0];
  let bestMinSq = -1;
  let bestSumSq = -1;

  for (let i = 0; i < spawnPoints.length; i++) {
    const sp = spawnPoints[i];
    let minSq = Infinity;
    let sumSq = 0;
    for (let j = 0; j < enemies.length; j++) {
      const e = enemies[j];
      const dx = (sp.x || 0) - (e.x || 0);
      const dz = (sp.z || 0) - (e.z || 0);
      const d2 = dx * dx + dz * dz;
      if (d2 < minSq) minSq = d2;
      sumSq += d2;
    }
    if (minSq > bestMinSq + 1e-3 || (Math.abs(minSq - bestMinSq) <= 1e-3 && sumSq > bestSumSq)) {
      bestMinSq = minSq;
      bestSumSq = sumSq;
      best = sp;
    }
  }
  return best;
}
