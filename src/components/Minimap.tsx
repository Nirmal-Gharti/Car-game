import { KATHMANDU_LANDMARKS, KATHMANDU_ROADS, RING_ROAD_RADIUS } from '../world/kathmanduMap';

interface MinimapProps {
  carX: number;
  carZ: number;
  heading: number;
  roadName: string;
  hidden: boolean;
}

const MAP_EXTENT = 185;
const SVG_SIZE = 136;
const HALF = SVG_SIZE / 2;
const SCALE = (HALF - 10) / MAP_EXTENT;

function toSvg(x: number, z: number): [number, number] {
  return [HALF + x * SCALE, HALF + z * SCALE];
}

export function Minimap({ carX, carZ, heading, roadName, hidden }: MinimapProps) {
  if (hidden) return null;

  const [cx, cy] = toSvg(carX, carZ);
  // heading=0 faces -Z (up on minimap)
  const deg = (-heading * 180) / Math.PI;
  const ringR = RING_ROAD_RADIUS * SCALE;

  return (
    <div className="pointer-events-none fixed left-5 top-[78px] z-20 hidden select-none sm:block">
      <div className="overflow-hidden rounded-lg border border-white/15 bg-[#0c1016]/90 p-1.5 shadow-xl">
        <svg
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
          aria-label="Kathmandu Valley map"
          className="block rounded bg-[#141a18]"
        >
          {/* Subtle valley ring */}
          <circle cx={HALF} cy={HALF} r={ringR + 8} fill="#18221e" />
          {/* Ring Road */}
          <circle
            cx={HALF}
            cy={HALF}
            r={ringR}
            fill="none"
            stroke="#525f6d"
            strokeWidth={4.2}
          />
          <circle
            cx={HALF}
            cy={HALF}
            r={ringR}
            fill="none"
            stroke="#d4a72c"
            strokeWidth={0.6}
            strokeDasharray="3 3"
          />

          {/* Kathmandu Avenues */}
          {KATHMANDU_ROADS.map((r) => {
            const [x1, y1] = toSvg(r.x1, r.z1);
            const [x2, y2] = toSvg(r.x2, r.z2);
            return (
              <line
                key={r.id}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={r.width > 12 ? '#64748b' : '#475569'}
                strokeWidth={r.width > 12 ? 3.5 : 2.2}
                strokeLinecap="round"
              />
            );
          })}

          {/* Iconic Landmark Pins */}
          {KATHMANDU_LANDMARKS.map((lm) => {
            const [lx, ly] = toSvg(lm.x, lm.z);
            const letter = lm.name[0];
            const color =
              lm.kind === 'stupa' || lm.kind === 'hill'
                ? '#f59e0b'
                : lm.kind === 'tower'
                  ? '#f8fafc'
                  : '#ef4444';
            return (
              <g key={lm.id}>
                <circle cx={lx} cy={ly} r={4.2} fill="#0c1016" stroke={color} strokeWidth={1.3} />
                <text
                  x={lx}
                  y={ly + 0.6}
                  fill={color}
                  fontSize={5.5}
                  fontWeight="700"
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {letter}
                </text>
              </g>
            );
          })}

          {/* Compass North tick */}
          <text
            x={HALF}
            y={7.5}
            fill="#94a3b8"
            fontSize={6.5}
            fontWeight="700"
            textAnchor="middle"
          >
            N
          </text>

          {/* Live BMW Arrow */}
          <g transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${deg.toFixed(1)})`}>
            <polygon points="0,-6.5 4.2,5 0,2.5 -4.2,5" fill="#e11d48" stroke="#ffffff" strokeWidth={0.9} />
          </g>
        </svg>
        <p className="mt-1 truncate px-0.5 text-center font-mono text-[10px] text-slate-300/90">
          {roadName}
        </p>
      </div>
    </div>
  );
}
