import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKathmanduLayout,
  getNearestRoadName,
  HILL_CENTER_X,
  HILL_CENTER_Z,
  HILL_PEAK_HEIGHT,
  KATHMANDU_ORIGIN_LAT,
  KATHMANDU_ORIGIN_LNG,
  latLngToWorld,
  OUTER_RING_RADIUS,
  RING_ROAD_RADIUS,
  ROAD_SURFACE_OFFSET,
  roadSurfaceHeightAt,
  TERRAIN_SIZE,
  terrainHeightAt,
  worldToLatLng,
  type BoxCollider,
  type CircleCollider,
} from './kathmanduMap';
import { createTrafficSystem, stepTrafficSystem } from './trafficSystem';
import {
  computeCarGroundContact,
  createInitialPhysicsState,
  repairVehicle,
  stepVehiclePhysics,
} from './vehiclePhysics';

const NO_KEYS = { throttle: false, brake: false, left: false, right: false, drift: false, boost: false };

test('Kathmandu GPS conversion round-trips accurately', () => {
  const origin = worldToLatLng(0, 0);
  assert.ok(Math.abs(origin.lat - KATHMANDU_ORIGIN_LAT) < 1e-6);
  assert.ok(Math.abs(origin.lng - KATHMANDU_ORIGIN_LNG) < 1e-6);

  const pt = worldToLatLng(420, -230);
  const back = latLngToWorld(pt.lat, pt.lng);
  assert.ok(Math.abs(back.x - 420) < 0.01);
  assert.ok(Math.abs(back.z - -230) < 0.01);
});

test('Massive 4.8km Kathmandu map contains outer loop, 960m flat runway, climbable Swayambhunath hill, and solid colliders', () => {
  const layout = buildKathmanduLayout();
  assert.equal(TERRAIN_SIZE, 4800);
  assert.equal(RING_ROAD_RADIUS, 560);
  assert.equal(OUTER_RING_RADIUS, 1280);
  assert.ok(layout.trees.length > 900, `Expected >900 trees, got ${layout.trees.length}`);
  assert.ok(layout.lamps.length > 50, `Expected >50 street lamps, got ${layout.lamps.length}`);
  assert.ok(layout.circleColliders.some((c) => c.id === 'dharahara_col'));
  assert.ok(layout.circleColliders.some((c) => c.destructible && c.kind === 'pole'));
  assert.ok(layout.boxColliders.some((b) => b.id === 'narayanhiti_col'));
  assert.ok(layout.boxColliders.some((b) => b.id === 'tia_tower_col'));

  // Climbable Swayambhunath hill matches exact peak height smoothly
  const peakH = terrainHeightAt(HILL_CENTER_X, HILL_CENTER_Z);
  assert.ok(peakH >= HILL_PEAK_HEIGHT - 1.5 && peakH <= HILL_PEAK_HEIGHT + 0.5, `Expected Swayambhu hill ~${HILL_PEAK_HEIGHT}m, got ${peakH}`);
  // Airport runway is dead flat for 340+ km/h runs
  assert.equal(terrainHeightAt(420, 0), 0);
  assert.equal(getNearestRoadName(420, 0), 'Tribhuvan Airport Runway');
});

test('Car accelerates smoothly, drifts on Shift, and reaches high speed on 960m runway', () => {
  const s = createInitialPhysicsState();
  s.x = 420;
  s.z = 520;
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(s, { ...NO_KEYS, throttle: true }, 0.04, [], []);
  }
  assert.ok(s.speedMs * 3.6 > 180, `Expected >180 km/h on runway, got ${s.speedMs * 3.6}`);

  const driftS = createInitialPhysicsState();
  driftS.vz = -22;
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(driftS, { ...NO_KEYS, throttle: true, left: true, drift: true }, 0.03, [], []);
  }
  assert.ok(driftS.isDrifting, 'Car should enter drift state while holding Shift + steer');
});

test('Sub-stepped CCD prevents tunneling through a thin street lamp pole even at 300 km/h & snaps pole', () => {
  const s = createInitialPhysicsState();
  s.x = 0;
  s.z = 12;
  s.vz = -84; // ~302 km/h!
  const pole: CircleCollider = {
    id: 'lamp_0',
    x: 0,
    z: 8,
    radius: 0.34,
    kind: 'pole',
    destructible: true,
    broken: false,
    propIndex: 0,
  };
  const { events } = stepVehiclePhysics(s, NO_KEYS, 0.05, [pole], []);
  assert.equal(pole.broken, true, 'Street lamp pole must snap cleanly off at high speed');
  assert.ok(events.some((e) => e.knockedPoleIndex === 0), 'Must emit knockedPoleIndex event');
  assert.ok(s.damage.integrity < 100, 'Snapping a steel pole must inflict car damage');

  // Repair restores BOTH vehicle integrity AND broken poles!
  repairVehicle(s, [pole]);
  assert.equal(s.damage.integrity, 100);
  assert.equal(pole.broken, false);
});

