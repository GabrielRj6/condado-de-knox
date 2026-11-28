import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldShowPlayerOnMap,
  getVehicleSeatsList,
  getVehicleSeatMeta,
  getVehiclePhysicsSpec,
  sweptVehicleContact,
  stepVehicleLongitudinalSpeed,
  computeVehicleGroundAlignment,
  computeVehicleColliderBounds,
  selectNightStreetLamps,
  buildRoadGraph,
  computeRoadRoute,
  computeSpatialAudioParams,
  computeVehicleEngineProfile,
  mergeAndPrioritizeRoads,
  synthesizeCondoAccessRoads,
  generateWorldMacroMap,
  sampleMacroTerrain,
  generateChunkBlueprint,
  validateSpawnPoint,
  isWithinAOI,
  FILL_RULES,
  POI_MERGE,
  PVP_CONFIG,
  VEHICLE_SHOOTING,
  mergeNearbyMedicalPois,
  synthesizeStreetOnlyBuildings,
  clampVehicleAimAngles,
  stepSpringRecoil,
  selectContextualDeathStyle,
  computeBallisticDrop,
  hasZombieLineOfSight,
  findZombieTacticalPath,
  selectZombieAnimState,
  computeZombieUpdatePolicy,
  packSpatialCellKey,
  computeScopePupilMetrics,
  collectGridCellsAlongRay,
  classifyCoverMaterial,
  computePenetrationStep,
  createHostPvpAuthority
} from '../public/js/tactical-logic.js';

test('team-only map visibility hides players without team or on different teams', () => {
  assert.equal(shouldShowPlayerOnMap('team-alpha', 'team-alpha'), true);
  assert.equal(shouldShowPlayerOnMap('team-alpha', 'team-bravo'), false);
  assert.equal(shouldShowPlayerOnMap(null, 'team-alpha'), false);
  assert.equal(shouldShowPlayerOnMap('team-alpha', null), false);
  assert.equal(shouldShowPlayerOnMap(null, null), false);
  assert.equal(shouldShowPlayerOnMap('', ''), false);
});

test('vehicle specs and seat metadata distinguish cars (4 seats) from motorcycles (Piloto + Garupa)', () => {
  const carSpec = getVehiclePhysicsSpec(false);
  const motoSpec = getVehiclePhysicsSpec(true);

  assert.equal(carSpec.maxSeats, 4);
  assert.equal(motoSpec.maxSeats, 2);
  assert.ok(motoSpec.width < carSpec.width);
  assert.ok(motoSpec.capRadius < carSpec.capRadius);
  assert.ok(motoSpec.maxReverse > 0 && carSpec.maxReverse > 0, 'maxReverse must be positive magnitude');
  assert.ok(motoSpec.stepClearance < carSpec.stepClearance);

  assert.equal(getVehicleSeatsList(true).length, 2);
  const pilotSeat = getVehicleSeatMeta(true, 0);
  const garupaSeat = getVehicleSeatMeta(true, 1);
  assert.equal(pilotSeat.label, 'PILOTO');
  assert.equal(garupaSeat.label, 'GARUPA');
  assert.ok(pilotSeat.z > 0, 'Pilot must sit behind fuel tank');
  assert.ok(garupaSeat.z > pilotSeat.z + 0.35, 'Garupa must sit clearly behind Pilot');
  assert.ok(garupaSeat.y > pilotSeat.y, 'Garupa saddle sits higher than Pilot saddle');
  assert.equal(getVehicleSeatMeta(false, 0).label, 'MOTORISTA');

  // Rotated AABB swaps width and length at 90 degrees
  const bounds0 = computeVehicleColliderBounds(10, 20, 0, motoSpec.width, motoSpec.length, 0, motoSpec.height);
  const bounds90 = computeVehicleColliderBounds(10, 20, Math.PI / 2, motoSpec.width, motoSpec.length, 0, motoSpec.height);
  assert.ok(Math.abs((bounds0.maxX - bounds0.minX) - motoSpec.width) < 1e-6);
  assert.ok(Math.abs((bounds90.maxX - bounds90.minX) - motoSpec.length) < 1e-6);
});

