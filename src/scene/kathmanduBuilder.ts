import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { ENV_PRESETS, type EnvMode } from './environmentBuilder';
import {
  buildKathmanduLayout,
  HILL_CENTER_X,
  HILL_CENTER_Z,
  HILL_PATCH_SEGS,
  HILL_PATCH_SIZE,
  HILL_RADIUS,
  hillPatchVertexHeight,
  isOnDrivableRoad,
  KATHMANDU_GANTRIES,
  KATHMANDU_ROADS,
  MAIN_ROAD_WIDTH,
  OUTER_RING_RADIUS,
  rawTerrainHeightAt,
  RING_ROAD_RADIUS,
  ROAD_SURFACE_OFFSET,
  TERRAIN_SEGS,
  TERRAIN_SIZE,
  terrainHeightAt,
  type BoxCollider,
  type CircleCollider,
  type LampSpot,
  type RoadSegment,
} from '../world/kathmanduMap';
import {
  buildBoulderGeo,
  buildBroadleafCanopyGeo,
  buildBroadleafTrunkGeo,
  buildEagleParts,
  buildHipRoofGeo,
  buildLampParts,
  buildPagodaRoofGeo,
  buildPassengerJetGroup,
  buildPineBoughsGeo,
  buildPineTrunkGeo,
  buildShrubGeo,
  buildStupaSpireGeo,
  buildTrafficSignalGroup,
  buildTrussGantryStructure,
} from './worldModels3D';
import type { CrashEvent } from '../world/vehiclePhysics';

export interface KathmanduWorldRig {
  group: THREE.Group;
  circleColliders: CircleCollider[];
  boxColliders: BoxCollider[];
  setMode: (mode: EnvMode) => void;
  addSkidmark: (x: number, y: number, z: number, heading: number, intensity: number) => void;
  clearSkidmarks: () => void;
  spawnCrashSparks: (crash: CrashEvent) => void;
  spawnCrashDebris: (crash: CrashEvent, carVx: number, carVz: number) => void;
  knockPole: (propIndex: number, carVx: number, carVz: number) => void;
  spawnFlyingWing: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  resetPoles: () => void;
  clearDebris: () => void;
  updateFx: (params: {
    dt: number;
    simTime?: number;
    speedMs: number;
    isDrifting: boolean;
    smoking: boolean;
    onFire: boolean;
    carX: number;
    carY: number;
    carZ: number;
    rlWorld: THREE.Vector3;
    rrWorld: THREE.Vector3;
    hoodWorld: THREE.Vector3;
  }) => void;
  dispose: () => void;
}

const MAX_SKIDS = 280;
const MAX_SMOKE = 130;
const MAX_SPARKS = 140;
const MAX_DEBRIS = 96;
const MAX_FIRE = 42;
const RAIN_COUNT = 520;

interface DynamicPole {
  spot: LampSpot;
  group: THREE.Group;
  broken: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
}

interface DebrisPiece {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
}

function makeGantryTexture(title: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = title.includes('TIA') ? '#0c4a6e' : '#0f5132';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 62);
  ctx.fillStyle = '#fde68a';
  ctx.font = '600 21px sans-serif';
  ctx.fillText(sub, 256, 98);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRunwayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b1f26';
  ctx.fillRect(0, 0, 512, 512);
  const g = ctx.createLinearGradient(120, 0, 392, 0);
  g.addColorStop(0, 'rgba(8,10,12,0)');
  g.addColorStop(0.5, 'rgba(8,10,12,0.55)');
  g.addColorStop(1, 'rgba(8,10,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(120, 0, 272, 512);
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(18, 0, 12, 512);
  ctx.fillRect(482, 0, 12, 512);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(249, 28, 14, 160);
  ctx.fillRect(249, 290, 14, 160);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  return tex;
}

// Multi-octave alpine ridge & couloir fractal for seamless 360° Himalayan peaks (zero ang=0 cliff step!)
function ridgedHimalayaHeight(ang: number, radialFrac: number): number {
  const env = Math.sin(radialFrac * Math.PI);
  const profile = Math.pow(Math.max(0, env), 0.85);
  const f1 = 1 - Math.abs(Math.sin(ang * 6.0 + 0.35 + Math.sin(radialFrac * 2.4) * 0.25));
  const f2 = 1 - Math.abs(Math.sin(ang * 13.0 - 1.15 + radialFrac * 2.6));
  const f3 = 1 - Math.abs(Math.sin(ang * 23.0 + radialFrac * 4.4));
  const f4 = 1 - Math.abs(Math.cos(ang * 37.0 - radialFrac * 7.2));
  const f5 = Math.abs(Math.sin(ang * 57.0 + radialFrac * 11.0)) * 0.05;
  const ridge = Math.pow(Math.max(0, f1 * 0.44 + f2 * 0.27 + f3 * 0.16 + f4 * 0.1 + f5), 1.48);
  // Smooth continuous north-to-south height modulation (tallest snow peaks in the north, zero seams!)
  const northHeight = 445 + 175 * Math.max(-1, Math.min(1, -Math.sin(ang)));
  return Math.max(-28, profile * (80 + ridge * northHeight) - 28);
}

