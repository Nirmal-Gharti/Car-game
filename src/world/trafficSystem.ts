import {
  KATHMANDU_ROADS,
  MAIN_ROAD_WIDTH,
  OUTER_RING_RADIUS,
  RING_ROAD_RADIUS,
  roadSurfaceHeightAt,
  terrainNormalAt,
} from './kathmanduMap';

export type TrafficKind = 'taxi' | 'sedan' | 'micro' | 'suv' | 'truck' | 'sport';

export interface TrafficCar {
  id: number;
  kind: TrafficKind;
  colorHex: number;
  routeType: 'segment' | 'ring';
  roadIndex: number;
  ringRadius: number;
  dir: 1 | -1;
  laneOffset: number;
  progress: number; // 0..1 on segment, or angle (radians) on ring
  speedMs: number;
  baseSpeedMs: number;
  mass: number;
  hillTorque: number;
  maxClimbSlope: number;
  wheelRadius: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  pitchRad: number;
  rollRad: number;
  steerAngle: number;
  slopePct: number;
  grounded: boolean;
  wheelSpin: number;
  halfW: number;
  halfL: number;
  height: number;
  brakeLight: boolean;
  knockedTimer: number;
  knockVx: number;
  knockVz: number;
  knockSpin: number;
  knockYaw: number;
  knockPitch: number;
  knockRoll: number;
  knockPitchVel: number;
  knockRollVel: number;
}

export interface TrafficHitEvent {
  carIndex: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  impactSpeed: number;
  massRatio: number;
}

interface TrafficKindSpec {
  halfW: number;
  halfL: number;
  height: number;
  wheelRadius: number;
  mass: number;
  hillTorque: number;
  maxClimbSlope: number;
  speedRange: [number, number];
  colors: number[];
}

const GRAVITY = 15.5;

const KIND_SPECS: Record<TrafficKind, TrafficKindSpec> = {
  taxi: {
    halfW: 0.84,
    halfL: 1.94,
    height: 1.5,
    wheelRadius: 0.31,
    mass: 1050,
    hillTorque: 0.86,
    maxClimbSlope: 0.24,
    speedRange: [11, 17],
    colors: [0x1c212b, 0x242c38],
  },
  sedan: {
    halfW: 0.9,
    halfL: 2.22,
    height: 1.44,
    wheelRadius: 0.34,
    mass: 1500,
    hillTorque: 1.02,
    maxClimbSlope: 0.28,
    speedRange: [15, 24],
    colors: [0xe2e8f0, 0x64748b, 0x1d4ed8, 0x881337, 0x1f2937, 0x0f766e],
  },
  micro: {
    halfW: 0.96,
    halfL: 2.52,
    height: 2.12,
    wheelRadius: 0.35,
    mass: 2450,
    hillTorque: 0.72,
    maxClimbSlope: 0.2,
    speedRange: [10, 15],
    colors: [0xf1f5f9, 0x047857, 0xbe123c, 0x0369a1],
  },
  suv: {
    halfW: 1.0,
    halfL: 2.42,
    height: 1.9,
    wheelRadius: 0.4,
    mass: 2300,
    hillTorque: 1.24,
    maxClimbSlope: 0.36,
    speedRange: [14, 22],
    colors: [0x334155, 0x4b5563, 0x1e3a5f, 0x181d26, 0x3f4e3d],
  },
  truck: {
    halfW: 1.08,
    halfL: 3.22,
    height: 2.58,
    wheelRadius: 0.46,
    mass: 5200,
    hillTorque: 0.56,
    maxClimbSlope: 0.16,
    speedRange: [8, 13],
    colors: [0x0369a1, 0xb45309, 0xc2410c, 0x15803d],
  },
  sport: {
    halfW: 0.95,
    halfL: 2.2,
    height: 1.26,
    wheelRadius: 0.34,
    mass: 1420,
    hillTorque: 1.38,
    maxClimbSlope: 0.32,
    speedRange: [22, 34],
    colors: [0xdc2626, 0xeab308, 0x0284c7, 0x10b981, 0xf97316],
  },
};

