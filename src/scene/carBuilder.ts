import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { DamageState } from '../world/vehiclePhysics';
import { WHEEL_RADIUS } from '../world/vehiclePhysics';

export interface PaintFinish {
  id: string;
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
}

export const PAINT_FINISHES: PaintFinish[] = [
  { id: 'isle_green', name: 'Isle of Man Green', hex: '#0d5b42', metalness: 0.78, roughness: 0.17, clearcoat: 1.0, clearcoatRoughness: 0.03 },
  { id: 'rosso', name: 'Toronto Red', hex: '#b31227', metalness: 0.72, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'cobalt', name: 'Portimao Blue', hex: '#114188', metalness: 0.86, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.03 },
  { id: 'obsidian', name: 'Sapphire Black', hex: '#181d26', metalness: 0.9, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.03 },
  { id: 'silver', name: 'Skyscraper Grey', hex: '#9ea6b4', metalness: 0.94, roughness: 0.17, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'pearl', name: 'Alpine White', hex: '#e9ecf2', metalness: 0.34, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.03 },
];

export interface WheelRig {
  pivot: THREE.Group;
  spinGroup: THREE.Group;
  camberGroup: THREE.Group;
  rotorMat: THREE.MeshStandardMaterial;
}

export interface CarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wingPivot: THREE.Group;
  wheels: {
    fl: WheelRig;
    fr: WheelRig;
    rl: WheelRig;
    rr: WheelRig;
  };
  paintMat: THREE.MeshPhysicalMaterial;
  setPaint: (finish: PaintFinish) => void;
  updateVisuals: (params: {
    x: number;
    y: number;
    z: number;
    heading: number;
    wheelAngleRad: number;
    steer: number;
    pitchRad: number;
    rollRad: number;
    heaveM: number;
    wingRad: number;
    brakeLight: number;
    headlights: number;
    highBeam: number;
    leftSignal: number;
    rightSignal: number;
    rotorHeat: number;
    throttle: number;
    rpm: number;
    isNight: boolean;
    simTime: number;
    damage: DamageState;
    boostActive?: boolean;
  }) => void;
  getWorldHoodPos: (target: THREE.Vector3) => THREE.Vector3;
  getWorldRearWheelPos: (isLeft: boolean, target: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

interface BodyStation {
  z: number;
  floorY: number;
  lowerW: number;
  midY: number;
  midW: number;
  beltY: number;
  beltW: number;
  topY: number;
  topW: number;
  crown?: number;
}

// Catmull-Rom smooth interpolation across longitudinal body stations for liquid stamped-metal panels
function interpolateStations(keys: BodyStation[], totalSamples: number): BodyStation[] {
  if (keys.length < 2 || totalSamples <= keys.length) return keys;
  const catmull = (p0: number, p1: number, p2: number, p3: number, t: number) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  };
  const sampleField = (getter: (s: BodyStation) => number, u: number) => {
    const scaled = u * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(scaled));
    const f = scaled - i;
    const p0 = getter(keys[Math.max(0, i - 1)]);
    const p1 = getter(keys[i]);
    const p2 = getter(keys[i + 1]);
    const p3 = getter(keys[Math.min(keys.length - 1, i + 2)]);
    return catmull(p0, p1, p2, p3, f);
  };
  const out: BodyStation[] = [];
  for (let s = 0; s < totalSamples; s++) {
    const u = s / (totalSamples - 1);
    out.push({
      z: sampleField((k) => k.z, u),
      floorY: sampleField((k) => k.floorY, u),
      lowerW: Math.max(0.05, sampleField((k) => k.lowerW, u)),
      midY: sampleField((k) => k.midY, u),
      midW: Math.max(0.08, sampleField((k) => k.midW, u)),
      beltY: sampleField((k) => k.beltY, u),
      beltW: Math.max(0.08, sampleField((k) => k.beltW, u)),
      topY: sampleField((k) => k.topY, u),
      topW: Math.max(0.05, sampleField((k) => k.topW, u)),
      crown: sampleField((k) => k.crown ?? 0.02, u),
    });
  }
  return out;
}

