import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Code2,
  ChevronDown,
  ChevronUp,
  Gamepad2,
  Wrench,
  Car,
  Compass,
} from 'lucide-react';
import { PAINT_FINISHES, type PaintFinish } from '../scene/carBuilder';
import type { CameraMode } from '../scene/CarViewport';
import type { EnvMode } from '../scene/environmentBuilder';
import { BLOOD_PRESETS } from '../blood/presets';
import { VEHICLE_CATALOG, type VehicleId } from '../world/vehicleCatalog';
import { KATHMANDU_LANDMARKS, type Landmark } from '../world/kathmanduMap';

interface ControlDockProps {
  paused: boolean;
  onTogglePause: () => void;
  onResetSim: () => void;
  onRepairCar: () => void;
  integrityPct: number;
  vehicleId: VehicleId;
  onSelectVehicle: (id: VehicleId) => void;
  onTeleport: (landmark: Landmark) => void;
  cameraMode: CameraMode;
  onCameraChange: (mode: CameraMode) => void;
  envMode: EnvMode;
  onEnvChange: (mode: EnvMode) => void;
  paintId: string;
  onPaintChange: (finish: PaintFinish) => void;
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  autopilot: boolean;
  onToggleAutopilot: () => void;
  editorOpen: boolean;
  onToggleEditor: () => void;
  hidden: boolean;
  onToggleHidden: () => void;
}

const CAMERAS: { id: CameraMode; label: string }[] = [
  { id: 'chase', label: 'Chase' },
  { id: 'hero', label: 'Hero' },
  { id: 'wheel', label: 'Wheel' },
  { id: 'hood', label: 'Hood' },
  { id: 'top', label: 'Top' },
  { id: 'orbit', label: 'Orbit' },
];

const ENVIRONMENTS: { id: EnvMode; label: string }[] = [
  { id: 'golden', label: 'Golden' },
  { id: 'dusk', label: 'Twilight' },
  { id: 'night_rain', label: 'Rain' },
  { id: 'studio', label: 'Studio' },
];