const TRAFFIC_KINDS: TrafficKind[] = ['taxi', 'sedan', 'micro', 'taxi', 'suv', 'sedan', 'truck', 'sport', 'sedan', 'taxi', 'micro'];

// Deterministic pseudo-random for reproducible unit tests
function makeRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Active non-runway roads suitable for AI traffic (including hilly mountain climbs!)
const DRIVEABLE_ROAD_INDICES = KATHMANDU_ROADS.map((r, i) => (r.kind !== 'runway' ? i : -1)).filter((i) => i >= 0);

function sampleTrafficGroundContact(
  x: number,
  z: number,
  heading: number,
  halfW: number,
  halfL: number,
): { y: number; pitchRad: number; rollRad: number; slopePct: number; gradeSin: number } {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const wb = halfL * 0.65;
  const tw = halfW * 0.88;

  const hC = roadSurfaceHeightAt(x, z);
  const hFL = roadSurfaceHeightAt(x + fx * wb - rx * tw, z + fz * wb - rz * tw);
  const hFR = roadSurfaceHeightAt(x + fx * wb + rx * tw, z + fz * wb + rz * tw);
  const hRL = roadSurfaceHeightAt(x - fx * wb - rx * tw, z - fz * wb - rz * tw);
  const hRR = roadSurfaceHeightAt(x - fx * wb + rx * tw, z - fz * wb + rz * tw);

  const hFront = (hFL + hFR) * 0.5;
  const hRear = (hRL + hRR) * 0.5;
  const hLeft = (hFL + hRL) * 0.5;
  const hRight = (hFR + hRR) * 0.5;

  const y = Math.max(hC, (hFront + hRear) * 0.5, (hLeft + hRight) * 0.5, hFront - 0.1, hRear - 0.1);
  const pitchRad = Math.atan2(hFront - hRear, wb * 2);
  const rollRad = Math.atan2(hLeft - hRight, tw * 2);

  const normal = terrainNormalAt(x, z);
  const gradeSin = -(normal.nx * fx + normal.nz * fz);
  const slopePct = Math.round((gradeSin / Math.max(0.35, normal.ny)) * 100);

  return { y, pitchRad, rollRad, slopePct, gradeSin };
}

function positionCarOnRoute(car: TrafficCar, snapHeight = true): void {
  if (car.routeType === 'ring') {
    const r = car.ringRadius + car.dir * car.laneOffset;
    const ang = car.progress;
    car.x = Math.cos(ang) * r;
    car.z = Math.sin(ang) * r;
    // Tangent along ring: dir = +1 goes CCW, -1 goes CW
    const tx = -Math.sin(ang) * car.dir;
    const tz = Math.cos(ang) * car.dir;
    car.heading = Math.atan2(-tx, -tz) + car.knockYaw;
    car.vx = tx * car.speedMs;
    car.vz = tz * car.speedMs;
    // Natural front wheel steering angle along circular highway curvature
    car.steerAngle = (car.dir * car.halfL * 1.35) / Math.max(120, car.ringRadius);
  } else {
    const seg = KATHMANDU_ROADS[car.roadIndex];
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz) || 1;
    const ux = (dx / len) * car.dir;
    const uz = (dz / len) * car.dir;
    // Nepal drives on left side of road
    const leftX = uz;
    const leftZ = -ux;
    car.x = seg.x1 + dx * car.progress + leftX * car.laneOffset;
    car.z = seg.z1 + dz * car.progress + leftZ * car.laneOffset;
    car.heading = Math.atan2(-ux, -uz) + car.knockYaw;
    car.vx = ux * car.speedMs;
    car.vz = uz * car.speedMs;
    car.steerAngle = 0;
  }

  const contact = sampleTrafficGroundContact(car.x, car.z, car.heading, car.halfW, car.halfL);
  if (snapHeight || car.y < contact.y) {
    car.y = contact.y;
    car.vy = 0;
    car.grounded = true;
  }
  car.pitchRad = contact.pitchRad;
  car.rollRad = contact.rollRad + (car.routeType === 'ring' ? -Math.sign(car.dir) * Math.min(0.055, (car.speedMs * car.speedMs) / (car.ringRadius * 28)) : 0);
  car.slopePct = contact.slopePct;
}

