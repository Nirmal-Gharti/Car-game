import type { BoxCollider, CircleCollider } from './kathmanduMap';
import { roadSurfaceHeightAt, terrainNormalAt, WORLD_BOUND_RADIUS } from './kathmanduMap';
import { getVehicleSpec, type VehicleId, type VehicleSpec } from './vehicleCatalog';

export interface DriveControls {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost?: boolean;
}

export interface DamageState {
  integrity: number; // 100 = pristine, 0 = wrecked
  front: number; // 0..1
  rear: number;
  left: number;
  right: number;
  wingDetached: boolean;
  headlightLeftBroken: boolean;
  headlightRightBroken: boolean;
  windshieldCracked: boolean;
  smoking: boolean;
  onFire: boolean;
  wheelBent: number; // 0..1 camber bend from side hit
  lastImpactSeverity: number;
  crashCount: number;
}

export interface CrashEvent {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  severity: number; // 0..1
  zone: 'front' | 'rear' | 'left' | 'right';
  knockedPoleIndex?: number;
  spawnDebris: boolean;
  spawnWing?: boolean;
}

export type ClimbingState = 'flat' | 'climbing' | 'descending' | 'slipping';

export interface PhysicsState {
  vehicleId: VehicleId;
  x: number;
  y: number; // True 3D elevation matching rendered terrain triangles!
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number; // 0 = facing -Z (north along Durbar Marg)
  angularVel: number;
  steerAngle: number;
  wheelSpinRad: number;
  pitchRad: number;
  rollRad: number;
  heaveM: number;
  grounded: boolean;
  wingRad: number;
  rotorHeat: number;
  rpm: number;
  gear: number;
  turboPsi: number;
  boostCharge: number; // 0..1 nitro tank
  boostActive: boolean;
  isDrifting: boolean;
  driftSlip: number;
  driftAngleDeg: number;
  slopePct: number; // Live road grade % (positive = uphill)
  climbingState: ClimbingState;
  speedMs: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  brakeLight: boolean;
  damage: DamageState;
  justShifted: boolean;
  liftOffPop: boolean;
  prevThrottle: number;
  distanceM: number;
  shakeTrauma: number;
  hitstopTimer: number;
}

export const CAR_HALF_WIDTH = 0.96;
export const CAR_HALF_LENGTH = 2.24;
export const WHEEL_RADIUS = 0.35;
const GRAVITY = 15.5;

export function createInitialDamage(): DamageState {
  return {
    integrity: 100,
    front: 0,
    rear: 0,
    left: 0,
    right: 0,
    wingDetached: false,
    headlightLeftBroken: false,
    headlightRightBroken: false,
    windshieldCracked: false,
    smoking: false,
    onFire: false,
    wheelBent: 0,
    lastImpactSeverity: 0,
    crashCount: 0,
  };
}

export function createInitialPhysicsState(vehicleId: VehicleId = 'm4'): PhysicsState {
  const startX = 0;
  const startZ = 74;
  return {
    vehicleId,
    x: startX,
    y: roadSurfaceHeightAt(startX, startZ),
    z: startZ,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: 0,
    angularVel: 0,
    steerAngle: 0,
    wheelSpinRad: 0,
    pitchRad: 0,
    rollRad: 0,
    heaveM: 0,
    grounded: true,
    wingRad: 0.08,
    rotorHeat: 0,
    rpm: 1050,
    gear: 1,
    turboPsi: 0,
    boostCharge: 1.0,
    boostActive: false,
    isDrifting: false,
    driftSlip: 0,
    driftAngleDeg: 0,
    slopePct: 0,
    climbingState: 'flat',
    speedMs: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    brakeLight: false,
    damage: createInitialDamage(),
    justShifted: false,
    liftOffPop: false,
    prevThrottle: 0,
    distanceM: 0,
    shakeTrauma: 0,
    hitstopTimer: 0,
  };
}

