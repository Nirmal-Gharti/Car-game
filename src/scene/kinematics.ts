import type { BloodVehicleOutput } from '../blood/types';

export interface ManualInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}

export interface KinematicsState {
  distanceM: number;
  wheelAngleRad: number;
  roadOffsetZ: number;
  smoothedSpeedMs: number;
  smoothedSteer: number;
  smoothedLatPos: number;
  smoothedYaw: number;
  smoothedPitchRad: number;
  smoothedRollRad: number;
  smoothedHeaveM: number;
  smoothedWingRad: number;
  smoothedRotorHeat: number;
  smoothedRoadCurve: number;
  manualSpeedMs: number;
  manualLatPos: number;
  manualSteer: number;
  rpm: number;
  gear: number;
}

export const WHEEL_RADIUS_M = 0.345;
export const ROAD_TILE_LENGTH = 80;
export const MAX_ROAD_HALF_WIDTH = 4.2;

export function createInitialKinematicsState(): KinematicsState {
  return {
    distanceM: 0,
    wheelAngleRad: 0,
    roadOffsetZ: 0,
    smoothedSpeedMs: 28,
    smoothedSteer: 0,
    smoothedLatPos: 0,
    smoothedYaw: 0,
    smoothedPitchRad: 0,
    smoothedRollRad: 0,
    smoothedHeaveM: 0,
    smoothedWingRad: 0.08,
    smoothedRotorHeat: 0.05,
    smoothedRoadCurve: 0,
    manualSpeedMs: 28,
    manualLatPos: 0,
    manualSteer: 0,
    rpm: 3800,
    gear: 3,
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const alpha = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + (target - current) * alpha;
}

export function stepKinematics(
  state: KinematicsState,
  target: BloodVehicleOutput,
  dt: number,
  manualOverrideActive: boolean,
  manualInput: ManualInput,
): BloodVehicleOutput {
  const safeDt = Math.max(0, Math.min(0.05, dt));

  let desiredSpeed = target.speedMs;
  let desiredSteer = target.steer;
  let desiredLat = target.lateralPos;
  let desiredYaw = target.yawAngle;
  let desiredPitchDeg = target.pitchDeg;
  let desiredRollDeg = target.rollDeg;
  let desiredThrottle = target.throttle;
  let desiredBrake = target.brake;
  let desiredBrakeLight = target.brakeLight;
  let desiredGear = target.gear;
  let desiredRpm = target.rpm;
  let desiredWingDeg = target.wingAngleDeg;
  let desiredHeat = target.rotorHeat;
  let phaseLabel = target.phaseLabel;

  if (manualOverrideActive) {
    const accel = (manualInput.throttle ? 17.5 : 0) - (manualInput.brake ? 28.0 : 0) - state.manualSpeedMs * state.manualSpeedMs * 0.0024;
    if (!manualInput.throttle && !manualInput.brake) {
      state.manualSpeedMs = Math.max(0, state.manualSpeedMs - 3.6 * safeDt);
    } else {
      state.manualSpeedMs = Math.max(0, Math.min(78, state.manualSpeedMs + accel * safeDt));
    }

    const steerTarget = (manualInput.left ? -0.34 : 0) + (manualInput.right ? 0.34 : 0);
    state.manualSteer = damp(state.manualSteer, steerTarget, 10, safeDt);
    state.manualLatPos = Math.max(
      -MAX_ROAD_HALF_WIDTH,
      Math.min(MAX_ROAD_HALF_WIDTH, state.manualLatPos + state.manualSteer * state.manualSpeedMs * safeDt * 0.85),
    );

    desiredSpeed = state.manualSpeedMs;
    desiredSteer = state.manualSteer;
    desiredLat = state.manualLatPos;
    desiredYaw = state.manualSteer * 0.45;
    desiredThrottle = manualInput.throttle ? 1 : 0;
    desiredBrake = manualInput.brake ? 1 : 0;
    desiredBrakeLight = manualInput.brake ? 1 : 0;
    desiredPitchDeg = desiredBrake * 3.8 - desiredThrottle * 2.4;
    desiredRollDeg = Math.max(-6, Math.min(6, -state.manualSteer * (state.manualSpeedMs / 22) * 5.2));
    desiredGear = Math.max(1, Math.min(6, Math.floor(desiredSpeed / 12) + 1));
    desiredRpm = Math.max(1200, Math.min(8400, 1800 + (desiredSpeed / (desiredGear * 11.5)) * 5800));
    desiredWingDeg = desiredBrake > 0.2 ? 30 : Math.min(18, Math.max(3, (desiredSpeed - 15) * 0.35));
    desiredHeat = Math.max(0, Math.min(1, state.smoothedRotorHeat + (desiredBrake * desiredSpeed * 0.024 - 0.14) * safeDt));
    phaseLabel = 'Manual Drive';
  } else {
    state.manualSpeedMs = state.smoothedSpeedMs;
    state.manualLatPos = state.smoothedLatPos;
    state.manualSteer = state.smoothedSteer;
  }

  state.smoothedSpeedMs = damp(state.smoothedSpeedMs, desiredSpeed, 8, safeDt);
  state.smoothedSteer = damp(state.smoothedSteer, desiredSteer, 11, safeDt);
  state.smoothedLatPos = damp(state.smoothedLatPos, desiredLat, 7, safeDt);
  state.smoothedYaw = damp(state.smoothedYaw, desiredYaw, 9, safeDt);
  state.smoothedPitchRad = damp(state.smoothedPitchRad, (desiredPitchDeg * Math.PI) / 180, 9, safeDt);
  state.smoothedRollRad = damp(state.smoothedRollRad, (desiredRollDeg * Math.PI) / 180, 8, safeDt);
  state.smoothedHeaveM = damp(state.smoothedHeaveM, target.heaveM, 14, safeDt);
  state.smoothedWingRad = damp(state.smoothedWingRad, (desiredWingDeg * Math.PI) / 180, 8, safeDt);
  state.smoothedRotorHeat = damp(state.smoothedRotorHeat, desiredHeat, 4, safeDt);
  state.smoothedRoadCurve = damp(state.smoothedRoadCurve, manualOverrideActive ? 0 : target.roadCurve, 3.5, safeDt);

  const deltaDist = state.smoothedSpeedMs * safeDt;
  state.distanceM += deltaDist;
  state.wheelAngleRad += deltaDist / WHEEL_RADIUS_M;
  state.roadOffsetZ = (state.roadOffsetZ + deltaDist) % ROAD_TILE_LENGTH;
  state.rpm = damp(state.rpm, desiredRpm, 10, safeDt);
  state.gear = desiredGear;

  return {
    ...target,
    speedMs: state.smoothedSpeedMs,
    speedKmh: state.smoothedSpeedMs * 3.6,
    throttle: desiredThrottle,
    brake: desiredBrake,
    brakeLight: desiredBrakeLight,
    steer: state.smoothedSteer,
    lateralPos: state.smoothedLatPos,
    yawAngle: state.smoothedYaw,
    pitchDeg: (state.smoothedPitchRad * 180) / Math.PI,
    rollDeg: (state.smoothedRollRad * 180) / Math.PI,
    heaveM: state.smoothedHeaveM,
    wingAngleDeg: (state.smoothedWingRad * 180) / Math.PI,
    rotorHeat: state.smoothedRotorHeat,
    gear: state.gear,
    rpm: state.rpm,
    roadCurve: state.smoothedRoadCurve,
    phaseLabel,
  };
}
