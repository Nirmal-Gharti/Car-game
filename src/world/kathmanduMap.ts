export interface RoadSegment {
  id: string;
  name: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  kind?: 'avenue' | 'highway' | 'runway';
}

export interface Landmark {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: 'stupa' | 'tower' | 'temple' | 'hill' | 'plaza' | 'airport' | 'ridge';
  spawnX: number;
  spawnZ: number;
  spawnHeading: number;
}

export interface CircleCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  kind: 'building' | 'monument' | 'tree' | 'pole';
  destructible?: boolean;
  broken?: boolean;
  propIndex?: number;
}

export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'monument' | 'barrier';
}

// Real Kathmandu Valley geographic origin (Durbar Marg / Narayanhiti / Dharahara center)
export const KATHMANDU_ORIGIN_LAT = 27.7115;
export const KATHMANDU_ORIGIN_LNG = 85.3175;
const METERS_PER_DEG_LAT = 110540;
const METERS_PER_DEG_LNG = 111320 * Math.cos((KATHMANDU_ORIGIN_LAT * Math.PI) / 180);

export function worldToLatLng(x: number, z: number): { lat: number; lng: number } {
  return {
    lat: KATHMANDU_ORIGIN_LAT - z / METERS_PER_DEG_LAT,
    lng: KATHMANDU_ORIGIN_LNG + x / METERS_PER_DEG_LNG,
  };
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  return {
    x: (lng - KATHMANDU_ORIGIN_LNG) * METERS_PER_DEG_LNG,
    z: -(lat - KATHMANDU_ORIGIN_LAT) * METERS_PER_DEG_LAT,
  };
}

// MASSIVE 4.8km × 4.8km open-world Kathmandu Valley driving basin!
export const TERRAIN_SIZE = 4800;
export const TERRAIN_SEGS = 180; // Crisp 26.6m shared mesh/physics grid resolution!
export const HILL_CENTER_X = -410;
export const HILL_CENTER_Z = -115;
export const HILL_RADIUS = 108;
export const HILL_PEAK_HEIGHT = 28;
export const HILL_PATCH_SIZE = 250;
export const HILL_PATCH_SEGS = 64; // Ultra-smooth 3.9m Swayambhunath hill mesh/physics!
export const ROAD_SURFACE_OFFSET = 0.16; // Unified road ribbon + wheel contact lift above terrain triangles!

export const WORLD_BOUND_RADIUS = 2150;
export const RING_ROAD_RADIUS = 560; // Inner Ring Road
export const OUTER_RING_RADIUS = 1280; // Massive Outer Valley Expressway Loop!
export const MAIN_ROAD_WIDTH = 17.5;
export const CROSS_ROAD_WIDTH = 13.5;
export const RUNWAY_WIDTH = 34;

