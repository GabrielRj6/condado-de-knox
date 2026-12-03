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
  createHostPvpAuthority,
  validateRigBoneMap,
  intersectSegmentSphere,
  intersectSegmentCapsule,
  buildHumanoidHitboxCapsules,
  resolveSegmentHitboxes,
  evaluateBallisticPointAtDist,
  computeBallisticTrajectorySegments,
  createLagCompensationBuffer,
  ARMOR_CATALOG,
  getArmorDef,
  computeArmorDamage,
  computeArmorWeightEffects,
  classifyZombieObstacleAtPoint,
  computeStairwellSlabLayout,
  computeEntitySupportedFloorY,
  selectZombieVerticalWaypoint,
  computePitchedRoofStepColliders,
  createLootRespawnManager,
  applyAuthoritativePvpDamage,
  generateArenaLayout,
  selectBestArenaSpawn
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

// ============================================================================
// ATUALIZAÇÃO 7 — FASE 2: TESTES DE BALÍSTICA, HITBOXES EM CÁPSULAS E LAG COMP
// ============================================================================

function makeStandingBones(baseX = 0, baseY = 0, baseZ = 0, scale = 1.0) {
  const s = scale;
  return {
    hips:      { x: baseX, y: baseY + 0.92 * s, z: baseZ },
    abdomen:   { x: baseX, y: baseY + 1.06 * s, z: baseZ },
    chest:     { x: baseX, y: baseY + 1.32 * s, z: baseZ },
    neck:      { x: baseX, y: baseY + 1.48 * s, z: baseZ },
    head:      { x: baseX, y: baseY + 1.60 * s, z: baseZ },
    upperArmL: { x: baseX - 0.22 * s, y: baseY + 1.38 * s, z: baseZ },
    lowerArmL: { x: baseX - 0.24 * s, y: baseY + 1.12 * s, z: baseZ },
    leftHand:  { x: baseX - 0.24 * s, y: baseY + 0.88 * s, z: baseZ },
    upperArmR: { x: baseX + 0.22 * s, y: baseY + 1.38 * s, z: baseZ },
    lowerArmR: { x: baseX + 0.24 * s, y: baseY + 1.12 * s, z: baseZ },
    rightHand: { x: baseX + 0.24 * s, y: baseY + 0.88 * s, z: baseZ },
    upperLegL: { x: baseX - 0.10 * s, y: baseY + 0.88 * s, z: baseZ },
    lowerLegL: { x: baseX - 0.10 * s, y: baseY + 0.46 * s, z: baseZ },
    footL:     { x: baseX - 0.10 * s, y: baseY + 0.04 * s, z: baseZ },
    upperLegR: { x: baseX + 0.10 * s, y: baseY + 0.88 * s, z: baseZ },
    lowerLegR: { x: baseX + 0.10 * s, y: baseY + 0.46 * s, z: baseZ },
    footR:     { x: baseX + 0.10 * s, y: baseY + 0.04 * s, z: baseZ }
  };
}

test('Fase 2: head center and grazing edge shots hit head capsule accurately', () => {
  const bones = makeStandingBones(0, 0, -20, 1.0);
  const caps = buildHumanoidHitboxCapsules(bones, { scale: 1.0 });
  const headCap = caps.find((c) => c.zone === 'head');
  assert.ok(headCap, 'head capsule must exist');

  const headMidY = (headCap.p0.y + headCap.p1.y) * 0.5;
  // Center headshot
  const centerHit = resolveSegmentHitboxes(
    { x: 0, y: headMidY, z: 0 },
    { x: 0, y: headMidY, z: -40 },
    caps
  );
  assert.ok(centerHit);
  assert.equal(centerHit.zone, 'head');

  // Grazing edge headshot (92% of head radius)
  const edgeX = headCap.radius * 0.92;
  const edgeHit = resolveSegmentHitboxes(
    { x: edgeX, y: headMidY, z: 0 },
    { x: edgeX, y: headMidY, z: -40 },
    caps
  );
  assert.ok(edgeHit, 'grazing edge inside head radius must register as head');
  assert.equal(edgeHit.zone, 'head');

  // Outside head radius (125%) must miss
  const missX = headCap.radius * 1.25;
  const missHit = resolveSegmentHitboxes(
    { x: missX, y: headMidY, z: 0 },
    { x: missX, y: headMidY, z: -40 },
    caps
  );
  assert.equal(missHit, null, 'shot outside head radius must miss');
});

