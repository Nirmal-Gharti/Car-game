import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialKinematicsState,
  MAX_ROAD_HALF_WIDTH,
  ROAD_TILE_LENGTH,
  stepKinematics,
  WHEEL_RADIUS_M,
} from './kinematics';
import { DEFAULT_VEHICLE_OUTPUT } from '../blood/types';

test('wheel rotation matches arc length travelled', () => {
  const state = createInitialKinematicsState();
  state.smoothedSpeedMs = 30;
  const target = { ...DEFAULT_VEHICLE_OUTPUT, speedMs: 30 };
  stepKinematics(state, target, 0.05, false, { throttle: false, brake: false, left: false, right: false });
  const expectedDist = 30 * 0.05;
  assert.ok(Math.abs(state.distanceM - expectedDist) < 1e-4);
  assert.ok(Math.abs(state.wheelAngleRad - expectedDist / WHEEL_RADIUS_M) < 1e-4);
});

test('road offset wraps cleanly within ROAD_TILE_LENGTH', () => {
  const state = createInitialKinematicsState();
  state.smoothedSpeedMs = 60;
  const target = { ...DEFAULT_VEHICLE_OUTPUT, speedMs: 60 };
  for (let i = 0; i < 100; i++) {
    stepKinematics(state, target, 0.05, false, { throttle: false, brake: false, left: false, right: false });
    assert.ok(state.roadOffsetZ >= 0 && state.roadOffsetZ < ROAD_TILE_LENGTH);
  }
});

test('manual override accelerates and clamps lateral road boundaries', () => {
  const state = createInitialKinematicsState();
  state.manualSpeedMs = 20;
  for (let i = 0; i < 200; i++) {
    stepKinematics(state, DEFAULT_VEHICLE_OUTPUT, 0.04, true, {
      throttle: true,
      brake: false,
      left: false,
      right: true,
    });
  }
  assert.ok(state.manualSpeedMs > 50, 'car should accelerate under manual throttle');
  assert.ok(state.manualLatPos <= MAX_ROAD_HALF_WIDTH, 'car must stay on road surface');
  assert.ok(state.manualLatPos >= -MAX_ROAD_HALF_WIDTH);
});
