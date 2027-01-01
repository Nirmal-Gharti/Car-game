import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { ROAD_TILE_LENGTH } from './kinematics';

export type EnvMode = 'dusk' | 'night_rain' | 'golden' | 'studio';

export interface EnvPresetConfig {
  id: EnvMode;
  label: string;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  isNight: boolean;
  hasRain: boolean;
  isStudio: boolean;
  exposure: number;
}

export const ENV_PRESETS: Record<EnvMode, EnvPresetConfig> = {
  dusk: {
    id: 'dusk',
    label: 'Twilight',
    skyTop: 0x0c1938,
    skyMid: 0x2c3663,
    skyHorizon: 0xe3875e,
    fogColor: 0x3b2c3d,
    fogDensity: 0.0026,
    sunColor: 0xffb37d,
    sunIntensity: 2.5,
    sunPos: [-120, 48, -190],
    hemiSky: 0x6f94cf,
    hemiGround: 0x1e2028,
    hemiIntensity: 1.0,
    rimColor: 0xff9a6c,
    rimIntensity: 1.25,
    isNight: true,
    hasRain: false,
    isStudio: false,
    exposure: 1.08,
  },
  night_rain: {
    id: 'night_rain',
    label: 'Night Rain',
    skyTop: 0x040914,
    skyMid: 0x0f1d38,
    skyHorizon: 0x243b5e,
    fogColor: 0x101a2e,
    fogDensity: 0.0042,
    sunColor: 0x9ec0f0,
    sunIntensity: 1.45,
    sunPos: [80, 90, -160],
    hemiSky: 0x4b6fa8,
    hemiGround: 0x0d121a,
    hemiIntensity: 0.92,
    rimColor: 0x60a5fa,
    rimIntensity: 1.15,
    isNight: true,
    hasRain: true,
    isStudio: false,
    exposure: 1.12,
  },
  golden: {
    id: 'golden',
    label: 'Golden',
    skyTop: 0x1a5cb8,
    skyMid: 0x5696df,
    skyHorizon: 0xd0e4f7,
    fogColor: 0xbcd4ec,
    fogDensity: 0.00024,
    sunColor: 0xffe8c2,
    sunIntensity: 3.1,
    sunPos: [-180, 145, 110],
    hemiSky: 0xaad0fa,
    hemiGround: 0x2c3b24,
    hemiIntensity: 1.08,
    rimColor: 0xffd596,
    rimIntensity: 1.2,
    isNight: false,
    hasRain: false,
    isStudio: false,
    exposure: 1.02,
  },
  studio: {
    id: 'studio',
    label: 'Studio',
    skyTop: 0x181f2a,
    skyMid: 0x2a3342,
    skyHorizon: 0x3d485c,
    fogColor: 0x242c3a,
    fogDensity: 0.003,
    sunColor: 0xf8fafc,
    sunIntensity: 2.4,
    sunPos: [60, 120, 80],
    hemiSky: 0xdbe4f0,
    hemiGround: 0x202630,
    hemiIntensity: 1.15,
    rimColor: 0xe2e8f0,
    rimIntensity: 1.4,
    isNight: false,
    hasRain: false,
    isStudio: true,
    exposure: 1.06,
  },
};

export interface EnvironmentRig {
  group: THREE.Group;
  skyMat: THREE.ShaderMaterial;
  roadMat: THREE.MeshStandardMaterial;
  setMode: (mode: EnvMode) => void;
  update: (distanceM: number, speedMs: number, dt: number, latPos: number, slip: number) => void;
  dispose: () => void;
}

const LAMP_COUNT = 16;
const LAMP_SPACING = 24;
const LAMP_SPAN = LAMP_COUNT * LAMP_SPACING;
const POST_COUNT = 48;
const POST_SPACING = 8;
const POST_SPAN = POST_COUNT * POST_SPACING;
const TREE_COUNT = 26;
const TREE_SPAN = 320;
const RAIN_COUNT = 650;
const SPRAY_COUNT = 90;

