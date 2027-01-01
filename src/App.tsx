/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CarViewport, type CameraMode, type TelemetrySnapshot } from './scene/CarViewport';
import { PAINT_FINISHES, type PaintFinish } from './scene/carBuilder';
import type { EnvMode } from './scene/environmentBuilder';
import { BloodRuntime } from './blood/interpreter';
import { BLOOD_PRESETS } from './blood/presets';
import { DEFAULT_VEHICLE_OUTPUT, type BloodDiagnostic } from './blood/types';
import { createInitialDamage } from './world/vehiclePhysics';
import { getVehicleSpec, type VehicleId } from './world/vehicleCatalog';
import type { Landmark } from './world/kathmanduMap';
import { EngineAudio } from './audio/engineAudio';
import { TelemetryHud } from './components/TelemetryHud';
import { ControlDock } from './components/ControlDock';
import { BloodEditorDrawer } from './components/BloodEditorDrawer';

const INITIAL_PRESET = BLOOD_PRESETS[0];
const CAMERA_CYCLE: CameraMode[] = ['chase', 'hero', 'wheel', 'hood', 'top', 'orbit'];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<CarViewport | null>(null);
  const runtimeRef = useRef<BloodRuntime | null>(null);
  const audioRef = useRef<EngineAudio | null>(null);
  const pausedRef = useRef(false);

  const [activePresetId, setActivePresetId] = useState(INITIAL_PRESET.id);
  const [source, setSource] = useState(INITIAL_PRESET.code);
  const [appliedSource, setAppliedSource] = useState(INITIAL_PRESET.code);
  const [diagnostic, setDiagnostic] = useState<BloodDiagnostic | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
  const [paused, setPaused] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [envMode, setEnvMode] = useState<EnvMode>('golden');
  const [vehicleId, setVehicleId] = useState<VehicleId>('m4');
  const [paintId, setPaintId] = useState(PAINT_FINISHES[0].id);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [autopilot, setAutopilot] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    output: { ...DEFAULT_VEHICLE_OUTPUT, speedKmh: 0, rpm: 1050, gear: 1, turboPsi: 0, phaseLabel: 'Durbar Marg' },
    trace: [],
    distanceKm: 0,
    simTime: 0,
    fpsEstimate: 60,
    vehicleId: 'm4',
    x: 0,
    y: 0,
    z: 74,
    heading: 0,
    grounded: true,
    roadName: 'Durbar Marg',
    isDrifting: false,
    driftSlip: 0,
    driftAngleDeg: 0,
    slopePct: 0,
    climbingState: 'flat',
    boostCharge: 1,
    boostActive: false,
    trafficCount: 44,
    damage: createInitialDamage(),
    justShifted: false,
    liftOffPop: false,
    lastCrash: null,
  });

  const [summary, setSummary] = useState(() => {
    const init = BloodRuntime.compile(INITIAL_PRESET.code);
    if (init.ok) return init.runtime.getSummary();
    return { structs: [], effects: [], handlers: [], functions: [] };
  });

  const activePreset = useMemo(
    () => BLOOD_PRESETS.find((p) => p.id === activePresetId) ?? INITIAL_PRESET,
    [activePresetId],
  );

  const activeVehicle = useMemo(() => getVehicleSpec(vehicleId), [vehicleId]);

  // Mount isolated WebGL viewport once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const compiled = BloodRuntime.compile(INITIAL_PRESET.code);
    if (!compiled.ok) {
      setDiagnostic(compiled.diagnostic);
      return;
    }
    runtimeRef.current = compiled.runtime;
    setSummary(compiled.runtime.getSummary());

    const audio = new EngineAudio();
    audioRef.current = audio;

    const viewport = new CarViewport(mount, compiled.runtime, {
      onTelemetry: (snap) => {
        setTelemetry(snap);
        audio.update(
          snap.output.rpm,
          snap.output.throttle,
          snap.output.speedKmh,
          snap.driftSlip,
          snap.output.turboPsi,
          pausedRef.current,
        );
        if (snap.justShifted) audio.triggerShift();
        if (snap.liftOffPop) audio.triggerPop();
        if (snap.lastCrash) audio.triggerCrash(snap.lastCrash.severity);
      },
      onContextLost: (lost) => setContextLost(lost),
    });
    viewportRef.current = viewport;

    return () => {
      viewport.dispose();
      viewportRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Global keyboard controls: WASD/Arrows drive, Shift/Space drift, F/E boost, G horn, R repair, C camera, H hide HUD
  useEffect(() => {
    const pressed = {
      throttle: false,
      brake: false,
      left: false,
      right: false,
      drift: false,
      boost: false,
    };

    const syncKeys = () => {
      viewportRef.current?.setDriveControls({ ...pressed });
    };

    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();

      if (k === 'w' || k === 'arrowup') { pressed.throttle = true; syncKeys(); e.preventDefault(); return; }
      if (k === 's' || k === 'arrowdown') { pressed.brake = true; syncKeys(); e.preventDefault(); return; }
      if (k === 'a' || k === 'arrowleft') { pressed.left = true; syncKeys(); e.preventDefault(); return; }
      if (k === 'd' || k === 'arrowright') { pressed.right = true; syncKeys(); e.preventDefault(); return; }
      if (k === 'shift' || k === ' ') { pressed.drift = true; syncKeys(); if (k === ' ') e.preventDefault(); return; }
      if (k === 'f' || k === 'e') { pressed.boost = true; syncKeys(); return; }

      if (k === 'g') {
        audioRef.current?.triggerHorn();
      } else if (k === 'r') {
        viewportRef.current?.repairCar();
      } else if (k === 'c') {
        setCameraMode((prev) => {
          const next = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(prev) + 1) % CAMERA_CYCLE.length];
          viewportRef.current?.setCameraMode(next);
          return next;
        });
      } else if (k === 'h') {
        setControlsHidden((v) => !v);
      } else if (k === 'p') {
        setPaused((prev) => {
          const next = !prev;
          pausedRef.current = next;
          viewportRef.current?.setPaused(next);
          return next;
        });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') { pressed.throttle = false; syncKeys(); }
      if (k === 's' || k === 'arrowdown') { pressed.brake = false; syncKeys(); }
      if (k === 'a' || k === 'arrowleft') { pressed.left = false; syncKeys(); }
      if (k === 'd' || k === 'arrowright') { pressed.right = false; syncKeys(); }
      if (k === 'shift' || k === ' ') { pressed.drift = false; syncKeys(); }
      if (k === 'f' || k === 'e') { pressed.boost = false; syncKeys(); }
    };

    const onBlur = () => {
      pressed.throttle = false;
      pressed.brake = false;
      pressed.left = false;
      pressed.right = false;
      pressed.drift = false;
      pressed.boost = false;
      syncKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const compileAndApply = useCallback((codeToRun: string, resetClock = true) => {
    const compiled = BloodRuntime.compile(codeToRun);
    if (!compiled.ok) {
      setDiagnostic(compiled.diagnostic);
      return false;
    }
    setDiagnostic(null);
    runtimeRef.current = compiled.runtime;
    setSummary(compiled.runtime.getSummary());
    setAppliedSource(codeToRun);
    viewportRef.current?.setRuntime(compiled.runtime, resetClock);
    return true;
  }, []);

  const handleSelectPreset = useCallback(
    (id: string) => {
      const preset = BLOOD_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      setActivePresetId(preset.id);
      setSource(preset.code);
      compileAndApply(preset.code, true);
    },
    [compileAndApply],
  );

  const handleSelectVehicle = useCallback((id: VehicleId) => {
    const spec = getVehicleSpec(id);
    setVehicleId(spec.id);
    setPaintId(spec.defaultPaintId);
    audioRef.current?.setVehiclePitch(spec.audioPitchMult);
    viewportRef.current?.setVehicle(spec.id);
  }, []);

  const handleRunCode = useCallback(() => {
    setAutopilot(true);
    viewportRef.current?.setAutopilot(true);
    compileAndApply(source, true);
  }, [compileAndApply, source]);

  const handleResetPreset = useCallback(() => {
    setSource(activePreset.code);
    compileAndApply(activePreset.code, true);
  }, [activePreset, compileAndApply]);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      pausedRef.current = next;
      viewportRef.current?.setPaused(next);
      return next;
    });
  }, []);

  const handleResetSim = useCallback(() => {
    viewportRef.current?.resetSimulation();
  }, []);

  const handleRepairCar = useCallback(() => {
    viewportRef.current?.repairCar();
  }, []);

  const handleCameraChange = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    viewportRef.current?.setCameraMode(mode);
  }, []);

  const handleEnvChange = useCallback((mode: EnvMode) => {
    setEnvMode(mode);
    viewportRef.current?.setEnvironment(mode);
  }, []);

  const handlePaintChange = useCallback((finish: PaintFinish) => {
    setPaintId(finish.id);
    viewportRef.current?.setPaint(finish);
  }, []);

  const handleToggleAudio = useCallback(() => {
    const enabled = audioRef.current?.toggle() ?? false;
    setAudioEnabled(enabled);
  }, []);

  const handleToggleAutopilot = useCallback(() => {
    setAutopilot((prev) => {
      const next = !prev;
      viewportRef.current?.setAutopilot(next);
      return next;
    });
  }, []);

  const handleTeleport = useCallback((lm: Landmark) => {
    viewportRef.current?.teleportTo(lm.spawnX, lm.spawnZ, lm.spawnHeading);
  }, []);

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#0b0d11]"
      data-state={paused ? 'paused' : autopilot ? 'autopilot' : 'driving'}
    >
      {/* Dedicated isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        data-testid="car-canvas-container"
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
      />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b0d11] p-6 text-center">
          <h2 className="font-display text-xl font-semibold text-white">Graphics Context Interrupted</h2>
          <p className="mt-2 max-w-sm text-sm text-slate-400">
            The 3D viewport lost its WebGL context. Reload or wait a moment for automatic recovery.
          </p>
        </div>
      )}

      <TelemetryHud
        output={telemetry.output}
        vehicleName={activeVehicle.name}
        drivetrain={activeVehicle.drivetrain}
        roadName={telemetry.roadName}
        elevationM={telemetry.y}
        grounded={telemetry.grounded}
        isDrifting={telemetry.isDrifting}
        driftAngleDeg={telemetry.driftAngleDeg}
        slopePct={telemetry.slopePct}
        climbingState={telemetry.climbingState}
        boostCharge={telemetry.boostCharge}
        boostActive={telemetry.boostActive}
        damage={telemetry.damage}
        editorOpen={editorOpen}
        controlsHidden={controlsHidden}
      />

      <ControlDock
        paused={paused}
        onTogglePause={handleTogglePause}
        onResetSim={handleResetSim}
        onRepairCar={handleRepairCar}
        integrityPct={Math.round(telemetry.damage.integrity)}
        vehicleId={vehicleId}
        onSelectVehicle={handleSelectVehicle}
        onTeleport={handleTeleport}
        cameraMode={cameraMode}
        onCameraChange={handleCameraChange}
        envMode={envMode}
        onEnvChange={handleEnvChange}
        paintId={paintId}
        onPaintChange={handlePaintChange}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        audioEnabled={audioEnabled}
        onToggleAudio={handleToggleAudio}
        autopilot={autopilot}
        onToggleAutopilot={handleToggleAutopilot}
        editorOpen={editorOpen}
        onToggleEditor={() => setEditorOpen((v) => !v)}
        hidden={controlsHidden}
        onToggleHidden={() => setControlsHidden((v) => !v)}
      />

      <BloodEditorDrawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        source={source}
        onSourceChange={setSource}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        onRunCode={handleRunCode}
        onResetPreset={handleResetPreset}
        diagnostic={diagnostic}
        dirty={source !== appliedSource}
        trace={telemetry.trace}
        summary={summary}
      />
    </main>
  );
}