test('Solid building box collision rebounds car, applies front damage, and triggers debris/windshield crack on severe crash', () => {
  const s = createInitialPhysicsState();
  s.x = 0;
  s.z = 2.6;
  s.vz = -34; // hard front crash ~122 km/h
  const wall: BoxCollider = {
    id: 'wall_test',
    minX: -12,
    maxX: 12,
    minZ: -10,
    maxZ: 0,
    kind: 'building',
  };
  const { crash } = stepVehiclePhysics(s, NO_KEYS, 0.04, [], [wall]);
  assert.ok(crash, 'Expected crash event on wall collision');
  assert.equal(crash!.spawnDebris, true);
  assert.ok(s.z > 0, `Car must not pass through solid wall (z=${s.z})`);
  assert.ok(s.damage.front > 0.4, 'Front zone should take heavy damage');
  assert.ok(s.damage.windshieldCracked, 'Severe front crash should crack windshield');
});

test('Rear impact detaches rear wing and emits spawnWing event', () => {
  const s = createInitialPhysicsState();
  s.x = 0;
  s.z = -2.6;
  s.vz = 28; // reversing fast into wall
  const wall: BoxCollider = {
    id: 'rear_wall',
    minX: -10,
    maxX: 10,
    minZ: 0,
    maxZ: 8,
    kind: 'building',
  };
  const { events } = stepVehiclePhysics(s, NO_KEYS, 0.04, [], [wall]);
  assert.equal(s.damage.wingDetached, true);
  assert.ok(events.some((e) => e.spawnWing));
});

test('3D ground contact stays strictly at or above rendered terrain triangles & car climbs Swayambhunath hill', () => {
  const s = createInitialPhysicsState();
  s.vehicleId = 'defender';
  s.x = -335;
  s.z = HILL_CENTER_Z;
  s.heading = Math.PI / 2; // facing -X uphill toward Swayambhunath summit (-410, -115)
  s.vx = -12;
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(s, { ...NO_KEYS, throttle: true }, 0.04, [], []);
    const centerH = terrainHeightAt(s.x, s.z);
    assert.ok(s.y >= centerH - 0.05, `Car clipped below hill surface at step ${i}: y=${s.y}, ground=${centerH}`);
  }
  assert.ok(s.y > 4.0, `Defender 4x4 should physically climb Swayambhunath hill (y=${s.y})`);
  assert.ok(s.pitchRad > 0.05, `Car should pitch nose-up on climb (pitchRad=${s.pitchRad})`);

  const contact = computeCarGroundContact(HILL_CENTER_X, HILL_CENTER_Z, 0, 1.0, 2.2);
  assert.ok(contact.y >= terrainHeightAt(HILL_CENTER_X, HILL_CENTER_Z) - 0.05);
});

test('Gravity pulls a coasting car DOWNHILL instead of pushing it uphill', () => {
  const s = createInitialPhysicsState();
  s.x = -355;
  s.z = HILL_CENTER_Z;
  s.heading = Math.PI / 2; // facing uphill (-X)
  s.vx = -0.2;
  s.y = terrainHeightAt(s.x, s.z);

  for (let i = 0; i < 40; i++) {
    stepVehiclePhysics(s, NO_KEYS, 0.04, [], []);
  }
  // Facing -X uphill, gravity must pull the car back toward +X (downhill!)
  assert.ok(s.x > -355, `Expected coasting car on slope to roll downhill (+X), got x=${s.x}`);
  assert.ok(s.vx > 0, `Expected downhill velocity (+X), got vx=${s.vx}`);
});