test('Fase 2: crouching and prone/crawling targets follow actual bone positions instead of fixed standing height', () => {
  // Crouched target (head lowered from ~1.60m to ~1.12m)
  const crouchBones = makeStandingBones(0, 0, -15, 1.0);
  crouchBones.hips.y = 0.58;
  crouchBones.abdomen.y = 0.72;
  crouchBones.chest.y = 0.94;
  crouchBones.neck.y = 1.04;
  crouchBones.head.y = 1.12;
  const crouchCaps = buildHumanoidHitboxCapsules(crouchBones, { scale: 1.0 });

  // Shot at old standing head height (1.68m) must MISS crouched target
  const missHigh = resolveSegmentHitboxes({ x: 0, y: 1.68, z: 0 }, { x: 0, y: 1.68, z: -30 }, crouchCaps);
  assert.equal(missHigh, null);
  // Shot at crouched head bone height (~1.20m) MUST hit head
  const hitCrouch = resolveSegmentHitboxes({ x: 0, y: 1.20, z: 0 }, { x: 0, y: 1.20, z: -30 }, crouchCaps);
  assert.ok(hitCrouch);
  assert.equal(hitCrouch.zone, 'head');

  // Prone / crawling zombie lying horizontally along -Z at y ~ 0.22m
  const proneBones = {
    hips:      { x: 0, y: 0.20, z: -15.0 },
    abdomen:   { x: 0, y: 0.21, z: -14.8 },
    chest:     { x: 0, y: 0.24, z: -14.5 },
    neck:      { x: 0, y: 0.27, z: -14.32 },
    head:      { x: 0, y: 0.30, z: -14.15 },
    upperArmL: { x: -0.20, y: 0.22, z: -14.48 },
    lowerArmL: { x: -0.24, y: 0.14, z: -14.20 },
    upperArmR: { x: 0.20, y: 0.22, z: -14.48 },
    lowerArmR: { x: 0.24, y: 0.14, z: -14.20 },
    upperLegL: { x: -0.10, y: 0.18, z: -15.10 },
    lowerLegL: { x: -0.10, y: 0.14, z: -15.55 },
    upperLegR: { x: 0.10, y: 0.18, z: -15.10 },
    lowerLegR: { x: 0.10, y: 0.14, z: -15.55 }
  };
  const proneCaps = buildHumanoidHitboxCapsules(proneBones, { scale: 0.95, isZombie: true });
  const proneHeadHit = resolveSegmentHitboxes({ x: 0, y: 0.36, z: 0 }, { x: 0, y: 0.36, z: -20 }, proneCaps);
  assert.ok(proneHeadHit, 'crawling zombie head on ground must be hit');
  assert.equal(proneHeadHit.zone, 'head');
});

test('Fase 2: every zombie variant scale (walker, runner, brute, giant) scales capsules accurately', () => {
  const variants = [
    { name: 'runner', scale: 0.94, archetype: 1 },
    { name: 'walker', scale: 0.95, archetype: 0 },
    { name: 'brute',  scale: 1.04, archetype: 2 },
    { name: 'giant',  scale: 1.55, archetype: 2 }
  ];
  let prevHeadY = 0;
  for (const v of variants) {
    const bones = makeStandingBones(0, 0, -25, v.scale);
    const caps = buildHumanoidHitboxCapsules(bones, { scale: v.scale, archetype: v.archetype, isZombie: true });
    const head = caps.find((c) => c.zone === 'head');
    assert.ok(head, `head capsule for ${v.name}`);
    const cy = (head.p0.y + head.p1.y) * 0.5;
    assert.ok(cy > prevHeadY, `${v.name} head height should increase with scale`);
    prevHeadY = cy;
    const hit = resolveSegmentHitboxes({ x: 0, y: cy, z: 0 }, { x: 0, y: cy, z: -40 }, caps);
    assert.ok(hit && hit.zone === 'head', `headshot must register for ${v.name} (scale=${v.scale})`);
  }
});

test('Fase 2: fast bullet crossing a thin target in a long frame still hits via segment intersection', () => {
  // Simulates 900 m/s bullet during a 100ms stutter frame -> 90m segment crossing a 6.8cm radius neck at z=-45m
  const hit = intersectSegmentCapsule(
    0, 1.48, 0,
    0, 1.48, -90,
    0, 1.40, -45,
    0, 1.55, -45,
    0.068
  );
  assert.ok(hit, '90m bullet segment must NOT tunnel through thin 6.8cm target');
  assert.ok(Math.abs(hit.dist - (45 - 0.068)) < 0.02, `expected impact near 44.93m, got ${hit.dist}`);
});