test('motorcycle and car stay at 0 km/h when idle, brake cleanly to 0, and reverse smoothly', () => {
  const moto = getVehiclePhysicsSpec(true);
  // Idle mounted moto must stay at exact 0 (never creep to 15 km/h!)
  let v = 0;
  for (let i = 0; i < 30; i++) {
    v = stepVehicleLongitudinalSpeed(v, 0, false, 1 / 60, 22.5, 33.5, moto.maxReverse, true);
  }
  assert.equal(v, 0);

  // Accelerate then brake to complete stop with S
  v = 18;
  for (let i = 0; i < 60; i++) {
    v = stepVehicleLongitudinalSpeed(v, -1, false, 1 / 60, 22.5, 33.5, moto.maxReverse, true);
    if (v === 0) break;
  }
  assert.equal(v, 0, 'Braking with S must cleanly reach exact 0 m/s');

  // Handbrake from moving speed stops cleanly at exact 0
  v = 12;
  for (let i = 0; i < 180; i++) {
    v = stepVehicleLongitudinalSpeed(v, 0, true, 1 / 60, 22.5, 33.5, moto.maxReverse, true);
  }
  assert.equal(v, 0, 'Handbrake must reach exact 0 m/s');

  // Holding S while stopped reverses gently up to -maxReverse
  v = 0;
  for (let i = 0; i < 120; i++) {
    v = stepVehicleLongitudinalSpeed(v, -1, false, 1 / 60, 22.5, 33.5, moto.maxReverse, true);
  }
  assert.ok(v < 0 && v >= -moto.maxReverse, `Expected smooth reverse in [-${moto.maxReverse}, 0), got ${v}`);
});

test('motorcycle ground alignment keeps tires flush on flat and sloped surfaces without floating', () => {
  const flat = computeVehicleGroundAlignment(true, 1.2, 1.2, 1.2, 1.2, 1.2, 0.78, 0.24);
  assert.equal(flat.targetY, 1.2);
  assert.equal(flat.pitchSlope, 0);
  assert.equal(flat.rollSlope, 0);

  // Uphill slope: front wheel at 2.0m, rear wheel at 1.6m -> midpoint 1.8m, positive pitch, zero roll
  const uphill = computeVehicleGroundAlignment(true, 1.8, 2.0, 2.0, 1.6, 1.6, 0.78, 0.24);
  assert.ok(Math.abs(uphill.targetY - 1.8) < 1e-6);
  assert.ok(uphill.pitchSlope > 0.2);
  assert.equal(uphill.rollSlope, 0);
});

test('night streetlight selector caps point lights and forward cones for zero overdraw', () => {
  const lamps = [];
  for (let i = 0; i < 80; i++) {
    lamps.push({ lx: (i - 40) * 5, ly: 6, lz: -25 });
  }
  const { lightLamps, coneLamps } = selectNightStreetLamps(lamps, 0, 0, 0, -1, {
    maxLights: 4,
    maxCones: 20,
    lightRange: 64,
    coneRange: 92,
    coneMinCos: 0.2
  });

  assert.equal(lightLamps.length, 4);
  assert.ok(coneLamps.length <= 20 && coneLamps.length > 0);
  // Nearest lamp to (0, 0) along z=-25 is at lx=0 (d2 = 625)
  assert.equal(lightLamps[0].lm.lx, 0);

  // Behind camera (> nearAlwaysDist) lamps are excluded from cones
  const behindOnly = [{ lx: 0, ly: 6, lz: 50 }];
  const resBehind = selectNightStreetLamps(behindOnly, 0, 0, 0, -1);
  assert.equal(resBehind.coneLamps.length, 0);
});

test('road graph and A* router compute shortest connected road path with distance and ETA', () => {
  const roads = [
    { name: 'Av Principal', roadClass: 'avenue', pts: [[0, 0], [50, 0], [100, 0]] },
    { name: 'Rua Transversal', roadClass: 'street', pts: [[100, 0], [100, 50], [100, 100]] },
    { name: 'Rua Longa', roadClass: 'passage', pts: [[0, 0], [0, 120], [100, 120], [100, 100]] }
  ];
  const graph = buildRoadGraph(roads);
  const route = computeRoadRoute(graph, 2, 1, 98, 99, 20);

  assert.equal(route.viaRoads, true);
  assert.ok(route.points.length >= 4);
  assert.ok(route.totalMeters >= 190 && route.totalMeters <= 215, `Expected ~200m route, got ${route.totalMeters}`);
  assert.ok(route.etaSeconds >= 8 && route.etaSeconds <= 12);
});

test('road router falls back cleanly when road graph is empty or destination is far off-road', () => {
  const emptyGraph = buildRoadGraph([]);
  const route = computeRoadRoute(emptyGraph, 0, 0, 100, 0, 20);
  assert.equal(route.viaRoads, false);
  assert.equal(route.totalMeters, 100);
  assert.equal(route.points.length, 2);
});