test('AI traffic fleet spawns on Kathmandu roads, drives smoothly, and registers solid collisions', () => {
  const cars = createTrafficSystem(48, 42);
  assert.equal(cars.length, 48);
  for (const car of cars) {
    if (car.routeType === 'segment') {
      assert.notEqual(car.roadIndex, 14, 'Traffic must never be assigned the TIA runway route');
    }
    const groundY = roadSurfaceHeightAt(car.x, car.z);
    assert.ok(car.y >= groundY - 0.08, `Traffic car ${car.id} below road plane: y=${car.y}, road=${groundY}`);
  }

  const startPositions = cars.map((c) => ({ x: c.x, z: c.z }));
  stepTrafficSystem(cars, 0.5, 0, 74, 0, 0, 0.96, 2.24);
  const movedCount = cars.filter((c, i) => Math.hypot(c.x - startPositions[i].x, c.z - startPositions[i].z) > 0.2).length;
  assert.ok(movedCount > 38, `Expected most AI traffic cars to move, got ${movedCount}`);

  // Force a direct collision between player car and traffic car #0
  const target = cars[0];
  const hits = stepTrafficSystem(cars, 0.016, target.x, target.z, target.vx - 25, target.vz, 0.96, 2.24, 1720);
  assert.ok(hits.length >= 1, 'Expected TrafficHitEvent when player overlaps a traffic car');
  assert.ok(target.knockedTimer > 0, 'Hit traffic car should enter knock-aside physics state');
  assert.ok(hits[0].massRatio > 0, 'TrafficHitEvent must report positive mass ratio');

  // Step knocked car with gravity & confirm it NEVER drops under terrain/road surface
  for (let i = 0; i < 40; i++) {
    stepTrafficSystem(cars, 0.04, 9999, 9999, 0, 0, 0.96, 2.24, 1720);
    const floorY = roadSurfaceHeightAt(target.x, target.z);
    assert.ok(target.y >= floorY - 0.05, `Knocked traffic car clipped underground at step ${i}: y=${target.y}, floor=${floorY}`);
  }
});

test('Unified road surface lifts cleanly above terrain on flat and mountain highways', () => {
  const flatRoad = roadSurfaceHeightAt(0, 100);
  assert.ok(Math.abs(flatRoad - (terrainHeightAt(0, 100) + ROAD_SURFACE_OFFSET)) < 1e-4);

  const hillRoad = roadSurfaceHeightAt(1560, 0);
  const hillTerrain = terrainHeightAt(1560, 0);
  assert.ok(hillTerrain > 2.0, `Expected Nagarkot highway to climb above valley floor, got ${hillTerrain}`);
  assert.ok(Math.abs(hillRoad - (hillTerrain + ROAD_SURFACE_OFFSET)) < 1e-4, 'Road plane must match exact lift on hills');
});

test('Traffic cars obey uphill gravity scaling (trucks slower than sport coupes) and headway braking', () => {
  const cars = createTrafficSystem(2, 99);
  const truck = cars[0];
  const sport = cars[1];
  truck.kind = 'truck';
  truck.routeType = 'segment';
  truck.roadIndex = 10; // Arniko/Nagarkot mountain highway
  truck.dir = 1;
  truck.progress = 0.72;
  truck.baseSpeedMs = 18;
  truck.speedMs = 18;
  truck.hillTorque = 0.52;
  truck.laneOffset = 4;

  sport.kind = 'sport';
  sport.routeType = 'segment';
  sport.roadIndex = 10;
  sport.dir = 1;
  sport.progress = 0.72;
  sport.baseSpeedMs = 18;
  sport.speedMs = 18;
  sport.hillTorque = 1.4;
  sport.laneOffset = -4;

  for (let i = 0; i < 60; i++) {
    stepTrafficSystem(cars, 0.04, 9999, 9999, 0, 0, 0.96, 2.24);
  }
  assert.ok(truck.speedMs < sport.speedMs, `Heavy truck should climb Nagarkot slower than sport coupe (truck=${truck.speedMs}, sport=${sport.speedMs})`);

  // Place fast follower right behind slow leader in same lane & confirm braking engages!
  const pair = createTrafficSystem(2, 12);
  pair[0].routeType = 'segment';
  pair[0].roadIndex = 0; // Durbar Marg: z1=-560 -> z2=560 (len=1120)
  pair[0].dir = 1;
  pair[0].progress = 0.5;
  pair[0].x = 4;
  pair[0].z = 0;
  pair[0].heading = Math.PI; // facing +Z
  pair[0].speedMs = 4;
  pair[0].baseSpeedMs = 4;
  pair[0].laneOffset = 4;

  pair[1].routeType = 'segment';
  pair[1].roadIndex = 0;
  pair[1].dir = 1;
  pair[1].progress = 0.489; // ~12m behind at z = -12.3
  pair[1].x = 4;
  pair[1].z = -12.3;
  pair[1].heading = Math.PI;
  pair[1].speedMs = 20;
  pair[1].baseSpeedMs = 20;
  pair[1].laneOffset = 4;

  stepTrafficSystem(pair, 0.04, 9999, 9999, 0, 0, 0.96, 2.24);
  assert.equal(pair[1].brakeLight, true, 'Following car must apply brakes behind slower vehicle in same lane');
  assert.ok(pair[1].speedMs < 20, 'Following car must decelerate when closing headway gap');
});