export function ControlDock({
  paused,
  onTogglePause,
  onResetSim,
  onRepairCar,
  integrityPct,
  vehicleId,
  onSelectVehicle,
  onTeleport,
  cameraMode,
  onCameraChange,
  envMode,
  onEnvChange,
  paintId,
  onPaintChange,
  activePresetId,
  onSelectPreset,
  audioEnabled,
  onToggleAudio,
  autopilot,
  onToggleAutopilot,
  editorOpen,
  onToggleEditor,
  hidden,
  onToggleHidden,
}: ControlDockProps) {
  const damaged = integrityPct < 100;

  return (
    <div
      className={`fixed bottom-4 left-1/2 z-20 flex w-[min(1180px,96vw)] -translate-x-1/2 flex-col items-center transition-transform duration-200 ${
        hidden ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
      }`}
    >
      {/* Collapsible toggle tab */}
      <button
        type="button"
        onClick={onToggleHidden}
        aria-expanded={!hidden}
        className="mb-1.5 flex items-center gap-1.5 whitespace-nowrap rounded-t-md border border-b-0 border-white/12 bg-[#0f1218]/92 px-3.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:text-white"
      >
        {hidden ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            Show Controls
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            Hide Controls
          </>
        )}
      </button>

      {/* Main unified dock (solid dark alpha, zero backdrop-filter over WebGL) */}
      <div className="flex w-full flex-col gap-2 rounded-xl border border-white/12 bg-[#0e1117]/92 px-3 py-2 shadow-2xl sm:gap-2.5 sm:px-3.5 sm:py-2.5">
        {/* Row 1: Playback, Vehicle Picker, Location Jump, Camera, Drive/Blood AI & Blood Code */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:flex-nowrap sm:justify-between sm:gap-2 sm:overflow-x-auto sm:pb-0.5">
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onTogglePause}
              aria-label={paused ? 'Resume drive' : 'Pause drive'}
              className="flex h-9 min-w-[36px] items-center justify-center rounded-md border border-white/10 bg-white/8 px-2 text-white transition-colors hover:bg-white/15"
            >
              {paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onResetSim}
              aria-label="Reset position"
              title="Reset to Durbar Marg"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/12 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRepairCar}
              aria-label="Repair vehicle"
              title="Repair car & poles (R)"
              className={`flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                damaged
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Repair</span>
            </button>
          </div>

          <span className="hidden h-5 w-px shrink-0 bg-white/10 sm:block" aria-hidden="true" />

          {/* Vehicle Picker & Location Jump */}
          <div className="flex shrink-0 items-center gap-1.5">
            <label className="relative flex items-center">
              <Car className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
              <select
                aria-label="Choose vehicle"
                data-testid="vehicle-select"
                value={vehicleId}
                onChange={(e) => onSelectVehicle(e.target.value as VehicleId)}
                className="h-9 cursor-pointer rounded-md border border-white/15 bg-[#171b24] pl-7 pr-2 text-xs font-semibold text-white hover:border-white/30"
              >
                {VEHICLE_CATALOG.map((car) => (
                  <option key={car.id} value={car.id}>
                    {car.shortName} · {car.drivetrain}
                  </option>
                ))}
              </select>
            </label>

            <label className="relative flex items-center">
              <Compass className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              <select
                aria-label="Jump to location"
                data-testid="location-select"
                defaultValue=""
                onChange={(e) => {
                  const lm = KATHMANDU_LANDMARKS.find((item) => item.id === e.target.value);
                  if (lm) {
                    onTeleport(lm);
                    e.target.value = '';
                  }
                }}
                className="h-9 cursor-pointer rounded-md border border-white/12 bg-[#171b24] pl-7 pr-2 text-xs font-medium text-slate-100 hover:border-white/25"
              >
                <option value="">Jump to…</option>
                {KATHMANDU_LANDMARKS.map((lm) => (
                  <option key={lm.id} value={lm.id}>
                    {lm.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <span className="hidden h-5 w-px shrink-0 bg-white/10 sm:block" aria-hidden="true" />

          {/* Camera Views */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-white/5 p-0.5" role="group" aria-label="Camera angles">
            {CAMERAS.map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => onCameraChange(cam.id)}
                className={`whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                  cameraMode === cam.id
                    ? 'bg-white text-[#0b0d11]'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          <span className="hidden h-5 w-px shrink-0 bg-white/10 sm:block" aria-hidden="true" />

          {/* Drive/Blood AI & Blood Code */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleAutopilot}
              aria-pressed={autopilot}
              className={`flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                !autopilot
                  ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              {autopilot ? 'Blood AI' : 'Free Drive'}
            </button>

            <button
              type="button"
              onClick={onToggleEditor}
              aria-expanded={editorOpen}
              className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors ${
                editorOpen ? 'bg-rose-500 text-white' : 'bg-rose-600 text-white hover:bg-rose-500'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Blood Code
            </button>
          </div>
        </div>

        {/* Row 2: Environment, Paint Swatches, Controls Hint, Blood Program & Sound */}
        <div className="flex items-center justify-between gap-3 overflow-x-auto border-t border-white/8 pt-2">
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Environment lighting">
            {ENVIRONMENTS.map((env) => (
              <button
                key={env.id}
                type="button"
                onClick={() => onEnvChange(env.id)}
                className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  envMode === env.id
                    ? 'bg-white/14 text-white'
                    : 'text-slate-400 hover:bg-white/6 hover:text-slate-200'
                }`}
              >
                {env.label}
              </button>
            ))}
          </div>

          {/* Paint Swatches */}
          <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Car paint finish">
            {PAINT_FINISHES.map((finish) => {
              const selected = finish.id === paintId;
              return (
                <button
                  key={finish.id}
                  type="button"
                  onClick={() => onPaintChange(finish)}
                  aria-label={`Paint finish: ${finish.name}`}
                  title={finish.name}
                  className={`h-5 w-5 rounded-full border transition-transform ${
                    selected ? 'scale-110 border-white ring-2 ring-rose-500/70' : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: finish.hex }}
                />
              );
            })}
          </div>

          <span className="hidden whitespace-nowrap font-mono text-[10px] text-slate-400 xl:inline">
            WASD Drive · Shift Drift · F Boost · G Horn · Drag Mouse Cam
          </span>

          <div className="flex shrink-0 items-center gap-1.5">
            <select
              aria-label="Select Blood program"
              value={activePresetId}
              onChange={(e) => onSelectPreset(e.target.value)}
              className="h-8 cursor-pointer rounded-md border border-white/12 bg-[#171b24] px-2 text-xs font-medium text-slate-100 hover:border-white/25"
            >
              {BLOOD_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onToggleAudio}
              aria-label={audioEnabled ? 'Mute engine sound' : 'Enable engine sound'}
              aria-pressed={audioEnabled}
              className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                audioEnabled
                  ? 'border-white/25 bg-white/12 text-white'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {audioEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              Sound
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