test('3D spatial acoustics resolve left/right/front/back and preserve direction at long distances', () => {
  const listenerPos = { x: 0, y: 1.6, z: 0 };
  const listenerFwd = { x: 0, y: 0, z: -1 };  // Looking North (-Z)
  const listenerRight = { x: 1, y: 0, z: 0 }; // Right is East (+X)

  const leftShot = computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, { x: -30, y: 1.6, z: 0 }, { maxDist: 440 });
  const rightShot = computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, { x: 30, y: 1.6, z: 0 }, { maxDist: 440 });
  const frontShot = computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, { x: 0, y: 1.6, z: -30 }, { maxDist: 440 });
  const backShot = computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, { x: 0, y: 1.6, z: 30 }, { maxDist: 440 });

  assert.equal(leftShot.direction, 'left');
  assert.ok(leftShot.pan < -0.95);
  assert.equal(rightShot.direction, 'right');
  assert.ok(rightShot.pan > 0.95);
  assert.equal(frontShot.direction, 'front');
  assert.ok(frontShot.frontDot > 0.95);
  assert.equal(backShot.direction, 'back');
  assert.ok(backShot.frontDot < -0.95);

  // Perceptual front-vs-back pinna darkening makes rear shots noticeably darker in timbre
  assert.ok(backShot.lowpassHz < frontShot.lowpassHz * 0.65, 'Rear gunshot must have lower pinna lowpass cutoff than front gunshot');

  // Far gunshot (260m to the right) is quieter than close gunshot, still audible, darker, and still panned right
  const farRightShot = computeSpatialAudioParams(listenerPos, listenerFwd, listenerRight, { x: 260, y: 1.6, z: 0 }, { maxDist: 440, useSpeedOfSound: true });
  assert.equal(farRightShot.audible, true);
  assert.equal(farRightShot.direction, 'right');
  assert.ok(farRightShot.pan > 0.95);
  assert.ok(farRightShot.gain > 0.02 && farRightShot.gain < rightShot.gain * 0.45);
  assert.ok(farRightShot.lowpassHz < rightShot.lowpassHz);
  assert.ok(farRightShot.delaySec > 0.5);
});

test('vehicle engine profiles distinguish car, trail moto, and street moto and silence when idle unoccupied', () => {
  const parkedCar = computeVehicleEngineProfile(false, null, 0, 0, false, 28);
  assert.equal(parkedCar.active, false);
  assert.equal(parkedCar.gain, 0);

  const carIdle = computeVehicleEngineProfile(false, null, 0, 0, true, 28);
  const carFast = computeVehicleEngineProfile(false, null, 24, 1, true, 28);
  const motoTrail = computeVehicleEngineProfile(true, 'trail', 18, 1, true, 33.5);
  const motoStreet = computeVehicleEngineProfile(true, 'street', 22, 1, true, 36);

  assert.equal(carIdle.active, true);
  assert.ok(carFast.baseFreq > carIdle.baseFreq);
  assert.ok(carFast.gear > carIdle.gear);
  assert.ok(motoStreet.baseFreq > motoTrail.baseFreq, 'Street 600 must rev higher than Trail 450');
  assert.ok(motoTrail.baseFreq > carIdle.baseFreq, 'Trail 450 revs higher than idle car');
});

test('condo road synthesizer connects unmapped house clusters to external roads without leaving orphan blocks', () => {
  // Simulates an external avenue at x = 0 and a gated community of 16 houses sitting 60..140m away with ZERO internal OSM roads
  const extRoads = [
    { name: 'Av. Turmalina', roadClass: 'avenue', width: 12.4, oneway: 0, pts: [[0, -150], [0, 150]] }
  ];
  const condoHouses = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      condoHouses.push({ x: 65 + col * 24, z: -45 + row * 28, prefab: 'house' });
    }
  }
  const merged = mergeAndPrioritizeRoads(extRoads, 950);
  const res = synthesizeCondoAccessRoads(merged, condoHouses, { halfM: 500 });

  assert.equal(res.clusterCount, 1);
  assert.equal(res.orphanCount, 16);
  assert.ok(res.addedRoads.length >= 3, `Expected internal lanes + connector, got ${res.addedRoads.length}`);
  assert.ok(res.roads.length > extRoads.length);
  // Every synthesized road has valid coordinates inside bounds and at least 2 points
  for (const r of res.addedRoads) {
    assert.ok(r.pts.length >= 2);
    assert.equal(r.synthesized, true);
  }
  // Road graph built with synthesized roads should route from the external avenue right into the condo!
  const graph = buildRoadGraph(res.roads);
  const route = computeRoadRoute(graph, 2, 0, 130, 35, 18);
  assert.equal(route.viaRoads, true, 'GPS A* router must reach inside the synthesized condo streets');
});

