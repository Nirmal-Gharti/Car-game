import type { BloodVehicleOutput } from '../blood/types';
import type { Drivetrain } from '../world/vehicleCatalog';
import type { ClimbingState, DamageState } from '../world/vehiclePhysics';

interface TelemetryHudProps {
  output: BloodVehicleOutput;
  vehicleName: string;
  drivetrain: Drivetrain;
  roadName: string;
  elevationM: number;
  grounded: boolean;
  isDrifting: boolean;
  driftAngleDeg: number;
  slopePct: number;
  climbingState: ClimbingState;
  boostCharge: number;
  boostActive: boolean;
  damage: DamageState;
  editorOpen: boolean;
  controlsHidden: boolean;
}

function zoneColor(v: number): string {
  if (v > 0.6) return '#ef4444';
  if (v > 0.25) return '#f59e0b';
  return '#334155';
}

export function TelemetryHud({
  output,
  vehicleName,
  drivetrain,
  roadName,
  elevationM,
  grounded,
  isDrifting,
  driftAngleDeg,
  slopePct,
  climbingState,
  boostCharge,
  boostActive,
  damage,
  editorOpen,
  controlsHidden,
}: TelemetryHudProps) {
  if (controlsHidden) return null;

  const rpmFraction = Math.max(0, Math.min(1, (output.rpm - 950) / 6850));
  const totalSegments = 16;
  const activeSegments = Math.round(rpmFraction * totalSegments);
  const integrityPct = Math.round(damage.integrity);
  const boostPct = Math.max(0, Math.min(100, Math.round(boostCharge * 100)));
  const showSlope = grounded && (Math.abs(slopePct) >= 3 || climbingState === 'slipping');

  return (
    <>
      {/* Subtle windshield fracture overlay when severely front-damaged */}
      {damage.windshieldCracked && (
        <svg
          className="pointer-events-none fixed inset-0 z-10 h-full w-full opacity-35"
          viewBox="0 0 1200 720"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g stroke="#e2e8f0" strokeWidth="1.6" fill="none">
            <path d="M920,160 L820,90 M920,160 L1050,60 M920,160 L1140,220 M920,160 L780,260 M920,160 L980,350 M920,160 L640,180" />
            <circle cx="920" cy="160" r="32" />
            <circle cx="920" cy="160" r="78" strokeDasharray="18 8" />
          </g>
        </svg>
      )}

      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-4 bg-gradient-to-b from-[#080c14]/56 via-[#080c14]/18 to-transparent p-5 pb-10 sm:p-6 sm:pb-12">
        {/* Top-Left Brand Lockup & Active Vehicle */}
        <div className="min-w-0 select-none">
          <h1 className="font-display text-xl font-bold tracking-tight text-white drop-shadow sm:text-2xl">
            Blood GT
          </h1>
          <p className="mt-0.5 text-xs text-slate-200/90 drop-shadow">
            Kathmandu <span aria-hidden="true">·</span> {roadName}
          </p>
          <p
            data-testid="active-vehicle-readout"
            className="mt-0.5 font-mono text-[11px] font-medium text-amber-200/95 drop-shadow"
          >
            {vehicleName} <span aria-hidden="true">·</span> {drivetrain}
          </p>
        </div>

        {/* Top-Right Speed, RPM, Boost, Elevation, Slope, Drift & Damage Cluster */}
        <div
          className={`select-none text-right transition-transform duration-200 ${
            editorOpen ? 'hidden sm:block sm:-translate-x-[540px] lg:-translate-x-[600px]' : ''
          }`}
        >
          <div className="flex items-baseline justify-end gap-2.5 drop-shadow">
            <span
              data-testid="speed-readout"
              className="font-display text-4xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-5xl"
            >
              {Math.round(output.speedKmh)}
            </span>
            <div className="flex flex-col items-start text-left">
              <span className="font-mono text-[11px] font-medium text-slate-200">km/h</span>
              <span
                data-testid="gear-readout"
                className="font-display text-sm font-semibold leading-tight text-rose-400 tabular-nums"
              >
                G{output.gear}
              </span>
            </div>
          </div>

          <div aria-hidden="true" className="mt-2 ml-auto flex w-36 items-center justify-end gap-[3px] sm:w-44">
            {Array.from({ length: totalSegments }).map((_, idx) => {
              const lit = idx < activeSegments;
              const color = !lit
                ? 'bg-slate-900/45'
                : idx >= 13
                  ? 'bg-rose-500'
                  : idx >= 10
                    ? 'bg-amber-400'
                    : 'bg-white';
              return <span key={idx} className={`h-1.5 flex-1 rounded-[1px] ${color}`} />;
            })}
          </div>

          {/* Compact Nitro Boost bar */}
          <div className="mt-1.5 ml-auto flex w-36 items-center gap-2 sm:w-44">
            <span
              className={`font-mono text-[9px] font-semibold tracking-wider ${
                boostActive ? 'text-cyan-300' : 'text-slate-300/80'
              }`}
            >
              NOS
            </span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-900/55">
              <div
                data-testid="boost-bar"
                className={`h-full transition-[width] duration-75 ${
                  boostActive ? 'bg-cyan-300 shadow-[0_0_8px_#67e8f9]' : 'bg-sky-400/80'
                }`}
                style={{ width: `${boostPct}%` }}
              />
            </div>
          </div>

          <p className="mt-1.5 font-mono text-[11px] text-slate-100/90 drop-shadow tabular-nums">
            {Math.round(output.rpm)} rpm <span aria-hidden="true">·</span>{' '}
            <span data-testid="elevation-readout">{Math.round(1400 + elevationM)}m</span> <span aria-hidden="true">·</span>{' '}
            <span data-testid="integrity-readout" className={integrityPct < 55 ? 'font-semibold text-rose-400' : ''}>
              {integrityPct}% hp
            </span>
          </p>

          {boostActive && (
            <p className="mt-1 font-display text-sm font-bold tracking-wider text-cyan-300 drop-shadow">
              BOOST
            </p>
          )}

          {showSlope && (
            <p
              data-testid="slope-readout"
              className={`mt-1 font-display text-xs font-bold tracking-wider drop-shadow tabular-nums ${
                climbingState === 'slipping'
                  ? 'text-rose-400'
                  : climbingState === 'climbing'
                    ? 'text-emerald-300'
                    : 'text-sky-300'
              }`}
            >
              {climbingState === 'slipping'
                ? `STEEP SLIP +${Math.round(slopePct)}%`
                : climbingState === 'climbing'
                  ? `CLIMB +${Math.round(slopePct)}%`
                  : `DESC ${Math.round(slopePct)}%`}
            </p>
          )}

          {!grounded && (
            <p className="mt-1 font-display text-sm font-bold tracking-wider text-sky-300 drop-shadow">
              AIRBORNE
            </p>
          )}

          {isDrifting && grounded && (
            <p
              data-testid="drift-readout"
              className="mt-1 font-display text-sm font-bold tracking-wider text-amber-300 drop-shadow tabular-nums"
            >
              DRIFT {Math.abs(Math.round(driftAngleDeg))}°
            </p>
          )}

          {damage.integrity < 100 && (
            <div className="mt-2 ml-auto flex w-fit items-center gap-2 rounded-md border border-white/15 bg-[#0c1016]/88 px-2 py-1">
              <svg width="20" height="32" viewBox="0 0 20 32" aria-label="Vehicle damage zones">
                <rect x="4" y="2" width="12" height="6" rx="2" fill={zoneColor(damage.front)} />
                <rect x="2" y="9" width="4" height="14" rx="1" fill={zoneColor(damage.left)} />
                <rect x="14" y="9" width="4" height="14" rx="1" fill={zoneColor(damage.right)} />
                <rect x="6" y="9" width="8" height="14" rx="1" fill="#1e293b" />
                <rect x="4" y="24" width="12" height="6" rx="2" fill={zoneColor(damage.rear)} />
              </svg>
              <span className="font-mono text-[10px] text-slate-200 tabular-nums">
                {damage.onFire
                  ? 'Engine fire'
                  : damage.windshieldCracked
                    ? 'Cracked glass'
                    : damage.smoking
                      ? 'Engine smoke'
                      : damage.wingDetached
                        ? 'Wing lost'
                        : 'Damaged'}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