export function buildEnvironment(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): EnvironmentRig {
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

  // 1. Cinematic Multi-Stop GLSL Sky Dome
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(ENV_PRESETS.dusk.skyTop) },
        uMidColor: { value: new THREE.Color(ENV_PRESETS.dusk.skyMid) },
        uHorizonColor: { value: new THREE.Color(ENV_PRESETS.dusk.skyHorizon) },
        uSunDir: { value: new THREE.Vector3(-0.5, 0.2, -0.84).normalize() },
        uSunColor: { value: new THREE.Color(0xffb37d) },
        uSunPower: { value: 1.0 },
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
          vec3 lower = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));
          vec3 col = mix(lower, uTopColor, smoothstep(0.18, 0.78, h));
          float sunAmt = max(dot(dir, uSunDir), 0.0);
          col += uSunColor * pow(sunAmt, 12.0) * 0.42 * uSunPower;
          col += uSunColor * pow(sunAmt, 260.0) * 1.5 * uSunPower;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  const skyMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(320, 32, 18)), skyMat);
  group.add(skyMesh);

  // 2. Dark Wet Asphalt Highway (controlled envMapIntensity prevents washed-out glare!)
  const roadLen = 380;
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b92a0,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.016,
      roughnessMap: textures.asphaltRough,
      roughness: 0.9,
      metalness: 0.05,
      envMapIntensity: 0.14,
    }),
  );
  textures.asphaltMap.repeat.set(1, roadLen / (ROAD_TILE_LENGTH / 2));
  textures.asphaltBump.repeat.set(4, roadLen / 6);
  textures.asphaltRough.repeat.set(2, roadLen / 18);

  const roadMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(11.6, roadLen)), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, 0, -40);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Wide surrounding coastal valley terrain offset at y=-0.04
  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f1218,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.15,
    }),
  );
  const terrain = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(680, 680)), terrainMat);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.y = -0.04;
  terrain.receiveShadow = true;
  group.add(terrain);

  // 3. Roadside Highway Corridor Props
  const highwayProps = new THREE.Group();
  group.add(highwayProps);

  // Guardrails
  const railMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c6370, metalness: 0.65, roughness: 0.48 }));
  const railGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.3, roadLen));
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(s * 6.05, 0.54, -40);
    highwayProps.add(rail);
  }

  const postGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.74, 0.12));
  const postInst = new THREE.InstancedMesh(postGeo, railMat, POST_COUNT * 2);
  postInst.frustumCulled = false;
  highwayProps.add(postInst);

  const reflGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.1, 0.04));
  const reflMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const reflInst = new THREE.InstancedMesh(reflGeo, reflMat, POST_COUNT * 2);
  reflInst.frustumCulled = false;
  highwayProps.add(reflInst);

  // Overhead highway street lamps
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1f242d, metalness: 0.7, roughness: 0.5 }));
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 6.8, 10));
  const armGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.09, 0.1));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd7a8 }));
  const bulbGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.07, 0.22));

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, LAMP_COUNT * 2);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, LAMP_COUNT * 2);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, LAMP_COUNT * 2);
  poleInst.frustumCulled = false;
  armInst.frustumCulled = false;
  bulbInst.frustumCulled = false;
  highwayProps.add(poleInst, armInst, bulbInst);

  // Soft warm street lamp pools on dark asphalt
  const poolGeo = trackGeo(new THREE.PlaneGeometry(7.8, 9.2));
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.particleMap,
      color: 0xffbc78,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, LAMP_COUNT * 2);
  poolInst.frustumCulled = false;
  highwayProps.add(poolInst);

  // Scrolling distant pine silhouettes with slim trunks pushed cleanly behind guardrail
  const treeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0d1512,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.08,
    }),
  );
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e1815,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const treeGeo = trackGeo(new THREE.ConeGeometry(1.5, 5.2, 7));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 6));
  const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, TREE_COUNT * 2);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_COUNT * 2);
  treeInst.frustumCulled = false;
  trunkInst.frustumCulled = false;
  highwayProps.add(treeInst, trunkInst);

  // Distant Rolling Horizon Mountain Range (smooth continuous low ridge pushed far back into fog!)
  const ridgeRadius = 210;
  const ridgeSegments = 72;
  const ridgeGeo = trackGeo(new THREE.CylinderGeometry(ridgeRadius, ridgeRadius, 46, ridgeSegments, 1, true));
  const rPos = ridgeGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const y = rPos.getY(i);
    if (y > 0) {
      const ang = Math.atan2(rPos.getZ(i), rPos.getX(i));
      const h =
        16 +
        Math.sin(ang * 5.0) * 11 +
        Math.cos(ang * 9.0 + 1.2) * 7.5 +
        Math.sin(ang * 15.0 + 0.4) * 3.5;
      rPos.setY(i, h);
    } else {
      rPos.setY(i, -6);
    }
  }
  ridgeGeo.computeVertexNormals();
  const ridgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x141621,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.08,
      side: THREE.BackSide,
    }),
  );
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  highwayProps.add(ridgeMesh);

  // 4. Studio Overhead Light Arch Bay (clean minimalist automotive showroom)
  const studioProps = new THREE.Group();
  studioProps.visible = false;
  const stripMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
  const stripGeo = trackGeo(new THREE.PlaneGeometry(0.95, 22));
  stripGeo.rotateX(Math.PI / 2);
  for (const sx of [-3.4, 0, 3.4]) {
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(sx, 5.1, -1);
    studioProps.add(strip);
  }
  const archBeamGeo = trackGeo(new THREE.BoxGeometry(22.4, 0.36, 0.65));
  const studioPillarMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c212b, roughness: 0.55, metalness: 0.35 }));
  const studioPillarGeo = trackGeo(new THREE.BoxGeometry(0.45, 5.4, 0.65));
  for (let i = -2; i <= 2; i++) {
    const zPos = i * 10;
    const beam = new THREE.Mesh(archBeamGeo, studioPillarMat);
    beam.position.set(0, 5.4, zPos);
    studioProps.add(beam);
    for (const sx of [-11, 11]) {
      const p = new THREE.Mesh(studioPillarGeo, studioPillarMat);
      p.position.set(sx, 2.7, zPos);
      studioProps.add(p);
    }
  }
  group.add(studioProps);

  // 5. Falling Rain Streaks (Night Rain mode)
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainMeta: { x: number; y: number; z: number; speed: number }[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainMeta.push({
      x: (Math.random() - 0.5) * 26,
      y: Math.random() * 14,
      z: (Math.random() - 0.5) * 44,
      speed: 14 + Math.random() * 10,
    });
  }
  const rainGeo = trackGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xa5c8f0,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  );
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.visible = false;
  group.add(rainLines);

  // 6. Tire Spray / Mist Particles
  const sprayPos = new Float32Array(SPRAY_COUNT * 3);
  const sprayVel: { x: number; y: number; z: number; life: number }[] = [];
  for (let i = 0; i < SPRAY_COUNT; i++) {
    sprayPos[i * 3 + 1] = -10;
    sprayVel.push({ x: 0, y: 0, z: 0, life: Math.random() });
  }
  const sprayGeo = trackGeo(new THREE.BufferGeometry());
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = trackMat(
    new THREE.PointsMaterial({
      map: textures.particleMap,
      color: 0xcbd5e1,
      size: 0.68,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  group.add(sprayPoints);

  const dummy = new THREE.Object3D();
  let currentMode: EnvMode = 'dusk';

  const setMode = (mode: EnvMode) => {
    currentMode = mode;
    const cfg = ENV_PRESETS[mode];
    skyMat.uniforms.uTopColor.value.setHex(cfg.skyTop);
    skyMat.uniforms.uMidColor.value.setHex(cfg.skyMid);
    skyMat.uniforms.uHorizonColor.value.setHex(cfg.skyHorizon);
    skyMat.uniforms.uSunColor.value.setHex(cfg.sunColor);
    skyMat.uniforms.uSunDir.value.set(...cfg.sunPos).normalize();
    skyMat.uniforms.uSunPower.value = cfg.isStudio ? 0.0 : cfg.isNight ? 0.85 : 1.15;

    highwayProps.visible = !cfg.isStudio;
    studioProps.visible = cfg.isStudio;
    rainLines.visible = cfg.hasRain;

    if (cfg.isStudio) {
      roadMat.map = textures.studioFloorMap;
      roadMat.roughnessMap = null;
      roadMat.bumpMap = null;
      roadMat.roughness = 0.28;
      roadMat.metalness = 0.2;
      roadMat.envMapIntensity = 0.45;
      terrainMat.color.setHex(0x14171d);
      terrainMat.roughness = 0.35;
    } else {
      roadMat.map = textures.asphaltMap;
      roadMat.roughnessMap = textures.asphaltRough;
      roadMat.bumpMap = textures.asphaltBump;
      roadMat.roughness = cfg.hasRain ? 0.68 : 0.86;
      roadMat.metalness = cfg.hasRain ? 0.22 : 0.08;
      roadMat.envMapIntensity = cfg.hasRain ? 0.36 : 0.22;
      terrainMat.color.setHex(cfg.id === 'golden' ? 0x2d241c : 0x0e1017);
      terrainMat.roughness = 0.96;
      ridgeMat.color.setHex(cfg.id === 'golden' ? 0x3b2d2a : 0x151722);
    }
    roadMat.needsUpdate = true;

    bulbMat.color.setHex(cfg.id === 'night_rain' ? 0xdbeafe : 0xffd7a8);
    poolMat.color.setHex(cfg.id === 'night_rain' ? 0x93c5fd : 0xffbe80);
    poolMat.opacity = cfg.isNight ? (cfg.hasRain ? 0.2 : 0.14) : 0.03;
    sprayMat.opacity = cfg.hasRain ? 0.34 : cfg.isStudio ? 0.0 : 0.14;
  };

  setMode('dusk');

  const update = (distanceM: number, speedMs: number, dt: number, latPos: number, slip: number) => {
    const cfg = ENV_PRESETS[currentMode];

    if (!cfg.isStudio) {
      textures.asphaltMap.offset.y = (distanceM / (ROAD_TILE_LENGTH / 2)) % 1;
      textures.asphaltBump.offset.y = (distanceM / 6) % 1;
      textures.asphaltRough.offset.y = (distanceM / 18) % 1;
    } else {
      textures.studioFloorMap.offset.y = (distanceM / 8) % 1;
    }

    if (!cfg.isStudio) {
      let idx = 0;
      for (let i = 0; i < LAMP_COUNT; i++) {
        const rawZ = (i * LAMP_SPACING + distanceM) % LAMP_SPAN;
        const z = rawZ - LAMP_SPAN + 90;
        for (const side of [-1, 1]) {
          dummy.position.set(side * 6.95, 3.4, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          poleInst.setMatrixAt(idx, dummy.matrix);

          dummy.position.set(side * 5.75, 6.75, z);
          dummy.updateMatrix();
          armInst.setMatrixAt(idx, dummy.matrix);

          dummy.position.set(side * 4.55, 6.68, z);
          dummy.updateMatrix();
          bulbInst.setMatrixAt(idx, dummy.matrix);

          dummy.position.set(side * 3.6, 0.022, z);
          dummy.updateMatrix();
          poolInst.setMatrixAt(idx, dummy.matrix);
          idx++;
        }
      }
      poleInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      poolInst.instanceMatrix.needsUpdate = true;

      let pIdx = 0;
      for (let i = 0; i < POST_COUNT; i++) {
        const rawZ = (i * POST_SPACING + distanceM) % POST_SPAN;
        const z = rawZ - POST_SPAN + 90;
        for (const side of [-1, 1]) {
          dummy.position.set(side * 6.18, 0.37, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postInst.setMatrixAt(pIdx, dummy.matrix);

          dummy.position.set(side * 5.96, 0.59, z);
          dummy.updateMatrix();
          reflInst.setMatrixAt(pIdx, dummy.matrix);
          pIdx++;
        }
      }
      postInst.instanceMatrix.needsUpdate = true;
      reflInst.instanceMatrix.needsUpdate = true;

      let tIdx = 0;
      for (let i = 0; i < TREE_COUNT; i++) {
        const rawZ = (i * (TREE_SPAN / TREE_COUNT) + distanceM) % TREE_SPAN;
        const z = rawZ - TREE_SPAN + 90;
        for (const side of [-1, 1]) {
          const offsetX = 16.0 + ((i * 7 + (side > 0 ? 3 : 0)) % 9) * 1.9;
          const sc = 0.72 + ((i * 13) % 7) * 0.12;
          dummy.position.set(side * offsetX, 1.05 * sc, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          trunkInst.setMatrixAt(tIdx, dummy.matrix);

          dummy.position.set(side * offsetX, 3.7 * sc, z);
          dummy.rotation.set(0, i * 0.7, 0);
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          treeInst.setMatrixAt(tIdx, dummy.matrix);
          tIdx++;
        }
      }
      treeInst.instanceMatrix.needsUpdate = true;
      trunkInst.instanceMatrix.needsUpdate = true;
    }

    if (cfg.hasRain) {
      const rArr = rainGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const r = rainMeta[i];
        r.y -= r.speed * dt;
        r.z += speedMs * 0.8 * dt;
        if (r.y < 0 || r.z > 22) {
          r.y = 11 + Math.random() * 5;
          r.z = -24 + Math.random() * 20;
          r.x = (Math.random() - 0.5) * 26;
        }
        const bi = i * 6;
        rArr[bi] = r.x;
        rArr[bi + 1] = r.y;
        rArr[bi + 2] = r.z;
        rArr[bi + 3] = r.x;
        rArr[bi + 4] = r.y - 0.68;
        rArr[bi + 5] = r.z + Math.min(1.6, speedMs * 0.032);
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    if (!cfg.isStudio && (speedMs > 8 || slip > 0.25)) {
      const sArr = sprayGeo.attributes.position.array as Float32Array;
      const intensity = cfg.hasRain ? 1.0 : Math.min(1, slip * 0.9 + (speedMs / 65) * 0.35);
      for (let i = 0; i < SPRAY_COUNT; i++) {
        const v = sprayVel[i];
        v.life -= dt * (1.2 + Math.random() * 0.5);
        if (v.life <= 0) {
          v.life = 0.6 + Math.random() * 0.4;
          const side = i % 2 === 0 ? -0.9 : 0.9;
          sArr[i * 3] = latPos + side + (Math.random() - 0.5) * 0.22;
          sArr[i * 3 + 1] = 0.14 + Math.random() * 0.1;
          sArr[i * 3 + 2] = 1.65 + Math.random() * 0.3;
          v.x = (Math.random() - 0.5) * 0.9;
          v.y = 0.45 + Math.random() * 0.9 * intensity;
          v.z = Math.max(4, speedMs * 0.36);
        } else {
          sArr[i * 3] += v.x * dt;
          sArr[i * 3 + 1] += v.y * dt;
          sArr[i * 3 + 2] += v.z * dt;
        }
      }
      sprayGeo.attributes.position.needsUpdate = true;
      sprayPoints.visible = !isSoftwareGl || cfg.hasRain || slip > 0.2;
    } else {
      sprayPoints.visible = false;
    }
  };

  return {
    group,
    skyMat,
    roadMat,
    setMode,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