test('Fase 2 deterministic macro-map and chunk blueprints generate identical worlds across calls for same seed', () => {
  const m1 = generateWorldMacroMap(4242, 'medium', 64);
  const m2 = generateWorldMacroMap(4242, 'medium', 64);
  const mDiff = generateWorldMacroMap(9999, 'medium', 64);

  assert.deepEqual(m1.cities, m2.cities);
  assert.deepEqual(m1.highways, m2.highways);
  assert.deepEqual(m1.lakes, m2.lakes);
  assert.notDeepEqual(m1.cities, mDiff.cities);
  assert.equal(m1.sizeMeters, 8192);
  assert.equal(m1.cities.length, 9);

  // Two players in the same chunk get bit-for-bit identical chunk blueprints
  const cA = generateChunkBlueprint(m1, 2, -3);
  const cB = generateChunkBlueprint(m2, 2, -3);
  assert.deepEqual(cA, cB);

  // Spawn validation avoids water and respects enemy minimum distance
  const lake = m1.lakes[0];
  if (lake) {
    const fixed = validateSpawnPoint(m1, lake.x, lake.z);
    assert.equal(fixed.adjusted, true);
    assert.equal(sampleMacroTerrain(m1, fixed.x, fixed.z).isWater, false);
  }
  const city0 = m1.cities[0];
  const spEnemy = validateSpawnPoint(m1, city0.x, city0.z, {
    enemySpawns: [{ x: city0.x, z: city0.z }],
    minEnemyDist: 120
  });
  assert.ok(Math.hypot(spEnemy.x - city0.x, spEnemy.z - city0.z) >= 119);

  // AOI check
  assert.equal(isWithinAOI(0, 0, 3, -3, 4), true);
  assert.equal(isWithinAOI(0, 0, 10, 0, 4), false);
});

test('Atualização 2: deterministic medical POI merging fuses >=3 nearby hospitals/pharmacies and preserves isolated units', () => {
  const pois = [
    { x: 10, z: 10, prefab: 'hospital', name: 'Hospital A', floors: 2 },
    { x: 40, z: 20, prefab: 'hospital', name: 'Hospital Central', floors: 3 },
    { x: 65, z: 25, prefab: 'hospital', name: 'UPA Leste', floors: 1 },
    // Distant pair of hospitals (< minCount 3) must stay untouched
    { x: 500, z: 500, prefab: 'hospital', name: 'Posto Médico Sul', floors: 1 },
    { x: 540, z: 510, prefab: 'hospital', name: 'Clínica Sul', floors: 1 },
    // Cluster of 3 pharmacies within 120m
    { x: -100, z: -100, prefab: 'pharmacy', name: 'Farmácia 1' },
    { x: -130, z: -115, prefab: 'pharmacy', name: 'Drogaria Central' },
    { x: -115, z: -140, prefab: 'pharmacy', name: 'Farmácia 3' },
    // Non-medical building stays untouched
    { x: 25, z: 15, prefab: 'house', name: '' }
  ];

  const resA = mergeNearbyMedicalPois(pois);
  const resB = mergeNearbyMedicalPois([...pois].reverse());

  assert.equal(resA.mergedGroups, 2);
  assert.equal(resA.absorbedCount, 4);
  // 9 initial - 4 absorbed = 5 remaining (1 merged hospital + 2 distant hospitals + 1 merged pharmacy + 1 house)
  assert.equal(resA.buildings.length, 5);
  const mergedHosp = resA.buildings.find((b) => b.prefab === 'hospital' && b.mergedCount === 3);
  const mergedPharm = resA.buildings.find((b) => b.prefab === 'pharmacy' && b.mergedCount === 3);
  assert.ok(mergedHosp && mergedHosp.poiScale > 1 && mergedHosp.poiScale <= POI_MERGE.hospital.maxScale);
  assert.ok(mergedPharm && mergedPharm.poiScale > 1 && mergedPharm.poiScale <= POI_MERGE.pharmacy.maxScale);
  // Deterministic across input orderings
  const mergedHospB = resB.buildings.find((b) => b.prefab === 'hospital' && b.mergedCount === 3);
  assert.equal(mergedHosp.x, mergedHospB.x);
  assert.equal(mergedHosp.z, mergedHospB.z);
});

test('Atualização 2: street-only OSM infill fills empty road cells deterministically and leaves OSM-mapped cells untouched', () => {
  const roads = [
    // Cell (0, 0): 90m street with ZERO OSM buildings -> should be filled
    { name: 'Rua Vazia', roadClass: 'residential', width: 8, pts: [[5, 50], [95, 50]] },
    // Cell (2, 0): 90m street WITH an existing OSM house -> must stay untouched
    { name: 'Rua Mapeada', roadClass: 'residential', width: 8, pts: [[205, 50], [295, 50]] },
    // Cell (-2, 0): highway -> must be ignored
    { name: 'BR-163', roadClass: 'highway', width: 12, pts: [[-195, 50], [-105, 50]] }
  ];
  const osmBuildings = [
    { x: 250, z: 32, r: 7, prefab: 'house' }
  ];

  const r1 = synthesizeStreetOnlyBuildings(roads, osmBuildings, { halfM: 500, worldSeed: 4242 });
  const r2 = synthesizeStreetOnlyBuildings(roads, osmBuildings, { halfM: 500, worldSeed: 4242 });

  assert.equal(FILL_RULES.keepOsmBuildingsUntouched, true);
  assert.equal(r1.filledCells, 1);
  assert.equal(r1.skippedOsmCells, 1);
  assert.ok(r1.generated.length >= 2, 'Empty street cell must receive generated buildings');
  // Every generated building must be in cell (0,0) and outside cell (2,0) & highway cell (-2,0)
  for (const gb of r1.generated) {
    assert.equal(gb.generated, true);
    assert.ok(gb.x >= 0 && gb.x < 100, `Unexpected building x=${gb.x}`);
  }
  assert.deepEqual(r1.generated, r2.generated);
});