export const KATHMANDU_ROADS: RoadSegment[] = [
  // Central N-S Boulevard: Durbar Marg -> Narayanhiti -> Lazimpat -> Maharajgunj
  { id: 'durbar_marg', name: 'Durbar Marg', x1: 0, z1: -560, x2: 0, z2: 560, width: MAIN_ROAD_WIDTH, kind: 'highway' },
  // Central E-W Arterial: Swayambhu -> New Road -> Ratna Park -> Boudhanath
  { id: 'east_west', name: 'Boudha – Swayambhu Rd', x1: -560, z1: 0, x2: 560, z2: 0, width: MAIN_ROAD_WIDTH, kind: 'highway' },
  // Inner Cross Roads
  { id: 'north_cross', name: 'Lazimpat – Chabahil', x1: -500, z1: -220, x2: 500, z2: -220, width: CROSS_ROAD_WIDTH, kind: 'avenue' },
  { id: 'south_cross', name: 'Koteshwor Hwy', x1: -500, z1: 220, x2: 500, z2: 220, width: CROSS_ROAD_WIDTH, kind: 'avenue' },
  { id: 'west_art', name: 'Kalanki – Balaju Rd', x1: -240, z1: -500, x2: -240, z2: 500, width: CROSS_ROAD_WIDTH, kind: 'avenue' },
  { id: 'east_art', name: 'Chabahil – Tinkune', x1: 240, z1: -500, x2: 240, z2: 500, width: CROSS_ROAD_WIDTH, kind: 'avenue' },

  // Outer Valley Grid Expressways (connecting Inner Ring Road to Outer 1.28km Loop!)
  { id: 'outer_north_cross', name: 'Tokha – Gokarna Rd', x1: -1020, z1: -760, x2: 1020, z2: -760, width: 14, kind: 'avenue' },
  { id: 'outer_south_cross', name: 'Ekantakuna – Imadol Rd', x1: -1020, z1: 760, x2: 1020, z2: 760, width: 14, kind: 'avenue' },
  { id: 'outer_west_art', name: 'Sitapaila – Kritipur Rd', x1: -760, z1: -1020, x2: -760, z2: 1020, width: 14, kind: 'avenue' },
  { id: 'outer_east_art', name: 'Mulpani – Pepsicola Rd', x1: 760, z1: -1020, x2: 760, z2: 1020, width: 14, kind: 'avenue' },

  // 4 Grand Mountain Highways extending FAR out into the 4.8km valley & foothills!
  { id: 'bhaktapur_hwy', name: 'Arniko Hwy (Nagarkot)', x1: 560, z1: 0, x2: 1860, z2: 0, width: 16, kind: 'highway' },
  { id: 'thankot_hwy', name: 'Thankot – Chandragiri Hwy', x1: -560, z1: 0, x2: -1860, z2: 0, width: 16, kind: 'highway' },
  { id: 'godawari_hwy', name: 'Godawari – Phulchowki Hwy', x1: 0, z1: 560, x2: 0, z2: 1860, width: 16, kind: 'highway' },
  { id: 'shivapuri_hwy', name: 'Budhanilkantha – Shivapuri', x1: 0, z1: -560, x2: 0, z2: -1860, width: 16, kind: 'highway' },

  // Massive 960m Tribhuvan International Airport Runway — dead flat for 345 km/h top-speed runs!
  { id: 'tia_runway', name: 'Tribhuvan Airport Runway', x1: 420, z1: 560, x2: 420, z2: -400, width: RUNWAY_WIDTH, kind: 'runway' },
];

export const KATHMANDU_LANDMARKS: Landmark[] = [
  { id: 'durbar_marg', name: 'Durbar Marg', x: 0, z: 48, kind: 'plaza', spawnX: 0, spawnZ: 74, spawnHeading: 0 },
  { id: 'swayambhu', name: 'Swayambhunath Hill', x: HILL_CENTER_X, z: HILL_CENTER_Z, kind: 'hill', spawnX: -308, spawnZ: -115, spawnHeading: Math.PI / 2 },
  { id: 'nagarkot', name: 'Nagarkot Climb', x: 1620, z: 0, kind: 'ridge', spawnX: 1120, spawnZ: 0, spawnHeading: -Math.PI / 2 },
  { id: 'shivapuri', name: 'Shivapuri Foothills', x: 0, z: -1580, kind: 'ridge', spawnX: 0, spawnZ: -1180, spawnHeading: 0 },
  { id: 'thankot', name: 'Chandragiri Pass', x: -1620, z: 0, kind: 'ridge', spawnX: -1180, spawnZ: 0, spawnHeading: Math.PI / 2 },
  { id: 'outer_ring', name: 'Outer Expressway', x: 0, z: -OUTER_RING_RADIUS, kind: 'plaza', spawnX: 0, spawnZ: -OUTER_RING_RADIUS, spawnHeading: Math.PI / 2 },
  { id: 'boudhanath', name: 'Boudhanath Stupa', x: 520, z: -135, kind: 'stupa', spawnX: 478, spawnZ: -135, spawnHeading: -Math.PI / 2 },
  { id: 'pashupatinath', name: 'Pashupatinath', x: 300, z: -65, kind: 'temple', spawnX: 240, spawnZ: -65, spawnHeading: -Math.PI / 2 },
  { id: 'airport', name: 'Airport Runway (960m)', x: 420, z: 480, kind: 'airport', spawnX: 420, spawnZ: 520, spawnHeading: 0 },
  { id: 'patan', name: 'Patan Durbar', x: 48, z: 330, kind: 'temple', spawnX: 0, spawnZ: 330, spawnHeading: -Math.PI / 2 },
];

