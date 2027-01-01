import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { TrafficCar, TrafficKind } from '../world/trafficSystem';

export interface TrafficRig {
  group: THREE.Group;
  sync: (cars: TrafficCar[], isNight: boolean) => void;
  dispose: () => void;
}

interface TrafficMeshEntry {
  root: THREE.Group;
  body: THREE.Group;
  frontPivots: THREE.Group[];
  spinWheels: THREE.Group[];
  tailMat: THREE.MeshBasicMaterial;
  headMat: THREE.MeshBasicMaterial;
  glowSprites: THREE.Mesh[];
}

interface LoftStation {
  z: number;
  floorY: number;
  lowW: number;
  midY: number;
  midW: number;
  beltY: number;
  beltW: number;
  topY: number;
  topW: number;
}

/**
 * Smooth multi-station indexed lofted hull used for BOTH painted lower/upper bodies
 * AND flush dark smoked-glass greenhouse shells — zero sticking-out boxy windows!
 */
function buildTrafficHull(stations: LoftStation[], crown = 0.025, ringSegs = 28): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profilePoint = (st: LoftStation, u: number): [number, number] => {
    const isRight = u <= 0.5;
    const half = isRight ? u * 2 : (1 - u) * 2;
    const sign = isRight ? 1 : -1;

    let x = 0;
    let y = st.floorY;
    if (half < 0.14) {
      const t = half / 0.14;
      x = t * st.lowW;
      y = st.floorY;
    } else if (half < 0.42) {
      const t = (half - 0.14) / 0.28;
      x = st.lowW + (st.midW - st.lowW) * Math.sin(t * (Math.PI / 2));
      y = st.floorY + (st.midY - st.floorY) * t;
    } else if (half < 0.72) {
      const t = (half - 0.42) / 0.3;
      x = st.midW + (st.beltW - st.midW) * Math.pow(t, 1.12);
      y = st.midY + (st.beltY - st.midY) * t;
    } else {
      const t = (half - 0.72) / 0.28;
      const ease = Math.sin(t * (Math.PI / 2));
      x = st.beltW * (1 - ease) + st.topW * ease * 0.45;
      if (t > 0.45) {
        const ct = (t - 0.45) / 0.55;
        x = st.topW * (1 - ct);
      }
      y = st.beltY + (st.topY - st.beltY) * ease + Math.sin(t * Math.PI) * crown;
    }
    return [sign * x, y];
  };

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const vCoord = i / (stations.length - 1);
    for (let j = 0; j <= ringSegs; j++) {
      const u = j / ringSegs;
      const [px, py] = profilePoint(st, u);
      positions.push(px, py, st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const capRing = (stationIdx: number, dirZ: -1 | 1) => {
    const st = stations[stationIdx];
    const centerIdx = positions.length / 3;
    positions.push(0, (st.floorY + st.topY) * 0.5, st.z);
    uvs.push(0.5, 0.5);
    const base = stationIdx * stride;
    for (let j = 0; j < ringSegs; j++) {
      const a = base + j;
      const b = base + j + 1;
      if (dirZ === 1) {
        indices.push(centerIdx, a, b);
      } else {
        indices.push(centerIdx, b, a);
      }
    }
  };
  capRing(0, -1);
  capRing(stations.length - 1, 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Lower sculpted painted body (floor up to beltline + hood + trunk deck!)
function getLowerBodyStations(kind: TrafficKind, hw: number, hl: number): LoftStation[] {
  if (kind === 'micro') {
    return [
      { z: -hl, floorY: 0.28, lowW: hw * 0.82, midY: 0.58, midW: hw * 0.94, beltY: 0.98, beltW: hw * 0.92, topY: 1.06, topW: hw * 0.82 },
      { z: -hl * 0.82, floorY: 0.26, lowW: hw * 0.94, midY: 0.64, midW: hw * 1.02, beltY: 1.08, beltW: hw * 0.98, topY: 1.15, topW: hw * 0.88 },
      { z: 0, floorY: 0.26, lowW: hw * 0.95, midY: 0.66, midW: hw * 1.02, beltY: 1.12, beltW: hw * 0.98, topY: 1.18, topW: hw * 0.9 },
      { z: hl * 0.86, floorY: 0.26, lowW: hw * 0.94, midY: 0.66, midW: hw * 1.0, beltY: 1.12, beltW: hw * 0.96, topY: 1.18, topW: hw * 0.86 },
      { z: hl, floorY: 0.32, lowW: hw * 0.8, midY: 0.6, midW: hw * 0.88, beltY: 1.02, beltW: hw * 0.84, topY: 1.08, topW: hw * 0.74 },
    ];
  }
  if (kind === 'suv') {
    return [
      { z: -hl, floorY: 0.32, lowW: hw * 0.8, midY: 0.62, midW: hw * 0.94, beltY: 0.94, beltW: hw * 0.9, topY: 0.98, topW: hw * 0.78 },
      { z: -hl * 0.78, floorY: 0.28, lowW: hw * 0.94, midY: 0.68, midW: hw * 1.02, beltY: 1.05, beltW: hw * 0.98, topY: 1.12, topW: hw * 0.88 },
      { z: -hl * 0.35, floorY: 0.28, lowW: hw * 0.95, midY: 0.68, midW: hw * 1.03, beltY: 1.08, beltW: hw * 0.98, topY: 1.16, topW: hw * 0.9 },
      { z: hl * 0.78, floorY: 0.28, lowW: hw * 0.95, midY: 0.68, midW: hw * 1.03, beltY: 1.1, beltW: hw * 0.97, topY: 1.16, topW: hw * 0.88 },
      { z: hl, floorY: 0.34, lowW: hw * 0.8, midY: 0.64, midW: hw * 0.9, beltY: 1.02, beltW: hw * 0.85, topY: 1.08, topW: hw * 0.74 },
    ];
  }
  if (kind === 'taxi') {
    return [
      { z: -hl, floorY: 0.22, lowW: hw * 0.78, midY: 0.46, midW: hw * 0.92, beltY: 0.7, beltW: hw * 0.88, topY: 0.74, topW: hw * 0.76 },
      { z: -hl * 0.76, floorY: 0.2, lowW: hw * 0.92, midY: 0.52, midW: hw * 1.0, beltY: 0.8, beltW: hw * 0.96, topY: 0.86, topW: hw * 0.86 },
      { z: -hl * 0.36, floorY: 0.2, lowW: hw * 0.94, midY: 0.54, midW: hw * 1.02, beltY: 0.88, beltW: hw * 0.97, topY: 0.94, topW: hw * 0.88 },
      { z: hl * 0.78, floorY: 0.2, lowW: hw * 0.94, midY: 0.54, midW: hw * 1.01, beltY: 0.9, beltW: hw * 0.96, topY: 0.96, topW: hw * 0.86 },
      { z: hl, floorY: 0.26, lowW: hw * 0.78, midY: 0.5, midW: hw * 0.88, beltY: 0.82, beltW: hw * 0.84, topY: 0.88, topW: hw * 0.74 },
    ];
  }
  if (kind === 'sport') {
    return [
      { z: -hl, floorY: 0.16, lowW: hw * 0.76, midY: 0.36, midW: hw * 0.92, beltY: 0.56, beltW: hw * 0.88, topY: 0.6, topW: hw * 0.74 },
      { z: -hl * 0.72, floorY: 0.15, lowW: hw * 0.94, midY: 0.44, midW: hw * 1.03, beltY: 0.68, beltW: hw * 0.97, topY: 0.74, topW: hw * 0.84 },
      { z: -hl * 0.24, floorY: 0.15, lowW: hw * 0.96, midY: 0.46, midW: hw * 1.04, beltY: 0.74, beltW: hw * 0.98, topY: 0.8, topW: hw * 0.86 },
      { z: hl * 0.68, floorY: 0.15, lowW: hw * 0.96, midY: 0.48, midW: hw * 1.06, beltY: 0.82, beltW: hw * 0.98, topY: 0.88, topW: hw * 0.84 },
      { z: hl, floorY: 0.22, lowW: hw * 0.8, midY: 0.46, midW: hw * 0.9, beltY: 0.76, beltW: hw * 0.84, topY: 0.82, topW: hw * 0.72 },
    ];
  }
  if (kind === 'truck') {
    const cabLen = hl * 0.68;
    const cabZ = -hl * 0.62;
    const hc = cabLen * 0.5;
    return [
      { z: cabZ - hc, floorY: 0.36, lowW: hw * 0.84, midY: 0.74, midW: hw * 0.92, beltY: 1.24, beltW: hw * 0.9, topY: 1.3, topW: hw * 0.8 },
      { z: cabZ - hc * 0.4, floorY: 0.34, lowW: hw * 0.92, midY: 0.8, midW: hw * 0.96, beltY: 1.32, beltW: hw * 0.94, topY: 1.38, topW: hw * 0.84 },
      { z: cabZ + hc, floorY: 0.36, lowW: hw * 0.9, midY: 0.8, midW: hw * 0.95, beltY: 1.32, beltW: hw * 0.93, topY: 1.38, topW: hw * 0.84 },
    ];
  }
  // Sedan
  return [
    { z: -hl, floorY: 0.2, lowW: hw * 0.76, midY: 0.44, midW: hw * 0.9, beltY: 0.66, beltW: hw * 0.87, topY: 0.7, topW: hw * 0.76 },
    { z: -hl * 0.72, floorY: 0.18, lowW: hw * 0.92, midY: 0.5, midW: hw * 1.0, beltY: 0.78, beltW: hw * 0.96, topY: 0.84, topW: hw * 0.86 },
    { z: -hl * 0.32, floorY: 0.18, lowW: hw * 0.94, midY: 0.52, midW: hw * 1.02, beltY: 0.84, beltW: hw * 0.97, topY: 0.9, topW: hw * 0.88 },
    { z: hl * 0.74, floorY: 0.18, lowW: hw * 0.93, midY: 0.52, midW: hw * 1.0, beltY: 0.86, beltW: hw * 0.96, topY: 0.92, topW: hw * 0.86 },
    { z: hl, floorY: 0.24, lowW: hw * 0.76, midY: 0.48, midW: hw * 0.88, beltY: 0.8, beltW: hw * 0.84, topY: 0.86, topW: hw * 0.74 },
  ];
}

// Smooth tapered dark-tinted glass greenhouse sitting cleanly ON the lower body beltline!
function getGlassCabinStations(kind: TrafficKind, hw: number, hl: number): LoftStation[] {
  if (kind === 'micro') {
    return [
      { z: -hl * 0.92, floorY: 1.06, lowW: hw * 0.82, midY: 1.24, midW: hw * 0.85, beltY: 1.48, beltW: hw * 0.82, topY: 1.56, topW: hw * 0.76 },
      { z: -hl * 0.62, floorY: 1.08, lowW: hw * 0.88, midY: 1.42, midW: hw * 0.89, beltY: 1.78, beltW: hw * 0.85, topY: 1.9, topW: hw * 0.79 },
      { z: hl * 0.78, floorY: 1.08, lowW: hw * 0.88, midY: 1.42, midW: hw * 0.88, beltY: 1.78, beltW: hw * 0.84, topY: 1.88, topW: hw * 0.78 },
      { z: hl * 0.95, floorY: 1.04, lowW: hw * 0.82, midY: 1.38, midW: hw * 0.82, beltY: 1.7, beltW: hw * 0.78, topY: 1.82, topW: hw * 0.72 },
    ];
  }
  if (kind === 'suv') {
    return [
      { z: -hl * 0.36, floorY: 1.06, lowW: hw * 0.84, midY: 1.14, midW: hw * 0.82, beltY: 1.18, beltW: hw * 0.78, topY: 1.2, topW: hw * 0.72 },
      { z: -hl * 0.14, floorY: 1.06, lowW: hw * 0.88, midY: 1.38, midW: hw * 0.86, beltY: 1.66, beltW: hw * 0.8, topY: 1.72, topW: hw * 0.74 },
      { z: hl * 0.72, floorY: 1.06, lowW: hw * 0.88, midY: 1.38, midW: hw * 0.86, beltY: 1.66, beltW: hw * 0.8, topY: 1.72, topW: hw * 0.74 },
      { z: hl * 0.92, floorY: 1.02, lowW: hw * 0.8, midY: 1.34, midW: hw * 0.78, beltY: 1.6, beltW: hw * 0.74, topY: 1.64, topW: hw * 0.68 },
    ];
  }
  if (kind === 'taxi') {
    return [
      { z: -hl * 0.42, floorY: 0.84, lowW: hw * 0.82, midY: 0.92, midW: hw * 0.8, beltY: 0.95, beltW: hw * 0.76, topY: 0.97, topW: hw * 0.7 },
      { z: -hl * 0.12, floorY: 0.86, lowW: hw * 0.86, midY: 1.12, midW: hw * 0.83, beltY: 1.32, beltW: hw * 0.76, topY: 1.38, topW: hw * 0.7 },
      { z: hl * 0.56, floorY: 0.86, lowW: hw * 0.86, midY: 1.12, midW: hw * 0.82, beltY: 1.32, beltW: hw * 0.76, topY: 1.37, topW: hw * 0.7 },
      { z: hl * 0.86, floorY: 0.82, lowW: hw * 0.78, midY: 1.06, midW: hw * 0.75, beltY: 1.24, beltW: hw * 0.68, topY: 1.28, topW: hw * 0.62 },
    ];
  }
  if (kind === 'sport') {
    return [
      { z: -hl * 0.4, floorY: 0.7, lowW: hw * 0.78, midY: 0.76, midW: hw * 0.74, beltY: 0.8, beltW: hw * 0.68, topY: 0.82, topW: hw * 0.6 },
      { z: -hl * 0.04, floorY: 0.72, lowW: hw * 0.8, midY: 0.94, midW: hw * 0.74, beltY: 1.12, beltW: hw * 0.66, topY: 1.18, topW: hw * 0.58 },
      { z: hl * 0.34, floorY: 0.74, lowW: hw * 0.8, midY: 0.94, midW: hw * 0.74, beltY: 1.1, beltW: hw * 0.65, topY: 1.14, topW: hw * 0.56 },
      { z: hl * 0.68, floorY: 0.78, lowW: hw * 0.74, midY: 0.86, midW: hw * 0.7, beltY: 0.9, beltW: hw * 0.64, topY: 0.92, topW: hw * 0.56 },
    ];
  }
  if (kind === 'truck') {
    const cabZ = -hl * 0.62;
    const hc = hl * 0.34;
    return [
      { z: cabZ - hc * 0.92, floorY: 1.28, lowW: hw * 0.82, midY: 1.56, midW: hw * 0.8, beltY: 1.88, beltW: hw * 0.76, topY: 1.98, topW: hw * 0.7 },
      { z: cabZ - hc * 0.55, floorY: 1.28, lowW: hw * 0.86, midY: 1.64, midW: hw * 0.84, beltY: 2.0, beltW: hw * 0.8, topY: 2.08, topW: hw * 0.74 },
      { z: cabZ + hc * 0.9, floorY: 1.28, lowW: hw * 0.86, midY: 1.64, midW: hw * 0.84, beltY: 2.0, beltW: hw * 0.8, topY: 2.08, topW: hw * 0.74 },
    ];
  }
  // Sedan fastback greenhouse
  return [
    { z: -hl * 0.42, floorY: 0.82, lowW: hw * 0.82, midY: 0.9, midW: hw * 0.8, beltY: 0.94, beltW: hw * 0.74, topY: 0.96, topW: hw * 0.68 },
    { z: -hl * 0.08, floorY: 0.84, lowW: hw * 0.85, midY: 1.1, midW: hw * 0.81, beltY: 1.3, beltW: hw * 0.74, topY: 1.35, topW: hw * 0.67 },
    { z: hl * 0.38, floorY: 0.84, lowW: hw * 0.85, midY: 1.1, midW: hw * 0.8, beltY: 1.28, beltW: hw * 0.73, topY: 1.33, topW: hw * 0.66 },
    { z: hl * 0.72, floorY: 0.84, lowW: hw * 0.78, midY: 0.96, midW: hw * 0.74, beltY: 1.0, beltW: hw * 0.68, topY: 1.02, topW: hw * 0.62 },
  ];
}

// Matching flush painted roof panel capping the smooth glass greenhouse!
function getRoofCapStations(kind: TrafficKind, hw: number, hl: number): LoftStation[] {
  if (kind === 'micro') {
    return [
      { z: -hl * 0.66, floorY: 1.86, lowW: hw * 0.8, midY: 1.94, midW: hw * 0.82, beltY: 2.0, beltW: hw * 0.78, topY: 2.04, topW: hw * 0.7 },
      { z: hl * 0.82, floorY: 1.84, lowW: hw * 0.79, midY: 1.92, midW: hw * 0.81, beltY: 1.98, beltW: hw * 0.77, topY: 2.02, topW: hw * 0.69 },
    ];
  }
  if (kind === 'suv') {
    return [
      { z: -hl * 0.16, floorY: 1.68, lowW: hw * 0.75, midY: 1.74, midW: hw * 0.76, beltY: 1.79, beltW: hw * 0.72, topY: 1.82, topW: hw * 0.64 },
      { z: hl * 0.76, floorY: 1.68, lowW: hw * 0.75, midY: 1.74, midW: hw * 0.76, beltY: 1.79, beltW: hw * 0.72, topY: 1.82, topW: hw * 0.64 },
    ];
  }
  if (kind === 'taxi') {
    return [
      { z: -hl * 0.13, floorY: 1.34, lowW: hw * 0.71, midY: 1.39, midW: hw * 0.72, beltY: 1.43, beltW: hw * 0.68, topY: 1.46, topW: hw * 0.6 },
      { z: hl * 0.58, floorY: 1.33, lowW: hw * 0.71, midY: 1.38, midW: hw * 0.72, beltY: 1.42, beltW: hw * 0.68, topY: 1.45, topW: hw * 0.6 },
    ];
  }
  if (kind === 'sport') {
    return [
      { z: -hl * 0.05, floorY: 1.14, lowW: hw * 0.59, midY: 1.18, midW: hw * 0.6, beltY: 1.21, beltW: hw * 0.56, topY: 1.23, topW: hw * 0.48 },
      { z: hl * 0.36, floorY: 1.11, lowW: hw * 0.57, midY: 1.15, midW: hw * 0.58, beltY: 1.18, beltW: hw * 0.54, topY: 1.2, topW: hw * 0.46 },
    ];
  }
  if (kind === 'truck') {
    const cabZ = -hl * 0.62;
    const hc = hl * 0.34;
    return [
      { z: cabZ - hc * 0.58, floorY: 2.04, lowW: hw * 0.75, midY: 2.1, midW: hw * 0.76, beltY: 2.14, beltW: hw * 0.72, topY: 2.18, topW: hw * 0.64 },
      { z: cabZ + hc * 0.92, floorY: 2.04, lowW: hw * 0.75, midY: 2.1, midW: hw * 0.76, beltY: 2.14, beltW: hw * 0.72, topY: 2.18, topW: hw * 0.64 },
    ];
  }
  return [
    { z: -hl * 0.09, floorY: 1.31, lowW: hw * 0.68, midY: 1.36, midW: hw * 0.69, beltY: 1.39, beltW: hw * 0.65, topY: 1.42, topW: hw * 0.58 },
    { z: hl * 0.4, floorY: 1.3, lowW: hw * 0.67, midY: 1.35, midW: hw * 0.68, beltY: 1.38, beltW: hw * 0.64, topY: 1.4, topW: hw * 0.56 },
  ];
}

export function buildTrafficFleet(
  cars: TrafficCar[],
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): TrafficRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x09131f,
      metalness: 0.25,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.65,
    }),
  );
  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x151921, metalness: 0.22, roughness: 0.68 }),
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.16 }),
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.88, metalness: 0.04 }),
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.86, roughness: 0.22 }),
  );
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const taxiYellowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.3, roughness: 0.28, envMapIntensity: 1.0 }),
  );
  const taxiSignMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  const plateMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf1f5f9 }));
  const cargoWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85, metalness: 0.08 }),
  );
  const tarpMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72, metalness: 0.05 }),
  );
  const amberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const lightBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );

  // Cache smooth lofted lower hull, flush glass greenhouse & roof cap per TrafficKind
  const meshCache = new Map<TrafficKind, { lower: THREE.BufferGeometry; glass: THREE.BufferGeometry; roof: THREE.BufferGeometry }>();
  const getKindParts = (car: TrafficCar) => {
    if (!meshCache.has(car.kind)) {
      meshCache.set(car.kind, {
        lower: trackGeo(buildTrafficHull(getLowerBodyStations(car.kind, car.halfW, car.halfL), car.kind === 'sport' ? 0.018 : 0.024)),
        glass: trackGeo(buildTrafficHull(getGlassCabinStations(car.kind, car.halfW, car.halfL), 0.022, 24)),
        roof: trackGeo(buildTrafficHull(getRoofCapStations(car.kind, car.halfW, car.halfL), 0.026, 20)),
      });
    }
    return meshCache.get(car.kind)!;
  };

  const wheelGeoCache = new Map<
    number,
    { tire: THREE.BufferGeometry; lip: THREE.BufferGeometry; spoke: THREE.BufferGeometry; hub: THREE.BufferGeometry; rotor: THREE.BufferGeometry }
  >();
  const getWheelParts = (r: number) => {
    const key = Math.round(r * 100);
    if (!wheelGeoCache.has(key)) {
      const w = r * 0.72;
      const hw = w * 0.5;
      const rimR = r * 0.68;
      const pts = [
        new THREE.Vector2(rimR, -hw * 0.92),
        new THREE.Vector2(rimR + 0.028, -hw * 1.02),
        new THREE.Vector2(r - 0.015, -hw * 0.98),
        new THREE.Vector2(r, -hw * 0.76),
        new THREE.Vector2(r, hw * 0.76),
        new THREE.Vector2(r - 0.015, hw * 0.98),
        new THREE.Vector2(rimR + 0.028, hw * 1.02),
        new THREE.Vector2(rimR, hw * 0.92),
      ];
      const tire = trackGeo(new THREE.LatheGeometry(pts, 20));
      tire.rotateZ(Math.PI / 2);
      const lip = trackGeo(new THREE.TorusGeometry(rimR * 0.96, 0.014, 6, 18));
      lip.rotateY(Math.PI / 2);
      const spoke = trackGeo(new THREE.BoxGeometry(0.02, rimR * 0.92, r * 0.11));
      const hub = trackGeo(new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.28, w * 0.86, 10));
      hub.rotateZ(Math.PI / 2);
      const rotor = trackGeo(new THREE.CylinderGeometry(rimR * 0.66, rimR * 0.66, w * 0.16, 14));
      rotor.rotateZ(Math.PI / 2);
      wheelGeoCache.set(key, { tire, lip, spoke, hub, rotor });
    }
    return wheelGeoCache.get(key)!;
  };

  const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.3, 4.9));
  shadowGeo.rotateX(-Math.PI / 2);
  const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.095, 0.13));
  const mirrorStemGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.032, 0.04));
  const handleGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.032, 0.15));
  const grilleGeo = trackGeo(new THREE.BoxGeometry(1, 1, 0.06));
  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.048, 0.16, 10));
  exhaustGeo.rotateX(Math.PI / 2);
  const projectorGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10));
  projectorGeo.rotateX(Math.PI / 2);
  const antennaGeo = trackGeo(new THREE.ConeGeometry(0.035, 0.12, 4));
  const beamGeo = trackGeo(new THREE.ConeGeometry(1.15, 7.2, 12, 1, true));
  beamGeo.rotateX(Math.PI / 2);
  const rotorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.78, roughness: 0.36 }));

  const entries: TrafficMeshEntry[] = cars.map((car) => {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.03;
    shadow.scale.set(car.halfW / 0.88, 1, car.halfL / 2.1);
    root.add(shadow);

    const paintMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: car.colorHex,
        metalness: car.kind === 'sport' ? 0.72 : car.kind === 'truck' ? 0.28 : 0.48,
        roughness: car.kind === 'truck' ? 0.48 : 0.24,
        clearcoat: car.kind === 'truck' ? 0.35 : 0.92,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.25,
      }),
    );

    const headMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
    const tailMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xb91c1c }));

    const w = car.halfW * 2;
    const l = car.halfL * 2;
    const hw = car.halfW;
    const hl = car.halfL;

    // 1. Sculpted smooth lofted lower body + FLUSH tinted glass greenhouse + matching painted roof cap!
    const shells = getKindParts(car);
    const lowerMesh = new THREE.Mesh(shells.lower, paintMat);
    lowerMesh.castShadow = !isSoftwareGl;
    lowerMesh.receiveShadow = !isSoftwareGl;
    const glassMesh = new THREE.Mesh(shells.glass, glassMat);
    const roofMesh = new THREE.Mesh(shells.roof, car.kind === 'taxi' ? taxiYellowMat : paintMat);
    body.add(lowerMesh, glassMesh, roofMesh);

    const addSideMirrors = (yPos: number, zPos: number, xSpread: number) => {
      for (const s of [-1, 1]) {
        const stem = new THREE.Mesh(mirrorStemGeo, darkTrimMat);
        stem.position.set(s * (xSpread - 0.07), yPos - 0.02, zPos);
        const mir = new THREE.Mesh(mirrorGeo, car.kind === 'truck' ? darkTrimMat : paintMat);
        mir.position.set(s * xSpread, yPos, zPos);
        body.add(stem, mir);
      }
    };

    // Subtle 3D wheel-arch fender flares & door handles for crisp side-profile realism
    const archGeo = trackGeo(new THREE.TorusGeometry(car.wheelRadius * 1.18, 0.042, 6, 14, Math.PI));
    archGeo.rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
      for (const fz of [-car.halfL * 0.64, car.halfL * 0.64]) {
        const arch = new THREE.Mesh(archGeo, darkTrimMat);
        arch.position.set(s * (hw - 0.02), car.wheelRadius * 1.02, fz);
        body.add(arch);
      }
      if (car.kind !== 'truck') {
        const hY = car.kind === 'sport' ? 0.66 : car.kind === 'suv' || car.kind === 'micro' ? 1.0 : 0.78;
        const h1 = new THREE.Mesh(handleGeo, chromeMat);
        h1.position.set(s * (hw + 0.012), hY, 0.08);
        body.add(h1);
        if (car.kind !== 'sport') {
          const h2 = new THREE.Mesh(handleGeo, chromeMat);
          h2.position.set(s * (hw + 0.012), hY, hl * 0.44);
          body.add(h2);
        }
      }
    }

    // Shark-fin roof antenna on passenger vehicles
    if (car.kind !== 'truck') {
      const fin = new THREE.Mesh(antennaGeo, darkTrimMat);
      fin.scale.set(0.7, 1.0, 2.2);
      const antY = car.kind === 'micro' ? 2.08 : car.kind === 'suv' ? 1.86 : car.kind === 'sport' ? 1.24 : car.kind === 'taxi' ? 1.5 : 1.44;
      fin.position.set(0, antY, car.kind === 'micro' ? hl * 0.56 : hl * 0.34);
      body.add(fin);
    }

    // Flush subtle B-pillar dividers hugging the smoked glasshouse side walls
    if (car.kind !== 'truck') {
      const bpY = car.kind === 'micro' ? 1.48 : car.kind === 'suv' ? 1.38 : car.kind === 'sport' ? 0.94 : 1.1;
      const bpH = car.kind === 'micro' ? 0.62 : car.kind === 'suv' ? 0.52 : car.kind === 'sport' ? 0.32 : 0.38;
      const bpW = hw * (car.kind === 'sport' ? 0.7 : 0.8);
      for (const s of [-1, 1]) {
        const bPillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, bpH, 0.075)), darkTrimMat);
        bPillar.position.set(s * bpW, bpY, car.kind === 'micro' ? -0.15 : 0.14);
        bPillar.rotation.z = s * (car.kind === 'sport' ? 0.34 : car.kind === 'micro' ? 0.08 : 0.22);
        body.add(bPillar);
      }
    }

    // 2. Kind-specific authentic Kathmandu details — all snugly fitted to the lofted shells!
    if (car.kind === 'micro') {
      const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 1.02, 0.1, l * 0.86)), taxiYellowMat);
      stripe.position.set(0, 0.94, 0.02);
      const rack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.62, 0.06, l * 0.5)), darkTrimMat);
      rack.position.set(0, 2.06, 0.18);
      const bundle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.46, 0.18, l * 0.28)), tarpMat);
      bundle.position.set(0, 2.18, 0.26);
      addSideMirrors(1.16, -hl * 0.72, hw + 0.08);
      body.add(stripe, rack, bundle);
    } else if (car.kind === 'truck') {
      const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.8, 0.26, l * 0.96)), darkTrimMat);
      chassis.position.set(0, 0.48, 0.04);
      const bed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 1.02, 0.78, l * 0.62)), cargoWoodMat);
      bed.position.set(0, 1.04, hl * 0.34);
      const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 1.04, 0.1, l * 0.63)), paintMat);
      frame.position.set(0, 1.47, hl * 0.34);
      const cargoLoad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.9, 0.7, l * 0.5)), tarpMat);
      cargoLoad.position.set(0, 1.84, hl * 0.34);
      const roofBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.68, 0.22, 0.1)), taxiYellowMat);
      roofBoard.position.set(0, 2.26, -hl * 0.64);
      addSideMirrors(1.38, -hl * 0.78, hw + 0.1);
      body.add(chassis, bed, frame, cargoLoad, roofBoard);
    } else if (car.kind === 'suv') {
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.05, l * 0.42)), chromeMat);
        rail.position.set(s * (hw * 0.56), 1.84, 0.48);
        body.add(rail);
      }
      const spare = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.35, 0.35, 0.2, 16)), tireMat);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 1.08, hl + 0.08);
      const spareCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 14)), paintMat);
      spareCap.rotation.x = Math.PI / 2;
      spareCap.position.set(0, 1.08, hl + 0.08);
      const skid = new THREE.Mesh(grilleGeo, chromeMat);
      skid.scale.set(w * 0.56, 0.15, 1.4);
      skid.position.set(0, 0.38, -hl - 0.01);
      addSideMirrors(1.12, -hl * 0.28, hw + 0.07);
      body.add(spare, spareCap, skid);
    } else if (car.kind === 'taxi') {
      const sign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 0.12, 0.16)), taxiSignMat);
      sign.position.set(0, 1.52, 0.26);
      addSideMirrors(0.88, -hl * 0.24, hw + 0.06);
      body.add(sign);
    } else if (car.kind === 'sport') {
      const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.9, 0.045, 0.24)), darkTrimMat);
      wing.position.set(0, 1.04, hl * 0.86);
      for (const s of [-1, 1]) {
        const pylon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.22, 0.15)), darkTrimMat);
        pylon.position.set(s * (hw * 0.5), 0.92, hl * 0.84);
        body.add(pylon);
      }
      addSideMirrors(0.76, -hl * 0.22, hw + 0.06);
      body.add(wing);
    } else {
      addSideMirrors(0.88, -hl * 0.26, hw + 0.06);
    }

    // 3. Multi-slat grille, splitter, rear diffuser, twin exhausts, projector headlights & DRL strips
    const frontY = car.kind === 'truck' ? 0.76 : car.kind === 'sport' ? 0.44 : 0.58;
    const grilleH = car.kind === 'truck' ? 0.38 : 0.24;
    const grille = new THREE.Mesh(grilleGeo, darkTrimMat);
    grille.scale.set(w * 0.54, grilleH, 1.2);
    grille.position.set(0, frontY - 0.06, -hl - 0.01);
    body.add(grille);

    // 3 Horizontal chrome/trim slats inside the front grille
    for (let si = -1; si <= 1; si++) {
      const slat = new THREE.Mesh(grilleGeo, chromeMat);
      slat.scale.set(w * 0.5, 0.026, 1.42);
      slat.position.set(0, frontY - 0.06 + si * (grilleH * 0.3), -hl - 0.013);
      body.add(slat);
    }
    // Lower front splitter & rear diffuser lip
    const splitter = new THREE.Mesh(grilleGeo, darkTrimMat);
    splitter.scale.set(w * 0.86, 0.045, 2.2);
    splitter.position.set(0, car.kind === 'truck' ? 0.38 : 0.22, -hl - 0.02);
    const diffuser = new THREE.Mesh(grilleGeo, darkTrimMat);
    diffuser.scale.set(w * 0.78, 0.08, 1.8);
    diffuser.position.set(0, car.kind === 'truck' ? 0.42 : 0.26, hl + 0.015);
    const fPlate = new THREE.Mesh(grilleGeo, plateMat);
    fPlate.scale.set(0.38, 0.1, 1.5);
    fPlate.position.set(0, frontY - 0.22, -hl - 0.015);
    const rPlate = new THREE.Mesh(grilleGeo, plateMat);
    rPlate.scale.set(0.38, 0.1, 1.5);
    rPlate.position.set(0, frontY + 0.04, hl + 0.015);
    body.add(splitter, diffuser, fPlate, rPlate);

    const hlGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.11, 0.075));
    const drlStripGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.024, 0.09));
    const tlGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.11, 0.08));
    const glowSprites: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      // Headlamp housing + circular projector lens + crisp DRL strip
      const hlHousing = new THREE.Mesh(hlGeo, darkTrimMat);
      hlHousing.position.set(s * (w * 0.34), frontY + 0.04, -hl - 0.002);
      const proj = new THREE.Mesh(projectorGeo, headMat);
      proj.position.set(s * (w * 0.33), frontY + 0.045, -hl - 0.024);
      const drl = new THREE.Mesh(drlStripGeo, headMat);
      drl.position.set(s * (w * 0.34), frontY - 0.01, -hl - 0.02);
      const amber = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.09, 0.085)), amberMat);
      amber.position.set(s * (w * 0.44), frontY + 0.04, -hl + 0.01);
      const tlMesh = new THREE.Mesh(tlGeo, tailMat);
      tlMesh.position.set(s * (w * 0.33), frontY + 0.12, hl + 0.005);
      body.add(hlHousing, proj, drl, amber, tlMesh);

      // Chrome exhaust tip(s) under rear diffuser
      if (car.kind === 'sport' || car.kind === 'suv' || s > 0) {
        const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
        pipe.position.set(s * (w * 0.27), car.kind === 'truck' ? 0.42 : 0.25, hl + 0.03);
        body.add(pipe);
      }

      if (!isSoftwareGl) {
        const beam = new THREE.Mesh(beamGeo, lightBeamMat);
        beam.position.set(s * (w * 0.34), frontY - 0.04, -hl - 3.6);
        beam.visible = false;
        body.add(beam);
        glowSprites.push(beam);
      }
    }

    // 4. Multi-spoke alloy wheels with curved LatheGeometry tires, disc brake rotors & steering pivots!
    const parts = getWheelParts(car.wheelRadius);
    const frontPivots: THREE.Group[] = [];
    const spinWheels: THREE.Group[] = [];
    const wx = car.halfW - 0.06;
    const wzF = -car.halfL * 0.64;
    const wzR = car.halfL * 0.64;

    for (const [px, pz, isFront] of [
      [-wx, wzF, true],
      [wx, wzF, true],
      [-wx, wzR, false],
      [wx, wzR, false],
    ] as [number, number, boolean][]) {
      const pivot = new THREE.Group();
      pivot.position.set(px, car.wheelRadius, pz);
      const spinner = new THREE.Group();
      pivot.add(spinner);

      const tire = new THREE.Mesh(parts.tire, tireMat);
      tire.castShadow = !isSoftwareGl;
      const lip = new THREE.Mesh(parts.lip, rimMat);
      lip.position.x = (px < 0 ? -1 : 1) * (car.wheelRadius * 0.32);
      const hub = new THREE.Mesh(parts.hub, chromeMat);
      const rotor = new THREE.Mesh(parts.rotor, rotorMat);
      rotor.position.x = (px < 0 ? -1 : 1) * (car.wheelRadius * 0.08);
      spinner.add(tire, lip, hub, rotor);

      const spokes = car.kind === 'sport' ? 6 : 5;
      for (let s = 0; s < spokes; s++) {
        const sp = new THREE.Mesh(parts.spoke, rimMat);
        sp.position.x = (px < 0 ? -1 : 1) * (car.wheelRadius * 0.24);
        sp.rotation.x = (s / spokes) * Math.PI * 2;
        spinner.add(sp);
      }

      root.add(pivot);
      if (isFront) frontPivots.push(pivot);
      spinWheels.push(spinner);
    }

    group.add(root);
    return { root, body, frontPivots, spinWheels, tailMat, headMat, glowSprites };
  });

  const sync = (trafficCars: TrafficCar[], isNight: boolean) => {
    for (let i = 0; i < trafficCars.length; i++) {
      const c = trafficCars[i];
      const e = entries[i];
      if (!e) continue;
      e.root.position.set(c.x, c.y, c.z);
      e.root.rotation.order = 'YXZ';
      e.root.rotation.set(c.pitchRad, c.heading, c.rollRad);
      e.tailMat.color.setHex(c.brakeLight ? 0xff2238 : isNight ? 0xe11d48 : 0x991b1b);
      e.headMat.color.setHex(isNight ? 0xffffff : 0xf1f5f9);
      for (const gl of e.glowSprites) {
        gl.visible = isNight;
      }
      for (const fp of e.frontPivots) {
        fp.rotation.y = c.steerAngle;
      }
      for (const sw of e.spinWheels) {
        sw.rotation.x = -c.wheelSpin;
      }
    }
  };

  return {
    group,
    sync,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