test('Atualização 2 & 3: DayZ PvP config, vehicle passenger aim clamping, spring recoil recovery, death styles, and ballistic drop', () => {
  // DayZ hardcore PvP invariant
  assert.equal(PVP_CONFIG.hitFeedbackOnPlayers, false);
  assert.equal(PVP_CONFIG.hitFeedbackOnZombies, true);
  assert.equal(PVP_CONFIG.showRemoteBloodOnHit, false);

  // Vehicle shooting rules: driver cannot shoot, passenger/pillion can, pitch/yaw clamped
  const motoDriver = clampVehicleAimAngles(true, 0, 0, 0, 0);
  assert.equal(motoDriver.canShoot, false);
  const motoPillion = clampVehicleAimAngles(true, 1, 0, 0, 1.4); // excessive upward pitch
  assert.equal(motoPillion.canShoot, true);
  assert.equal(motoPillion.clamped, true);
  assert.ok(motoPillion.pitch <= (VEHICLE_SHOOTING.motorcycle.passengerArc.pitchUp * Math.PI) / 180 + 1e-6);

  const carDriver = clampVehicleAimAngles(false, 0, 0, 0, 0);
  assert.equal(carDriver.canShoot, false);
  const carPass = clampVehicleAimAngles(false, 1, 0, Math.PI, -1.2);
  assert.equal(carPass.canShoot, true);
  assert.equal(carPass.clamped, true);
  assert.ok(carPass.pitch >= -(VEHICLE_SHOOTING.car.passengerArc.pitchDown * Math.PI) / 180 - 1e-6);

  // Spring recoil cleanly recovers back to 0 without permanent drift
  const recoil = { pitch: 0.14, yaw: -0.05, kick: 0.08, posZ: 0.05, roll: 0.03, recovery: 12, yawRecovery: 13 };
  for (let i = 0; i < 90; i++) stepSpringRecoil(recoil, 1 / 60);
  assert.equal(recoil.pitch, 0);
  assert.equal(recoil.yaw, 0);
  assert.equal(recoil.kick, 0);

  // Contextual death styles span 0..5 cleanly
  assert.equal(selectContextualDeathStyle('torso', { isShotgun: true, seed: 5 }), 4);
  assert.equal(selectContextualDeathStyle('limb', { seed: 7 }), 5);
  assert.equal(selectContextualDeathStyle('torso', { impactSideDot: 0.8, seed: 3 }), 2);
  assert.equal(selectContextualDeathStyle('torso', { impactSideDot: -0.8, seed: 3 }), 3);
  const headStyle = selectContextualDeathStyle('head', { seed: 10 });
  assert.ok(headStyle === 0 || headStyle === 1);

  // Ballistic drop: zero at zeroing distance, negative beyond zeroing, larger drop for slower velocity
  assert.ok(Math.abs(computeBallisticDrop(200, 200, 880)) < 1e-9);
  const drop400 = computeBallisticDrop(400, 100, 880);
  const drop400Slow = computeBallisticDrop(400, 100, 450);
  assert.ok(drop400 < -0.5, `Expected clear bullet drop at 400m zeroed to 100m, got ${drop400}`);
  assert.ok(drop400Slow < drop400, 'Slower bullet must drop more at 400m');
});



test('vehicle sweep catches a zombie crossed between frames and respects vehicle width', () => {
  const moto = getVehiclePhysicsSpec(true);
  const car = getVehiclePhysicsSpec(false);
  const hits = (spec, x, z) => sweptVehicleContact(0, 0, 0, -7, { x, z }, 0, -1, spec, 0.32);
  assert.equal(hits(moto, 0, -3), true);
  assert.equal(hits(moto, 0.90, -3), true);
  assert.equal(hits(moto, 1.2, -3), false);
  assert.equal(hits(car, 1.2, -3), true);
  assert.equal(hits(moto, 0, -12), false);
  assert.equal(sweptVehicleContact(0, 0, 0, 7, { x: 0, z: 3 }, 0, -1, moto, 0.32), true);
});