export interface KathmanduBlock {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: 'brick' | 'modern' | 'cream' | 'terracotta';
}

export interface TreeSpot {
  x: number;
  z: number;
  scale: number;
  kind: 'pine' | 'broadleaf';
  yaw: number;
}

export interface LampSpot {
  x: number;
  z: number;
  rotY: number;
}

export interface GantrySpot {
  x: number;
  z: number;
  rotY: number;
  title: string;
  sub: string;
}

export const KATHMANDU_GANTRIES: GantrySpot[] = [
  { x: 0, z: 28, rotY: 0, title: 'DURBAR MARG', sub: '← SWAYAMBHU  ·  BOUDHA →' },
  { x: 0, z: -195, rotY: 0, title: 'NARAYANHITI', sub: '↑ BUDHANILKANTHA  ·  SHIVAPURI' },
  { x: 0, z: 255, rotY: Math.PI, title: 'PATAN DURBAR', sub: '↓ GODAWARI  ·  PHULCHOWKI' },
  { x: 205, z: 0, rotY: -Math.PI / 2, title: 'BOUDHANATH', sub: '↑ AIRPORT  ·  NAGARKOT →' },
  { x: -205, z: 0, rotY: Math.PI / 2, title: 'SWAYAMBHU', sub: '↑ THANKOT  ·  CHANDRAGIRI' },
  { x: 540, z: 0, rotY: -Math.PI / 2, title: 'INNER RING RD', sub: 'OUTER LOOP 1.3KM  ·  NAGARKOT →' },
  { x: 1260, z: 0, rotY: -Math.PI / 2, title: 'NAGARKOT PASS', sub: 'MOUNTAIN CLIMB · USE 4WD FOR STEEP SLOPES' },
  { x: 0, z: -1255, rotY: 0, title: 'SHIVAPURI GATE', sub: '↑ NORTHERN HIMALAYAN FOOTHILLS' },
  { x: 420, z: 480, rotY: 0, title: 'TIA RUNWAY 02', sub: '960M OPEN STRIP · TOP SPEED RUN' },
];

function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Smooth analytical heightfield used ONLY to populate vertices of the rendered terrain meshes
export function rawTerrainHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Climbable Swayambhunath sacred hill in west Kathmandu (broad smooth ramp — real drivable climb!)
  const sDist = Math.hypot(x - HILL_CENTER_X, z - HILL_CENTER_Z);
  if (sDist < HILL_RADIUS) {
    const t = 1 - sDist / HILL_RADIUS;
    const hillH = t * t * (3 - 2 * t) * HILL_PEAK_HEIGHT;
    if (r < 920) return hillH;
  }

  // Keep Airport Runway & apron completely flat
  if (x > 345 && x < 510 && z > -460 && z < 610) return 0;

  // Keep huge Inner + Outer valley basin flat out to r = 1360m so all city boulevards & loops stay crisp!
  if (r < 1360) return 0;

  // Gradual rising Himalayan foothills (starts gently at r=1360, rises cleanly into climbable ridges below the snow peaks!)
  const dist = r - 1360;
  const ang = Math.atan2(z, x);
  const rawRise = Math.min(118, Math.pow(dist / 620, 1.32) * 86);
  const rollingHills =
    Math.sin(ang * 6 + 0.4) * 24 +
    Math.cos(ang * 10 - 0.8) * 16 +
    Math.sin(ang * 18 + dist * 0.008) * 8;
  const northBoost = z < 0 ? 1 + Math.min(0.28, -z / 3000) : 0.88;
  const fullH = Math.max(0, Math.min(155, (rawRise + Math.max(0, rollingHills) * Math.min(1, dist / 380)) * northBoost));

  // Grade the 4 scenic mountain highway passes smoothly so cars can climb right up into the foothills!
  const axisDist = Math.min(
    Math.abs(z) < 2360 ? Math.abs(x) : 999,
    Math.abs(x) < 2360 ? Math.abs(z) : 999,
  );
  const endFade = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 1820) / 520));
  const effEndFade = endFade * endFade * (3 - 2 * endFade);
  const roadCarve = Math.min(1, axisDist / 78);
  if (roadCarve < 1) {
    const lateralBlend = roadCarve * roadCarve * (3 - 2 * roadCarve);
    const smoothCorridor = Math.min(1, lateralBlend + effEndFade * (1 - lateralBlend));
    // Gentle climbable mountain highway bench (~4%–7% grade) with smooth cut-and-fill shoulder!
    const climbHighway = Math.min(54, Math.pow(dist / 540, 1.18) * 32);
    return climbHighway + (fullH - climbHighway) * smoothCorridor;
  }
  return fullH;
}

