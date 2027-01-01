import test from 'node:test';
import assert from 'node:assert/strict';
import { BloodRuntime, type ExecutionFrameResult } from './interpreter';
import { BLOOD_PRESETS } from './presets';
import { tokenizeBlood } from './lexer';

test('lexer tokenizes authentic Blood algebraic effect syntax', () => {
  const tokens = tokenizeBlood('deep handler H for Physics { op step(dt: f64) { resume(dt) } }');
  assert.equal(tokens[0].lexeme, 'deep');
  assert.equal(tokens[0].kind, 'keyword');
  assert.ok(tokens.some((t) => t.lexeme === 'perform' || t.lexeme === 'resume'));
  assert.equal(tokens[tokens.length - 1].kind, 'eof');
});

test('all built-in Blood presets compile and step finite vehicle telemetry', () => {
  for (const preset of BLOOD_PRESETS) {
    const compiled = BloodRuntime.compile(preset.code);
    assert.equal(compiled.ok, true, `Preset '${preset.id}' failed to compile: ${!compiled.ok ? compiled.diagnostic.message : ''}`);
    if (!compiled.ok) continue;

    let lastSpeed = 0;
    for (let i = 0; i < 120; i++) {
      const t = i * 0.05;
      const res: ExecutionFrameResult = compiled.runtime.stepFrame(t, 0.05);
      assert.equal(res.error, undefined, `Preset '${preset.id}' runtime error at t=${t}: ${res.error?.message}`);
      assert.ok(Number.isFinite(res.output.speedMs), 'speedMs must be finite');
      assert.ok(res.output.speedMs >= 0 && res.output.speedMs <= 95, 'speedMs out of range');
      assert.ok(res.output.gear >= 1 && res.output.gear <= 6, 'gear out of range');
      assert.ok(res.output.rpm >= 950 && res.output.rpm <= 8800, 'rpm out of range');
      assert.ok(res.trace.length > 0, `Preset '${preset.id}' should record live algebraic effect invocations`);
      lastSpeed = res.output.speedMs;
    }
    assert.ok(lastSpeed >= 0);
  }
});

test('deep handler state persists across animation frames', () => {
  const code = `
    struct Telemetry { speed: f64, gear: i32, rpm: f64 }
    effect Counter { op inc(dt: f64) -> f64 }
    deep handler Accum for Counter {
      let mut total: f64
      return(x) { x }
      op inc(dt) {
        total += dt * 10.0;
        resume(total)
      }
    }
    fn run_frame(t: f64, dt: f64) -> Telemetry {
      handle {
        let s = perform Counter.inc(dt);
        Telemetry { speed: s, gear: 3, rpm: 3200.0 }
      } with Accum { total: 5.0 }
    }
  `;
  const compiled = BloodRuntime.compile(code);
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;
  const f1 = compiled.runtime.stepFrame(0.05, 0.05);
  const f2 = compiled.runtime.stepFrame(0.10, 0.05);
  assert.equal(f1.output.speedMs, 5.5);
  assert.equal(f2.output.speedMs, 6.0);
  compiled.runtime.reset();
  const f3 = compiled.runtime.stepFrame(0.05, 0.05);
  assert.equal(f3.output.speedMs, 5.5);
});

test('reports clear syntax error line and column on invalid Blood code', () => {
  const bad = `
    effect Broken {
      op step(dt: f64 -> f64
    }
    fn run_frame(t: f64, dt: f64) -> Telemetry {
      Telemetry { speed: 10.0 }
    }
  `;
  const res = BloodRuntime.compile(bad);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.diagnostic.line, 3);
    assert.equal(res.diagnostic.phase, 'parse');
  }
});

test('guards against unhandled effect and infinite loops safely', () => {
  const unhandled = `
    struct Telemetry { speed: f64 }
    effect Missing { op ping() -> f64 }
    fn run_frame(t: f64, dt: f64) -> Telemetry {
      let s = perform Missing.ping();
      Telemetry { speed: s }
    }
  `;
  const r1 = BloodRuntime.compile(unhandled);
  assert.equal(r1.ok, false);
  if (!r1.ok) assert.match(r1.diagnostic.message, /Unhandled effect/i);

  const loop = `
    struct Telemetry { speed: f64 }
    fn run_frame(t: f64, dt: f64) -> Telemetry {
      while true {
        let x = 1;
      }
      Telemetry { speed: 10.0 }
    }
  `;
  const r2 = BloodRuntime.compile(loop);
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.match(r2.diagnostic.message, /iterations|step limit/i);
});