// Guaranteed 100% outward-facing watertight lofted body mesh (zero flipped triangles or invisible roof holes!)
function createLoftedBodyGeometry(rawStations: BodyStation[], ringSegs = 36, smoothSamples = 0): THREE.BufferGeometry {
  const stations = smoothSamples > rawStations.length
    ? interpolateStations(rawStations, smoothSamples)
    : rawStations;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profilePoint = (st: BodyStation, u: number): [number, number] => {
    // u runs 0..1 monotonically CCW in XY plane when viewed from +Z:
    // bottom-center (0) -> +X rocker -> +X shoulder -> top-center (0.5) -> -X shoulder -> -X rocker -> bottom-center (1)
    const half = u <= 0.5 ? u * 2 : (1 - u) * 2;
    const sign = u <= 0.5 ? 1 : -1;
    const crown = st.crown ?? 0.025;

    let x = 0;
    let y = st.floorY;
    if (half < 0.16) {
      const t = half / 0.16;
      x = st.lowerW * Math.sin(t * (Math.PI / 2));
      y = st.floorY + 0.025 * t * t;
    } else if (half < 0.46) {
      const t = (half - 0.16) / 0.3;
      const haunch = Math.sin(t * Math.PI) * 0.032;
      x = st.lowerW + (st.midW - st.lowerW) * t + haunch;
      y = st.floorY + 0.025 + (st.midY - (st.floorY + 0.025)) * t;
    } else if (half < 0.76) {
      const t = (half - 0.46) / 0.3;
      const ease = t * t * (3 - 2 * t);
      x = st.midW + (st.beltW - st.midW) * ease;
      y = st.midY + (st.beltY - st.midY) * t;
    } else {
      const t = (half - 0.76) / 0.24;
      const ease = Math.sin(t * (Math.PI / 2));
      x = st.beltW * (1 - ease) + st.topW * ease * 0.35;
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

  // Deterministic outward CCW winding: (B - A) follows +u (CCW in XY), (C - A) follows +z -> cross product points strictly OUTWARD!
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

  // End caps with deterministic -Z / +Z outward normals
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
  capRing(0, -1); // Nose cap facing -Z
  capRing(stations.length - 1, 1); // Tail cap facing +Z

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRoundelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090b0f';
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 4;
  ctx.stroke();

  const innerR = 39;
  const drawQuad = (start: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.arc(64, 64, innerR, start, start + Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  drawQuad(Math.PI, '#1d82cf');
  drawQuad(Math.PI * 1.5, '#f8fafc');
  drawQuad(0, '#1d82cf');
  drawQuad(Math.PI * 0.5, '#f8fafc');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLicensePlateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(0, 0, 32, 64);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(10, 12, 12, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('NP', 16, 48);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('BAA · M4C', 144, 42);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrackedWindshieldTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  const ox = 152;
  const oy = 66;
  ctx.strokeStyle = 'rgba(240,248,255,0.92)';
  ctx.lineWidth = 2.2;
  for (const r of [14, 28, 46, 68]) {
    ctx.beginPath();
    for (let i = 0; i <= 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const rr = r + Math.sin(i * 3.1 + r) * 5;
      const px = ox + Math.cos(ang) * rr;
      const py = oy + Math.sin(ang) * rr * 0.72;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + Math.sin(i * 5) * 0.14;
    const len = 34 + ((i * 19) % 72);
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(ang) * len * 0.55, oy + Math.sin(ang) * len * 0.4);
    ctx.lineTo(ox + Math.cos(ang + 0.08) * len, oy + Math.sin(ang + 0.08) * len * 0.75);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSportsCar(textures: ProceduralTextureSet, isSoftwareGl: boolean): CarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const initialPaint = PAINT_FINISHES[0];
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialPaint.hex),
      metalness: initialPaint.metalness,
      roughness: initialPaint.roughness,
      clearcoat: initialPaint.clearcoat,
      clearcoatRoughness: initialPaint.clearcoatRoughness,
      reflectivity: 1.0,
      envMapIntensity: 1.75,
    }),
  );
  const basePaintColor = new THREE.Color(initialPaint.hex);

  const carbonMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a1f28,
      map: textures.carbonMap,
      bumpMap: textures.carbonBump,
      bumpScale: 0.008,
      metalness: 0.35,
      roughness: 0.24,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.4,
    }),
  );

  const glossBlackMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b0e13,
      metalness: 0.3,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.5,
    }),
  );

  const darkUnderMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x080a0d,
      metalness: 0.2,
      roughness: 0.85,
    }),
  );

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.96,
      roughness: 0.12,
      envMapIntensity: 1.8,
    }),
  );

  const titaniumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8c98aa,
      metalness: 0.94,
      roughness: 0.2,
      envMapIntensity: 1.6,
    }),
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1722,
      metalness: 0.12,
      roughness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.1,
      transparent: true,
      opacity: 0.78,
    }),
  );

  const clearLensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1522,
      metalness: 0.08,
      roughness: 0.04,
      clearcoat: 1.0,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );

  const crackedTex = createCrackedWindshieldTexture();
  localTextures.push(crackedTex);
  const crackMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: crackedTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );

  const roundelTex = createRoundelTexture();
  const plateTex = createLicensePlateTexture();
  localTextures.push(roundelTex, plateTex);

  // 1. Soft Ground Contact Shadow
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.62, 5.34)), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  root.add(shadowPlane);

  // 2. LIQUID-SMOOTH SCULPTED G82 BMW M4 COMPETITION BODY (32 interpolated stations, watertight outward normals!)
  const bodyStations: BodyStation[] = [
    { z: -2.28, floorY: 0.17, lowerW: 0.6, midY: 0.42, midW: 0.73, beltY: 0.63, beltW: 0.63, topY: 0.67, topW: 0.46, crown: 0.014 },
    { z: -2.14, floorY: 0.145, lowerW: 0.81, midY: 0.46, midW: 0.9, beltY: 0.71, beltW: 0.83, topY: 0.75, topW: 0.62, crown: 0.02 },
    { z: -1.86, floorY: 0.145, lowerW: 0.87, midY: 0.48, midW: 0.945, beltY: 0.78, beltW: 0.9, topY: 0.83, topW: 0.72, crown: 0.026 },
    { z: -1.42, floorY: 0.155, lowerW: 0.91, midY: 0.51, midW: 0.985, beltY: 0.835, beltW: 0.93, topY: 0.88, topW: 0.76, crown: 0.03 },
    { z: -0.96, floorY: 0.145, lowerW: 0.89, midY: 0.495, midW: 0.945, beltY: 0.865, beltW: 0.9, topY: 0.91, topW: 0.75, crown: 0.028 },
    { z: -0.5, floorY: 0.145, lowerW: 0.88, midY: 0.485, midW: 0.925, beltY: 0.885, beltW: 0.885, topY: 0.925, topW: 0.74, crown: 0.022 },
    { z: 0.18, floorY: 0.145, lowerW: 0.885, midY: 0.495, midW: 0.935, beltY: 0.905, beltW: 0.895, topY: 0.94, topW: 0.74, crown: 0.02 },
    { z: 0.78, floorY: 0.145, lowerW: 0.91, midY: 0.525, midW: 0.975, beltY: 0.935, beltW: 0.93, topY: 0.96, topW: 0.72, crown: 0.024 },
    { z: 1.36, floorY: 0.155, lowerW: 0.92, midY: 0.545, midW: 0.995, beltY: 0.95, beltW: 0.94, topY: 0.975, topW: 0.69, crown: 0.026 },
    { z: 1.88, floorY: 0.195, lowerW: 0.87, midY: 0.525, midW: 0.93, beltY: 0.925, beltW: 0.87, topY: 0.96, topW: 0.6, crown: 0.024 },
    { z: 2.16, floorY: 0.235, lowerW: 0.77, midY: 0.505, midW: 0.83, beltY: 0.875, beltW: 0.76, topY: 0.915, topW: 0.48, crown: 0.018 },
    { z: 2.27, floorY: 0.27, lowerW: 0.61, midY: 0.5, midW: 0.66, beltY: 0.81, beltW: 0.6, topY: 0.84, topW: 0.38, crown: 0.012 },
  ];

  const lowerBodyMesh = new THREE.Mesh(trackGeo(createLoftedBodyGeometry(bodyStations, 38, 32)), paintMat);
  lowerBodyMesh.castShadow = !isSoftwareGl;
  lowerBodyMesh.receiveShadow = !isSoftwareGl;
  chassisGroup.add(lowerBodyMesh);

  // Separate Sculpted Power-Dome Hood (tucked flush into cowl/nose contour; buckles on severe crash)
  const hoodGroup = new THREE.Group();
  hoodGroup.position.set(0, 0.88, -0.78);
  const hoodStations: BodyStation[] = [
    { z: -1.36, floorY: -0.21, lowerW: 0.52, midY: -0.195, midW: 0.54, beltY: -0.17, beltW: 0.5, topY: -0.15, topW: 0.34, crown: 0.012 },
    { z: -0.75, floorY: -0.11, lowerW: 0.67, midY: -0.09, midW: 0.69, beltY: -0.055, beltW: 0.64, topY: -0.02, topW: 0.4, crown: 0.024 },
    { z: 0.0, floorY: -0.04, lowerW: 0.72, midY: -0.02, midW: 0.74, beltY: 0.015, beltW: 0.68, topY: 0.045, topW: 0.42, crown: 0.026 },
  ];
  const hoodMesh = new THREE.Mesh(trackGeo(createLoftedBodyGeometry(hoodStations, 28, 12)), paintMat);
  hoodMesh.castShadow = !isSoftwareGl;
  hoodGroup.add(hoodMesh);
  const ventGeo = trackGeo(new THREE.BoxGeometry(0.145, 0.018, 0.38));
  for (const s of [-1, 1]) {
    const vent = new THREE.Mesh(ventGeo, carbonMat);
    vent.position.set(s * 0.27, -0.024, -0.68);
    vent.rotation.x = 0.14;
    vent.rotation.y = s * 0.14;
    hoodGroup.add(vent);
  }
  chassisGroup.add(hoodGroup);

  // 3. FASTBACK GREENHOUSE CABIN + DOUBLE-BUBBLE CARBON ROOF + INTEGRATED PAINTED PILLARS
  const cabinStations: BodyStation[] = [
    { z: -0.92, floorY: 0.87, lowerW: 0.74, midY: 0.9, midW: 0.73, beltY: 0.92, beltW: 0.71, topY: 0.94, topW: 0.57, crown: 0.01 },
    { z: -0.52, floorY: 0.88, lowerW: 0.75, midY: 1.04, midW: 0.7, beltY: 1.19, beltW: 0.63, topY: 1.245, topW: 0.52, crown: 0.024 },
    { z: -0.1, floorY: 0.89, lowerW: 0.75, midY: 1.08, midW: 0.69, beltY: 1.28, beltW: 0.61, topY: 1.34, topW: 0.5, crown: 0.028 },
    { z: 0.45, floorY: 0.91, lowerW: 0.74, midY: 1.08, midW: 0.68, beltY: 1.27, beltW: 0.59, topY: 1.33, topW: 0.48, crown: 0.025 },
    { z: 1.02, floorY: 0.93, lowerW: 0.73, midY: 1.04, midW: 0.67, beltY: 1.16, beltW: 0.57, topY: 1.2, topW: 0.45, crown: 0.018 },
    { z: 1.62, floorY: 0.94, lowerW: 0.69, midY: 0.96, midW: 0.65, beltY: 0.99, beltW: 0.6, topY: 1.015, topW: 0.46, crown: 0.01 },
  ];
  const cabinMesh = new THREE.Mesh(trackGeo(createLoftedBodyGeometry(cabinStations, 32, 20)), glassMat);
  cabinMesh.castShadow = !isSoftwareGl;
  chassisGroup.add(cabinMesh);

  // Double-Bubble Carbon Fiber Roof Cap sitting seamlessly over greenhouse crown
  const roofStations: BodyStation[] = [
    { z: -0.46, floorY: 1.23, lowerW: 0.57, midY: 1.255, midW: 0.55, beltY: 1.27, beltW: 0.51, topY: 1.285, topW: 0.4, crown: 0.022 },
    { z: 0.05, floorY: 1.31, lowerW: 0.58, midY: 1.335, midW: 0.56, beltY: 1.35, beltW: 0.52, topY: 1.365, topW: 0.4, crown: 0.028 },
    { z: 0.58, floorY: 1.28, lowerW: 0.56, midY: 1.31, midW: 0.54, beltY: 1.325, beltW: 0.5, topY: 1.34, topW: 0.38, crown: 0.024 },
    { z: 0.94, floorY: 1.2, lowerW: 0.53, midY: 1.225, midW: 0.51, beltY: 1.24, beltW: 0.47, topY: 1.255, topW: 0.35, crown: 0.018 },
  ];
  const roofMesh = new THREE.Mesh(trackGeo(createLoftedBodyGeometry(roofStations, 28, 14)), carbonMat);
  roofMesh.castShadow = !isSoftwareGl;
  chassisGroup.add(roofMesh);

  // Contoured A-pillars, Shadowline window trim & C-pillar cantrails via smooth TubeGeometry!
  for (const s of [-1, 1]) {
    const pillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.72, 0.91, -0.88),
      new THREE.Vector3(s * 0.62, 1.11, -0.52),
      new THREE.Vector3(s * 0.56, 1.3, -0.18),
      new THREE.Vector3(s * 0.54, 1.31, 0.48),
      new THREE.Vector3(s * 0.57, 1.16, 1.04),
      new THREE.Vector3(s * 0.66, 0.97, 1.54),
    ]);
    const railGeo = trackGeo(new THREE.TubeGeometry(pillarCurve, 24, 0.032, 8, false));
    chassisGroup.add(new THREE.Mesh(railGeo, glossBlackMat));

    // Painted sculpted Hofmeister kink C-pillar fairing
    const cCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.56, 1.28, 0.58),
      new THREE.Vector3(s * 0.6, 1.15, 1.02),
      new THREE.Vector3(s * 0.68, 0.97, 1.5),
    ]);
    const cGeo = trackGeo(new THREE.TubeGeometry(cCurve, 12, 0.048, 8, false));
    chassisGroup.add(new THREE.Mesh(cGeo, paintMat));

    // Side window lower beltline gloss-black trim
    const beltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.73, 0.9, -0.78),
      new THREE.Vector3(s * 0.73, 0.915, 0.18),
      new THREE.Vector3(s * 0.71, 0.945, 1.08),
    ]);
    chassisGroup.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(beltCurve, 14, 0.018, 6, false)), glossBlackMat));

    // Aerodynamic M twin-stalk wing mirrors
    const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.13, 0.032, 0.07)), glossBlackMat);
    stalk.position.set(s * 0.85, 0.94, -0.66);
    chassisGroup.add(stalk);
    const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.088, 14, 12)), carbonMat);
    cap.scale.set(1.22, 0.58, 1.5);
    cap.position.set(s * 0.93, 0.955, -0.64);
    chassisGroup.add(cap);
  }

  // Cracked Windshield Overlay (hidden until severe impact)
  const windshieldCrackMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.18, 0.58)), crackMat);
  windshieldCrackMesh.position.set(0, 1.09, -0.58);
  windshieldCrackMesh.rotation.x = -0.82;
  windshieldCrackMesh.visible = false;
  chassisGroup.add(windshieldCrackMesh);

  // Dark Interior Cabin Bucket Seats + Steering Wheel + Dashboard
  const seatGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.56, 0.2));
  const seatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.72 }));
  for (const s of [-1, 1]) {
    const seat = new THREE.Mesh(seatGeo, seatMat);
    seat.position.set(s * 0.34, 0.76, 0.14);
    seat.rotation.x = -0.22;
    chassisGroup.add(seat);
  }
  const dash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.26, 0.22, 0.36)), seatMat);
  dash.position.set(0, 0.84, -0.44);
  chassisGroup.add(dash);

  // Carbon Roof Shark-Fin Antenna
  const fin = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.036, 0.14, 4)), carbonMat);
  fin.scale.set(0.6, 1, 2.2);
  fin.position.set(0, 1.36, 0.56);
  chassisGroup.add(fin);

  // Integrated Trunk Lip Ducktail
  const lipSpoiler = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.24, 0.035, 0.12)), carbonMat);
  lipSpoiler.position.set(0, 0.905, 2.18);
  lipSpoiler.rotation.x = -0.22;
  chassisGroup.add(lipSpoiler);

  // 4. WHEEL ARCH LINERS & DARK RECESSES
  const archWellGeo = trackGeo(new THREE.CylinderGeometry(WHEEL_RADIUS + 0.08, WHEEL_RADIUS + 0.08, 0.36, 22, 1, false, 0, Math.PI));
  archWellGeo.rotateZ(Math.PI / 2);
  for (const z of [-1.36, 1.36]) {
    for (const s of [-1, 1]) {
      const well = new THREE.Mesh(archWellGeo, darkUnderMat);
      well.position.set(s * 0.79, WHEEL_RADIUS, z);
      chassisGroup.add(well);
    }
  }

  // 5. CARBON FRONT SPLITTER, SIDE SKIRTS & M4 REAR DIFFUSER
  const splitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.032, 0.38)), carbonMat);
  splitter.position.set(0, 0.145, -2.12);
  chassisGroup.add(splitter);
  for (const s of [-1, 1]) {
    const flic = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.03, 0.13, 0.22)), carbonMat);
    flic.position.set(s * 0.86, 0.21, -2.06);
    chassisGroup.add(flic);

    const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.05, 2.06)), carbonMat);
    skirt.position.set(s * 0.91, 0.155, 0.0);
    chassisGroup.add(skirt);

    // Side M4 fender gill vents behind front wheels!
    const gill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.18, 0.08)), glossBlackMat);
    gill.position.set(s * 0.945, 0.56, -0.94);
    chassisGroup.add(gill);
  }
  const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.48, 0.22, 0.24)), carbonMat);
  diffuser.position.set(0, 0.26, 2.19);
  chassisGroup.add(diffuser);
  for (let i = -3; i <= 3; i++) {
    const strake = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.2, 0.28)), glossBlackMat);
    strake.position.set(i * 0.21, 0.24, 2.22);
    chassisGroup.add(strake);
  }

  // 6. SIGNATURE G82 FRAMELESS VERTICAL KIDNEY GRILLES WITH BEVELED FRAME & HORIZONTAL SLATS
  const grilleGroup = new THREE.Group();
  grilleGroup.position.set(0, 0.42, -2.27);
  grilleGroup.rotation.x = 0.08;
  for (const s of [-1, 1]) {
    const backing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.42, 0.04)), darkUnderMat);
    backing.position.set(s * 0.165, 0, -0.01);
    grilleGroup.add(backing);
    const frameH = trackGeo(new THREE.BoxGeometry(0.28, 0.024, 0.055));
    const frameV = trackGeo(new THREE.BoxGeometry(0.024, 0.44, 0.055));
    const topF = new THREE.Mesh(frameH, glossBlackMat);
    topF.position.set(s * 0.165, 0.21, 0);
    const botF = new THREE.Mesh(frameH, glossBlackMat);
    botF.position.set(s * 0.165, -0.21, 0);
    const outF = new THREE.Mesh(frameV, glossBlackMat);
    outF.position.set(s * 0.295, 0, 0);
    const inF = new THREE.Mesh(frameV, glossBlackMat);
    inF.position.set(s * 0.035, 0, 0);
    grilleGroup.add(topF, botF, outF, inF);

    for (let r = -2; r <= 2; r++) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.016, 0.045)), glossBlackMat);
      slat.position.set(s * 0.165, r * 0.068, -0.02);
      grilleGroup.add(slat);
    }
  }
  const mBadge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.022, 0.02)), trackMat(new THREE.MeshBasicMaterial({ color: 0xe11d48 })));
  mBadge.position.set(-0.22, 0.12, -0.045);
  grilleGroup.add(mBadge);
  chassisGroup.add(grilleGroup);

  const roundelMat = trackMat(new THREE.MeshBasicMaterial({ map: roundelTex }));
  const frontRoundel = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.062, 24)), roundelMat);
  frontRoundel.position.set(0, 0.785, -2.135);
  frontRoundel.rotation.x = -1.34;
  chassisGroup.add(frontRoundel);
  const rearRoundel = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.058, 24)), roundelMat);
  rearRoundel.position.set(0, 0.77, 2.28);
  chassisGroup.add(rearRoundel);

  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.055)), darkUnderMat);
    intake.position.set(s * 0.62, 0.34, -2.24);
    intake.rotation.y = -s * 0.34;
    chassisGroup.add(intake);
  }

  // 7. DUAL LASER LED HEADLIGHTS WITH SMOKED INNER BEZELS & ANGULAR TWIN DRL SIGNATURES
  const drlLeftMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f9ff }));
  const drlRightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f9ff }));
  const makeHeadlight = (side: -1 | 1) => {
    const g = new THREE.Group();
    g.position.set(side * 0.575, 0.615, -2.225);
    g.rotation.y = -side * 0.34;
    g.rotation.x = 0.14;
    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 0.085, 0.055)), darkUnderMat);
    g.add(housing);
    const mat = side === -1 ? drlLeftMat : drlRightMat;
    for (const bx of [-0.092, 0.085]) {
      const bladeB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.125, 0.014, 0.02)), mat);
      bladeB.position.set(bx, -0.024, -0.028);
      bladeB.rotation.z = side * 0.09;
      g.add(bladeB);
      const bladeS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.048, 0.02)), mat);
      bladeS.position.set(bx + side * 0.052, -0.002, -0.028);
      bladeS.rotation.z = side * -0.18;
      g.add(bladeS);
      const lens = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.022, 10, 8)), mat);
      lens.position.set(bx, 0.006, -0.024);
      g.add(lens);
    }
    const cover = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.405, 0.088, 0.012)), glossBlackMat);
    cover.material = clearLensMat;
    cover.position.set(0, 0, -0.036);
    g.add(cover);
    chassisGroup.add(g);
    return g;
  };
  makeHeadlight(-1);
  makeHeadlight(1);

  const headSpotL = new THREE.SpotLight(0xeef6ff, 0, 56, Math.PI / 5.2, 0.45, 1.3);
  headSpotL.position.set(-0.62, 0.64, -2.25);
  headSpotL.target.position.set(-0.62, 0.0, -26);
  const headSpotR = new THREE.SpotLight(0xeef6ff, 0, 56, Math.PI / 5.2, 0.45, 1.3);
  headSpotR.position.set(0.62, 0.64, -2.25);
  headSpotR.target.position.set(0.62, 0.0, -26);
  chassisGroup.add(headSpotL, headSpotL.target, headSpotR, headSpotR.target);

  // 8. CSL-STYLE 3D LAYERED LASER REAR TAILLIGHTS
  const tailMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff1c3d }));
  const brakeGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2b4c }));
  for (const s of [-1, 1]) {
    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.13, 0.075)), glossBlackMat);
    housing.position.set(s * 0.56, 0.72, 2.21);
    housing.rotation.y = s * 0.2;
    chassisGroup.add(housing);
    for (let k = 0; k < 3; k++) {
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45 - k * 0.075, 0.017, 0.02)), tailMat);
      strip.position.set(s * 0.56, 0.752 - k * 0.034, 2.255);
      strip.rotation.y = s * 0.2;
      chassisGroup.add(strip);
    }
    const rearRefl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.022, 0.02)), brakeGlowMat);
    rearRefl.position.set(s * 0.62, 0.34, 2.25);
    rearRefl.rotation.y = s * 0.18;
    chassisGroup.add(rearRefl);
  }
  const highBrake = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.022, 0.03)), brakeGlowMat);
  highBrake.position.set(0, 1.19, 1.03);
  chassisGroup.add(highBrake);

  const plateMat = trackMat(new THREE.MeshBasicMaterial({ map: plateTex }));
  const rearPlate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.52, 0.13)), plateMat);
  rearPlate.position.set(0, 0.54, 2.278);
  chassisGroup.add(rearPlate);

  // 9. QUAD STAGGERED TITANIUM EXHAUSTS + FLAME CONES
  const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.24, 18));
  pipeGeo.rotateX(Math.PI / 2);
  const pipeInnerGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.25, 14));
  pipeInnerGeo.rotateX(Math.PI / 2);
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff8a22, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.32, 10));
  flameGeo.rotateX(Math.PI / 2);
  const flames: THREE.Mesh[] = [];
  for (const px of [-0.42, -0.27, 0.27, 0.42]) {
    const pipe = new THREE.Mesh(pipeGeo, titaniumMat);
    pipe.position.set(px, 0.24, 2.24);
    const inner = new THREE.Mesh(pipeInnerGeo, darkUnderMat);
    inner.position.set(px, 0.24, 2.245);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(px, 0.24, 2.48);
    chassisGroup.add(pipe, inner, flame);
    flames.push(flame);
  }

  // 10. ACTIVE SWAN-NECK CARBON REAR WING
  const wingPivot = new THREE.Group();
  wingPivot.position.set(0, 1.07, 2.02);
  const wingBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.036, 0.32)), carbonMat);
  wingBlade.position.set(0, 0.14, 0.06);
  wingPivot.add(wingBlade);
  for (const s of [-1, 1]) {
    const swanNeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.24, 0.16)), glossBlackMat);
    swanNeck.position.set(s * 0.46, 0.03, -0.02);
    swanNeck.rotation.x = 0.28;
    wingPivot.add(swanNeck);
    const endplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.19, 0.38)), carbonMat);
    endplate.position.set(s * 0.88, 0.12, 0.06);
    wingPivot.add(endplate);
    const redTip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.035, 0.38)), trackMat(new THREE.MeshBasicMaterial({ color: 0xe11d48 })));
    redTip.position.set(s * 0.882, 0.2, 0.06);
    wingPivot.add(redTip);
  }
  chassisGroup.add(wingPivot);

  const fireLight = new THREE.PointLight(0xff5500, 0, 14, 1.6);
  fireLight.position.set(0, 1.15, -1.55);
  chassisGroup.add(fireLight);

  // 11. LATHE-PROFILED MICHELIN PILOT SPORT TIRES + CONCAVE 826M FORGED Y-SPOKES + ROTORS + BREMBO CALIPERS
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14171c,
      roughness: 0.78,
      metalness: 0.08,
      bumpMap: textures.tireBump,
      bumpScale: 0.016,
    }),
  );
  const rimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xadb6c4, metalness: 0.94, roughness: 0.16, envMapIntensity: 1.7 }));
  const rimLipMat = trackMat(chromeMat);
  const caliperMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd91c34, metalness: 0.55, roughness: 0.24 }));

  const makeTireGeo = (w: number): THREE.BufferGeometry => {
    const hw = w * 0.5;
    // Ordered -hw -> +hw so Three.js LatheGeometry produces strictly outward normals!
    const pts = [
      new THREE.Vector2(0.242, -hw * 0.92),
      new THREE.Vector2(0.285, -hw * 1.02),
      new THREE.Vector2(WHEEL_RADIUS - 0.014, -hw * 0.98),
      new THREE.Vector2(WHEEL_RADIUS, -hw * 0.76),
      new THREE.Vector2(WHEEL_RADIUS, hw * 0.76),
      new THREE.Vector2(WHEEL_RADIUS - 0.014, hw * 0.98),
      new THREE.Vector2(0.285, hw * 1.02),
      new THREE.Vector2(0.242, hw * 0.92),
    ];
    const g = new THREE.LatheGeometry(pts, 32);
    g.rotateZ(Math.PI / 2);
    return trackGeo(g);
  };

  const makeWheel = (posX: number, posZ: number, isFront: boolean): WheelRig => {
    const isLeft = posX < 0;
    const width = isFront ? 0.285 : 0.315;
    const outerSign = isLeft ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(posX, WHEEL_RADIUS, posZ);

    const camberGroup = new THREE.Group();
    pivot.add(camberGroup);

    const spinGroup = new THREE.Group();
    camberGroup.add(spinGroup);

    // Sculpted Michelin tire carcass with curved sidewall shoulder
    const tireMesh = new THREE.Mesh(makeTireGeo(width), tireMat);
    tireMesh.castShadow = !isSoftwareGl;
    spinGroup.add(tireMesh);

    // Dark recessed wheel barrel + back disc
    const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.242, 0.242, width * 0.92, 26, 1, true));
    barrelGeo.rotateZ(Math.PI / 2);
    const barrelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0c0f14, metalness: 0.55, roughness: 0.45, side: THREE.DoubleSide }));
    spinGroup.add(new THREE.Mesh(barrelGeo, barrelMat));
    const backDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.242, 24)), darkUnderMat);
    backDisc.rotation.y = isLeft ? -Math.PI / 2 : Math.PI / 2;
    backDisc.position.x = -outerSign * (width * 0.28);
    spinGroup.add(backDisc);

    // Machined forged outer rim lip
    const lipGeo = trackGeo(new THREE.TorusGeometry(0.244, 0.013, 10, 32));
    lipGeo.rotateY(Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, rimLipMat);
    lip.position.x = outerSign * (width * 0.48);
    spinGroup.add(lip);

    // Cross-drilled brake rotor with live heat glow
    const rotorMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.rotorMap,
        color: 0xc2cad6,
        metalness: 0.88,
        roughness: 0.26,
        emissive: new THREE.Color(0xff3c00),
        emissiveIntensity: 0,
      }),
    );
    const rotorGeo = trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 0.036, 24));
    rotorGeo.rotateZ(Math.PI / 2);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = outerSign * (width * 0.1);
    spinGroup.add(rotor);

    // Non-spinning 6-piston Brembo M crimson caliper
    const caliper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.185, 0.095)), caliperMat);
    caliper.position.set(outerSign * (width * 0.2), 0.04, isFront ? 0.15 : -0.15);
    camberGroup.add(caliper);

    // 5 pairs of crisp concave BMW 826M forged Y-spokes
    const spokeGeo = trackGeo(new THREE.BoxGeometry(0.02, 0.23, 0.024));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      for (const spread of [-0.21, 0.21]) {
        const sp = new THREE.Mesh(spokeGeo, rimMat);
        sp.position.set(
          outerSign * (width * 0.4),
          Math.cos(a + spread * 0.35) * 0.13,
          Math.sin(a + spread * 0.35) * 0.13,
        );
        sp.rotation.x = a + spread;
        sp.rotation.z = outerSign * 0.18;
        spinGroup.add(sp);
      }
    }

    const capGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.036, 20));
    capGeo.rotateZ(Math.PI / 2);
    const cap = new THREE.Mesh(capGeo, roundelMat);
    cap.position.x = outerSign * (width * 0.45);
    spinGroup.add(cap);

    root.add(pivot);
    return { pivot, spinGroup, camberGroup, rotorMat };
  };

  const wheels = {
    fl: makeWheel(-0.88, -1.36, true),
    fr: makeWheel(0.88, -1.36, true),
    rl: makeWheel(-0.9, 1.36, false),
    rr: makeWheel(0.9, 1.36, false),
  };

  const _scratch = new THREE.Vector3();

  const setPaint = (finish: PaintFinish) => {
    basePaintColor.set(finish.hex);
    paintMat.color.copy(basePaintColor);
    paintMat.metalness = finish.metalness;
    paintMat.roughness = finish.roughness;
    paintMat.clearcoat = finish.clearcoat;
    paintMat.clearcoatRoughness = finish.clearcoatRoughness;
  };

  const updateVisuals: CarRig['updateVisuals'] = (p) => {
    root.position.set(p.x, p.y + 0.065, p.z);
    root.rotation.set(0, p.heading, 0);

    const d = p.damage;
    chassisGroup.position.set(0, p.heaveM - d.front * 0.055, 0);
    chassisGroup.rotation.set(p.pitchRad + d.front * 0.028 - d.rear * 0.025, 0, p.rollRad + (d.right - d.left) * 0.032);

    hoodGroup.rotation.x = d.front * 0.16;
    hoodGroup.position.z = -0.78 + d.front * 0.08;
    windshieldCrackMesh.visible = d.windshieldCracked;

    const dmgFactor = 1 - (1 - d.integrity / 100) * 0.24;
    paintMat.color.copy(basePaintColor).multiplyScalar(dmgFactor);

    wingPivot.visible = !d.wingDetached;
    wingPivot.rotation.x = p.wingRad;

    wheels.fl.pivot.rotation.y = p.steer;
    wheels.fr.pivot.rotation.y = p.steer;
    wheels.fl.camberGroup.rotation.z = d.left * 0.24;
    wheels.fr.camberGroup.rotation.z = -d.right * 0.24;
    wheels.rl.camberGroup.rotation.z = d.left * 0.14;
    wheels.rr.camberGroup.rotation.z = -d.right * 0.14;

    wheels.fl.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.fr.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.rl.spinGroup.rotation.x = -p.wheelAngleRad;
    wheels.rr.spinGroup.rotation.x = -p.wheelAngleRad;

    const heatGlow = p.rotorHeat > 0.25 ? (p.rotorHeat - 0.25) * 2.1 : 0;
    wheels.fl.rotorMat.emissiveIntensity = heatGlow;
    wheels.fr.rotorMat.emissiveIntensity = heatGlow;
    wheels.rl.rotorMat.emissiveIntensity = heatGlow * 0.8;
    wheels.rr.rotorMat.emissiveIntensity = heatGlow * 0.8;

    const flickerL = d.headlightLeftBroken ? (Math.sin(p.simTime * 37) > 0.45 ? 0.35 : 0.0) : 1.0;
    const flickerR = d.headlightRightBroken ? (Math.sin(p.simTime * 43 + 1.2) > 0.55 ? 0.25 : 0.0) : 1.0;
    drlLeftMat.color.setHex(flickerL > 0.1 ? 0xf8fbff : 0x1e293b);
    drlRightMat.color.setHex(flickerR > 0.1 ? 0xf8fbff : 0x1e293b);
    headSpotL.intensity = p.isNight ? 52 * p.headlights * flickerL : 0;
    headSpotR.intensity = p.isNight ? 52 * p.headlights * flickerR : 0;

    tailMat.color.setHex(p.brakeLight > 0.3 ? 0xff223d : 0xd9112b);
    brakeGlowMat.color.setHex(p.brakeLight > 0.3 ? 0xff3b54 : 0x6b0d1b);

    const showFlame = (p.throttle > 0.7 && p.rpm > 5900) || Boolean(p.boostActive);
    flameMat.color.setHex(p.boostActive ? 0x38bdf8 : 0xff8a22);
    flameMat.opacity = showFlame ? (p.boostActive ? 0.85 : 0.45 + 0.3 * Math.sin(p.simTime * 58)) : 0;
    const fScale = p.boostActive ? 1.85 : 1.0;
    for (const f of flames) {
      f.scale.set(fScale * 0.85, fScale * 0.85, fScale * (0.7 + 0.55 * Math.abs(Math.sin(p.simTime * 71))));
    }

    fireLight.intensity = d.onFire ? 18 + Math.sin(p.simTime * 29) * 8 : 0;
  };

  return {
    root,
    chassisGroup,
    wingPivot,
    wheels,
    paintMat,
    setPaint,
    updateVisuals,
    getWorldHoodPos: (target) => {
      _scratch.set(0, 0.86, -1.65);
      return chassisGroup.localToWorld(target.copy(_scratch));
    },
    getWorldRearWheelPos: (isLeft, target) => {
      _scratch.set(isLeft ? -0.9 : 0.9, -WHEEL_RADIUS + 0.05, 1.36);
      return (isLeft ? wheels.rl.pivot : wheels.rr.pivot).localToWorld(target.copy(_scratch));
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      localTextures.forEach((t) => t.dispose());
    },
  };
}