// EXACT barycentric interpolation matching Three.js PlaneGeometry.rotateX(-Math.PI / 2)
// Guarantees ZERO discrepancy between rendered 3D hill triangles and car physics (impossible to clip inside hills!)
function sampleGridTriangleHeight(
  localX: number,
  localZ: number,
  size: number,
  segs: number,
  offsetX: number,
  offsetZ: number,
  evalVertex: (wx: number, wz: number) => number,
): number {
  const half = size * 0.5;
  const cell = size / segs;
  const gx = Math.max(0, Math.min(segs - 0.0001, (localX + half) / cell));
  const gz = Math.max(0, Math.min(segs - 0.0001, (localZ + half) / cell));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;

  const wx0 = ix * cell - half + offsetX;
  const wx1 = (ix + 1) * cell - half + offsetX;
  const wz0 = iz * cell - half + offsetZ;
  const wz1 = (iz + 1) * cell - half + offsetZ;

  const h00 = evalVertex(wx0, wz0);
  const h10 = evalVertex(wx1, wz0);
  const h01 = evalVertex(wx0, wz1);
  const h11 = evalVertex(wx1, wz1);

  // Matches Three.js PlaneGeometry split diagonal (a-b-d, b-c-d -> fx + fz <= 1)
  if (fx + fz <= 1) {
    return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  }
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

export function hillPatchVertexHeight(wx: number, wz: number): number {
  const h = rawTerrainHeightAt(wx, wz);
  return h > 0.15 ? h + 0.08 : -0.25;
}

export function terrainHeightAt(x: number, z: number): number {
  const mainH = sampleGridTriangleHeight(x, z, TERRAIN_SIZE, TERRAIN_SEGS, 0, 0, rawTerrainHeightAt);
  // Check exact high-res Swayambhunath hill patch when inside its bounds
  const lx = x - HILL_CENTER_X;
  const lz = z - HILL_CENTER_Z;
  if (Math.abs(lx) <= HILL_PATCH_SIZE * 0.5 && Math.abs(lz) <= HILL_PATCH_SIZE * 0.5) {
    const patchH = sampleGridTriangleHeight(
      lx,
      lz,
      HILL_PATCH_SIZE,
      HILL_PATCH_SEGS,
      HILL_CENTER_X,
      HILL_CENTER_Z,
      hillPatchVertexHeight,
    );
    return Math.max(mainH, patchH);
  }
  return mainH;
}

// Analytical terrain normal via finite differences directly on the exact rendered surface
export function terrainNormalAt(x: number, z: number): { nx: number; ny: number; nz: number } {
  const eps = 2.0;
  const hL = terrainHeightAt(x - eps, z);
  const hR = terrainHeightAt(x + eps, z);
  const hD = terrainHeightAt(x, z - eps);
  const hU = terrainHeightAt(x, z + eps);
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const len = Math.hypot(dx, 1, dz) || 1;
  return { nx: -dx / len, ny: 1 / len, nz: -dz / len };
}

export function isOnDrivableRoad(x: number, z: number, pad = 0): boolean {
  const r = Math.hypot(x, z);
  if (Math.abs(r - RING_ROAD_RADIUS) <= MAIN_ROAD_WIDTH * 0.6 + pad) return true;
  if (Math.abs(r - OUTER_RING_RADIUS) <= MAIN_ROAD_WIDTH * 0.6 + pad) return true;
  for (const seg of KATHMANDU_ROADS) {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const lenSq = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - seg.x1) * dx + (z - seg.z1) * dz) / lenSq));
    const px = seg.x1 + t * dx;
    const pz = seg.z1 + t * dz;
    if (Math.hypot(x - px, z - pz) <= seg.width * 0.6 + pad) return true;
  }
  return false;
}