export function createTrafficSystem(count = 48, seed = 202705): TrafficCar[] {
  const rand = makeRng(seed);
  const cars: TrafficCar[] = [];

  for (let i = 0; i < count; i++) {
    const kind = TRAFFIC_KINDS[i % TRAFFIC_KINDS.length];
    const spec = KIND_SPECS[kind];
    const colorHex = spec.colors[Math.floor(rand() * spec.colors.length)];
    const baseSpeedMs = spec.speedRange[0] + rand() * (spec.speedRange[1] - spec.speedRange[0]);
    const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;

    let routeType: 'segment' | 'ring' = 'segment';
    let roadIndex = DRIVEABLE_ROAD_INDICES[Math.floor(rand() * DRIVEABLE_ROAD_INDICES.length)];
    let ringRadius = RING_ROAD_RADIUS;
    let progress = 0.08 + rand() * 0.84;

    if (i < 10) {
      // Lively varied passing traffic near Durbar Marg & Boudha–Swayambhu so user sees all types right away!
      routeType = 'segment';
      roadIndex = i % 2 === 0 ? 0 : 1;
      progress = i < 5 ? 0.31 + i * 0.055 : 0.36 + (i - 5) * 0.062;
    } else if (i < 16) {
      // Populate scenic mountain climbs (Arniko/Nagarkot, Thankot, Godawari, Shivapuri)!
      routeType = 'segment';
      roadIndex = 10 + ((i - 10) % 4);
      progress = 0.38 + rand() * 0.45;
    } else if (i % 3 === 0) {
      routeType = 'ring';
      ringRadius = i % 6 === 0 ? RING_ROAD_RADIUS : OUTER_RING_RADIUS;
      progress = rand() * Math.PI * 2;
    }

    const laneWidth = routeType === 'ring' ? MAIN_ROAD_WIDTH : KATHMANDU_ROADS[roadIndex].width;
    const laneOffset = laneWidth * 0.24;

    const car: TrafficCar = {
      id: i,
      kind,
      colorHex,
      routeType,
      roadIndex,
      ringRadius,
      dir,
      laneOffset,
      progress,
      speedMs: baseSpeedMs,
      baseSpeedMs,
      mass: spec.mass,
      hillTorque: spec.hillTorque,
      maxClimbSlope: spec.maxClimbSlope,
      wheelRadius: spec.wheelRadius,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      heading: 0,
      pitchRad: 0,
      rollRad: 0,
      steerAngle: 0,
      slopePct: 0,
      grounded: true,
      wheelSpin: 0,
      halfW: spec.halfW,
      halfL: spec.halfL,
      height: spec.height,
      brakeLight: false,
      knockedTimer: 0,
      knockVx: 0,
      knockVz: 0,
      knockSpin: 0,
      knockYaw: 0,
      knockPitch: 0,
      knockRoll: 0,
      knockPitchVel: 0,
      knockRollVel: 0,
    };
    positionCarOnRoute(car, true);
    cars.push(car);
  }
  return cars;
}