test('Fase 2: 10m, 100m, and 300m ballistic trajectories align with reticle at zeroing distance', () => {
  const origin = { x: 0, y: 1.65, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  const v = 900;

  // Zeroed at 100m: exact 0.0m vertical error at 100m, near-zero at 10m, clear drop at 300m
  const p10 = evaluateBallisticPointAtDist(origin, dir, 10, 100, v);
  const p100 = evaluateBallisticPointAtDist(origin, dir, 100, 100, v);
  const p300_z100 = evaluateBallisticPointAtDist(origin, dir, 300, 100, v);
  assert.ok(Math.abs(p10.dropY) < 0.01, `at 10m zeroed 100m drop should be tiny (${p10.dropY})`);
  assert.ok(Math.abs(p100.dropY) < 1e-6, `at 100m zeroed 100m drop must be 0 (${p100.dropY})`);
  assert.ok(p300_z100.dropY < -0.30, `at 300m zeroed 100m bullet must drop (${p300_z100.dropY})`);

  // Zeroed at 300m: exact 0.0m vertical error at 300m and hits head capsule at 300m!
  const p300_z300 = evaluateBallisticPointAtDist(origin, dir, 300, 300, v);
  assert.ok(Math.abs(p300_z300.dropY) < 1e-6, `at 300m zeroed 300m drop must be 0 (${p300_z300.dropY})`);

  const farBones = makeStandingBones(0, 0, -300, 1.0);
  const farCaps = buildHumanoidHitboxCapsules(farBones, { scale: 1.0 });
  const headCap = farCaps.find((c) => c.zone === 'head');
  const headY = (headCap.p0.y + headCap.p1.y) * 0.5;
  const segs = computeBallisticTrajectorySegments(
    { x: 0, y: headY, z: 0 },
    { x: 0, y: 0, z: -1 },
    { maxRange: 340, zeroingM: 300, muzzleVelocity: v, stepM: 25 }
  );
  let hitHeadAt300 = null;
  for (const s of segs) {
    const h = resolveSegmentHitboxes(s.start, s.end, farCaps);
    if (h) { hitHeadAt300 = h; break; }
  }
  assert.ok(hitHeadAt300 && hitHeadAt300.zone === 'head', 'zeroed 300m trajectory must headshot target at 300m');
});

test('Fase 2: validateRigBoneMap flags missing bones explicitly and lag compensation rewinds target pos', () => {
  const okVal = validateRigBoneMap(makeStandingBones(), 'swat');
  assert.equal(okVal.valid, true);
  assert.equal(okVal.missing.length, 0);

  const badVal = validateRigBoneMap({ head: null, chest: {} }, 'broken_rig');
  assert.equal(badVal.valid, false);
  assert.ok(badVal.missing.includes('head'));
  assert.ok(badVal.missing.includes('upperLegL'));

  // Lag compensation buffer + Host PvP authority
  const lagBuf = createLagCompensationBuffer({ maxAgeMs: 500 });
  lagBuf.record('pB', { x: 50, y: 0, z: 0 }, 1000);
  lagBuf.record('pB', { x: 100, y: 0, z: 0 }, 1100);
  lagBuf.record('pB', { x: 150, y: 0, z: 0 }, 1200);
  const midPos = lagBuf.sampleAt('pB', 1150);
  assert.ok(Math.abs(midPos.x - 125) < 0.01);

  const auth = createHostPvpAuthority({ pistol: { dmg: 30, delay: 0.15, range: 60 } }, { maxLagCompMs: 250 });
  // Target is now at x=150 (out of 60m range), but 180ms ago at shotAtMs=1020 it was at x=60 (in range!)
  const verdict = auth.validateHit(
    { shotId: 's1', shotGroupId: 'g1', attackerId: 'pA', targetId: 'pB', weaponId: 'pistol', zone: 'head', dmg: 90, shotAtMs: 1020 },
    {
      senderPlayerId: 'pA',
      attackerState: { dead: false, teamId: 'a', pos: { x: 0, y: 0, z: 0 } },
      targetState: { dead: false, teamId: 'b', pos: { x: 150, y: 0, z: 0 } },
      lagCompBuffer: lagBuf,
      nowMs: 1200
    }
  );
  assert.equal(verdict.ok, true, 'Host lag compensation should accept hit valid 180ms ago');
  assert.equal(verdict.lagCompUsedMs, 180);
});

test('Fase 3: ARMOR_CATALOG has all 6 items and protects only covered zones (never neck, arms, or legs)', () => {
  const ids = ['helmet_lv1', 'helmet_lv2', 'helmet_lv3', 'vest_lv1', 'vest_lv2', 'vest_lv3'];
  for (const id of ids) {
    assert.ok(getArmorDef(id), `expected armor catalog entry for ${id}`);
  }
  const helmet = { id: 'helmet_lv3', durability: 150, maxDurability: 150 };
  const vestLv1 = { id: 'vest_lv1', durability: 80, maxDurability: 80 };
  const vestLv3 = { id: 'vest_lv3', durability: 200, maxDurability: 200 };

  // Unprotected zones take 100% damage and zero armor wear
  for (const z of ['neck', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'limb']) {
    const r = computeArmorDamage({ rawDamage: 60, hitZone: z, helmet, vest: vestLv3, weaponId: 'tactical_pistol', ammoType: '9mm' });
    assert.equal(r.finalDamage, 60, `zone ${z} must take full damage`);
    assert.equal(r.armorSlotHit, null);
  }

  // Vest Lv1 protects chest ONLY, not abdomen; Vest Lv2/Lv3 protect both chest and abdomen
  const lv1Abd = computeArmorDamage({ rawDamage: 60, hitZone: 'abdomen', vest: vestLv1, weaponId: 'tactical_pistol', ammoType: '9mm' });
  assert.equal(lv1Abd.finalDamage, 60);
  assert.equal(lv1Abd.armorSlotHit, null);
  const lv3Abd = computeArmorDamage({ rawDamage: 60, hitZone: 'abdomen', vest: vestLv3, weaponId: 'tactical_pistol', ammoType: '9mm' });
  assert.equal(lv3Abd.finalDamage, 30);
  assert.equal(lv3Abd.armorSlotHit, 'vest');
});

test('Fase 3: durability degrades protection and breaks item at 0; AP/sniper bypass and Barrett .50 stays lethal', () => {
  // Full Lv3 helmet reduces 9mm headshot by 55%
  const fresh = computeArmorDamage({
    rawDamage: 100,
    hitZone: 'head',
    helmet: { id: 'helmet_lv3', durability: 150, maxDurability: 150 },
    weaponId: 'tactical_pistol',
    ammoType: '9mm'
  });
  assert.equal(fresh.finalDamage, 45);
  assert.ok(fresh.newDurability < 150);
  assert.equal(fresh.broken, false);

  // Damaged Lv3 helmet (20% durability left) gives lower reduction than fresh
  const worn = computeArmorDamage({
    rawDamage: 100,
    hitZone: 'head',
    helmet: { id: 'helmet_lv3', durability: 30, maxDurability: 150 },
    weaponId: 'tactical_pistol',
    ammoType: '9mm'
  });
  assert.ok(worn.finalDamage > fresh.finalDamage, 'lower durability must yield weaker protection');

  // Fragile helmet breaks at 0
  const breaking = computeArmorDamage({
    rawDamage: 100,
    hitZone: 'head',
    helmet: { id: 'helmet_lv1', durability: 5, maxDurability: 60 },
    weaponId: 'tactical_pistol',
    ammoType: '9mm'
  });
  assert.equal(breaking.newDurability, 0);
  assert.equal(breaking.broken, true);

  // Sniper .308 ignores part of Lv3 protection
  const sniperHit = computeArmorDamage({
    rawDamage: 100,
    hitZone: 'chest',
    vest: { id: 'vest_lv3', durability: 200, maxDurability: 200 },
    weaponId: 'sniper_rifle',
    ammoType: '308'
  });
  assert.ok(sniperHit.finalDamage > 60, `sniper .308 should partially pierce Lv3 vest (got ${sniperHit.finalDamage})`);

  // Barrett .50 BMG (heavy_sniper) on head (885) or chest (295) stays lethal (>= 200 HP) even vs full Lv3!
  const barrettHead = computeArmorDamage({
    rawDamage: 885,
    hitZone: 'head',
    helmet: { id: 'helmet_lv3', durability: 150, maxDurability: 150 },
    weaponId: 'heavy_sniper',
    ammoType: '308'
  });
  const barrettChest = computeArmorDamage({
    rawDamage: 295,
    hitZone: 'chest',
    vest: { id: 'vest_lv3', durability: 200, maxDurability: 200 },
    weaponId: 'heavy_sniper',
    ammoType: '308'
  });
  assert.ok(barrettHead.finalDamage >= 200, 'Barrett headshot must remain lethal vs full Lv3 helmet');
  assert.ok(barrettChest.finalDamage >= 200, 'Barrett chest shot must remain lethal vs full Lv3 vest');
});

test('Fase 3: zombie mitigation, weight stamina/sprint penalties, and Host PvP authoritative armor damage', () => {
  // Zombie attack reduced by vest
  const zHit = computeArmorDamage({
    rawDamage: 20,
    hitZone: 'chest',
    vest: { id: 'vest_lv2', durability: 130, maxDurability: 130 },
    isZombie: true
  });
  assert.equal(zHit.finalDamage, 13);
  assert.equal(zHit.armorSlotHit, 'vest');
  assert.ok(zHit.newDurability < 130);

  // Weight penalties scale from naked -> Lv1 -> Lv3
  const wNone = computeArmorWeightEffects(null, null);
  const wLight = computeArmorWeightEffects({ id: 'helmet_lv1', durability: 60 }, { id: 'vest_lv1', durability: 80 });
  const wHeavy = computeArmorWeightEffects({ id: 'helmet_lv3', durability: 150 }, { id: 'vest_lv3', durability: 200 });
  assert.equal(wNone.totalWeightKg, 0);
  assert.equal(wNone.sprintSpeedMult, 1);
  assert.ok(wLight.staminaDrainMult > wNone.staminaDrainMult);
  assert.ok(wHeavy.staminaDrainMult > wLight.staminaDrainMult);
  assert.ok(wHeavy.sprintSpeedMult < wLight.sprintSpeedMult);
  assert.ok(wHeavy.staminaRegenMult < wNone.staminaRegenMult);

  // Host PvP authority computes armor damage server-side and returns armorResult
  const auth = createHostPvpAuthority({
    assault_rifle: { dmg: 34, delay: 0.09, range: 180, ammoType: '556' }
  });
  const verdict = auth.validateHit(
    { shotId: 'arm-s1', shotGroupId: 'arm-g1', attackerId: 'pA', targetId: 'pB', weaponId: 'assault_rifle', zone: 'chest', dmg: 34 },
    {
      senderPlayerId: 'pA',
      attackerState: { dead: false, teamId: 'a', pos: { x: 0, y: 0, z: 0 } },
      targetState: { dead: false, teamId: 'b', pos: { x: 25, y: 0, z: 0 } },
      targetArmor: { helmet: null, vest: { id: 'vest_lv3', durability: 200, maxDurability: 200 } },
      nowMs: 5000
    }
  );
  assert.equal(verdict.ok, true);
  assert.ok(verdict.damage < 34, `Host should apply Lv3 vest reduction (got ${verdict.damage})`);
  assert.equal(verdict.armorResult.armorSlotHit, 'vest');
  assert.ok(verdict.armorResult.newDurability < 200);
});

test('Multi-story stairwell slabs never overlap the stairwell opening and connect flush with the top step', () => {
  const buildingPresets = [
    { name: 'house',        W: 11.4, D: 10.0, wT: 0.22, stairX: -4.2, stairW: 1.4, stairZStart: 2.0,  stepCount: 13, stepDepth: 0.30 },
    { name: 'hospital',     W: 22.0, D: 14.0, wT: 0.26, stairX: -9.5, stairW: 1.8, stairZStart: 3.4,  stepCount: 15, stepDepth: 0.32 },
    { name: 'urban3floor',  W: 16.0, D: 13.0, wT: 0.24, stairX: -6.4, stairW: 1.6, stairZStart: 2.8,  stepCount: 13, stepDepth: 0.32 },
    { name: 'police',       W: 17.0, D: 12.0, wT: 0.24, stairX: -7.1, stairW: 1.6, stairZStart: 2.6,  stepCount: 13, stepDepth: 0.30 },
    { name: 'public',       W: 18.0, D: 13.0, wT: 0.24, stairX: -7.5, stairW: 1.6, stairZStart: 2.8,  stepCount: 13, stepDepth: 0.30 },
    { name: 'bank',         W: 16.0, D: 12.0, wT: 0.24, stairX: -6.6, stairW: 1.5, stairZStart: 2.5,  stepCount: 13, stepDepth: 0.30 }
  ];

  const rectOverlap = (a, b) => {
    const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    return ox > 1e-4 && oz > 1e-4;
  };
  const slabRect = (s) => ({
    minX: s.cx - s.w * 0.5,
    maxX: s.cx + s.w * 0.5,
    minZ: s.cz - s.d * 0.5,
    maxZ: s.cz + s.d * 0.5
  });

  for (const cfg of buildingPresets) {
    const layout = computeStairwellSlabLayout(cfg);
    const slabs = [layout.rightSlab, layout.backLanding, layout.frontLanding].filter(Boolean);
    assert.ok(layout.rightSlab, `${cfg.name} must have rightSlab`);
    assert.ok(layout.backLanding, `${cfg.name} must have backLanding`);

    for (const s of slabs) {
      assert.equal(
        rectOverlap(slabRect(s), layout.well),
        false,
        `${cfg.name} slab (${s.cx},${s.cz}) must NEVER overlap stairwell opening`
      );
    }

    // Back landing edge must meet top step (stairZEnd) within 0.05m so entities never fall through a gap
    const backRect = slabRect(layout.backLanding);
    assert.ok(
      Math.abs(backRect.maxZ - layout.stairZEnd) <= 0.06,
      `${cfg.name} backLanding maxZ (${backRect.maxZ}) must meet stairZEnd (${layout.stairZEnd}) flush`
    );

    // Stairwell opening must cover the full horizontal footprint of the staircase
    assert.ok(layout.well.minX <= cfg.stairX - cfg.stairW * 0.5 + 0.02);
    assert.ok(layout.well.maxX >= cfg.stairX + cfg.stairW * 0.5 + 0.02);
  }
});

test('Zombies climb multi-story stairs smoothly without clipping ceilings and route vertically via buildingStairways', () => {
  // Build a 2-flight staircase (Floor 1 @ 0.2m -> Floor 2 @ 3.4m -> Floor 3 @ 6.6m) + overhead ceiling slab at 3.4m
  const colliders = [];
  const stepCount = 13;
  const stepDepth = 0.30;
  const buildFlightSteps = (baseY, floorH, zStart) => {
    const stepH = floorH / stepCount;
    for (let i = 0; i < stepCount; i++) {
      const z0 = zStart - (i + 1) * stepDepth;
      const z1 = zStart - i * stepDepth;
      colliders.push({
        active: true,
        isStairStep: true,
        minX: -5.0,
        maxX: -3.4,
        minZ: z0,
        maxZ: z1,
        minY: baseY,
        maxY: baseY + (i + 1) * stepH
      });
    }
  };
  buildFlightSteps(0.20, 3.20, 2.0);
  buildFlightSteps(3.40, 3.20, 2.0);
  // Floor 2 slab and Floor 3 slab at back landing (z < -1.9)
  colliders.push({ active: true, minX: -5.0, maxX: 5.0, minZ: -5.0, maxZ: -1.88, minY: 3.16, maxY: 3.40 });
  colliders.push({ active: true, minX: -5.0, maxX: 5.0, minZ: -5.0, maxZ: -1.88, minY: 6.36, maxY: 6.60 });

  // Stair step colliders MUST be walkable (code 0) in 2D A*/LOS obstacle classification
  assert.equal(classifyZombieObstacleAtPoint(-4.2, 0.5, 0.20, 0.35, colliders[5]), 0);

  // Overhead Floor 2 slab at y=3.40 MUST NOT teleport a Floor 1 zombie (curY=0.20) through the ceiling!
  const underCeilingY = computeEntitySupportedFloorY({
    curY: 0.20,
    terrainY: 0.20,
    colliders,
    x: 2.0,
    z: -3.5,
    radius: 0.28,
    stepH: 0.56
  });
  assert.equal(underCeilingY, 0.20, 'Zombie beneath floor 2 slab must stay on floor 1');

  // Walking up the first flight step-by-step raises zombie smoothly from 0.20m -> 3.40m
  let zY = 0.20;
  for (let i = 0; i < stepCount; i++) {
    const zPos = 2.0 - (i + 0.5) * stepDepth;
    zY = computeEntitySupportedFloorY({
      curY: zY,
      terrainY: 0.20,
      colliders,
      x: -4.2,
      z: zPos,
      radius: 0.28,
      stepH: 0.56
    });
  }
  assert.ok(Math.abs(zY - 3.40) < 0.05, `Expected zombie at top of flight 1 (~3.40m), got ${zY}`);

  // Stepping onto Floor 2 landing stays on 3.40m, then climbing flight 2 reaches Floor 3 (6.60m)
  zY = computeEntitySupportedFloorY({ curY: zY, terrainY: 0.20, colliders, x: -4.2, z: -2.2, radius: 0.28, stepH: 0.56 });
  assert.ok(Math.abs(zY - 3.40) < 0.05);
  for (let i = 0; i < stepCount; i++) {
    const zPos = 2.0 - (i + 0.5) * stepDepth;
    zY = computeEntitySupportedFloorY({
      curY: zY,
      terrainY: 0.20,
      colliders,
      x: -4.2,
      z: zPos,
      radius: 0.28,
      stepH: 0.56
    });
  }
  assert.ok(Math.abs(zY - 6.60) < 0.05, `Expected zombie at top of flight 2 (~6.60m), got ${zY}`);

  // Vertical waypoint selection across stacked multi-story flights (Floor 1->2 AND Floor 2->3!)
  const stairways = [
    {
      entry:  { x: -4.2, y: 0.20, z: 2.6 },
      bottom: { x: -4.2, y: 0.20, z: 2.0 },
      top:    { x: -4.2, y: 3.40, z: -2.4 },
      minY: 0.20,
      maxY: 3.40,
      stairW: 1.6
    },
    {
      entry:  { x: -4.2, y: 3.40, z: 2.6 },
      bottom: { x: -4.2, y: 3.40, z: 2.0 },
      top:    { x: -4.2, y: 6.60, z: -2.4 },
      minY: 3.40,
      maxY: 6.60,
      stairW: 1.6
    }
  ];
  const targetUp = { x: 2.0, y: 3.40, z: -3.0 };

  const wpApproach = selectZombieVerticalWaypoint({ x: 3.0, y: 0.20, z: 4.5 }, targetUp, stairways);
  assert.ok(wpApproach);
  assert.equal(wpApproach.phase, 'approach');
  assert.equal(wpApproach.direct, false);
  assert.equal(wpApproach.goingUp, true);

  const wpClimb = selectZombieVerticalWaypoint({ x: -4.2, y: 1.50, z: 0.4 }, targetUp, stairways);
  assert.ok(wpClimb);
  assert.equal(wpClimb.phase, 'climb');
  assert.equal(wpClimb.direct, true);
  assert.ok(wpClimb.z < 0.4, 'Climbing aim point must advance along the staircase toward top');

  // Critical regression: zombie on Floor 2 chasing player on Floor 3 MUST pick Flight 2 (3.4->6.6), never Flight 1!
  const targetFloor3 = { x: 2.0, y: 6.60, z: -3.0 };
  const wpFloor2To3 = selectZombieVerticalWaypoint({ x: -4.2, y: 3.40, z: 2.5 }, targetFloor3, stairways);
  assert.ok(wpFloor2To3, 'Zombie on Floor 2 must select Flight 2 to reach Floor 3');
  assert.equal(wpFloor2To3.stairway, stairways[1], 'Must select Flight 2 (3.4->6.6), not lower Flight 1');

  const wpSameFloor = selectZombieVerticalWaypoint({ x: -1.0, y: 3.40, z: -2.5 }, targetUp, stairways);
  assert.equal(wpSameFloor, null, 'Same-floor pursuit must fall back to regular 2D navigation');
});

test('Pitched roof step colliders support players across eaves, mid-slope, and ridge without falling inside', () => {
  const boxes = computePitchedRoofStepColliders({ w: 11.4, d: 10.0, topY: 3.55, pitch: 0.42, steps: 6 });
  assert.ok(boxes.length === 1 + 6 * 2, 'Should include attic safety slab + 6 stepped strips per slope');
  const colliders = boxes.map((b) => ({
    active: true,
    minX: b.x - b.w * 0.5,
    maxX: b.x + b.w * 0.5,
    minY: b.y - b.h * 0.5,
    maxY: b.y + b.h * 0.5,
    minZ: b.z - b.d * 0.5,
    maxZ: b.z + b.d * 0.5
  }));

  // Walk from left eave (x=-5.6) up to ridge (x=0) and down to right eave (x=+5.6)
  let y = 3.70;
  let peakY = y;
  for (let x = -5.6; x <= 5.61; x += 0.65) {
    y = computeEntitySupportedFloorY({ curY: y, terrainY: 0, colliders, x, z: 0, radius: 0.3, stepH: 0.62 });
    assert.ok(y >= 3.55, `Player at x=${x.toFixed(2)} fell through roof! (y=${y.toFixed(2)})`);
    if (y > peakY) peakY = y;
  }
  assert.ok(peakY > 5.5, `Expected pitched roof ridge support > 5.5m, got ${peakY.toFixed(2)}`);
});

test('Loot respawn manager tracks taken anchors, enforces cooldown, avoids player overlap, and respawns cleanly', () => {
  const mgr = createLootRespawnManager({ defaultRespawnMs: 60000, arenaRespawnMs: 20000 });
  mgr.registerAnchor({ anchorId: 'a1', uid: 'loot-1', x: 10, y: 0, z: 10, category: 'weapon', respawnMs: 20000 });
  mgr.registerAnchor({ anchorId: 'a2', uid: 'loot-2', x: -10, y: 0, z: -10, category: 'ammo', respawnMs: 20000 });

  assert.equal(mgr.markTaken('loot-1', 1000), true);
  assert.equal(mgr.markTaken('unknown-uid', 1000), false);
  assert.deepEqual(mgr.getStats(), { total: 2, active: 1, pending: 1, defaultRespawnMs: 60000, arenaRespawnMs: 20000 });

  // Too early (15s elapsed < 20s)
  assert.equal(mgr.collectDueRespawns(16000, []).length, 0);

  // Ready at 21s, but blocked if player is standing right on the pad
  const blocked = mgr.collectDueRespawns(21500, [{ x: 10.5, y: 0, z: 10.2 }], 4.0);
  assert.equal(blocked.length, 0, 'Should defer respawn while player stands right on the pad');

  // Ready when player moves away
  const due = mgr.collectDueRespawns(21500, [{ x: 25, y: 0, z: 25 }], 4.0);
  assert.equal(due.length, 1);
  assert.equal(due[0].anchorId, 'a1');

  // Camping override after 1.6x cooldown so nobody can lock loot forever
  const overrideDue = mgr.collectDueRespawns(1000 + 33000, [{ x: 10, y: 0, z: 10 }], 4.0);
  assert.equal(overrideDue.length, 1);

  assert.equal(mgr.markRespawned('a1', 'resp-1'), true);
  assert.equal(mgr.collectDueRespawns(50000, []).length, 0);
  assert.equal(mgr.markTaken('resp-1', 51000), true, 'Respawned UID must remain tracked for future cycles');
});

test('Authoritative Host PvP damage kills Alt-Tabbed/backgrounded targets immediately and stays idempotent', () => {
  const target = { hp: 200, maxHp: 200, dead: false, deathStyle: null };
  const hit1 = applyAuthoritativePvpDamage(target, 90, { deathStyle: 'backfall' });
  assert.equal(hit1.applied, true);
  assert.equal(hit1.hp, 110);
  assert.equal(hit1.dead, false);
  assert.equal(hit1.justDied, false);

  target.hp = hit1.hp;
  const hit2 = applyAuthoritativePvpDamage(target, 140, { deathStyle: 'headshot_snap' });
  assert.equal(hit2.applied, true);
  assert.equal(hit2.hp, 0);
  assert.equal(hit2.dead, true);
  assert.equal(hit2.justDied, true);
  assert.equal(hit2.deathStyle, 'headshot_snap');

  // Further hits on already dead target do not re-trigger death
  target.hp = hit2.hp;
  target.dead = hit2.dead;
  target.deathStyle = hit2.deathStyle;
  const hit3 = applyAuthoritativePvpDamage(target, 50, { deathStyle: 'crumple' });
  assert.equal(hit3.applied, false);
  assert.equal(hit3.justDied, false);
  assert.equal(hit3.dead, true);
});

test('Arena PvP layout is compact, fully interconnected across two levels, and spawn selector avoids enemies', () => {
  const arena = generateArenaLayout(7777);
  assert.equal(arena.sizeM, 104);
  assert.ok(arena.ramps.length >= 8, 'Arena must have 4 central ramps + 4 corner compound ramps');
  assert.ok(arena.bridges.length >= 8, 'Arena must have 4 perimeter skybridges + 4 central spoke bridges');
  assert.ok(arena.spawnPoints.length >= 8, 'Arena must have at least 8 spawn points');
  assert.ok(arena.lootPads.length >= 24, 'Arena must have at least 24 loot pads');

  // Verify every compound roof & central deck is flagged solid roof and within bounds
  const roofs = arena.structures.filter((s) => s.roof);
  assert.equal(roofs.length, 5, 'Should have 1 central deck + 4 corner compound roofs');
  for (const sp of arena.spawnPoints) {
    assert.ok(Math.abs(sp.x) < arena.half - 2 && Math.abs(sp.z) < arena.half - 2, `Spawn ${sp.id} must be inside walls`);
  }

  // Smart spawn selection picks spawn furthest from enemies
  const chosen = selectBestArenaSpawn(arena.spawnPoints, [{ x: -42, z: -42 }, { x: 0, z: -44 }]);
  assert.ok(chosen, 'Must select a valid spawn');
  assert.ok(chosen.z > 20, `Expected southern spawn away from northern enemies, got ${chosen.id} (${chosen.x}, ${chosen.z})`);
});