// Unified surface elevation matching the exact top of road asphalt strips & terrain hills!
// Prevents BOTH player and traffic tires from sinking into asphalt or slipping under hilly roads.
export function roadSurfaceHeightAt(x: number, z: number): number {
  const th = terrainHeightAt(x, z);
  if (isOnDrivableRoad(x, z, 0.35)) {
    return th + ROAD_SURFACE_OFFSET;
  }
  return th;
}

export function getNearestRoadName(x: number, z: number): string {
  const r = Math.hypot(x, z);
  if (x > 395 && x < 445 && z > -420 && z < 580) return 'Tribhuvan Airport Runway';
  if (Math.abs(r - RING_ROAD_RADIUS) < 26) return 'Inner Ring Road';
  if (Math.abs(r - OUTER_RING_RADIUS) < 28) return 'Outer Valley Expressway';
  if (Math.hypot(x - HILL_CENTER_X, z - HILL_CENTER_Z) < HILL_RADIUS + 8) return 'Swayambhunath Hill Climb';
  let best = 'Kathmandu Valley';
  let bestDist = Infinity;
  for (const seg of KATHMANDU_ROADS) {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const lenSq = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - seg.x1) * dx + (z - seg.z1) * dz) / lenSq));
    const px = seg.x1 + t * dx;
    const pz = seg.z1 + t * dz;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestDist) {
      bestDist = d;
      best = seg.name;
    }
  }
  return best;
}