test('Zombie tactical pathfinding escapes indoor rooms via open/closed doors and routes around exterior houses', () => {
  const houseWallsOpenEast = [
    { active: true, minX: -4.2, maxX: 4.2, minZ: -4.2, maxZ: -3.8, minY: 0, maxY: 3.0 },
    { active: true, minX: -4.2, maxX: 4.2, minZ:  3.8, maxZ:  4.2, minY: 0, maxY: 3.0 },
    { active: true, minX: -4.2, maxX: -3.8, minZ: -4.2, maxZ: 4.2, minY: 0, maxY: 3.0 },
    { active: true, minX:  3.8, maxX:  4.2, minZ: -4.2, maxZ: -0.75, minY: 0, maxY: 3.0 },
    { active: true, minX:  3.8, maxX:  4.2, minZ:  0.75, maxZ:  4.2, minY: 0, maxY: 3.0 }
  ];

  assert.equal(hasZombieLineOfSight(0, 0, 0, -9, 0, houseWallsOpenEast, 0.35), false);
  const resOpen = findZombieTacticalPath(0, 0, 0, -9, 0, houseWallsOpenEast);
  assert.equal(resOpen.direct, false);
  assert.ok(resOpen.waypoints.length >= 2, 'deve gerar waypoints saindo pela porta aberta a leste');
  assert.ok(resOpen.waypoints.some((w) => w.x > 3.2), 'rota deve passar pelo vão da porta leste');
  const lastWp = resOpen.waypoints[resOpen.waypoints.length - 1];
  assert.ok(Math.hypot(lastWp.x - 0, lastWp.z - (-9)) < 1.5, 'rota deve terminar no sobrevivente');

  const closedDoor = { active: true, isDoorCollider: true, minX: 3.82, maxX: 4.18, minZ: -0.75, maxZ: 0.75, minY: 0, maxY: 2.2 };
  const resClosed = findZombieTacticalPath(0, 0, 0, -9, 0, [...houseWallsOpenEast, closedDoor]);
  assert.equal(resClosed.direct, false);
  assert.ok(resClosed.waypoints.some((w) => w.breach === true && w.x > 3.0), 'zumbi trancado deve mirar na porta fechada para abrir e sair');

  const resAround = findZombieTacticalPath(0, 8, 0, -8, 0, [...houseWallsOpenEast, closedDoor]);
  assert.equal(resAround.direct, false);
  assert.ok(resAround.waypoints.some((w) => Math.abs(w.x) > 4.2), 'zumbi externo deve contornar a parede lateral da casa');
});

test('Crawling zombies (legHit) stay on crawl clip when attacking, staggered, moving, or idle', () => {
  const crawlAtk = selectZombieAnimState({ legHit: true, atkAnimT: 0.5, moveSpd: 0, isChasing: true });
  assert.equal(crawlAtk.clip, 'crawl');
  assert.equal(crawlAtk.mode, 'crawl_attack');

  const crawlHit = selectZombieAnimState({ legHit: true, stagger: 0.2, moveSpd: 0, isChasing: true });
  assert.equal(crawlHit.clip, 'crawl');
  assert.equal(crawlHit.mode, 'crawl_hit');

  const crawlIdle = selectZombieAnimState({ legHit: true, atkAnimT: 0, stagger: 0, moveSpd: 0, isChasing: true });
  assert.equal(crawlIdle.clip, 'crawl');
  assert.equal(crawlIdle.mode, 'crawl_idle');

  const crawlMove = selectZombieAnimState({ legHit: true, moveSpd: 1.0, isChasing: true });
  assert.equal(crawlMove.clip, 'crawl');
  assert.equal(crawlMove.mode, 'crawl_move');
  assert.ok(crawlMove.timeScale >= 0.75);

  // Standing zombies still play standing attack/run/idle clips
  assert.equal(selectZombieAnimState({ legHit: false, atkAnimT: 0.4 }).clip, 'attack');
  assert.equal(selectZombieAnimState({ legHit: false, stagger: 0.2 }).clip, 'hit');
  assert.equal(selectZombieAnimState({ legHit: false, moveSpd: 2.2, isChasing: true, archetype: 1 }).clip, 'run');
  assert.equal(selectZombieAnimState({ legHit: false, moveSpd: 0 }).clip, 'idle');
});