export function buildKathmanduWorld(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): KathmanduWorldRig {
  const group = new THREE.Group();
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

  const layout = buildKathmanduLayout();

  // 1. GIANT SKY DOME (radius 1950m)
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(ENV_PRESETS.golden.skyTop) },
        uMidColor: { value: new THREE.Color(ENV_PRESETS.golden.skyMid) },
        uHorizonColor: { value: new THREE.Color(ENV_PRESETS.golden.skyHorizon) },
        uSunDir: { value: new THREE.Vector3(...ENV_PRESETS.golden.sunPos).normalize() },
        uSunColor: { value: new THREE.Color(ENV_PRESETS.golden.sunColor) },
        uSunPower: { value: 1.15 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunPower;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 lower = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
          vec3 col = mix(lower, uTopColor, smoothstep(0.16, 0.72, h));
          float sunAmt = max(dot(dir, uSunDir), 0.0);
          col += uSunColor * pow(sunAmt, 14.0) * 0.42 * uSunPower;
          col += uSunColor * pow(sunAmt, 240.0) * 1.45 * uSunPower;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  group.add(new THREE.Mesh(trackGeo(new THREE.SphereGeometry(4200, 32, 18)), skyMat));

  // 2. EXACT 4.8km × 4.8km TERRAIN MESH (shared TERRAIN_SIZE/SEGS with physics barycentric sampler!)
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGS, TERRAIN_SEGS));
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    tPos.setY(i, rawTerrainHeightAt(tPos.getX(i), tPos.getZ(i)));
  }
  terrainGeo.computeVertexNormals();

  // Smooth continuous elevation + slope-normal vertex coloring (ZERO staircase bands!)
  const tNorm = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const tColors = new Float32Array(tPos.count * 3);
  const cVal = new THREE.Color();
  const cUrban = new THREE.Color(0x635d52);
  const cField = new THREE.Color(0x52643f);
  const cMeadow = new THREE.Color(0x3f6132);
  const cPine = new THREE.Color(0x2a4528);
  const cRock = new THREE.Color(0x6b675f);
  const cSlate = new THREE.Color(0x505865);
  const cSnow = new THREE.Color(0xeef5ff);

  const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1)));
    return t * t * (3 - 2 * t);
  };

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const h = tPos.getY(i);
    const ny = Math.abs(tNorm.getY(i));
    const r = Math.hypot(x, z);
    const patchNoise = 0.5 + 0.5 * Math.sin(x * 0.011 + z * 0.009) * Math.cos(x * 0.007 - z * 0.012);

    // Base valley blend from warm Kathmandu urban soil -> agricultural terraces -> lush forest
    const urbanToField = smoothstep(420, 1080, r);
    const fieldToMeadow = smoothstep(900, 1520, r);
    cVal.copy(cUrban).lerp(cField, urbanToField).lerp(cMeadow, fieldToMeadow * 0.85);
    cVal.lerp(cPine, smoothstep(12, 78, h) * (0.65 + patchNoise * 0.35));

    // Exposed weathered granite/earth cliffs on steep slopes!
    const rockFactor = smoothstep(0.92, 0.72, ny) * smoothstep(2.0, 18.0, h);
    cVal.lerp(cRock, rockFactor * 0.85);
    cVal.lerp(cSlate, smoothstep(82, 132, h) * 0.65);
    cVal.lerp(cSnow, smoothstep(138, 165, h) * smoothstep(0.55, 0.85, ny));

    // Subtle warm terrace variation across flat farmland & hills
    const tintMul = 0.91 + patchNoise * 0.16;
    tColors[i * 3] = Math.min(1, cVal.r * tintMul);
    tColors[i * 3 + 1] = Math.min(1, cVal.g * tintMul);
    tColors[i * 3 + 2] = Math.min(1, cVal.b * tintMul);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.terrainMap,
      bumpMap: textures.terrainBump,
      bumpScale: 0.65,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.14,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = !isSoftwareGl;
  group.add(terrainMesh);

  // High-res Swayambhunath hill patch (shared HILL_PATCH_SIZE/SEGS = 64 with physics!)
  const hillGeo = trackGeo(new THREE.PlaneGeometry(HILL_PATCH_SIZE, HILL_PATCH_SIZE, HILL_PATCH_SEGS, HILL_PATCH_SEGS));
  hillGeo.rotateX(-Math.PI / 2);
  const hillUv = hillGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < hillUv.count; i++) {
    hillUv.setXY(i, hillUv.getX(i) * 0.1, hillUv.getY(i) * 0.1);
  }
  const hPos = hillGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    const wx = hPos.getX(i) + HILL_CENTER_X;
    const wz = hPos.getZ(i) + HILL_CENTER_Z;
    hPos.setY(i, hillPatchVertexHeight(wx, wz));
  }
  hillGeo.computeVertexNormals();
  const hNorm = hillGeo.attributes.normal as THREE.BufferAttribute;
  const hCols = new Float32Array(hPos.count * 3);
  for (let i = 0; i < hPos.count; i++) {
    const h = hPos.getY(i);
    const ny = Math.abs(hNorm.getY(i));
    const px = hPos.getX(i);
    const pz = hPos.getZ(i);
    const mossNoise = 0.5 + 0.5 * Math.sin(px * 0.065) * Math.cos(pz * 0.072);
    cVal.copy(cMeadow).lerp(cPine, smoothstep(5, 24, h) * (0.48 + mossNoise * 0.24));
    // Restrict exposed rock to genuinely steep ledges so the climbable hill stays lush and textured!
    cVal.lerp(cRock, smoothstep(0.84, 0.62, ny) * smoothstep(3, 14, h) * 0.42);
    cVal.lerp(new THREE.Color(0x4e683d), smoothstep(18, 28, h) * 0.35);
    hCols[i * 3] = cVal.r * (0.92 + mossNoise * 0.14);
    hCols[i * 3 + 1] = cVal.g * (0.92 + mossNoise * 0.14);
    hCols[i * 3 + 2] = cVal.b * (0.92 + mossNoise * 0.14);
  }
  hillGeo.setAttribute('color', new THREE.BufferAttribute(hCols, 3));
  const hillMesh = new THREE.Mesh(hillGeo, terrainMat);
  hillMesh.position.set(HILL_CENTER_X, 0, HILL_CENTER_Z);
  hillMesh.receiveShadow = !isSoftwareGl;
  group.add(hillMesh);

  // 3. HIGH-RES CONTINUOUS FRACTAL RIDGED HIMALAYAN PEAKS surrounding the 4.8km valley!
  const angSegs = 220;
  const radRings = 22;
  const rInner = 2240;
  const rOuter = 3620;
  const himPos: number[] = [];
  const himIdx: number[] = [];

  for (let r = 0; r <= radRings; r++) {
    const frac = r / radRings;
    const rad = rInner + (rOuter - rInner) * frac;
    for (let a = 0; a <= angSegs; a++) {
      const ang = (a / angSegs) * Math.PI * 2;
      const y = r === 0 || r === radRings ? -24 : ridgedHimalayaHeight(ang, frac);
      himPos.push(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    }
  }
  const himStride = angSegs + 1;
  for (let r = 0; r < radRings; r++) {
    for (let a = 0; a < angSegs; a++) {
      const i0 = r * himStride + a;
      const i1 = i0 + 1;
      const i2 = (r + 1) * himStride + a;
      const i3 = i2 + 1;
      himIdx.push(i0, i1, i2, i1, i3, i2);
    }
  }
  const himGeo = trackGeo(new THREE.BufferGeometry());
  himGeo.setAttribute('position', new THREE.Float32BufferAttribute(himPos, 3));
  himGeo.setIndex(himIdx);
  himGeo.computeVertexNormals();

  const himNorm = himGeo.attributes.normal as THREE.BufferAttribute;
  const himPosAttr = himGeo.attributes.position as THREE.BufferAttribute;
  const himColors = new Float32Array(himPosAttr.count * 3);
  const cHimForest = new THREE.Color(0x26382b);
  const cHimScree = new THREE.Color(0x3f4957);
  const cHimGranite = new THREE.Color(0x566275);
  const cHimGlacier = new THREE.Color(0x9fb8d6);
  const cHimSnow = new THREE.Color(0xdfe9f5);
  for (let i = 0; i < himPosAttr.count; i++) {
    const py = himPosAttr.getY(i);
    const ny = Math.abs(himNorm.getY(i));
    const px = himPosAttr.getX(i);
    const pz = himPosAttr.getZ(i);
    const ridgeNoise = 0.5 + 0.5 * Math.sin(Math.atan2(pz, px) * 29 + py * 0.032);
    cVal.copy(cHimForest);
    cVal.lerp(cHimScree, smoothstep(28, 125, py));
    cVal.lerp(cHimGranite, smoothstep(105, 215, py) * (0.68 + ridgeNoise * 0.32));
    // Realistic high alpine snowline with blue-slate glacial shadows and crisp dark rock ridges
    const snowMask = smoothstep(185 + ridgeNoise * 55, 315, py) * smoothstep(0.52, 0.84, ny);
    cVal.lerp(cHimGlacier, Math.min(1, snowMask));
    cVal.lerp(cHimSnow, smoothstep(265, 420, py) * smoothstep(0.58, 0.88, ny));
    himColors[i * 3] = cVal.r;
    himColors[i * 3 + 1] = cVal.g;
    himColors[i * 3 + 2] = cVal.b;
  }
  himGeo.setAttribute('color', new THREE.BufferAttribute(himColors, 3));
  const peakMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
      fog: true,
      side: THREE.DoubleSide,
    }),
  );
  group.add(new THREE.Mesh(himGeo, peakMat));

  // 4. ROAD NETWORK WITH RAISED STONE CURBS & INTERSECTION CROSSWALKS
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa6adb8,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.015,
      roughnessMap: textures.asphaltRough,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.08,
    }),
  );

  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2c6ce,
      map: textures.curbMap,
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.14,
    }),
  );

  // Inner Ring Road (r = 560m) + Outer Valley Expressway Loop (r = 1280m) locked to ROAD_SURFACE_OFFSET!
  for (const ringR of [RING_ROAD_RADIUS, OUTER_RING_RADIUS]) {
    const ringGeo = trackGeo(new THREE.RingGeometry(ringR - MAIN_ROAD_WIDTH / 2, ringR + MAIN_ROAD_WIDTH / 2, 180, 2));
    ringGeo.rotateX(-Math.PI / 2);
    const rPos = ringGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      rPos.setY(i, terrainHeightAt(rPos.getX(i), rPos.getZ(i)) + ROAD_SURFACE_OFFSET - 0.01);
    }
    ringGeo.computeVertexNormals();
    const ringMesh = new THREE.Mesh(ringGeo, trackMat(new THREE.MeshStandardMaterial({ color: 0x242832, roughness: 0.9, metalness: 0.05 })));
    ringMesh.receiveShadow = !isSoftwareGl;
    group.add(ringMesh);

    for (const offset of [-MAIN_ROAD_WIDTH / 2 + 0.5, MAIN_ROAD_WIDTH / 2 - 0.5]) {
      const lineGeo = trackGeo(new THREE.RingGeometry(ringR + offset - 0.2, ringR + offset + 0.2, 180, 1));
      lineGeo.rotateX(-Math.PI / 2);
      const lPos = lineGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < lPos.count; i++) {
        lPos.setY(i, terrainHeightAt(lPos.getX(i), lPos.getZ(i)) + ROAD_SURFACE_OFFSET + 0.015);
      }
      group.add(new THREE.Mesh(lineGeo, trackMat(new THREE.MeshBasicMaterial({ color: 0xd1d5db }))));
    }
    const dashGeo = trackGeo(new THREE.RingGeometry(ringR - 0.14, ringR + 0.14, 180, 1));
    dashGeo.rotateX(-Math.PI / 2);
    const dPos = dashGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dPos.count; i++) {
      dPos.setY(i, terrainHeightAt(dPos.getX(i), dPos.getZ(i)) + ROAD_SURFACE_OFFSET + 0.015);
    }
    group.add(new THREE.Mesh(dashGeo, trackMat(new THREE.MeshBasicMaterial({ color: 0xeab308 }))));
  }

  const runwayTex = makeRunwayTexture();
  localTextures.push(runwayTex);
  const runwayMat = trackMat(new THREE.MeshStandardMaterial({ map: runwayTex, roughness: 0.84, metalness: 0.08, envMapIntensity: 0.2 }));
  const embankmentMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.94, metalness: 0.05 }));
  const guardrailMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.32 }));

  const buildRoadStrip = (seg: RoadSegment) => {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    const isHillHwy = seg.kind === 'highway' && (Math.abs(seg.x2) > 560 || Math.abs(seg.z2) > 560 || Math.abs(seg.x1) > 560 || Math.abs(seg.z1) > 560);
    // Densely subdivide BOTH length (every ~12m) AND width (4 segments) so roads conform flawlessly to terrain hills!
    const segsL = Math.max(24, Math.min(120, Math.round(len / (isHillHwy ? 11 : 18))));
    const segsW = 4;
    const geo = trackGeo(new THREE.PlaneGeometry(seg.width, len, segsW, segsL));
    const midX = (seg.x1 + seg.x2) / 2;
    const midZ = (seg.z1 + seg.z2) / 2;
    const angle = Math.atan2(dx, dz);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(angle);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    let maxRoadY = 0;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + midX;
      const wz = pos.getZ(i) + midZ;
      const wy = terrainHeightAt(wx, wz) + ROAD_SURFACE_OFFSET + (seg.id === 'durbar_marg' ? 0.01 : 0);
      if (wy > maxRoadY) maxRoadY = wy;
      pos.setY(i, wy);
    }
    geo.computeVertexNormals();
    const mat = seg.kind === 'runway' ? runwayMat : roadMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(midX, 0, midZ);
    mesh.receiveShadow = !isSoftwareGl;
    group.add(mesh);

    // Solid stone/earth embankment apron skirts on hilly roads so cars NEVER see gaps or pass under the road!
    if (isHillHwy || maxRoadY > 0.6) {
      const ux = dx / (len || 1);
      const uz = dz / (len || 1);
      const rx = uz;
      const rz = -ux;
      const skirtDepth = 5.5;
      const skirtVerts: number[] = [];
      const skirtIdx: number[] = [];
      const halfW = seg.width * 0.5;
      for (const side of [-1, 1]) {
        const base = skirtVerts.length / 3;
        for (let k = 0; k <= segsL; k++) {
          const frac = k / segsL;
          const sx = seg.x1 + dx * frac + rx * side * halfW;
          const sz = seg.z1 + dz * frac + rz * side * halfW;
          const topY = terrainHeightAt(sx, sz) + ROAD_SURFACE_OFFSET;
          const outX = sx + rx * side * 1.4;
          const outZ = sz + rz * side * 1.4;
          skirtVerts.push(sx, topY, sz);
          skirtVerts.push(outX, Math.min(topY - skirtDepth, terrainHeightAt(outX, outZ) - 1.5), outZ);
        }
        for (let k = 0; k < segsL; k++) {
          const i0 = base + k * 2;
          const i1 = i0 + 1;
          const i2 = i0 + 2;
          const i3 = i0 + 3;
          skirtIdx.push(i0, i1, i2, i1, i3, i2);
        }
      }
      const skirtGeo = trackGeo(new THREE.BufferGeometry());
      skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
      skirtGeo.setIndex(skirtIdx);
      skirtGeo.computeVertexNormals();
      const skirtMesh = new THREE.Mesh(skirtGeo, embankmentMat);
      skirtMesh.material.side = THREE.DoubleSide;
      group.add(skirtMesh);

      // Highway steel guardrail posts & ribbons along mountain climbs (above y = 1.0m)
      const postGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.95, 0.14));
      const railSegGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.24, 14.5));
      for (let dist = 0; dist < len; dist += 14) {
        const frac = dist / (len || 1);
        const cx = seg.x1 + dx * frac;
        const cz = seg.z1 + dz * frac;
        if (terrainHeightAt(cx, cz) < 1.0) continue;
        for (const side of [-1, 1]) {
          const px = cx + rx * side * (halfW + 0.28);
          const pz = cz + rz * side * (halfW + 0.28);
          const py = terrainHeightAt(px, pz) + ROAD_SURFACE_OFFSET;
          const post = new THREE.Mesh(postGeo, guardrailMat);
          post.position.set(px, py + 0.4, pz);
          group.add(post);
          if (dist + 14 <= len) {
            const nx = seg.x1 + dx * ((dist + 7) / (len || 1)) + rx * side * (halfW + 0.28);
            const nz = seg.z1 + dz * ((dist + 7) / (len || 1)) + rz * side * (halfW + 0.28);
            const ny = terrainHeightAt(nx, nz) + ROAD_SURFACE_OFFSET;
            const rail = new THREE.Mesh(railSegGeo, guardrailMat);
            rail.position.set(nx, ny + 0.68, nz);
            rail.rotation.y = Math.atan2(dx, dz);
            const pyNext = terrainHeightAt(cx + ux * 14 + rx * side * (halfW + 0.28), cz + uz * 14 + rz * side * (halfW + 0.28)) + ROAD_SURFACE_OFFSET;
            rail.rotation.x = -Math.atan2(pyNext - py, 14);
            group.add(rail);
          }
        }
      }
    }

    // Raised concrete curbs along urban city boulevards (conforming to terrain height!)
    if (seg.id === 'durbar_marg' || seg.id === 'east_west') {
      const isNS = Math.abs(dx) < Math.abs(dz);
      const curbSideOffset = seg.width / 2 + 1.1;
      const spans: [number, number][] = [
        [-540, -230],
        [-210, -14],
        [14, 210],
        [230, 540],
      ];
      for (const [a, b] of spans) {
        const spanLen = b - a;
        const mid = (a + b) / 2;
        const cGeo = trackGeo(new THREE.BoxGeometry(isNS ? 2.1 : spanLen, 0.34, isNS ? spanLen : 2.1));
        for (const s of [-1, 1]) {
          const cx = isNS ? s * curbSideOffset : mid;
          const cz = isNS ? mid : s * curbSideOffset;
          const cMesh = new THREE.Mesh(cGeo, curbMat);
          cMesh.position.set(cx, terrainHeightAt(cx, cz) + 0.14, cz);
          cMesh.receiveShadow = !isSoftwareGl;
          group.add(cMesh);
        }
      }
    }

    if (seg.kind === 'runway') {
      const barGeo = trackGeo(new THREE.PlaneGeometry(1.8, 12));
      barGeo.rotateX(-Math.PI / 2);
      const barMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
      for (const endZ of [seg.z1 - 14, seg.z2 + 14]) {
        for (let bx = -10; bx <= 10; bx += 4) {
          const bar = new THREE.Mesh(barGeo, barMat);
          bar.position.set(seg.x1 + bx, ROAD_SURFACE_OFFSET + 0.02, endZ);
          group.add(bar);
        }
      }
      const lightGeo = trackGeo(new THREE.SphereGeometry(0.32, 8, 6));
      const lightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      for (let z = seg.z2; z <= seg.z1; z += 36) {
        for (const s of [-1, 1]) {
          const bulb = new THREE.Mesh(lightGeo, lightMat);
          bulb.position.set(seg.x1 + s * (seg.width / 2 + 1.2), ROAD_SURFACE_OFFSET + 0.25, z);
          group.add(bulb);
        }
      }
    }
  };
  for (const seg of KATHMANDU_ROADS) buildRoadStrip(seg);

  // Zebra Crosswalk stripes at Central Durbar Marg × East-West & Cross intersections
  const crossStripeGeo = trackGeo(new THREE.PlaneGeometry(0.85, 3.2));
  crossStripeGeo.rotateX(-Math.PI / 2);
  const crossMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe5e7eb, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  for (const ix of [0, -240, 240]) {
    for (const iz of [0, -220, 220]) {
      for (let k = -5; k <= 5; k += 2) {
        const sx = ix + k * 1.1;
        const sN = new THREE.Mesh(crossStripeGeo, crossMat);
        sN.position.set(sx, terrainHeightAt(sx, iz - 10.5) + ROAD_SURFACE_OFFSET + 0.025, iz - 10.5);
        const sS = new THREE.Mesh(crossStripeGeo, crossMat);
        sS.position.set(sx, terrainHeightAt(sx, iz + 10.5) + ROAD_SURFACE_OFFSET + 0.025, iz + 10.5);
        group.add(sN, sS);
      }
    }
  }

  // Bagmati River Ribbon staying west of Tribhuvan Airport Runway + Arched Concrete Bridges
  const riverMat = trackMat(new THREE.MeshPhysicalMaterial({ color: 0x164e63, roughness: 0.16, metalness: 0.35, clearcoat: 0.85 }));
  const river = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(920, 26)), riverMat);
  river.rotation.x = -Math.PI / 2;
  river.position.set(-148, 0.02, 265);
  group.add(river);
  const bridgeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.72 }));
  for (const bx of [-240, 0, 240]) {
    for (const side of [-9, 9]) {
      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 1.35, 32)), bridgeMat);
      rail.position.set(bx + side, 0.72, 265);
      group.add(rail);
    }
  }

  // 5. ICONIC KATHMANDU LANDMARKS (multi-part architectural 3D models!)
  const whiteStucco = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.78 }));
  const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.88, roughness: 0.22 }));
  const brickMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8f3a2c, roughness: 0.86 }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2f1c14, roughness: 0.88 }));
  const graniteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.94, metalness: 0.04 }));
  const glassBlueMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0c4a6e, metalness: 0.72, roughness: 0.14 }));
  const redAirlineMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.36, metalness: 0.18 }));
  const jetMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.28 }));
  const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.9, metalness: 0.05 }));
  const eyesMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.buddhaEyesMap, roughness: 0.65 }));
  const flagMat = trackMat(new THREE.MeshBasicMaterial({ map: textures.prayerFlagMap, side: THREE.DoubleSide }));

  // Dharahara Tower: octagonal stepped plinth, fluted shaft, cornice rings, arched balcony colonnade, lotus dome + finial
  const dharahara = new THREE.Group();
  dharahara.position.set(-32, terrainHeightAt(-32, 44), 44);
  const dhStep1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.6, 8.2, 1.4, 8)), brickMat);
  dhStep1.position.y = 0.7;
  const dhStep2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(6.2, 6.7, 2.2, 8)), graniteMat);
  dhStep2.position.y = 2.4;
  const dhBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.9, 5.4, 4.0, 12)), whiteStucco);
  dhBase.position.y = 5.2;
  const dhShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.55, 3.65, 44, 18)), whiteStucco);
  dhShaft.position.y = 28;
  dharahara.add(dhStep1, dhStep2, dhBase, dhShaft);
  // Cornice molding bands + spiraling recessed arched windows
  const dhRingGeo = trackGeo(new THREE.TorusGeometry(1, 0.08, 6, 20));
  dhRingGeo.rotateX(Math.PI / 2);
  const dhWinGeo = trackGeo(new THREE.BoxGeometry(0.45, 1.15, 0.3));
  for (let lv = 0; lv < 7; lv++) {
    const ry = 10 + lv * 5.0;
    const rad = 3.55 - lv * 0.14;
    const ring = new THREE.Mesh(dhRingGeo, graniteMat);
    ring.position.y = ry;
    ring.scale.set(rad, 1, rad);
    dharahara.add(ring);
    const wAng = lv * 0.9;
    const win = new THREE.Mesh(dhWinGeo, darkWoodMat);
    win.position.set(Math.sin(wAng) * (rad - 0.05), ry + 2.4, Math.cos(wAng) * (rad - 0.05));
    win.rotation.y = wAng;
    dharahara.add(win);
  }
  // Observation balcony colonnade with 12 pillars & golden cornice ring
  const dhBalcFloor = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.45, 3.9, 1.0, 16)), whiteStucco);
  dhBalcFloor.position.y = 43.2;
  const dhBalcRail = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(4.2, 0.14, 6, 20)), goldMat);
  dhBalcRail.rotation.x = Math.PI / 2;
  dhBalcRail.position.y = 44.6;
  const dhColGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 3.4, 6));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const col = new THREE.Mesh(dhColGeo, whiteStucco);
    col.position.set(Math.cos(a) * 3.85, 45.4, Math.sin(a) * 3.85);
    dharahara.add(col);
  }
  const dhBalcCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.75, 4.15, 1.0, 16)), goldMat);
  dhBalcCap.position.y = 47.4;
  const dhDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.45, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65)), whiteStucco);
  dhDome.position.y = 50.2;
  const dhSpire = new THREE.Mesh(trackGeo(buildStupaSpireGeo(0.28)), goldMat);
  dhSpire.position.y = 52.3;
  dharahara.add(dhBalcFloor, dhBalcRail, dhBalcCap, dhDome, dhSpire);
  group.add(dharahara);

  // Boudhanath & Swayambhunath Stupas: 3-tier mandala plinth, corner shrines, 13-step gilded spire + Chhatra parasol
  const buildStupa = (x: number, y: number, z: number, scale: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    for (let tier = 0; tier < 3; tier++) {
      const tw = (40 - tier * 5.2) * scale;
      const th = 2.0 * scale;
      const tMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tw, th, tw)), whiteStucco);
      tMesh.position.y = (tier * 1.9 + 1.0) * scale;
      const rim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tw + 0.5 * scale, 0.25 * scale, tw + 0.5 * scale)), goldMat);
      rim.position.y = (tier * 1.9 + 2.0) * scale;
      g.add(tMesh, rim);
    }
    // 4 Corner miniature shrines around base mandala terrace
    const miniDomeGeo = trackGeo(new THREE.SphereGeometry(1.4 * scale, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    const miniBaseGeo = trackGeo(new THREE.BoxGeometry(3.2 * scale, 1.4 * scale, 3.2 * scale));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const mb = new THREE.Mesh(miniBaseGeo, whiteStucco);
        mb.position.set(sx * 16.5 * scale, 2.7 * scale, sz * 16.5 * scale);
        const md = new THREE.Mesh(miniDomeGeo, goldMat);
        md.position.set(sx * 16.5 * scale, 3.4 * scale, sz * 16.5 * scale);
        g.add(mb, md);
      }
    }
    // Main whitewashed hemispherical dome + lotus collar + all-seeing Buddha eyes Harmika
    const dome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(13.8 * scale, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2)), whiteStucco);
    dome.position.y = 5.4 * scale;
    const harmika = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8 * scale, 4.8 * scale, 6.8 * scale)), eyesMat);
    harmika.position.y = 20.6 * scale;
    const harmikaCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6 * scale, 0.7 * scale, 7.6 * scale)), goldMat);
    harmikaCap.position.y = 23.2 * scale;
    // Authentic 13-stepped Bodhisattva golden Lathe spire + parasol canopy!
    const spire = new THREE.Mesh(trackGeo(buildStupaSpireGeo(scale)), goldMat);
    spire.position.y = 23.4 * scale;
    g.add(dome, harmika, harmikaCap, spire);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const flag = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(17.5 * scale, 0.72 * scale)), flagMat);
      flag.position.set(Math.cos(ang) * 9.6 * scale, 15.6 * scale, Math.sin(ang) * 9.6 * scale);
      flag.rotation.y = -ang;
      flag.rotation.z = -0.62;
      g.add(flag);
    }
    group.add(g);
  };
  buildStupa(520, terrainHeightAt(520, -135), -135, 1.0);
  buildStupa(HILL_CENTER_X, terrainHeightAt(HILL_CENTER_X, HILL_CENTER_Z) - 1.1, HILL_CENTER_Z, 0.65);

  // Pagoda Temples: stepped brick plinth, carved dark wood frames, concave flared roofs, Tundal struts, brass corner bells!
  const buildPagoda = (x: number, z: number, scale: number, goldRoof: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, terrainHeightAt(x, z), z);
    for (let step = 0; step < 3; step++) {
      const sw = (17.5 - step * 2.2) * scale;
      const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sw, 1.25 * scale, sw)), brickMat);
      plinth.position.y = (step * 1.2 + 0.62) * scale;
      g.add(plinth);
    }
    const rMat = goldRoof ? goldMat : brickMat;
    const bellGeo = trackGeo(new THREE.ConeGeometry(0.28 * scale, 0.55 * scale, 6));
    const strutGeo = trackGeo(new THREE.BoxGeometry(0.18 * scale, 2.2 * scale, 0.24 * scale));

    for (let tier = 0; tier < 3; tier++) {
      const s = 1 - tier * 0.23;
      const baseY = (3.6 + tier * 5.0) * scale;
      const bodyW = 9.4 * s * scale;
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyW, 4.4 * scale, bodyW)), brickMat);
      body.position.y = baseY + 2.2 * scale;
      // Carved Newari dark timber door/window cornice band
      const band = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyW + 0.35 * scale, 0.45 * scale, bodyW + 0.35 * scale)), darkWoodMat);
      band.position.y = baseY + 3.9 * scale;
      // Concave curved 4-sided swept Nepali pagoda roof!
      const roof = new THREE.Mesh(trackGeo(buildPagodaRoofGeo(7.6 * s * scale, 2.8 * scale)), rMat);
      roof.position.y = baseY + 3.8 * scale;
      g.add(body, band, roof);

      // Diagonal timber Tundal roof struts & hanging corner bells
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const strut = new THREE.Mesh(strutGeo, darkWoodMat);
          strut.position.set(sx * (bodyW * 0.54), baseY + 3.15 * scale, sz * (bodyW * 0.54));
          strut.rotation.z = sx * -0.52;
          strut.rotation.x = sz * 0.52;
          const bell = new THREE.Mesh(bellGeo, goldMat);
          bell.position.set(sx * (5.9 * s * scale), baseY + 3.9 * scale, sz * (5.9 * s * scale));
          g.add(strut, bell);
        }
      }
    }
    const finial = new THREE.Mesh(trackGeo(buildStupaSpireGeo(0.18 * scale)), goldMat);
    finial.position.y = 20.6 * scale;
    g.add(finial);
    group.add(g);
  };
  buildPagoda(300, -65, 1.15, true);
  buildPagoda(-48, -48, 0.95, false);
  buildPagoda(48, 330, 1.0, false);

  // Narayanhiti Palace: stepped entrance stairs, 6-column portico + pediment, cornice wing bands & royal crown tower
  const palace = new THREE.Group();
  palace.position.set(46, terrainHeightAt(46, -165), -165);
  const pMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(46, 12.5, 22)), whiteStucco);
  pMain.position.y = 6.25;
  const pCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(47.4, 0.85, 23.4)), whiteStucco);
  pCornice.position.y = 12.6;
  const pRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(48.2, 1.6, 24)), brickMat);
  pRoof.position.y = 13.7;
  // Grand columned entrance portico & steps
  const pSteps = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 1.2, 6.2)), graniteMat);
  pSteps.position.set(0, 0.6, 13.6);
  const pPorticoRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.6, 1.1, 6.6)), whiteStucco);
  pPorticoRoof.position.set(0, 8.8, 13.4);
  const pColGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.52, 8.2, 10));
  for (let i = 0; i < 6; i++) {
    const col = new THREE.Mesh(pColGeo, whiteStucco);
    col.position.set(-6.5 + i * 2.6, 4.7, 15.8);
    palace.add(col);
  }
  const pTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 22, 10.5)), whiteStucco);
  pTower.position.set(0, 11, -2);
  const pTowerCap = new THREE.Mesh(trackGeo(buildPagodaRoofGeo(8.2, 5.2)), darkWoodMat);
  pTowerCap.position.set(0, 21.8, -2);
  const pFinial = new THREE.Mesh(trackGeo(buildStupaSpireGeo(0.18)), goldMat);
  pFinial.position.set(0, 26.8, -2);
  palace.add(pMain, pCornice, pRoof, pSteps, pPorticoRoof, pTower, pTowerCap, pFinial);
  group.add(palace);

  // Tribhuvan International Airport Control Tower (with catwalk + radar), Ribbed Hangar & Detailed Passenger Jet!
  const tiaTower = new THREE.Group();
  tiaTower.position.set(478, 0, 40);
  const twBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.5, 4.2, 12.5)), graniteMat);
  twBase.position.y = 2.1;
  const twShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.2, 5.6, 30, 8)), whiteStucco);
  twShaft.position.y = 19;
  const twDeck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.6, 6.2, 2.2, 12)), whiteStucco);
  twDeck.position.y = 33.8;
  const twCab = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.4, 7.2, 5.2, 12)), glassBlueMat);
  twCab.position.y = 37.2;
  const twRoof = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(9.2, 8.6, 1.3, 12)), whiteStucco);
  twRoof.position.y = 40.4;
  const twRadar = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.5, 10, 8)), whiteStucco);
  twRadar.position.y = 42.6;
  tiaTower.add(twBase, twShaft, twDeck, twCab, twRoof, twRadar);
  group.add(tiaTower);

  const hangarGrp = new THREE.Group();
  hangarGrp.position.set(486, 0, -110);
  const hangarMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.58, metalness: 0.48 }));
  const hWalls = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 13, 68)), hangarMat);
  hWalls.position.y = 6.5;
  const hArch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(18.5, 18.5, 68.4, 16, 1, false, 0, Math.PI)), hangarMat);
  hArch.rotation.z = Math.PI / 2;
  hArch.rotation.y = Math.PI / 2;
  hArch.scale.set(1, 0.35, 1);
  hArch.position.y = 13;
  hangarGrp.add(hWalls, hArch);
  group.add(hangarGrp);

  const jet = buildPassengerJetGroup(whiteStucco, redAirlineMat, jetMetalMat, glassBlueMat, tireMat, trackGeo);
  jet.position.set(468, 0, 155);
  jet.rotation.y = Math.PI * 0.42;
  group.add(jet);

  // Sculpted Soaring Himalayan Griffon Eagles (Lathe fusiform body + cambered airfoil wings + fingered primary wingtips!)
  const eagleBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.88 }));
  const eagleWingMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x261c15, roughness: 0.85, side: THREE.DoubleSide }));
  const eagleBeakMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a036, roughness: 0.45 }));

  const eagleParts = buildEagleParts();
  const bodyGeo = trackGeo(eagleParts.bodyGeo);
  const beakGeo = trackGeo(eagleParts.beakGeo);
  const tailGeo = trackGeo(eagleParts.tailGeo);
  const innerWingGeo = trackGeo(eagleParts.innerWingGeo);
  const outerWingGeo = trackGeo(eagleParts.outerWingGeo);

  const eagles = Array.from({ length: 18 }, (_, idx) => {
    const eg = new THREE.Group();
    const scale = 1.32 + (idx % 4) * 0.22;
    eg.scale.setScalar(scale);

    const torso = new THREE.Mesh(bodyGeo, eagleBodyMat);
    const beak = new THREE.Mesh(beakGeo, eagleBeakMat);
    beak.position.set(0, -0.02, -0.74);
    const tail = new THREE.Mesh(tailGeo, eagleWingMat);
    tail.position.set(0, 0.02, 0.48);

    const wingL = new THREE.Group();
    wingL.position.set(-0.08, 0.05, -0.06);
    wingL.rotation.y = Math.PI;
    const wlInner = new THREE.Mesh(innerWingGeo, eagleWingMat);
    const wlOuterPivot = new THREE.Group();
    wlOuterPivot.position.set(1.04, 0, 0);
    wlOuterPivot.rotation.z = 0.12;
    wlOuterPivot.add(new THREE.Mesh(outerWingGeo, eagleWingMat));
    wingL.add(wlInner, wlOuterPivot);

    const wingR = new THREE.Group();
    wingR.position.set(0.08, 0.05, -0.06);
    const wrInner = new THREE.Mesh(innerWingGeo, eagleWingMat);
    const wrOuterPivot = new THREE.Group();
    wrOuterPivot.position.set(1.04, 0, 0);
    wrOuterPivot.rotation.z = 0.12;
    wrOuterPivot.add(new THREE.Mesh(outerWingGeo, eagleWingMat));
    wingR.add(wrInner, wrOuterPivot);

    eg.add(torso, beak, tail, wingL, wingR);
    group.add(eg);
    const isDurbarCircle = idx < 4;
    return {
      eg,
      wingL,
      wingR,
      wlOuterPivot,
      wrOuterPivot,
      cx: isDurbarCircle ? (idx % 2 === 0 ? -18 : 14) : (idx % 3 === 0 ? HILL_CENTER_X : 0) + ((idx * 173) % 420) - 210,
      cz: isDurbarCircle ? -18 - idx * 14 : (idx % 3 === 0 ? HILL_CENTER_Z : 0) + ((idx * 257) % 420) - 210,
      radius: isDurbarCircle ? 26 + idx * 7 : 38 + (idx % 5) * 20,
      alt: isDurbarCircle ? 25 + idx * 5 : 38 + (idx % 6) * 11,
      speed: 0.2 + (idx % 4) * 0.055,
      phase: idx * 1.15,
    };
  });

  // 6. STEEL X-BRACED TRUSS OVERHEAD HIGHWAY GANTRIES
  const gantrySteel = trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.34 }));
  for (const g of KATHMANDU_GANTRIES) {
    const halfSpan = g.title.includes('TIA') ? 15.8 : 9.1;
    const gg = buildTrussGantryStructure(halfSpan, gantrySteel, graniteMat, trackGeo);
    gg.position.set(g.x, terrainHeightAt(g.x, g.z), g.z);
    gg.rotation.y = g.rotY;
    const signTex = makeGantryTexture(g.title, g.sub);
    localTextures.push(signTex);
    const signMat = trackMat(new THREE.MeshBasicMaterial({ map: signTex }));
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.4, 2.35, 0.32)), [
      gantrySteel,
      gantrySteel,
      gantrySteel,
      gantrySteel,
      signMat,
      signMat,
    ]);
    board.position.set(0, 7.22, 0.56);
    gg.add(board);
    group.add(gg);
  }

  // 7. MULTI-PART 3D KATHMANDU BUILDINGS (pilasters, shopfront awnings, balcony cornices, hipped tile roofs, solar water heaters & elevated ribbed Sintex tanks!)
  const styleMats = {
    brick: trackMat(new THREE.MeshStandardMaterial({ map: textures.brickBuildingMap, roughnessMap: textures.buildingRoughMap, roughness: 1.0, metalness: 0.14, envMapIntensity: 0.9 })),
    terracotta: trackMat(new THREE.MeshStandardMaterial({ map: textures.terracottaBuildingMap, roughnessMap: textures.buildingRoughMap, roughness: 1.0, metalness: 0.14, envMapIntensity: 0.9 })),
    cream: trackMat(new THREE.MeshStandardMaterial({ map: textures.creamBuildingMap, roughnessMap: textures.buildingRoughMap, roughness: 1.0, metalness: 0.16, envMapIntensity: 0.9 })),
    modern: trackMat(new THREE.MeshStandardMaterial({ map: textures.modernBuildingMap, roughnessMap: textures.modernRoughMap, roughness: 0.88, metalness: 0.42, envMapIntensity: 1.25 })),
  };
  const roofTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.85, metalness: 0.12 }));
  const pilasterMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd6d3cd, roughness: 0.84, metalness: 0.08 }));
  const pitchedRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c3424, roughness: 0.82, metalness: 0.08 }));
  const solarMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.18, metalness: 0.72 }));
  const tankMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161c24, roughness: 0.42, metalness: 0.18 }));
  const tankStandMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.72 }));
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const hipRoofGeo = trackGeo(buildHipRoofGeo());
  const tankGeo = trackGeo(new THREE.CylinderGeometry(0.84, 0.84, 1.55, 12));
  const solarTankGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 2.6, 10));
  solarTankGeo.rotateZ(Math.PI / 2);

  const bCount = layout.buildings.length;
  const plinthInst = new THREE.InstancedMesh(unitBoxGeo, roofTrimMat, Math.max(1, bCount));
  const balconyInst = new THREE.InstancedMesh(unitBoxGeo, roofTrimMat, Math.max(1, bCount));
  const parapetInst = new THREE.InstancedMesh(unitBoxGeo, roofTrimMat, Math.max(1, bCount));
  const penthouseInst = new THREE.InstancedMesh(unitBoxGeo, roofTrimMat, Math.max(1, bCount));
  const pilasterInst = new THREE.InstancedMesh(unitBoxGeo, pilasterMat, Math.max(1, bCount * 4));
  const tankInst = new THREE.InstancedMesh(tankGeo, tankMat, Math.max(1, bCount));
  const tankStandInst = new THREE.InstancedMesh(unitBoxGeo, tankStandMat, Math.max(1, bCount));
  const pitchedCount = Math.max(1, layout.buildings.filter((b) => b.style === 'brick' || b.style === 'terracotta').length);
  const pitchedInst = new THREE.InstancedMesh(hipRoofGeo, pitchedRoofMat, pitchedCount);
  const solarCount = Math.max(1, layout.buildings.filter((b) => b.style === 'cream' || b.style === 'modern').length);
  const solarInst = new THREE.InstancedMesh(unitBoxGeo, solarMat, solarCount);
  const solarDrumInst = new THREE.InstancedMesh(solarTankGeo, tankStandMat, solarCount);
  const dummy = new THREE.Object3D();
  let prIdx = 0;
  let solIdx = 0;
  let pilIdx = 0;

  layout.buildings.forEach((b, idx) => {
    const gy = terrainHeightAt(b.x, b.z);
    // Extend foundation 3.5m below ground so hillside buildings NEVER float!
    const totalH = b.h + 3.5;
    const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(b.w, totalH, b.d)), styleMats[b.style]);
    m.position.set(b.x, gy + (b.h - 3.5) / 2, b.z);
    group.add(m);

    // 4 Corner structural pilasters for real 3D architectural relief
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        dummy.position.set(b.x + sx * (b.w * 0.5 - 0.1), gy + b.h * 0.5, b.z + sz * (b.d * 0.5 - 0.1));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.46, b.h + 0.1, 0.46);
        dummy.updateMatrix();
        pilasterInst.setMatrixAt(pilIdx++, dummy.matrix);
      }
    }

    // Ground floor shopfront awning ledge
    dummy.position.set(b.x, gy + 3.2, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w + 0.95, 0.36, b.d + 0.95);
    dummy.updateMatrix();
    plinthInst.setMatrixAt(idx, dummy.matrix);

    // Mid-height cantilevered balcony / cornice slab
    dummy.position.set(b.x, gy + Math.max(4.6, b.h * 0.56), b.z);
    dummy.scale.set(b.w + 0.9, 0.3, b.d + 0.9);
    dummy.updateMatrix();
    balconyInst.setMatrixAt(idx, dummy.matrix);

    // Rooftop parapet slab overhang
    dummy.position.set(b.x, gy + b.h + 0.28, b.z);
    dummy.scale.set(b.w + 0.72, 0.58, b.d + 0.72);
    dummy.updateMatrix();
    parapetInst.setMatrixAt(idx, dummy.matrix);

    // Rooftop stairwell / HVAC penthouse
    dummy.position.set(b.x - b.w * 0.18, gy + b.h + 1.38, b.z - b.d * 0.16);
    dummy.scale.set(Math.min(4.2, b.w * 0.32), 2.15, Math.min(4.2, b.d * 0.32));
    dummy.updateMatrix();
    penthouseInst.setMatrixAt(idx, dummy.matrix);

    // Elevated steel stand + ribbed black Sintex rooftop water tank!
    dummy.position.set(b.x + b.w * 0.22, gy + b.h + 0.85, b.z + b.d * 0.2);
    dummy.scale.set(1.25, 0.82, 1.25);
    dummy.updateMatrix();
    tankStandInst.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(b.x + b.w * 0.22, gy + b.h + 1.92, b.z + b.d * 0.2);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tankInst.setMatrixAt(idx, dummy.matrix);

    if (b.style === 'brick' || b.style === 'terracotta') {
      dummy.position.set(b.x, gy + b.h + 0.55, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w * 1.04, 3.1, b.d * 1.04);
      dummy.updateMatrix();
      pitchedInst.setMatrixAt(prIdx++, dummy.matrix);
    } else {
      const sx = b.x + b.w * 0.12;
      const sz = b.z - b.d * 0.18;
      dummy.position.set(sx, gy + b.h + 1.4, sz);
      dummy.rotation.set(0.46, 0, 0);
      dummy.scale.set(Math.min(3.6, b.w * 0.26), 0.14, 2.15);
      dummy.updateMatrix();
      solarInst.setMatrixAt(solIdx, dummy.matrix);
      // Cylindrical insulated solar hot-water header drum at top edge of collector!
      dummy.position.set(sx, gy + b.h + 2.02, sz - 0.88);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      solarDrumInst.setMatrixAt(solIdx++, dummy.matrix);
    }
  });
  plinthInst.instanceMatrix.needsUpdate = true;
  balconyInst.instanceMatrix.needsUpdate = true;
  parapetInst.instanceMatrix.needsUpdate = true;
  penthouseInst.instanceMatrix.needsUpdate = true;
  pilasterInst.instanceMatrix.needsUpdate = true;
  tankInst.instanceMatrix.needsUpdate = true;
  tankStandInst.instanceMatrix.needsUpdate = true;
  pitchedInst.instanceMatrix.needsUpdate = true;
  solarInst.instanceMatrix.needsUpdate = true;
  solarDrumInst.instanceMatrix.needsUpdate = true;
  group.add(plinthInst, balconyInst, parapetInst, penthouseInst, pilasterInst, tankInst, tankStandInst, pitchedInst, solarInst, solarDrumInst);

  // 8. TRUE 3D BOTANICAL TREES (curved branching trunks + sculpted volumetric leaf crowns & serrated pine bough whorls!)
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c5c43,
      map: textures.barkMap,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const pineBoughMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
  );
  const leafCrownMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );

  const broadleafTrunkGeo = trackGeo(buildBroadleafTrunkGeo());
  const broadleafCanopyGeo = trackGeo(buildBroadleafCanopyGeo());
  const pineTrunkGeo = trackGeo(buildPineTrunkGeo());
  const pineBoughsGeo = trackGeo(buildPineBoughsGeo());

  const pines = layout.trees.filter((t) => t.kind === 'pine');
  const leafs = layout.trees.filter((t) => t.kind === 'broadleaf');

  const pineTrunkInst = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, Math.max(1, pines.length));
  const pineCrownInst = new THREE.InstancedMesh(pineBoughsGeo, pineBoughMat, Math.max(1, pines.length));
  const leafTrunkInst = new THREE.InstancedMesh(broadleafTrunkGeo, trunkMat, Math.max(1, leafs.length));
  const leafCrownInst = new THREE.InstancedMesh(broadleafCanopyGeo, leafCrownMat, Math.max(1, leafs.length));
  const tint = new THREE.Color();

  for (let i = 0; i < pines.length; i++) {
    const t = pines[i];
    const gy = terrainHeightAt(t.x, t.z) - 0.9;
    dummy.position.set(t.x, gy, t.z);
    dummy.rotation.set(((i % 5) - 2) * 0.025, t.yaw, ((i % 3) - 1) * 0.025);
    dummy.scale.setScalar(t.scale * 1.05);
    dummy.updateMatrix();
    pineTrunkInst.setMatrixAt(i, dummy.matrix);
    pineCrownInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.82 + ((i * 19) % 10) * 0.04;
    tint.setRGB(shade * 0.95, shade * 1.06, shade * 0.92);
    pineCrownInst.setColorAt(i, tint);
  }
  for (let i = 0; i < leafs.length; i++) {
    const t = leafs[i];
    const gy = terrainHeightAt(t.x, t.z) - 0.85;
    dummy.position.set(t.x, gy, t.z);
    dummy.rotation.set(((i % 5) - 2) * 0.03, t.yaw, ((i % 3) - 1) * 0.03);
    dummy.scale.setScalar(t.scale * 1.12);
    dummy.updateMatrix();
    leafTrunkInst.setMatrixAt(i, dummy.matrix);
    leafCrownInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.82 + ((i * 23) % 10) * 0.042;
    tint.setRGB(shade * 1.04, shade * 1.08, shade * 0.86);
    leafCrownInst.setColorAt(i, tint);
  }
  pineTrunkInst.instanceMatrix.needsUpdate = true;
  pineCrownInst.instanceMatrix.needsUpdate = true;
  if (pineCrownInst.instanceColor) pineCrownInst.instanceColor.needsUpdate = true;
  leafTrunkInst.instanceMatrix.needsUpdate = true;
  leafCrownInst.instanceMatrix.needsUpdate = true;
  if (leafCrownInst.instanceColor) leafCrownInst.instanceColor.needsUpdate = true;
  group.add(pineTrunkInst, pineCrownInst, leafTrunkInst, leafCrownInst);

  // 8b. ROADSIDE 3D PROPS: Instanced Granite Boulders, Curve Chevron Bollards, Curb Planters, Steel Bollards & Traffic Signals!
  const boulderGeo = trackGeo(buildBoulderGeo(2.4));
  const boulderSpots: { x: number; z: number; s: number; ry: number }[] = [];
  // Swayambhunath hill skirt granite outcrops (softens base transition naturally!)
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2 + (i % 3) * 0.08;
    const rad = HILL_RADIUS - 2 + (i % 4) * 5.5;
    const bx = HILL_CENTER_X + Math.cos(ang) * rad;
    const bz = HILL_CENTER_Z + Math.sin(ang) * rad;
    if (!isOnDrivableRoad(bx, bz, 3.0)) {
      boulderSpots.push({ x: bx, z: bz, s: 1.5 + (i % 5) * 0.55, ry: ang });
    }
  }
  // Mountain highway embankment boulders along Nagarkot, Thankot, Godawari & Shivapuri climbs
  for (let d = 1380; d <= 1840; d += 46) {
    for (const [bx, bz] of [
      [d, 13.5], [d, -13.5],
      [-d, 13.5], [-d, -13.5],
      [13.5, d], [-13.5, d],
      [13.5, -d], [-13.5, -d],
    ]) {
      boulderSpots.push({ x: bx, z: bz, s: 1.0 + ((d + bx) % 4) * 0.38, ry: d * 0.13 });
    }
  }
  const boulderMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x575d66, roughness: 0.94, metalness: 0.04 }),
  );
  const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, Math.max(1, boulderSpots.length));
  boulderSpots.forEach((bs, i) => {
    const by = terrainHeightAt(bs.x, bs.z);
    dummy.position.set(bs.x, by - 0.15 * bs.s, bs.z);
    dummy.rotation.set(0.08 * (i % 3), bs.ry, 0.06 * ((i + 1) % 3));
    dummy.scale.set(bs.s * 1.15, bs.s * 0.85, bs.s);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(i, dummy.matrix);
    const rs = 0.78 + (i % 5) * 0.08;
    tint.setRGB(rs, rs * 0.98, rs * 0.94);
    boulderInst.setColorAt(i, tint);
  });
  boulderInst.instanceMatrix.needsUpdate = true;
  if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
  group.add(boulderInst);

  // Yellow/Black Mountain Curve Chevron Bollards along steep outer highways
  const chevronMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48, metalness: 0.2 }));
  const bollardMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.65 }));
  const chevronSpots: { x: number; z: number; ry: number }[] = [];
  for (let d = 1400; d <= 1820; d += 68) {
    chevronSpots.push(
      { x: d, z: 9.8, ry: 0 }, { x: d, z: -9.8, ry: Math.PI },
      { x: -d, z: 9.8, ry: 0 }, { x: -d, z: -9.8, ry: Math.PI },
      { x: 9.8, z: d, ry: Math.PI / 2 }, { x: -9.8, z: d, ry: -Math.PI / 2 },
      { x: 9.8, z: -d, ry: Math.PI / 2 }, { x: -9.8, z: -d, ry: -Math.PI / 2 },
    );
  }
  const chevPostInst = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.12, 1.05, 0.08)), bollardMat, Math.max(1, chevronSpots.length));
  const chevSignInst = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.56, 0.56, 0.07)), chevronMat, Math.max(1, chevronSpots.length));
  chevronSpots.forEach((cs, i) => {
    const cy = terrainHeightAt(cs.x, cs.z) + ROAD_SURFACE_OFFSET;
    dummy.position.set(cs.x, cy + 0.52, cs.z);
    dummy.rotation.set(0, cs.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chevPostInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(cs.x, cy + 1.05, cs.z);
    dummy.updateMatrix();
    chevSignInst.setMatrixAt(i, dummy.matrix);
  });
  chevPostInst.instanceMatrix.needsUpdate = true;
  chevSignInst.instanceMatrix.needsUpdate = true;
  group.add(chevPostInst, chevSignInst);

  // Durbar Marg Urban Curb Planters with Sculpted 3D Shrubs + Steel Sidewalk Bollards
  const shrubGeo = trackGeo(buildShrubGeo());
  const planterSpots: [number, number][] = [];
  for (let z = -190; z <= 190; z += 44) {
    if (Math.abs(z) < 22) continue;
    planterSpots.push([-10.2, z], [10.2, z]);
  }
  const planterBoxInst = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(1.45, 0.52, 2.2)), graniteMat, Math.max(1, planterSpots.length));
  const shrubInst = new THREE.InstancedMesh(shrubGeo, leafCrownMat, Math.max(1, planterSpots.length));
  const bollardInst = new THREE.InstancedMesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.105, 0.85, 8)), bollardMat, Math.max(1, planterSpots.length * 2));
  planterSpots.forEach(([px, pz], i) => {
    const py = terrainHeightAt(px, pz) + 0.25;
    dummy.position.set(px, py + 0.26, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    planterBoxInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(px, py + 0.5, pz);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.setScalar(0.95 + (i % 3) * 0.14);
    dummy.updateMatrix();
    shrubInst.setMatrixAt(i, dummy.matrix);
    for (let k = 0; k < 2; k++) {
      dummy.position.set(px, py + 0.42, pz + (k === 0 ? -1.85 : 1.85));
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(i * 2 + k, dummy.matrix);
    }
  });
  planterBoxInst.instanceMatrix.needsUpdate = true;
  shrubInst.instanceMatrix.needsUpdate = true;
  bollardInst.instanceMatrix.needsUpdate = true;
  group.add(planterBoxInst, shrubInst, bollardInst);

  // 4 Cantilever 3-Aspect Traffic Signals at Central Durbar Marg × East-West Intersection
  const sigPoleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.34 }));
  const sigHouseMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161920, metalness: 0.35, roughness: 0.6 }));
  const sigRedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const sigAmberMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const sigGreenMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  const signalConfigs: [number, number, number][] = [
    [-10.4, -10.4, Math.PI * 0.5],
    [10.4, -10.4, Math.PI],
    [10.4, 10.4, -Math.PI * 0.5],
    [-10.4, 10.4, 0],
  ];
  for (const [sx, sz, ry] of signalConfigs) {
    const sig = buildTrafficSignalGroup(sigPoleMat, sigHouseMat, sigRedMat, sigAmberMat, sigGreenMat, trackGeo);
    sig.position.set(sx, terrainHeightAt(sx, sz) + 0.1, sz);
    sig.rotation.y = ry;
    group.add(sig);
  }

  // 9. SCULPTED GOOSENECK COBRA-HEAD STREET LAMPS (TubeGeometry arch, bolted plinth, gusset brace, beveled LED head & dusk glow halo!)
  const plinthMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.92, metalness: 0.05 }));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.34 }));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffdfab }));
  const lampHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd58a,
      map: textures.particleMap,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const lp = buildLampParts();
  const plinthGeo = trackGeo(lp.plinthGeo);
  const poleGeo = trackGeo(lp.poleGeo);
  const cobraGeo = trackGeo(lp.cobraGeo);
  const bulbGeo = trackGeo(lp.bulbGeo);
  const haloGeo = trackGeo(lp.haloGeo);

  const dynamicPoles: DynamicPole[] = layout.lamps.map((spot) => {
    const g = new THREE.Group();
    const gy = terrainHeightAt(spot.x, spot.z);
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    const poleArch = new THREE.Mesh(poleGeo, poleMat);
    const cobra = new THREE.Mesh(cobraGeo, poleMat);
    cobra.position.set(2.42, 8.12, 0);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(2.46, 8.05, 0);
    const halo = new THREE.Mesh(haloGeo, lampHaloMat);
    halo.position.set(2.46, 7.96, 0);
    g.add(plinth, poleArch, cobra, bulb, halo);
    g.position.set(spot.x, gy - 0.1, spot.z);
    g.rotation.y = spot.rotY;
    group.add(g);
    return {
      spot,
      group: g,
      broken: false,
      px: spot.x,
      py: gy - 0.1,
      pz: spot.z,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: spot.rotY,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
    };
  });

  // 10. PERSISTENT SKIDMARKS
  const skidGeo = trackGeo(new THREE.PlaneGeometry(0.32, 0.85));
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x050507, transparent: true, opacity: 0.42, depthWrite: false }));
  const skidInst = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
  skidInst.frustumCulled = false;
  skidInst.count = 0;
  group.add(skidInst);
  let skidHead = 0;

  // 11. DRIFT SMOKE, ENGINE SMOKE, FIRE, SPARKS & FLYING 3D CRASH DEBRIS
  const makePointPool = (max: number, color: number, size: number, additive = false, opacity = 0.6) => {
    const arr = new Float32Array(max * 3);
    for (let i = 0; i < max; i++) arr[i * 3 + 1] = -999;
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = trackMat(
      new THREE.PointsMaterial({
        map: textures.particleMap,
        color,
        size,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    group.add(pts);
    return { arr, geo, pts, mat };
  };

  const smokePool = makePointPool(MAX_SMOKE, 0xdce4ee, 2.2, false, 0.36);
  const smokeMeta = Array.from({ length: MAX_SMOKE }, () => ({ vx: 0, vy: 0, vz: 0, life: 0 }));
  let smokeHead = 0;

  const sparkPool = makePointPool(MAX_SPARKS, 0xffaa33, 0.62, true, 0.96);
  const sparkMeta = Array.from({ length: MAX_SPARKS }, () => ({ vx: 0, vy: 0, vz: 0, life: 0 }));
  let sparkHead = 0;

  const firePool = makePointPool(MAX_FIRE, 0xff5500, 1.5, true, 0.85);
  const fireMeta = Array.from({ length: MAX_FIRE }, () => ({ vx: 0, vy: 0, vz: 0, life: 0 }));
  let fireHead = 0;

  const debrisGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const debrisMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 }));
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisInst.frustumCulled = false;
  const debrisColor = new THREE.Color();
  const debrisPieces: DebrisPiece[] = Array.from({ length: MAX_DEBRIS }, (_, i) => {
    debrisColor.setHex(i % 4 === 0 ? 0x0d5b42 : i % 4 === 1 ? 0x111827 : i % 4 === 2 ? 0xdbeafe : 0x64748b);
    debrisInst.setColorAt(i, debrisColor);
    dummy.position.set(0, -999, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    debrisInst.setMatrixAt(i, dummy.matrix);
    return { active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0, sx: 0.2, sy: 0.06, sz: 0.2, life: 0 };
  });
  if (debrisInst.instanceColor) debrisInst.instanceColor.needsUpdate = true;
  debrisInst.instanceMatrix.needsUpdate = true;
  group.add(debrisInst);
  let debrisHead = 0;

  const flyingWing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.05, 0.34)), trackMat(new THREE.MeshStandardMaterial({ color: 0x141820, metalness: 0.45, roughness: 0.3 })));
  flyingWing.visible = false;
  group.add(flyingWing);
  const wingState = { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0 };

  const rainArr = new Float32Array(RAIN_COUNT * 6);
  const rainMeta = Array.from({ length: RAIN_COUNT }, () => ({ x: (Math.random() - 0.5) * 44, y: Math.random() * 20, z: (Math.random() - 0.5) * 44, s: 18 + Math.random() * 8 }));
  const rainGeo = trackGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
  const rainLines = new THREE.LineSegments(rainGeo, trackMat(new THREE.LineBasicMaterial({ color: 0xa5c8f0, transparent: true, opacity: 0.34, depthWrite: false })));
  rainLines.visible = false;
  rainLines.frustumCulled = false;
  group.add(rainLines);

  let currentMode: EnvMode = 'golden';
  const setMode = (mode: EnvMode) => {
    currentMode = mode;
    const cfg = ENV_PRESETS[mode];
    skyMat.uniforms.uTopColor.value.setHex(cfg.skyTop);
    skyMat.uniforms.uMidColor.value.setHex(cfg.skyMid);
    skyMat.uniforms.uHorizonColor.value.setHex(cfg.skyHorizon);
    skyMat.uniforms.uSunColor.value.setHex(cfg.sunColor);
    skyMat.uniforms.uSunDir.value.set(...cfg.sunPos).normalize();
    skyMat.uniforms.uSunPower.value = cfg.isStudio ? 0 : cfg.isNight ? 0.8 : 1.25;
    rainLines.visible = cfg.hasRain;
    roadMat.roughness = cfg.hasRain ? 0.48 : 0.92;
    roadMat.metalness = cfg.hasRain ? 0.36 : 0.04;
    roadMat.envMapIntensity = cfg.hasRain ? 0.65 : 0.08;
    bulbMat.color.setHex(cfg.id === 'night_rain' ? 0xe0f2fe : 0xffdfab);
    lampHaloMat.color.setHex(cfg.id === 'night_rain' ? 0xbce3ff : 0xffcf7d);
    lampHaloMat.opacity = cfg.isNight ? 0.58 : mode === 'dusk' ? 0.34 : 0.0;
  };

  const addSkidmark = (x: number, y: number, z: number, heading: number, intensity: number) => {
    dummy.position.set(x, y + 0.025, z);
    dummy.rotation.set(0, heading, 0);
    dummy.scale.set(1, 1, 0.85 + intensity * 0.65);
    dummy.updateMatrix();
    skidInst.setMatrixAt(skidHead, dummy.matrix);
    skidHead = (skidHead + 1) % MAX_SKIDS;
    skidInst.count = Math.min(MAX_SKIDS, skidInst.count + 1);
    skidInst.instanceMatrix.needsUpdate = true;
  };

  const spawnCrashSparks = (crash: CrashEvent) => {
    const count = Math.round(14 + crash.severity * 28);
    for (let i = 0; i < count; i++) {
      const m = sparkMeta[sparkHead];
      const bi = sparkHead * 3;
      sparkPool.arr[bi] = crash.x + (Math.random() - 0.5) * 0.5;
      sparkPool.arr[bi + 1] = crash.y + 0.15 + Math.random() * 0.45;
      sparkPool.arr[bi + 2] = crash.z + (Math.random() - 0.5) * 0.5;
      const spd = 4 + Math.random() * 14 * crash.severity;
      m.vx = crash.nx * spd * 0.75 + (Math.random() - 0.5) * spd;
      m.vy = 2.5 + Math.random() * 8.5 * crash.severity;
      m.vz = crash.nz * spd * 0.75 + (Math.random() - 0.5) * spd;
      m.life = 0.45 + Math.random() * 0.55;
      sparkHead = (sparkHead + 1) % MAX_SPARKS;
    }
    sparkPool.geo.attributes.position.needsUpdate = true;
  };

  const spawnCrashDebris = (crash: CrashEvent, carVx: number, carVz: number) => {
    const count = Math.round(10 + crash.severity * 22);
    for (let i = 0; i < count; i++) {
      const d = debrisPieces[debrisHead];
      d.active = true;
      d.x = crash.x + (Math.random() - 0.5) * 0.8;
      d.y = crash.y + 0.25 + Math.random() * 0.5;
      d.z = crash.z + (Math.random() - 0.5) * 0.8;
      const blast = 4 + Math.random() * 13 * crash.severity;
      d.vx = carVx * 0.25 + crash.nx * blast * 0.65 + (Math.random() - 0.5) * blast;
      d.vy = 4.2 + Math.random() * 9.5 * crash.severity;
      d.vz = carVz * 0.25 + crash.nz * blast * 0.65 + (Math.random() - 0.5) * blast;
      d.rx = Math.random() * Math.PI;
      d.ry = Math.random() * Math.PI;
      d.rz = Math.random() * Math.PI;
      d.vrx = (Math.random() - 0.5) * 18;
      d.vry = (Math.random() - 0.5) * 18;
      d.vrz = (Math.random() - 0.5) * 18;
      d.sx = 0.14 + Math.random() * 0.42;
      d.sy = 0.03 + Math.random() * 0.1;
      d.sz = 0.12 + Math.random() * 0.34;
      d.life = 8.0 + Math.random() * 5.0;
      debrisHead = (debrisHead + 1) % MAX_DEBRIS;
    }
  };

  const knockPole = (propIndex: number, carVx: number, carVz: number) => {
    const p = dynamicPoles[propIndex];
    if (!p || p.broken) return;
    p.broken = true;
    p.vx = carVx * 0.88 + (Math.random() - 0.5) * 3;
    p.vy = 4.8 + Math.min(6, Math.hypot(carVx, carVz) * 0.18);
    p.vz = carVz * 0.88 + (Math.random() - 0.5) * 3;
    p.vrx = (Math.random() - 0.5) * 6 + carVz * 0.14;
    p.vrz = (Math.random() - 0.5) * 6 - carVx * 0.14;
    p.vry = (Math.random() - 0.5) * 4;
  };

  const spawnFlyingWing = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    wingState.active = true;
    wingState.x = x;
    wingState.y = y + 1.1;
    wingState.z = z;
    wingState.vx = vx * 0.45 + (Math.random() - 0.5) * 4;
    wingState.vy = Math.max(6, vy + 7.5);
    wingState.vz = vz * 0.45 + (Math.random() - 0.5) * 4;
    wingState.vrx = 6.2;
    wingState.vry = 3.8;
    wingState.vrz = 2.4;
    flyingWing.visible = true;
  };

  const resetPoles = () => {
    for (const p of dynamicPoles) {
      p.broken = false;
      p.px = p.spot.x;
      p.py = terrainHeightAt(p.spot.x, p.spot.z);
      p.pz = p.spot.z;
      p.vx = p.vy = p.vz = 0;
      p.rx = p.rz = 0;
      p.ry = p.spot.rotY;
      p.group.position.set(p.px, p.py, p.pz);
      p.group.rotation.set(0, p.spot.rotY, 0);
    }
  };

  const clearDebris = () => {
    wingState.active = false;
    flyingWing.visible = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      debrisPieces[i].active = false;
      dummy.position.set(0, -999, 0);
      dummy.scale.setScalar(0.01);
      dummy.updateMatrix();
      debrisInst.setMatrixAt(i, dummy.matrix);
    }
    debrisInst.instanceMatrix.needsUpdate = true;
  };

  const updateFx: KathmanduWorldRig['updateFx'] = (fx) => {
    const dt = fx.dt;
    if (dt <= 0) return;

    if (fx.isDrifting) {
      for (const wPos of [fx.rlWorld, fx.rrWorld]) {
        const m = smokeMeta[smokeHead];
        const bi = smokeHead * 3;
        smokePool.arr[bi] = wPos.x + (Math.random() - 0.5) * 0.35;
        smokePool.arr[bi + 1] = wPos.y + 0.14;
        smokePool.arr[bi + 2] = wPos.z + (Math.random() - 0.5) * 0.35;
        m.vx = (Math.random() - 0.5) * 1.4;
        m.vy = 1.2 + Math.random() * 1.4;
        m.vz = (Math.random() - 0.5) * 1.4;
        m.life = 1.0 + Math.random() * 0.7;
        smokeHead = (smokeHead + 1) % MAX_SMOKE;
      }
    }
    if (fx.smoking && Math.random() < 0.75) {
      const m = smokeMeta[smokeHead];
      const bi = smokeHead * 3;
      smokePool.arr[bi] = fx.hoodWorld.x + (Math.random() - 0.5) * 0.45;
      smokePool.arr[bi + 1] = fx.hoodWorld.y + 0.18;
      smokePool.arr[bi + 2] = fx.hoodWorld.z + (Math.random() - 0.5) * 0.45;
      m.vx = (Math.random() - 0.5) * 1.1;
      m.vy = 2.6 + Math.random() * 1.6;
      m.vz = (Math.random() - 0.5) * 1.1;
      m.life = 1.1 + Math.random() * 0.6;
      smokeHead = (smokeHead + 1) % MAX_SMOKE;
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      const m = smokeMeta[i];
      if (m.life > 0) {
        m.life -= dt;
        const bi = i * 3;
        smokePool.arr[bi] += m.vx * dt;
        smokePool.arr[bi + 1] += m.vy * dt;
        smokePool.arr[bi + 2] += m.vz * dt;
        if (m.life <= 0) smokePool.arr[bi + 1] = -999;
      }
    }
    smokePool.geo.attributes.position.needsUpdate = true;

    if (fx.onFire) {
      for (let k = 0; k < 2; k++) {
        const m = fireMeta[fireHead];
        const bi = fireHead * 3;
        firePool.arr[bi] = fx.hoodWorld.x + (Math.random() - 0.5) * 0.55;
        firePool.arr[bi + 1] = fx.hoodWorld.y + 0.12;
        firePool.arr[bi + 2] = fx.hoodWorld.z + (Math.random() - 0.5) * 0.55;
        m.vx = (Math.random() - 0.5) * 1.4;
        m.vy = 3.2 + Math.random() * 2.5;
        m.vz = (Math.random() - 0.5) * 1.4;
        m.life = 0.28 + Math.random() * 0.22;
        fireHead = (fireHead + 1) % MAX_FIRE;
      }
    }
    for (let i = 0; i < MAX_FIRE; i++) {
      const m = fireMeta[i];
      if (m.life > 0) {
        m.life -= dt;
        const bi = i * 3;
        firePool.arr[bi] += m.vx * dt;
        firePool.arr[bi + 1] += m.vy * dt;
        firePool.arr[bi + 2] += m.vz * dt;
        if (m.life <= 0) firePool.arr[bi + 1] = -999;
      }
    }
    firePool.geo.attributes.position.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      const m = sparkMeta[i];
      if (m.life > 0) {
        m.life -= dt;
        const bi = i * 3;
        m.vy -= 18 * dt;
        sparkPool.arr[bi] += m.vx * dt;
        sparkPool.arr[bi + 1] += m.vy * dt;
        sparkPool.arr[bi + 2] += m.vz * dt;
        const gy = terrainHeightAt(sparkPool.arr[bi], sparkPool.arr[bi + 2]) + 0.08;
        if (sparkPool.arr[bi + 1] < gy) {
          sparkPool.arr[bi + 1] = gy;
          m.vy *= -0.45;
          m.vx *= 0.72;
          m.vz *= 0.72;
        }
        if (m.life <= 0) sparkPool.arr[bi + 1] = -999;
      }
    }
    sparkPool.geo.attributes.position.needsUpdate = true;

    let dirtyDebris = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = debrisPieces[i];
      if (!d.active) continue;
      dirtyDebris = true;
      d.life -= dt;
      d.vy -= 18 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const gy = terrainHeightAt(d.x, d.z) + d.sy * 0.5 + 0.04;
      if (d.y <= gy) {
        d.y = gy;
        d.vy = Math.abs(d.vy) > 1.2 ? -d.vy * 0.36 : 0;
        d.vx *= 0.76;
        d.vz *= 0.76;
        d.vrx *= 0.72;
        d.vry *= 0.72;
        d.vrz *= 0.72;
      }
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;
      if (d.life <= 0) {
        d.active = false;
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0.01);
      } else {
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(d.rx, d.ry, d.rz);
        dummy.scale.set(d.sx, d.sy, d.sz);
      }
      dummy.updateMatrix();
      debrisInst.setMatrixAt(i, dummy.matrix);
    }
    if (dirtyDebris) debrisInst.instanceMatrix.needsUpdate = true;

    if (wingState.active) {
      wingState.vy -= 16 * dt;
      wingState.x += wingState.vx * dt;
      wingState.y += wingState.vy * dt;
      wingState.z += wingState.vz * dt;
      const gy = terrainHeightAt(wingState.x, wingState.z) + 0.08;
      if (wingState.y <= gy) {
        wingState.y = gy;
        wingState.vy = Math.abs(wingState.vy) > 1.4 ? -wingState.vy * 0.3 : 0;
        wingState.vx *= 0.78;
        wingState.vz *= 0.78;
        wingState.vrx *= 0.75;
        wingState.vry *= 0.75;
        wingState.vrz *= 0.75;
      }
      wingState.rx += wingState.vrx * dt;
      wingState.ry += wingState.vry * dt;
      wingState.rz += wingState.vrz * dt;
      flyingWing.position.set(wingState.x, wingState.y, wingState.z);
      flyingWing.rotation.set(wingState.rx, wingState.ry, wingState.rz);
    }

    for (const p of dynamicPoles) {
      if (!p.broken) continue;
      if (Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.vz) + Math.abs(p.vrx) + Math.abs(p.vrz) < 0.05) continue;
      p.vy -= 17 * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;
      const gy = terrainHeightAt(p.px, p.pz) + 0.14;
      if (p.py <= gy) {
        p.py = gy;
        p.vy = Math.abs(p.vy) > 1.2 ? -p.vy * 0.25 : 0;
        p.vx *= 0.76;
        p.vz *= 0.76;
        p.vrx *= 0.7;
        p.vry *= 0.7;
        p.vrz *= 0.7;
        p.rx = p.rx + (Math.sign(p.rx || 1) * (Math.PI / 2) - p.rx) * 0.25;
      } else {
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;
      }
      p.group.position.set(p.px, p.py, p.pz);
      p.group.rotation.set(p.rx, p.ry, p.rz);
    }

    if (ENV_PRESETS[currentMode].hasRain) {
      for (let i = 0; i < RAIN_COUNT; i++) {
        const r = rainMeta[i];
        r.y -= r.s * dt;
        if (r.y < 0) {
          r.y = 16 + Math.random() * 6;
          r.x = (Math.random() - 0.5) * 44;
          r.z = (Math.random() - 0.5) * 44;
        }
        const bi = i * 6;
        rainArr[bi] = fx.carX + r.x;
        rainArr[bi + 1] = fx.carY + r.y;
        rainArr[bi + 2] = fx.carZ + r.z;
        rainArr[bi + 3] = fx.carX + r.x;
        rainArr[bi + 4] = fx.carY + r.y - 0.85;
        rainArr[bi + 5] = fx.carZ + r.z + 0.15;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // Animate articulated soaring Himalayan eagles (banking thermal glides + rare natural wingbeats!)
    const tNow = fx.simTime ?? 0;
    for (const b of eagles) {
      const a = tNow * b.speed + b.phase;
      const altWave = Math.sin(a * 1.4) * 3.8;
      b.eg.position.set(b.cx + Math.cos(a) * b.radius, b.alt + altWave, b.cz + Math.sin(a) * b.radius);
      b.eg.rotation.order = 'YXZ';
      b.eg.rotation.y = -a;
      // Natural slight inward bank into thermal circle
      b.eg.rotation.z = 0.24 + Math.sin(a * 0.7) * 0.06;
      // Periodic graceful soaring beat (glides ~70% of the time, flaps gently ~30% of the time)
      const cycle = (tNow + b.phase * 2.1) % 9.0;
      const flapEnv = cycle < 2.4 ? Math.sin((cycle / 2.4) * Math.PI) : 0;
      const beat = Math.sin(tNow * 5.2 + b.phase) * flapEnv;
      const baseDihedral = 0.1;
      b.wingL.rotation.z = -(baseDihedral + beat * 0.34);
      b.wingR.rotation.z = baseDihedral + beat * 0.34;
      b.wlOuterPivot.rotation.z = 0.12 + beat * 0.24;
      b.wrOuterPivot.rotation.z = 0.12 + beat * 0.24;
    }
  };

  return {
    group,
    circleColliders: layout.circleColliders,
    boxColliders: layout.boxColliders,
    setMode,
    addSkidmark,
    clearSkidmarks: () => {
      skidInst.count = 0;
      skidHead = 0;
    },
    spawnCrashSparks,
    spawnCrashDebris,
    knockPole,
    spawnFlyingWing,
    resetPoles,
    clearDebris,
    updateFx,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      localTextures.forEach((t) => t.dispose());
    },
  };
}