export function stepTrafficSystem(
  cars: TrafficCar[],
  dt: number,
  playerX: number,
  playerZ: number,
  playerVx: number,
  playerVz: number,
  playerHalfW: number,
  playerHalfL: number,
  playerMass = 1680,
): TrafficHitEvent[] {
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  const hits: TrafficHitEvent[] = [];
  const pSpeed = Math.hypot(playerVx, playerVz);

  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];

    // 1. REAL ballistic knock-aside physics (gravity, road/terrain bounce, roll/pitch tumble, friction)
    if (car.knockedTimer > 0) {
      car.knockedTimer -= safeDt;
      car.x += car.knockVx * safeDt;
      car.z += car.knockVz * safeDt;
      car.vy -= GRAVITY * safeDt;
      car.y += car.vy * safeDt;

      // Ground damping & aerodynamic drag
      const drag = car.grounded ? 2.6 : 0.35;
      car.knockVx *= Math.exp(-drag * safeDt);
      car.knockVz *= Math.exp(-drag * safeDt);
      car.knockYaw += car.knockSpin * safeDt;
      car.knockSpin *= Math.exp((car.grounded ? -3.1 : -0.8) * safeDt);
      car.heading += car.knockSpin * safeDt;

      car.knockPitch += car.knockPitchVel * safeDt;
      car.knockRoll += car.knockRollVel * safeDt;
      car.knockPitchVel *= Math.exp(-3.5 * safeDt);
      car.knockRollVel *= Math.exp(-3.5 * safeDt);

      const contact = sampleTrafficGroundContact(car.x, car.z, car.heading, car.halfW, car.halfL);
      if (car.y <= contact.y) {
        car.y = contact.y;
        if (car.vy < -1.8) {
          car.vy = -car.vy * 0.28;
          car.knockPitchVel += (Math.random() - 0.5) * 1.4;
          car.knockRollVel += (Math.random() - 0.5) * 1.8;
        } else {
          car.vy = 0;
          car.grounded = true;
        }
        car.knockPitch *= Math.exp(-6.5 * safeDt);
        car.knockRoll *= Math.exp(-6.5 * safeDt);
      } else {
        car.grounded = false;
      }

      car.vx = car.knockVx;
      car.vz = car.knockVz;
      car.pitchRad = contact.pitchRad + car.knockPitch;
      car.rollRad = contact.rollRad + car.knockRoll;
      car.brakeLight = true;

      if (car.knockedTimer <= 0) {
        car.knockYaw = 0;
        car.knockSpin = 0;
        car.knockPitch = 0;
        car.knockRoll = 0;
        car.knockPitchVel = 0;
        car.knockRollVel = 0;
        if (Math.hypot(car.x - playerX, car.z - playerZ) > 85) {
          positionCarOnRoute(car, true);
        }
      }
      continue;
    }

    const fx = -Math.sin(car.heading);
    const fz = -Math.cos(car.heading);

    // 2. Slope & Gravity Physics (real uphill drag per vehicle class + downhill coast acceleration!)
    const normal = terrainNormalAt(car.x, car.z);
    const gradeSin = -(normal.nx * fx + normal.nz * fz); // > 0 when driving uphill!
    let targetSpeed = car.baseSpeedMs;
    let hillBraking = false;
    if (gradeSin > 0.025) {
      // Heavy trucks lose much more speed uphill than SUVs / sport cars
      const climbRatio = Math.max(0.28, Math.min(1.0, car.hillTorque / (0.62 + gradeSin * 5.2)));
      targetSpeed = car.baseSpeedMs * climbRatio;
    } else if (gradeSin < -0.025) {
      // Gravity boosts downhill speed naturally, with light safety engine braking
      targetSpeed = car.baseSpeedMs * (1 + Math.min(0.32, -gradeSin * 2.1));
      if (-gradeSin > 0.08 && car.speedMs > targetSpeed) hillBraking = true;
    }

    // 3. Real Traffic-to-Traffic same-lane following headway (never ghosting through each other!)
    for (let j = 0; j < cars.length; j++) {
      if (i === j) continue;
      const other = cars[j];
      const dxO = other.x - car.x;
      const dzO = other.z - car.z;
      const distSq = dxO * dxO + dzO * dzO;
      if (distSq > 900) continue; // > 30m away
      const ahead = dxO * fx + dzO * fz;
      if (ahead <= 0.5) continue;
      const side = Math.abs(-fz * dxO + fx * dzO);
      const safeLaneW = car.halfW + other.halfW + 0.75;
      const minGap = car.halfL + other.halfL + 4.5;
      if (side < safeLaneW && ahead < minGap + 14) {
        if (ahead < minGap) {
          targetSpeed = Math.min(targetSpeed, other.knockedTimer > 0 ? 0 : Math.max(0, other.speedMs * 0.72));
        } else {
          const blend = (ahead - minGap) / 14;
          const matchSpd = other.knockedTimer > 0 ? 0 : other.speedMs;
          targetSpeed = Math.min(targetSpeed, matchSpd + (targetSpeed - matchSpd) * blend);
        }
      }
    }

    // 4. Obstacle awareness against player car ahead in lane
    const dxP = playerX - car.x;
    const dzP = playerZ - car.z;
    const distP = Math.hypot(dxP, dzP);
    if (distP < 28 && distP > 1) {
      const ahead = dxP * fx + dzP * fz;
      const side = Math.abs(-fz * dxP + fx * dzP);
      if (ahead > 2 && ahead < 24 && side < car.halfW + playerHalfW + 0.95) {
        targetSpeed = ahead < car.halfL + playerHalfL + 5 ? 0 : Math.min(targetSpeed, Math.max(2, pSpeed * 0.8));
      }
    }

    // Real gravity acceleration/deceleration rate along road slope
    const slopeAccel = (normal.nx * fx + normal.nz * fz) * GRAVITY * 0.55;
    const accelRate = targetSpeed < car.speedMs ? 4.8 : Math.max(1.2, 2.4 * car.hillTorque);
    car.brakeLight = hillBraking || targetSpeed < car.speedMs - 1.8;
    car.speedMs += ((targetSpeed - car.speedMs) * accelRate + slopeAccel) * safeDt;
    car.speedMs = Math.max(0, Math.min(car.baseSpeedMs * 1.38, car.speedMs));
    car.wheelSpin += (car.speedMs * safeDt) / car.wheelRadius;

    if (car.routeType === 'ring') {
      const angVel = (car.speedMs / car.ringRadius) * car.dir;
      car.progress += angVel * safeDt;
      if (car.progress > Math.PI * 2) car.progress -= Math.PI * 2;
      if (car.progress < 0) car.progress += Math.PI * 2;
    } else {
      const seg = KATHMANDU_ROADS[car.roadIndex];
      const len = Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1) || 1;
      car.progress += (car.speedMs / len) * car.dir * safeDt;
      if (car.progress > 0.97) {
        car.progress = 0.97;
        car.dir = -1;
      } else if (car.progress < 0.03) {
        car.progress = 0.03;
        car.dir = 1;
      }
    }

    positionCarOnRoute(car, false);

    // 5. Real Mass-Weighted Player-to-Traffic Solid Collision!
    const colR = Math.max(car.halfW, car.halfL * 0.64) + Math.max(playerHalfW, playerHalfL * 0.64);
    const cdx = playerX - car.x;
    const cdz = playerZ - car.z;
    const cDist = Math.hypot(cdx, cdz);
    if (cDist < colR && cDist > 0.001) {
      const nx = cdx / cDist;
      const nz = cdz / cDist;
      const relVx = playerVx - car.vx;
      const relVz = playerVz - car.vz;
      const approach = -(relVx * nx + relVz * nz);
      if (approach > -1.0) {
        const impactSpeed = Math.max(2.6, Math.abs(approach) + 1.5);
        // Heavy truck pushes back hard; light taxi flies away!
        const playerShare = car.mass / (car.mass + playerMass);
        const trafficShare = playerMass / (car.mass + playerMass);
        const massRatio = Math.max(0.35, Math.min(2.2, playerShare * 2));

        hits.push({
          carIndex: i,
          x: car.x + nx * (car.halfL * 0.5),
          y: car.y + 0.78,
          z: car.z + nz * (car.halfL * 0.5),
          nx,
          nz,
          impactSpeed,
          massRatio,
        });

        car.knockedTimer = 2.8 + trafficShare * 1.4;
        car.knockVx = (playerVx * 0.78 - nx * Math.min(20, impactSpeed * 0.9)) * trafficShare;
        car.knockVz = (playerVz * 0.78 - nz * Math.min(20, impactSpeed * 0.9)) * trafficShare;
        car.vy = Math.min(6.5, impactSpeed * 0.19 * trafficShare);
        car.grounded = car.vy <= 0.4;
        car.knockSpin = ((cdx * playerVz - cdz * playerVx) >= 0 ? 1 : -1) * Math.min(6.0, impactSpeed * 0.22 * trafficShare);
        car.knockPitchVel = (Math.random() - 0.5) * Math.min(3.5, impactSpeed * 0.12 * trafficShare);
        car.knockRollVel = (nx * playerVz - nz * playerVx >= 0 ? 1 : -1) * Math.min(4.2, impactSpeed * 0.15 * trafficShare);
      }
    }
  }

  return hits;
}