test('computeZombieUpdatePolicy keeps distant visible zombies moving and animated without freezing, while culling far shadows', () => {
  const near = computeZombieUpdatePolicy({ dist: 12, drawDist: 220, isVisible: true, shadowDist: 36, fullAnimDist: 24 });
  assert.equal(near.simulate, true);
  assert.equal(near.tier, 'near');
  assert.equal(near.allowShadows, true);
  assert.equal(near.animStep, 0);

  const mid = computeZombieUpdatePolicy({ dist: 48, drawDist: 220, isVisible: true, shadowDist: 36, fullAnimDist: 24 });
  assert.equal(mid.simulate, true);
  assert.equal(mid.tier, 'mid');
  assert.equal(mid.allowShadows, false);
  assert.ok(mid.animStep > 0 && mid.animStep <= 0.08);

  // Critical regression: zombie at 180m and 260m visible in view MUST keep simulating & animating (previously froze past 155m)
  const far180 = computeZombieUpdatePolicy({ dist: 180, drawDist: 220, isVisible: true, shadowDist: 36 });
  assert.equal(far180.simulate, true);
  assert.equal(far180.tier, 'horizon');
  assert.equal(far180.allowCollisions, false);
  assert.equal(far180.allowShadows, false);
  assert.ok(far180.physStep <= 0.14);
  assert.ok(far180.animStep <= 0.16);

  const scoped420 = computeZombieUpdatePolicy({ dist: 420, drawDist: 220, isVisible: true, isScoped: true });
  assert.equal(scoped420.simulate, true);
  assert.equal(scoped420.tier, 'horizon');

  // Invisible zombies beyond background AI cutoff sleep cleanly to save CPU
  const hiddenFar = computeZombieUpdatePolicy({ dist: 210, drawDist: 220, isVisible: false });
  assert.equal(hiddenFar.simulate, false);
  assert.equal(hiddenFar.tier, 'sleep');
});

test('packSpatialCellKey produces unique collision-free integer keys across negative and positive coordinates', () => {
  const seen = new Set();
  for (let gx = -40; gx <= 40; gx += 7) {
    for (let gz = -40; gz <= 40; gz += 7) {
      const k = packSpatialCellKey(gx, gz);
      assert.equal(typeof k, 'number');
      assert.equal(Number.isSafeInteger(k), true);
      assert.equal(seen.has(k), false, `duplicate key for ${gx},${gz}`);
      seen.add(k);
    }
  }
});

test('computeScopePupilMetrics separates rear ocular and front objective lenses so pupil never eats the scope housing', () => {
  // Simula os dois discos octogonais do native_scope da SR-76 (SniperRifle_6.obj):
  // ocular traseira X=0.056 (r=0.094) e objetiva frontal X=1.929 (r=0.153)
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push([0.056, 0.57 + Math.cos(a) * 0.094, Math.sin(a) * 0.094]);
    pts.push([1.929, 0.57 + Math.cos(a) * 0.153, Math.sin(a) * 0.153]);
  }
  const m = computeScopePupilMetrics(pts, { pupilRatio: 0.88 });
  assert.ok(m);
  assert.ok(Math.abs(m.centerY - 0.57) < 0.002);
  assert.ok(Math.abs(m.centerZ) < 0.002);
  assert.ok(m.rearRadius < 0.10 && m.rearRadius > 0.085, `rearRadius=${m.rearRadius}`);
  assert.ok(m.frontRadius > 0.145, `frontRadius=${m.frontRadius}`);
  // Regressão crítica: antes o raio era ~0.141 (da lente frontal), apagando o tubo e o aro traseiro (0.125)!
  assert.ok(m.pupilRadius < 0.090, `pupilRadius (${m.pupilRadius}) must stay inside rear ocular rim (0.094)`);
  assert.ok(m.pupilRadius > 0.075);
});

test('collectGridCellsAlongRay traverses spatial grid up to 640m beyond the old 130m shoot cache', () => {
  const cells = collectGridCellsAlongRay(10, 10, 1, 0, 520, 32, 0);
  const startKey = packSpatialCellKey(0, 0);
  const midKey = packSpatialCellKey(8, 0);   // ~256m
  const farKey = packSpatialCellKey(16, 0);  // ~512m
  assert.equal(cells[0], startKey);
  assert.ok(cells.includes(midKey), 'must include 256m cell');
  assert.ok(cells.includes(farKey), 'must include 512m cell');
  assert.ok(cells.length >= 16);
});

test('computePenetrationStep differentiates material classes and real obstacle thickness', () => {
  // Vidro atravessa com custo zero
  const glass = computePenetrationStep({ surface: 'glass', isGlass: true, thicknessM: 0.02, penPower: 0, currentDmg: 50 });
  assert.equal(glass.penetrated, true);
  assert.equal(glass.cost, 0);
  assert.ok(glass.nextDmg >= 47);

  // Porta de madeira fina (0.08m) é vazada por 5.56 (penPower=1.0)
  const thinDoor = computePenetrationStep({ surface: 'wood', isDoor: true, thicknessM: 0.08, penPower: 1.0, currentDmg: 48 });
  assert.equal(thinDoor.penetrated, true);
  assert.ok(thinDoor.remainingPen < 1.0 && thinDoor.nextDmg < 48);

  // Parede de concreto grossa (0.55m) para 7.62 (penPower=2.0) e até .50 BMG (penPower=3.2)
  const thickConcrete762 = computePenetrationStep({ surface: 'concrete', thicknessM: 0.55, penPower: 2.0, currentDmg: 58 });
  assert.equal(thickConcrete762.penetrated, false);
  const thickConcrete50 = computePenetrationStep({ surface: 'concrete', thicknessM: 0.55, penPower: 3.2, currentDmg: 295, isHeavySniper: true });
  assert.equal(thickConcrete50.penetrated, false);

  // Concreto fino (0.18m) é vazado pela M82 .50 (penPower=3.2), mas para 5.56 (penPower=1.0)
  const thinConcrete50 = computePenetrationStep({ surface: 'concrete', thicknessM: 0.18, penPower: 3.2, currentDmg: 295, isHeavySniper: true });
  assert.equal(thinConcrete50.penetrated, true);
  assert.ok(thinConcrete50.nextDmg > 120 && thinConcrete50.nextDmg < 250);
  const thinConcrete556 = computePenetrationStep({ surface: 'concrete', thicknessM: 0.18, penPower: 1.0, currentDmg: 48 });
  assert.equal(thinConcrete556.penetrated, false);
});