export function computeCarGroundContact(
  x: number,
  z: number,
  heading: number,
  halfW: number,
  halfL: number,
): { y: number; pitchRad: number; rollRad: number } {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const wbF = halfL * 0.65;
  const wbR = halfL * 0.65;
  const tw = halfW * 0.9;

  const hC = roadSurfaceHeightAt(x, z);
  const hFL = roadSurfaceHeightAt(x + fx * wbF - rx * tw, z + fz * wbF - rz * tw);
  const hFR = roadSurfaceHeightAt(x + fx * wbF + rx * tw, z + fz * wbF + rz * tw);
  const hRL = roadSurfaceHeightAt(x - fx * wbR - rx * tw, z - fz * wbR - rz * tw);
  const hRR = roadSurfaceHeightAt(x - fx * wbR + rx * tw, z - fz * wbR + rz * tw);

  const hFront = (hFL + hFR) * 0.5;
  const hRear = (hRL + hRR) * 0.5;
  const hLeft = (hFL + hRL) * 0.5;
  const hRight = (hFR + hRR) * 0.5;

  // Guarantees chassis belly AND front/rear axles sit cleanly ON TOP of every road & hill slope!
  const y = Math.max(hC, (hFront + hRear) * 0.5, (hLeft + hRight) * 0.5, hFront - 0.14, hRear - 0.14);
  const pitchRad = Math.atan2(hFront - hRear, wbF + wbR);
  const rollRad = Math.atan2(hLeft - hRight, tw * 2);
  return { y, pitchRad, rollRad };
}

export function repairVehicle(state: PhysicsState, circleColliders?: CircleCollider[]): void {
  const spec = getVehicleSpec(state.vehicleId);
  state.damage = createInitialDamage();
  state.rotorHeat = 0;
  state.shakeTrauma = 0;
  state.boostCharge = 1.0;
  state.vy = 0;
  const contact = computeCarGroundContact(state.x, state.z, state.heading, spec.halfWidth, spec.halfLength);
  state.y = contact.y;
  state.pitchRad = contact.pitchRad;
  state.rollRad = contact.rollRad;
  state.grounded = true;
  if (circleColliders) {
    for (const c of circleColliders) {
      if (c.destructible) c.broken = false;
    }
  }
}

function damp(a: number, b: number, lambda: number, dt: number): number {
  return a + (b - a) * (1 - Math.exp(-lambda * dt));
}

function registerImpactDamage(
  state: PhysicsState,
  nx: number,
  nz: number,
  impactSpeed: number,
  hitX: number,
  hitZ: number,
  isLightPole = false,
): CrashEvent | null {
  if (impactSpeed < 2.2) return null;

  const severity = Math.max(0, Math.min(1, (impactSpeed - 1.8) / 28));
  const fx = -Math.sin(state.heading);
  const fz = -Math.cos(state.heading);
  const rx = Math.cos(state.heading);
  const rz = -Math.sin(state.heading);

  const dirX = -nx;
  const dirZ = -nz;
  const fwdDot = dirX * fx + dirZ * fz;
  const rightDot = dirX * rx + dirZ * rz;

  let zone: CrashEvent['zone'] = 'front';
  if (Math.abs(fwdDot) >= Math.abs(rightDot)) {
    zone = fwdDot >= 0 ? 'front' : 'rear';
  } else {
    zone = rightDot >= 0 ? 'right' : 'left';
  }

  const d = state.damage;
  const dmgScale = isLightPole ? 0.32 : 1.0;
  const dmgAmount = severity * 26 * dmgScale;
  d.integrity = Math.max(0, d.integrity - dmgAmount);
  d.lastImpactSeverity = severity;
  d.crashCount++;

  let spawnWing = false;
  if (zone === 'front') {
    d.front = Math.min(1, d.front + severity * 0.72 * dmgScale);
    if (d.front > 0.32) d.headlightLeftBroken = true;
    if (d.front > 0.56) d.headlightRightBroken = true;
    if (d.front > 0.65) d.windshieldCracked = true;
  } else if (zone === 'rear') {
    d.rear = Math.min(1, d.rear + severity * 0.72 * dmgScale);
    if (d.rear > 0.4 && !d.wingDetached) {
      d.wingDetached = true;
      spawnWing = true;
    }
  } else if (zone === 'left') {
    d.left = Math.min(1, d.left + severity * 0.65 * dmgScale);
    d.wheelBent = Math.min(1, Math.max(d.wheelBent, d.left * 0.9));
    if (d.left > 0.5) d.headlightLeftBroken = true;
  } else {
    d.right = Math.min(1, d.right + severity * 0.65 * dmgScale);
    d.wheelBent = Math.min(1, Math.max(d.wheelBent, d.right * 0.9));
    if (d.right > 0.5) d.headlightRightBroken = true;
  }

  if (d.integrity < 64 || d.front > 0.48) d.smoking = true;
  if (d.integrity < 22) d.onFire = true;

  state.shakeTrauma = Math.min(1, state.shakeTrauma + (isLightPole ? 0.28 : 0.42) + severity * 0.62);
  if (!isLightPole && severity > 0.35) {
    state.hitstopTimer = 0.03;
  }

  return {
    x: hitX,
    y: state.y + 0.55,
    z: hitZ,
    nx,
    nz,
    severity,
    zone,
    spawnDebris: severity > 0.18,
    spawnWing,
  };
}