export function buildKathmanduLayout(): {
  buildings: KathmanduBlock[];
  trees: TreeSpot[];
  lamps: LampSpot[];
  circleColliders: CircleCollider[];
  boxColliders: BoxCollider[];
} {
  const rand = seeded(202701);
  const buildings: KathmanduBlock[] = [];
  const trees: TreeSpot[] = [];
  const lamps: LampSpot[] = [];
  const circleColliders: CircleCollider[] = [];
  const boxColliders: BoxCollider[] = [];

  // 1. ICONIC MONUMENT COLLIDERS
  circleColliders.push(
    { id: 'dharahara_col', x: -32, z: 44, radius: 6.2, kind: 'monument' },
    { id: 'boudhanath_col', x: 520, z: -135, radius: 22.0, kind: 'monument' },
    { id: 'swayambhu_stupa_col', x: HILL_CENTER_X, z: HILL_CENTER_Z, radius: 13.5, kind: 'monument' },
    { id: 'pashupati_col', x: 300, z: -65, radius: 12.0, kind: 'monument' },
    { id: 'durbar_temple_col', x: -48, z: -48, radius: 9.0, kind: 'monument' },
    { id: 'patan_temple_col', x: 48, z: 330, radius: 9.0, kind: 'monument' },
  );

  boxColliders.push(
    { id: 'narayanhiti_col', minX: 46 - 24, maxX: 46 + 24, minZ: -165 - 12, maxZ: -165 + 12, kind: 'monument' },
    { id: 'tia_tower_col', minX: 478 - 8, maxX: 478 + 8, minZ: 40 - 8, maxZ: 40 + 8, kind: 'building' },
    { id: 'tia_hangar_col', minX: 486 - 18, maxX: 486 + 18, minZ: -110 - 34, maxZ: -110 + 34, kind: 'building' },
  );

  KATHMANDU_GANTRIES.forEach((g, idx) => {
    const halfSpan = g.title.includes('TIA') ? 17.8 : 9.4;
    const rx = Math.cos(g.rotY);
    const rz = -Math.sin(g.rotY);
    for (const s of [-1, 1]) {
      circleColliders.push({
        id: `gantry_post_${idx}_${s}`,
        x: g.x + rx * s * halfSpan,
        z: g.z + rz * s * halfSpan,
        radius: 0.48,
        kind: 'monument',
      });
    }
  });

  const isNearLandmark = (x: number, z: number, pad: number): boolean => {
    for (const lm of KATHMANDU_LANDMARKS) {
      const clearR =
        lm.kind === 'hill'
          ? HILL_RADIUS + 8 + pad
          : lm.kind === 'stupa'
            ? 42 + pad
            : lm.kind === 'airport'
              ? 50 + pad
              : lm.kind === 'ridge'
                ? 55 + pad
                : 26 + pad;
      if (Math.hypot(x - lm.x, z - lm.z) < clearR) return true;
    }
    if (x > 340 && x < 530 && z > -460 && z < 610) return true;
    return false;
  };

  // 2. SPRAWLING MULTI-DISTRICT CITY BLOCKS across inner & outer valley!
  const styles: KathmanduBlock['style'][] = ['brick', 'terracotta', 'cream', 'modern'];
  const innerCoords = [-420, -320, -140, -60, 60, 140, 320, 420];
  for (const bx of innerCoords) {
    for (const bz of innerCoords) {
      if (Math.hypot(bx, bz) > 515) continue;
      const count = Math.hypot(bx, bz) < 260 ? 5 : 4;
      for (let i = 0; i < count; i++) {
        const x = bx + (rand() - 0.5) * 68;
        const z = bz + (rand() - 0.5) * 68;
        const w = 12 + rand() * 14;
        const d = 12 + rand() * 14;
        const h = Math.hypot(x, z) < 220 ? 11 + rand() * 22 : 8 + rand() * 15;
        if (Math.hypot(x, z) > 518) continue;
        if (isOnDrivableRoad(x, z, Math.max(w, d) * 0.65)) continue;
        if (isNearLandmark(x, z, Math.max(w, d) * 0.65)) continue;
        if (Math.abs(x - 46) < 34 && Math.abs(z - -165) < 24) continue;

        let overlaps = false;
        for (const b of buildings) {
          if (Math.abs(x - b.x) < (w + b.w) * 0.58 && Math.abs(z - b.z) < (d + b.d) * 0.58) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        buildings.push({ x, z, w, d, h, style: styles[Math.floor(rand() * styles.length)] });
        boxColliders.push({
          id: `bldg_${buildings.length}`,
          minX: x - w / 2,
          maxX: x + w / 2,
          minZ: z - d / 2,
          maxZ: z + d / 2,
          kind: 'building',
        });
      }
    }
  }

  // Outer suburbs between Inner Ring Road (560m) and Outer Valley Loop (1280m)!
  const outerCoords = [-1040, -860, -680, -380, -140, 140, 380, 680, 860, 1040];
  for (const bx of outerCoords) {
    for (const bz of outerCoords) {
      const r = Math.hypot(bx, bz);
      if (r < 640 || r > 1210) continue;
      for (let i = 0; i < 3; i++) {
        const x = bx + (rand() - 0.5) * 90;
        const z = bz + (rand() - 0.5) * 90;
        const w = 13 + rand() * 15;
        const d = 13 + rand() * 15;
        const h = 7 + rand() * 13;
        if (isOnDrivableRoad(x, z, Math.max(w, d) * 0.72)) continue;
        if (isNearLandmark(x, z, Math.max(w, d) * 0.7)) continue;
        if (terrainHeightAt(x, z) > 0.6) continue;
        let overlaps = false;
        for (const b of buildings) {
          if (Math.abs(x - b.x) < (w + b.w) * 0.62 && Math.abs(z - b.z) < (d + b.d) * 0.62) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
        buildings.push({ x, z, w, d, h, style: styles[Math.floor(rand() * styles.length)] });
        boxColliders.push({
          id: `bldg_${buildings.length}`,
          minX: x - w / 2,
          maxX: x + w / 2,
          minZ: z - d / 2,
          maxZ: z + d / 2,
          kind: 'building',
        });
      }
    }
  }

  // 3. DESTRUCTIBLE STREET LAMPS along boulevards, Ring Road, and Outer Expressway
  const addLamp = (x: number, z: number, rotY: number) => {
    if (isOnDrivableRoad(x, z, -1.65)) return;
    if (x > 345 && x < 515 && z > -450 && z < 600) return;
    const propIndex = lamps.length;
    lamps.push({ x, z, rotY });
    circleColliders.push({
      id: `lamp_${propIndex}`,
      x,
      z,
      radius: 0.36,
      kind: 'pole',
      destructible: true,
      broken: false,
      propIndex,
    });
  };

  for (let p = -520; p <= 520; p += 52) {
    if (Math.abs(p) < 24 || Math.abs(Math.abs(p) - 220) < 20) continue;
    addLamp(-(MAIN_ROAD_WIDTH * 0.5 + 1.1), p, 0);
    addLamp(MAIN_ROAD_WIDTH * 0.5 + 1.1, p, Math.PI);
    addLamp(p, -(MAIN_ROAD_WIDTH * 0.5 + 1.1), -Math.PI / 2);
    addLamp(p, MAIN_ROAD_WIDTH * 0.5 + 1.1, Math.PI / 2);
  }
  for (let i = 0; i < 48; i++) {
    const ang = (i / 48) * Math.PI * 2;
    const r = RING_ROAD_RADIUS + MAIN_ROAD_WIDTH * 0.5 + 1.3;
    addLamp(Math.cos(ang) * r, Math.sin(ang) * r, -ang + Math.PI);
  }
  for (let i = 0; i < 64; i++) {
    const ang = (i / 64) * Math.PI * 2;
    const r = OUTER_RING_RADIUS + MAIN_ROAD_WIDTH * 0.5 + 1.4;
    addLamp(Math.cos(ang) * r, Math.sin(ang) * r, -ang + Math.PI);
  }

  // 4. LUSH TREES across entire 4.8km valley, avenues, Swayambhu hill, and mountain foothills!
  const addTree = (x: number, z: number, scale: number, kind: 'pine' | 'broadleaf', solidCollider: boolean) => {
    if (isOnDrivableRoad(x, z, 2.5)) return;
    if (x > 340 && x < 525 && z > -460 && z < 610) return;
    if (Math.abs(x - 46) < 28 && Math.abs(z - -165) < 18) return;
    const h = terrainHeightAt(x, z);
    if (h > 130) return;
    trees.push({ x, z, scale, kind, yaw: rand() * Math.PI * 2 });
    if (solidCollider) {
      circleColliders.push({
        id: `tree_${trees.length}`,
        x,
        z,
        radius: 0.6 * scale,
        kind: 'tree',
      });
    }
  };

  for (let p = -1750; p <= 1750; p += 42) {
    if (Math.abs(p) < 26 || Math.abs(Math.abs(p) - 220) < 20 || Math.abs(Math.abs(p) - 560) < 24 || Math.abs(Math.abs(p) - 1280) < 26) continue;
    for (const s of [-1, 1]) {
      addTree(s * (MAIN_ROAD_WIDTH * 0.5 + 4.8), p, 0.95 + rand() * 0.45, rand() > 0.35 ? 'pine' : 'broadleaf', Math.abs(p) < 1300);
      addTree(p, s * (MAIN_ROAD_WIDTH * 0.5 + 4.8), 0.95 + rand() * 0.45, rand() > 0.35 ? 'pine' : 'broadleaf', Math.abs(p) < 1300);
    }
  }

  for (let i = 0; i < 950; i++) {
    const ang = rand() * Math.PI * 2;
    const r = 610 + rand() * 1450;
    const tx = Math.cos(ang) * r;
    const tz = Math.sin(ang) * r;
    addTree(tx, tz, 1.1 + rand() * 1.25, rand() > 0.25 ? 'pine' : 'broadleaf', r < 1450);
  }

  for (let i = 0; i < 75; i++) {
    const ang = rand() * Math.PI * 2;
    const r = 24 + rand() * 68;
    addTree(HILL_CENTER_X + Math.cos(ang) * r, HILL_CENTER_Z + Math.sin(ang) * r, 0.85 + rand() * 0.5, 'pine', true);
  }

  return { buildings, trees, lamps, circleColliders, boxColliders };
}