test('createHostPvpAuthority enforces sender identity, friendly fire, shotId deduplication, cadence, and authoritative damage', () => {
  const catalog = {
    assault_rifle: { dmg: 48, delay: 0.08, range: 215, melee: false },
    heavy_sniper: { dmg: 295, delay: 0.62, range: 640, melee: false }
  };
  const auth = createHostPvpAuthority(catalog);
  const pA = { id: 'pA', teamId: 'alpha', dead: false, pos: { x: 0, y: 0, z: 0 } };
  const pB = { id: 'pB', teamId: 'bravo', dead: false, pos: { x: 40, y: 0, z: 0 } };
  const pAlly = { id: 'pAlly', teamId: 'alpha', dead: false, pos: { x: 10, y: 0, z: 0 } };

  // 1. Disparo válido: dano falsificado (9999) é reduzido ao teto autoritativo da arma (48 torso)
  const okHit = auth.validateHit(
    { shotId: 'pA:1#0', shotGroupId: 'pA:1', attackerId: 'pA', targetId: 'pB', weaponId: 'assault_rifle', zone: 'torso', dmg: 9999, penMult: 1.0 },
    { senderPlayerId: 'pA', attackerState: pA, targetState: pB, nowMs: 1000 }
  );
  assert.equal(okHit.ok, true);
  assert.equal(okHit.damage, 48);

  // 2. Pacote duplicado com mesmo shotId+targetId é rejeitado (zero dano duplo!)
  const dupHit = auth.validateHit(
    { shotId: 'pA:1#0', shotGroupId: 'pA:1', attackerId: 'pA', targetId: 'pB', weaponId: 'assault_rifle', zone: 'torso', dmg: 48, penMult: 1.0 },
    { senderPlayerId: 'pA', attackerState: pA, targetState: pB, nowMs: 1005 }
  );
  assert.equal(dupHit.ok, false);
  assert.equal(dupHit.reason, 'duplicate_shot');

  // 3. Fogo amigo bloqueado no Host mesmo se cliente omitir a checagem
  const ffHit = auth.validateHit(
    { shotId: 'pA:2#0', shotGroupId: 'pA:2', attackerId: 'pA', targetId: 'pAlly', weaponId: 'assault_rifle', zone: 'head', dmg: 144 },
    { senderPlayerId: 'pA', attackerState: pA, targetState: pAlly, nowMs: 1200 }
  );
  assert.equal(ffHit.ok, false);
  assert.equal(ffHit.reason, 'friendly_fire');

  // 4. Spoofing de attackerId diferente da conexão remetente é bloqueado
  const spoofHit = auth.validateHit(
    { shotId: 'pB:1#0', shotGroupId: 'pB:1', attackerId: 'pB', targetId: 'pA', weaponId: 'assault_rifle', zone: 'torso', dmg: 48 },
    { senderPlayerId: 'pA', attackerState: pB, targetState: pA, nowMs: 1300 }
  );
  assert.equal(spoofHit.ok, false);
  assert.equal(spoofHit.reason, 'spoofed_attacker');

  // 5. Cadência impossível (disparo novo em 10ms com sniper de 620ms) é bloqueada
  const snip1 = auth.validateHit(
    { shotId: 'pA:3#0', shotGroupId: 'pA:3', attackerId: 'pA', targetId: 'pB', weaponId: 'heavy_sniper', zone: 'torso', dmg: 295 },
    { senderPlayerId: 'pA', attackerState: pA, targetState: pB, nowMs: 2000 }
  );
  assert.equal(snip1.ok, true);
  assert.equal(snip1.damage, 295);

  const snipTooFast = auth.validateHit(
    { shotId: 'pA:4#0', shotGroupId: 'pA:4', attackerId: 'pA', targetId: 'pB', weaponId: 'heavy_sniper', zone: 'torso', dmg: 295 },
    { senderPlayerId: 'pA', attackerState: pA, targetState: pB, nowMs: 2050 }
  );
  assert.equal(snipTooFast.ok, false);
  assert.equal(snipTooFast.reason, 'fire_rate_exceeded');
});