// External moving-traffic collision impulse helper (weighted by vehicle mass ratio!)
export function applyExternalImpact(
  state: PhysicsState,
  nx: number,
  nz: number,
  impactSpeed: number,
  hitX: number,
  hitZ: number,
  massRatio = 1.0,
): CrashEvent | null {
  const push = Math.max(0.25, Math.min(1.5, massRatio));
  state.x += nx * 0.45 * push;
  state.z += nz * 0.45 * push;
  const vn = state.vx * nx + state.vz * nz;
  if (vn < 0) {
    state.vx -= (1.1 + 0.25 * push) * vn * nx;
    state.vz -= (1.1 + 0.25 * push) * vn * nz;
    const retain = Math.max(0.58, 0.88 - 0.08 * push);
    state.vx *= retain;
    state.vz *= retain;
  } else {
    state.vx += nx * 2.2 * push;
    state.vz += nz * 2.2 * push;
  }
  const rX = hitX - state.x;
  const rZ = hitZ - state.z;
  state.angularVel += (rX * nz - rZ * nx) * Math.min(6.5, impactSpeed * 0.2 * push);
  return registerImpactDamage(state, nx, nz, impactSpeed * (0.65 + 0.25 * push), hitX, hitZ, false);
}

// Sub-stepped 4-corner OBB collision + REAL hill-climbing physics + anti-clipping terrain heightfield!
export function stepVehiclePhysics(
  state: PhysicsState,
  controls: DriveControls,
  dt: number,
  circleColliders: CircleCollider[],
  boxColliders: BoxCollider[],
  aiOverride?: { throttle: number; brake: number; steer: number; drift: boolean },
  specOverride?: VehicleSpec,
): { crash: CrashEvent | null; events: CrashEvent[] } {
  const spec = specOverride ?? getVehicleSpec(state.vehicleId);
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  state.justShifted = false;
  state.liftOffPop = false;
  state.shakeTrauma = Math.max(0, state.shakeTrauma - safeDt * 1.85);

  if (state.hitstopTimer > 0) {
    state.hitstopTimer -= safeDt;
    return { crash: null, events: [] };
  }

  const events: CrashEvent[] = [];
  let worstCrash: CrashEvent | null = null;
  const recordCrash = (evt: CrashEvent | null) => {
    if (!evt) return;
    events.push(evt);
    if (!worstCrash || evt.severity > worstCrash.severity) worstCrash = evt;
  };

  const speedEst = Math.hypot(state.vx, state.vz);
  const substeps = speedEst > 40 ? 6 : speedEst > 18 ? 4 : 2;
  const subDt = safeDt / substeps;

  const throttleInput = aiOverride ? aiOverride.throttle : controls.throttle ? 1 : 0;
  const brakeInput = aiOverride ? aiOverride.brake : controls.brake ? 1 : 0;
  const driftHeld = aiOverride ? aiOverride.drift : controls.drift;
  const boostHeld = Boolean(!aiOverride && controls.boost && throttleInput > 0.1 && state.boostCharge > 0.04);
  state.boostActive = boostHeld;

  if (boostHeld) {
    state.boostCharge = Math.max(0, state.boostCharge - safeDt * 0.28);
  } else {
    state.boostCharge = Math.min(1, state.boostCharge + safeDt * (state.isDrifting ? 0.16 : 0.08));
  }

  const steerRaw = aiOverride
    ? aiOverride.steer
    : (controls.left ? 1 : 0) - (controls.right ? 1 : 0);

  const prevLat = state.lateralSpeedMs;
  const halfW = spec.halfWidth;
  const halfL = spec.halfLength;
  const wheelR = spec.wheelRadius;

  for (let step = 0; step < substeps; step++) {
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = -Math.sin(state.heading);

    // 1. Sample exact rendered terrain height & normal under car
    const contactNow = computeCarGroundContact(state.x, state.z, state.heading, halfW, halfL);
    const groundY = contactNow.y;
    const normal = terrainNormalAt(state.x, state.z);

    // Steep impassable cliff walls (exceeding vehicle maxClimbSlope + buffer) physically rebound the car!
    const steepness = Math.hypot(normal.nx, normal.nz);
    const cliffThreshold = Math.min(0.86, spec.maxClimbSlope + 0.12);
    if (steepness > cliffThreshold && state.y <= groundY + 1.8) {
      const lenXZ = steepness || 1;
      const cnx = normal.nx / lenXZ;
      const cnz = normal.nz / lenXZ;
      const vn = state.vx * cnx + state.vz * cnz;
      if (vn < -1.2) {
        recordCrash(registerImpactDamage(state, cnx, cnz, -vn, state.x - cnx * 1.5, state.z - cnz * 1.5));
        state.vx -= 1.32 * vn * cnx;
        state.vz -= 1.32 * vn * cnz;
        state.vx *= 0.7;
        state.vz *= 0.7;
        state.x += cnx * 0.45;
        state.z += cnz * 0.45;
      }
    }

    // 2. Drive forces when grounded with TRUE hill gravity & traction/climb physics!
    let forwardSpeed = state.vx * fx + state.vz * fz;
    let lateralSpeed = state.vx * rx + state.vz * rz;
    const absFwd = Math.abs(forwardSpeed);

    const maxSteer = driftHeld ? 0.6 : 0.44 / (1 + absFwd * 0.015);
    state.steerAngle = damp(state.steerAngle, steerRaw * maxSteer, driftHeld ? 12 : 9, subDt);

    // gradeSin > 0 when car faces UPHILL (normal leans backward against forward vector)
    const gradeSin = -(normal.nx * fx + normal.nz * fz);
    const uphill = gradeSin > 0.04;
    const downhill = gradeSin < -0.04;
    state.slopePct = Math.round((gradeSin / Math.max(0.35, normal.ny)) * 100);

    state.brakeLight = false;
    if (state.grounded) {
      const powerFactor = 0.6 + (state.damage.integrity / 100) * 0.4;
      let longForce = 0;

      // Low-gear torque boost helps vehicles climb steep slopes naturally when throttle is applied!
      const lowGearBoost = uphill ? 1 + Math.max(0, 1 - absFwd / 22) * (spec.hillTorque - 1) : 1.0;

      // Traction limit: if grade exceeds drivetrain grip capacity, tires lose bite and slip!
      let tractionMult = 1.0;
      if (uphill) {
        if (gradeSin > spec.maxClimbSlope) {
          // Too steep for this vehicle — wheels slip badly & gravity wins unless boosted with momentum!
          tractionMult = Math.max(0.18, 0.55 - (gradeSin - spec.maxClimbSlope) * 2.2);
          state.climbingState = 'slipping';
        } else {
          tractionMult = Math.min(1.0, spec.tractionFactor / Math.max(0.55, 0.6 + gradeSin * 0.85));
          state.climbingState = 'climbing';
        }
      } else if (downhill) {
        state.climbingState = 'descending';
      } else {
        state.climbingState = 'flat';
      }

      if (throttleInput > 0.02) {
        const baseAccel = driftHeld ? spec.driftAccel : spec.accel;
        const nitroBonus = boostHeld ? 1.52 : 1.0;
        longForce += baseAccel * powerFactor * lowGearBoost * tractionMult * nitroBonus * throttleInput;
      }
      if (brakeInput > 0.02) {
        longForce -= (forwardSpeed > 1.2 ? spec.brakePower : 14.5) * brakeInput;
        state.brakeLight = true;
      }
      if (driftHeld && absFwd > 2.5) {
        state.brakeLight = true;
        longForce -= Math.sign(forwardSpeed) * 4.2;
      }

      // FIXED TRUE GRAVITY SLOPE SIGN: pushes cars DOWNHILL (+normal.nx * fx + normal.nz * fz)!
      const slopeAlongFwd = (normal.nx * fx + normal.nz * fz) * GRAVITY * 1.32;
      longForce += slopeAlongFwd;

      // Aerodynamic drag + rolling friction (scales top speed precisely per vehicle!)
      const effTop = boostHeld ? spec.topSpeedMs * 1.16 : spec.topSpeedMs;
      const aeroCoef = spec.accel / (effTop * effTop);
      longForce -= forwardSpeed * Math.abs(forwardSpeed) * aeroCoef * 0.88 + forwardSpeed * 0.28;
      forwardSpeed += longForce * subDt;
      forwardSpeed = Math.max(-25, Math.min(effTop * 1.06, forwardSpeed));

      // Authentic lateral tire grip + SHIFT-TO-DRIFT slip physics
      const grip = driftHeld ? spec.driftGrip : absFwd > 32 ? spec.grip * 0.8 : spec.grip;
      lateralSpeed = lateralSpeed * Math.exp(-grip * subDt);

      const speedTurnFactor = Math.min(1, absFwd / 5.0) * (forwardSpeed >= -0.2 ? 1 : -1);
      const driftYawBoost = driftHeld ? 1.9 : 1.0;
      const desiredAngVel = state.steerAngle * (3.0 * speedTurnFactor) * driftYawBoost;
      state.angularVel = damp(state.angularVel, desiredAngVel, driftHeld ? 5.5 : 11, subDt);
      state.heading += state.angularVel * subDt;

      if (driftHeld && absFwd > 4) {
        lateralSpeed += -state.steerAngle * absFwd * 0.88 * subDt;
        lateralSpeed = Math.max(-20, Math.min(20, lateralSpeed));
      }

      const pullBias = (state.damage.right - state.damage.left) * 0.045;
      state.heading += pullBias * Math.min(1, absFwd / 18) * subDt;
    } else {
      state.heading += state.angularVel * 0.35 * subDt;
      state.angularVel *= 0.996;
    }

    const nfx = -Math.sin(state.heading);
    const nfz = -Math.cos(state.heading);
    const nrx = Math.cos(state.heading);
    const nrz = -Math.sin(state.heading);

    if (state.grounded) {
      state.vx = nfx * forwardSpeed + nrx * lateralSpeed;
      state.vz = nfz * forwardSpeed + nrz * lateralSpeed;
    }

    // 3. Integrate 3D position + exact 4-wheel anti-clipping elevation clamp!
    const prevGroundY = groundY;
    state.x += state.vx * subDt;
    state.z += state.vz * subDt;
    const nextContact = computeCarGroundContact(state.x, state.z, state.heading, halfW, halfL);
    const nextGroundY = nextContact.y;

    if (state.grounded) {
      const slopeVy = (nextGroundY - prevGroundY) / subDt;
      if (state.vy - slopeVy > 3.6 && nextGroundY < state.y - 0.14) {
        state.grounded = false;
      } else {
        state.y = nextGroundY;
        state.vy = Math.min(18, Math.max(-18, slopeVy));
      }
    } else {
      state.vy -= GRAVITY * subDt;
      state.y += state.vy * subDt;
      if (state.y <= nextGroundY) {
        const landingSpeed = -state.vy;
        state.y = nextGroundY;
        state.vy = 0;
        state.grounded = true;
        if (landingSpeed > 6.5) {
          state.shakeTrauma = Math.min(1, state.shakeTrauma + landingSpeed * 0.055);
          if (landingSpeed > 12.5) {
            recordCrash(registerImpactDamage(state, 0, -1, landingSpeed * 0.65, state.x, state.z));
          }
        }
      }
    }

    // Hard safety floor clamp so chassis NEVER drops beneath rendered hill triangles
    if (state.y < nextGroundY) {
      state.y = nextGroundY;
      if (state.vy < 0) state.vy = 0;
      state.grounded = true;
    }

    // 4. World Outer Valley Containment (4.3km diameter!)
    const distFromCenter = Math.hypot(state.x, state.z);
    if (distFromCenter > WORLD_BOUND_RADIUS) {
      const bnx = -state.x / distFromCenter;
      const bnz = -state.z / distFromCenter;
      state.x = -bnx * WORLD_BOUND_RADIUS;
      state.z = -bnz * WORLD_BOUND_RADIUS;
      const vn = state.vx * bnx + state.vz * bnz;
      if (vn < 0) {
        recordCrash(registerImpactDamage(state, bnx, bnz, -vn, state.x, state.z));
        state.vx -= 1.45 * vn * bnx;
        state.vz -= 1.45 * vn * bnz;
      }
    }

    // 5. SOLID CIRCLE COLLISIONS — 6-point OBB car footprint
    const sampleOffsets: [number, number][] = [
      [0, -halfL + 0.3],
      [0, halfL - 0.3],
      [-halfW + 0.15, -halfL + 0.55],
      [halfW - 0.15, -halfL + 0.55],
      [-halfW + 0.15, halfL - 0.55],
      [halfW - 0.15, halfL - 0.55],
    ];
    const carBoundingR = Math.hypot(halfW, halfL) + 0.3;

    for (const col of circleColliders) {
      if (col.broken) continue;
      const roughDx = state.x - col.x;
      const roughDz = state.z - col.z;
      const broadR = carBoundingR + col.radius;
      if (roughDx * roughDx + roughDz * roughDz > broadR * broadR) continue;

      let hitPointX = 0;
      let hitPointZ = 0;
      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;

      const sampleRadius = 0.62;
      for (const [lx, lz] of sampleOffsets) {
        const wx = state.x + nrx * lx - nfx * lz;
        const wz = state.z + nrz * lx - nfz * lz;
        const dx = wx - col.x;
        const dz = wz - col.z;
        const minDist = col.radius + sampleRadius;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist && dSq > 1e-6) {
          const dist = Math.sqrt(dSq);
          const overlap = minDist - dist;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestNx = dx / dist;
            bestNz = dz / dist;
            hitPointX = col.x + bestNx * col.radius;
            hitPointZ = col.z + bestNz * col.radius;
          }
        }
      }

      if (bestOverlap > 0) {
        if (col.destructible) {
          const vn = state.vx * bestNx + state.vz * bestNz;
          const impactSpd = Math.hypot(state.vx, state.vz);
          if (impactSpd > 3.5) {
            col.broken = true;
            const evt = registerImpactDamage(state, bestNx, bestNz, Math.min(22, impactSpd * 0.7), hitPointX, hitPointZ, true);
            if (evt) {
              evt.knockedPoleIndex = col.propIndex;
              recordCrash(evt);
            }
            state.vx *= 0.86;
            state.vz *= 0.86;
            const lever = (hitPointX - state.x) * bestNz - (hitPointZ - state.z) * bestNx;
            state.angularVel += lever * 0.6;
            continue;
          }
          state.x += bestNx * bestOverlap;
          state.z += bestNz * bestOverlap;
          if (vn < 0) {
            state.vx -= 1.2 * vn * bestNx;
            state.vz -= 1.2 * vn * bestNz;
          }
          continue;
        }

        state.x += bestNx * bestOverlap;
        state.z += bestNz * bestOverlap;
        const vn = state.vx * bestNx + state.vz * bestNz;
        if (vn < 0) {
          recordCrash(registerImpactDamage(state, bestNx, bestNz, -vn, hitPointX, hitPointZ, false));
          state.vx -= 1.38 * vn * bestNx;
          state.vz -= 1.38 * vn * bestNz;
          state.vx *= 0.7;
          state.vz *= 0.7;
          const rX = hitPointX - state.x;
          const rZ = hitPointZ - state.z;
          const torque = (rX * bestNz - rZ * bestNx) * Math.min(9, -vn * 0.25);
          state.angularVel += torque;
        }
      }
    }

    // 6. SOLID AABB BUILDING & PALACE COLLISIONS
    for (const box of boxColliders) {
      if (
        state.x + carBoundingR < box.minX ||
        state.x - carBoundingR > box.maxX ||
        state.z + carBoundingR < box.minZ ||
        state.z - carBoundingR > box.maxZ
      ) {
        continue;
      }

      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;
      let hitX = 0;
      let hitZ = 0;
      const sampleRadius = 0.58;

      for (const [lx, lz] of sampleOffsets) {
        const wx = state.x + nrx * lx - nfx * lz;
        const wz = state.z + nrz * lx - nfz * lz;
        const cx = Math.max(box.minX, Math.min(wx, box.maxX));
        const cz = Math.max(box.minZ, Math.min(wz, box.maxZ));
        const dx = wx - cx;
        const dz = wz - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < sampleRadius * sampleRadius) {
          let overlap = 0;
          let nx = 0;
          let nz = 0;
          if (dSq > 1e-6) {
            const dist = Math.sqrt(dSq);
            nx = dx / dist;
            nz = dz / dist;
            overlap = sampleRadius - dist;
          } else {
            const dL = Math.abs(wx - box.minX);
            const dR = Math.abs(box.maxX - wx);
            const dT = Math.abs(wz - box.minZ);
            const dB = Math.abs(box.maxZ - wz);
            const m = Math.min(dL, dR, dT, dB);
            if (m === dL) { nx = -1; overlap = dL + sampleRadius; }
            else if (m === dR) { nx = 1; overlap = dR + sampleRadius; }
            else if (m === dT) { nz = -1; overlap = dT + sampleRadius; }
            else { nz = 1; overlap = dB + sampleRadius; }
          }
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestNx = nx;
            bestNz = nz;
            hitX = cx;
            hitZ = cz;
          }
        }
      }

      if (bestOverlap > 0) {
        state.x += bestNx * bestOverlap;
        state.z += bestNz * bestOverlap;
        const vn = state.vx * bestNx + state.vz * bestNz;
        if (vn < 0) {
          recordCrash(registerImpactDamage(state, bestNx, bestNz, -vn, hitX, hitZ, false));
          state.vx -= 1.35 * vn * bestNx;
          state.vz -= 1.35 * vn * bestNz;
          state.vx *= 0.66;
          state.vz *= 0.66;
          const rX = hitX - state.x;
          const rZ = hitZ - state.z;
          const torque = (rX * bestNz - rZ * bestNx) * Math.min(10, -vn * 0.28);
          state.angularVel += torque;
        }
      }
    }
  }

  // Final telemetry, wheel spin, gear ratios, turbo spool, 4-wheel pitch & roll on terrain slopes!
  const nfx = -Math.sin(state.heading);
  const nfz = -Math.cos(state.heading);
  const nrx = Math.cos(state.heading);
  const nrz = -Math.sin(state.heading);

  state.forwardSpeedMs = state.vx * nfx + state.vz * nfz;
  state.lateralSpeedMs = state.vx * nrx + state.vz * nrz;
  state.speedMs = Math.hypot(state.vx, state.vz);
  state.distanceM += state.speedMs * safeDt;
  state.wheelSpinRad += (state.forwardSpeedMs * safeDt) / wheelR;

  const wheelSlipBoost = state.climbingState === 'slipping' && throttleInput > 0.2 ? 0.45 : 0;
  const slipRaw = state.speedMs > 3 ? Math.abs(state.lateralSpeedMs) / (state.speedMs + 0.5) : 0;
  state.driftSlip = damp(
    state.driftSlip,
    Math.min(1, slipRaw * 1.9 + (driftHeld && state.speedMs > 4 ? 0.28 : 0) + wheelSlipBoost),
    10,
    safeDt,
  );
  state.isDrifting = state.grounded && state.speedMs > 5.5 && (slipRaw > 0.16 || (driftHeld && Math.abs(state.steerAngle) > 0.08));
  state.driftAngleDeg = state.speedMs > 2 ? (Math.atan2(state.lateralSpeedMs, Math.abs(state.forwardSpeedMs) + 0.1) * 180) / Math.PI : 0;

  const kmh = state.speedMs * 3.6;
  const topKmh = spec.topSpeedMs * 3.6;
  const gearFrac = Math.min(1, kmh / (topKmh * 1.05));
  const newGear = state.forwardSpeedMs < -0.5 ? 1 : Math.min(7, Math.max(1, Math.floor(gearFrac * 7) + 1));
  if (newGear !== state.gear && state.speedMs > 5) state.justShifted = true;
  state.gear = newGear;

  const bandMax = (newGear / 7) * (topKmh * 1.08);
  const baseRpm = 1050 + Math.min(1, kmh / Math.max(30, bandMax)) * (spec.maxRpm - 1400) + ((driftHeld || state.climbingState === 'slipping') && throttleInput > 0.2 ? 850 : 0);
  const targetRpm = Math.max(980, Math.min(spec.maxRpm, baseRpm + (state.damage.integrity < 25 ? Math.sin(state.distanceM * 4) * 260 : 0)));
  state.rpm = damp(state.rpm, targetRpm, 9, safeDt);

  const targetPsi = throttleInput > 0.15 ? throttleInput * (boostHeld ? 28 : 22) * Math.min(1, state.rpm / (spec.maxRpm * 0.7)) : 0;
  state.turboPsi = damp(state.turboPsi, targetPsi, 6, safeDt);

  if (state.prevThrottle > 0.65 && throttleInput < 0.15 && state.rpm > spec.maxRpm * 0.48) {
    state.liftOffPop = true;
  }
  state.prevThrottle = throttleInput;

  const finalContact = computeCarGroundContact(state.x, state.z, state.heading, halfW, halfL);
  const accelEst = throttleInput - (state.brakeLight ? 1.55 : 0);
  state.pitchRad = damp(state.pitchRad, finalContact.pitchRad - accelEst * 0.028, 12, safeDt);
  const latAccel = (state.lateralSpeedMs - prevLat) / safeDt;
  state.rollRad = damp(
    state.rollRad,
    finalContact.rollRad + Math.max(-0.11, Math.min(0.11, -state.steerAngle * (state.speedMs / 24) * 0.11 - latAccel * 0.002)),
    10,
    safeDt,
  );
  state.heaveM = damp(state.heaveM, state.grounded ? Math.sin(state.distanceM * 0.9) * 0.008 * Math.min(1, state.speedMs / 20) : 0, 12, safeDt);

  const targetWing = state.brakeLight && state.speedMs > 12 ? 0.56 : Math.min(0.32, Math.max(0.06, (state.speedMs - 10) * 0.007));
  state.wingRad = damp(state.wingRad, targetWing, 8, safeDt);

  const heatDelta = ((state.brakeLight || driftHeld ? 0.52 : -0.14) * (0.4 + state.speedMs / 45)) * safeDt;
  state.rotorHeat = Math.max(0, Math.min(1, state.rotorHeat + heatDelta));

  return { crash: worstCrash, events };
}
