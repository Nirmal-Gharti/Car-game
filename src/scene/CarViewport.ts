import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { CarRig, PaintFinish } from './carBuilder';
import { buildVehicleById } from './vehicleBuilder';
import { buildTrafficFleet, type TrafficRig } from './trafficBuilder';
import { ENV_PRESETS, type EnvMode } from './environmentBuilder';
import { buildKathmanduWorld, type KathmanduWorldRig } from './kathmanduBuilder';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { getNearestRoadName, roadSurfaceHeightAt } from '../world/kathmanduMap';
import { getVehicleSpec, type VehicleId } from '../world/vehicleCatalog';
import { createTrafficSystem, stepTrafficSystem, type TrafficCar } from '../world/trafficSystem';
import {
  applyExternalImpact,
  computeCarGroundContact,
  createInitialPhysicsState,
  repairVehicle,
  stepVehiclePhysics,
  type ClimbingState,
  type CrashEvent,
  type DamageState,
  type DriveControls,
  type PhysicsState,
} from '../world/vehiclePhysics';
import { BloodRuntime } from '../blood/interpreter';
import type { BloodVehicleOutput, EffectTraceEntry } from '../blood/types';
import { DEFAULT_VEHICLE_OUTPUT } from '../blood/types';

export type CameraMode = 'chase' | 'hero' | 'wheel' | 'hood' | 'top' | 'orbit';

export interface TelemetrySnapshot {
  output: BloodVehicleOutput;
  trace: EffectTraceEntry[];
  distanceKm: number;
  simTime: number;
  fpsEstimate: number;
  vehicleId: VehicleId;
  x: number;
  y: number;
  z: number;
  heading: number;
  grounded: boolean;
  roadName: string;
  isDrifting: boolean;
  driftSlip: number;
  driftAngleDeg: number;
  slopePct: number;
  climbingState: ClimbingState;
  boostCharge: number;
  boostActive: boolean;
  trafficCount: number;
  damage: DamageState;
  justShifted: boolean;
  liftOffPop: boolean;
  lastCrash: CrashEvent | null;
}

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _curLook = new THREE.Vector3(0, 1.0, 56);
const _rlWorld = new THREE.Vector3();
const _rrWorld = new THREE.Vector3();
const _hoodWorld = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Subzero/i.test(gpu);
  } catch {
    return true;
  }
}

function buildOutdoorEnvMap(renderer: THREE.WebGLRenderer, mode: EnvMode): THREE.Texture {
  const cfg = ENV_PRESETS[mode];
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(40, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(cfg.skyTop) },
      uHoriz: { value: new THREE.Color(cfg.skyHorizon) },
      uGround: { value: new THREE.Color(cfg.hemiGround) },
      uSunColor: { value: new THREE.Color(cfg.sunColor) },
      uSunDir: { value: new THREE.Vector3(...cfg.sunPos).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHoriz;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = y >= 0.0
          ? mix(uHoriz, uTop, pow(y, 0.55))
          : mix(uHoriz * 0.45, uGround, clamp(-y * 2.5, 0.0, 1.0));
        float sun = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSunColor * pow(sun, 42.0) * 3.2;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const stripMat = new THREE.MeshBasicMaterial({ color: cfg.isNight ? 0xffe4b8 : 0xffffff });
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(34, 4.5), stripMat);
  strip.position.set(-14, 12, -16);
  strip.lookAt(0, 0, 0);
  envScene.add(strip);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  strip.geometry.dispose();
  stripMat.dispose();
  return target.texture;
}

export class CarViewport {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: ProceduralTextureSet;
  private car: CarRig;
  private vehicleId: VehicleId = 'm4';
  private readonly world: KathmanduWorldRig;
  private readonly trafficCars: TrafficCar[];
  private readonly trafficRig: TrafficRig;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly isSoftwareGl: boolean;
  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private pmremEnvTexture: THREE.Texture;

  private runtime: BloodRuntime | null = null;
  private physics: PhysicsState = createInitialPhysicsState('m4');
  private lastBloodOutput: BloodVehicleOutput = { ...DEFAULT_VEHICLE_OUTPUT };
  private lastTrace: EffectTraceEntry[] = [];
  private simTime = 0;
  private lastWallTime = 0;
  private frameId = 0;
  private disposed = false;
  private paused = false;
  private cameraMode: CameraMode = 'chase';
  private envMode: EnvMode = 'golden';
  private autopilot = false;
  private driveControls: DriveControls = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
  };
  private hudEmitAccum = 0;
  private skidAccum = 0;
  private pendingCrash: CrashEvent | null = null;

  // Interactive MOUSE camera control across ALL views (drag to orbit, wheel to zoom, dblclick to reset!)
  private isDragging = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private mouseYawOffset = 0;
  private mousePitchOffset = 0;
  private mouseZoomDist = 0;

  private onTelemetry?: (snap: TelemetrySnapshot) => void;
  private onContextLost?: (lost: boolean) => void;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialRuntime: BloodRuntime,
    callbacks: {
      onTelemetry: (snap: TelemetrySnapshot) => void;
      onContextLost?: (lost: boolean) => void;
    },
  ) {
    this.container = container;
    this.runtime = initialRuntime;
    this.onTelemetry = callbacks.onTelemetry;
    this.onContextLost = callbacks.onContextLost;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.isSoftwareGl,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = ENV_PRESETS.golden.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(320, container.clientWidth || window.innerWidth);
    const h = Math.max(240, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'grab';
    container.appendChild(this.renderer.domElement);

    const dom = this.renderer.domElement;
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('dblclick', this.handleDoubleClick);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(ENV_PRESETS.golden.fogColor);
    this.scene.fog = new THREE.FogExp2(ENV_PRESETS.golden.fogColor, 0.00022);

    this.pmremEnvTexture = buildOutdoorEnvMap(this.renderer, 'golden');
    this.scene.environment = this.pmremEnvTexture;

    // Massive 5400m far plane so the entire 4.8km valley & Himalayas render cleanly!
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.15, 5400);
    this.camera.position.set(0.0, 2.85, 82.6);
    _curLook.set(0.0, 0.85, 62.0);
    this.camera.lookAt(_curLook);

    this.hemiLight = new THREE.HemisphereLight(
      ENV_PRESETS.golden.hemiSky,
      ENV_PRESETS.golden.hemiGround,
      ENV_PRESETS.golden.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(ENV_PRESETS.golden.sunColor, ENV_PRESETS.golden.sunIntensity);
    this.keyLight.position.set(...ENV_PRESETS.golden.sunPos);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 2;
      this.keyLight.shadow.camera.far = 280;
      const d = 36;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(ENV_PRESETS.golden.rimColor, ENV_PRESETS.golden.rimIntensity);
    this.rimLight.position.set(140, 56, 140);
    this.scene.add(this.rimLight);

    const aniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(aniso);
    this.world = buildKathmanduWorld(this.textures, this.isSoftwareGl);
    this.trafficCars = createTrafficSystem(48);
    this.trafficRig = buildTrafficFleet(this.trafficCars, this.textures, this.isSoftwareGl);
    this.car = buildVehicleById('m4', this.textures, this.isSoftwareGl);
    this.scene.add(this.world.group, this.trafficRig.group, this.car.root);

    this.setEnvironment('golden');

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.36, 0.92);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    this.stepSimulation(0.016, true);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.renderFrame();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastWallTime = performance.now();
    this.scheduleNextTick();
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    this.isDragging = true;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.mouseYawOffset -= dx * 0.0075;
    this.mousePitchOffset = Math.max(-0.45, Math.min(1.15, this.mousePitchOffset + dy * 0.006));
    if (this.paused) {
      this.updateCamera(0.05, true);
      this.renderFrame();
    }
  };

  private handlePointerUp = () => {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.renderer.domElement.style.cursor = 'grab';
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.mouseZoomDist = Math.max(-4.0, Math.min(26.0, this.mouseZoomDist + e.deltaY * 0.012));
    if (this.paused) {
      this.updateCamera(0.05, true);
      this.renderFrame();
    }
  };

  private handleDoubleClick = () => {
    this.mouseYawOffset = 0;
    this.mousePitchOffset = 0;
    this.mouseZoomDist = 0;
    this.updateCamera(0.05, true);
    if (this.paused) this.renderFrame();
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.onContextLost?.(false);
    this.scheduleNextTick();
  };

  private renderFrame(): void {
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
    if (this.paused) this.renderFrame();
  }

  setVehicle(id: VehicleId): void {
    if (id === this.vehicleId) return;
    this.vehicleId = id;
    const spec = getVehicleSpec(id);
    this.scene.remove(this.car.root);
    this.car.dispose();
    this.car = buildVehicleById(id, this.textures, this.isSoftwareGl);
    this.scene.add(this.car.root);

    this.physics.vehicleId = id;
    const contact = computeCarGroundContact(this.physics.x, this.physics.z, this.physics.heading, spec.halfWidth, spec.halfLength);
    this.physics.y = contact.y;
    this.physics.pitchRad = contact.pitchRad;
    this.physics.rollRad = contact.rollRad;
    this.stepSimulation(0.016, true);
    this.renderFrame();
    this.emitTelemetry(0.016);
  }

  setRuntime(runtime: BloodRuntime, resetClock = true): void {
    this.runtime = runtime;
    if (resetClock) {
      this.simTime = 0;
      this.runtime.reset();
    }
    if (this.paused) {
      this.stepSimulation(0.016, true);
      this.renderFrame();
    }
  }

  setPaused(paused: boolean): void {
    const wasPaused = this.paused;
    this.paused = paused;
    if (wasPaused && !paused) {
      this.lastWallTime = performance.now();
      this.scheduleNextTick();
    }
  }

  setPaint(finish: PaintFinish): void {
    this.car.setPaint(finish);
    if (this.paused) this.renderFrame();
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.mouseYawOffset = 0;
    this.mousePitchOffset = 0;
    this.mouseZoomDist = 0;
    this.updateCamera(0.05, true);
    if (this.paused) this.renderFrame();
  }

  setEnvironment(mode: EnvMode): void {
    this.envMode = mode;
    const cfg = ENV_PRESETS[mode];
    this.world.setMode(mode);
    this.scene.background = new THREE.Color(cfg.fogColor);
    (this.scene.fog as THREE.FogExp2).color.setHex(cfg.fogColor);
    (this.scene.fog as THREE.FogExp2).density = mode === 'golden' ? 0.00013 : Math.min(0.0014, cfg.fogDensity);
    this.keyLight.color.setHex(cfg.sunColor);
    this.keyLight.intensity = cfg.sunIntensity;
    this.keyLight.position.set(...cfg.sunPos);
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.rimLight.color.setHex(cfg.rimColor);
    this.rimLight.intensity = cfg.rimIntensity;
    this.renderer.toneMappingExposure = cfg.exposure;

    const nextEnv = buildOutdoorEnvMap(this.renderer, mode);
    this.scene.environment = nextEnv;
    this.pmremEnvTexture.dispose();
    this.pmremEnvTexture = nextEnv;

    if (this.paused) this.renderFrame();
  }

  setAutopilot(active: boolean): void {
    this.autopilot = active;
  }

  setDriveControls(controls: DriveControls): void {
    this.driveControls = controls;
  }

  teleportTo(x: number, z: number, heading: number): void {
    const spec = getVehicleSpec(this.vehicleId);
    const contact = computeCarGroundContact(x, z, heading, spec.halfWidth, spec.halfLength);
    this.physics.x = x;
    this.physics.z = z;
    this.physics.y = contact.y;
    this.physics.vx = 0;
    this.physics.vy = 0;
    this.physics.vz = 0;
    this.physics.heading = heading;
    this.physics.pitchRad = contact.pitchRad;
    this.physics.rollRad = contact.rollRad;
    this.physics.angularVel = 0;
    this.physics.grounded = true;
    this.physics.speedMs = 0;
    this.physics.forwardSpeedMs = 0;
    this.physics.lateralSpeedMs = 0;
    this.physics.driftSlip = 0;
    this.physics.isDrifting = false;
    this.stepSimulation(0.016, true);
    this.renderFrame();
    this.emitTelemetry(0.016);
  }

  repairCar(): void {
    repairVehicle(this.physics, this.world.circleColliders);
    this.world.resetPoles();
    this.world.clearDebris();
    this.emitTelemetry(0.016);
    if (this.paused) {
      this.stepSimulation(0.016, true);
      this.renderFrame();
    }
  }

  resetSimulation(): void {
    this.simTime = 0;
    this.mouseYawOffset = 0;
    this.mousePitchOffset = 0;
    this.mouseZoomDist = 0;
    this.physics = createInitialPhysicsState(this.vehicleId);
    this.world.clearSkidmarks();
    this.world.resetPoles();
    this.world.clearDebris();
    this.runtime?.reset();
    this.stepSimulation(0.016, true);
    if (this.paused) this.renderFrame();
  }

  private updateCamera(dt: number, snapImmediate = false): void {
    const p = this.physics;
    const spec = getVehicleSpec(this.vehicleId);
    const backX = Math.sin(p.heading);
    const backZ = Math.cos(p.heading);
    const alpha = snapImmediate ? 1 : 1 - Math.exp(-7.0 * Math.max(0.016, dt));

    let desiredFov = 48;
    const zoomAdd = this.mouseZoomDist;

    if (this.cameraMode === 'chase' || this.cameraMode === 'orbit') {
      const baseAngle = this.cameraMode === 'orbit' ? p.heading + 0.72 : p.heading;
      const yaw = baseAngle + this.mouseYawOffset;
      const baseDist = (this.cameraMode === 'orbit' ? 9.6 : 8.9 + spec.cameraDistOffset + Math.min(2.2, p.speedMs * 0.032)) + zoomAdd;
      const dist = Math.max(5.8, Math.min(36, baseDist));
      const basePitch = this.cameraMode === 'orbit' ? 0.34 : 0.25;
      const pitch = Math.max(0.05, Math.min(1.22, basePitch + this.mousePitchOffset));

      const cx = p.x + Math.sin(yaw) * Math.cos(pitch) * dist;
      const cz = p.z + Math.cos(yaw) * Math.cos(pitch) * dist;
      const camGround = roadSurfaceHeightAt(cx, cz);
      const cy = Math.max(camGround + 1.45, p.y + 1.15 + spec.cameraHeightOffset + Math.sin(pitch) * dist);
      _camTargetPos.set(cx, cy, cz);
      _camTargetLook.set(p.x - Math.sin(yaw) * 4.5, p.y + 0.85 + spec.cameraHeightOffset * 0.5, p.z - Math.cos(yaw) * 4.5);
      desiredFov = 48 + Math.min(14, (p.speedMs * 3.6) / 22) + (p.boostActive ? 5 : 0);
    } else if (this.cameraMode === 'hero') {
      const yaw = p.heading + Math.PI - 0.58 + this.mouseYawOffset;
      const dist = Math.max(5.2, 6.8 + spec.cameraDistOffset + zoomAdd);
      const pitch = Math.max(0.05, Math.min(0.95, 0.16 + this.mousePitchOffset));
      const hx = p.x + Math.sin(yaw) * Math.cos(pitch) * dist;
      const hz = p.z + Math.cos(yaw) * Math.cos(pitch) * dist;
      _camTargetPos.set(hx, Math.max(roadSurfaceHeightAt(hx, hz) + 0.8, p.y + 0.8 + spec.cameraHeightOffset * 0.5 + Math.sin(pitch) * dist), hz);
      _camTargetLook.set(p.x, p.y + 0.65 + spec.cameraHeightOffset * 0.4, p.z);
      desiredFov = 40;
    } else if (this.cameraMode === 'wheel') {
      const yaw = p.heading - Math.PI / 2 - 0.18 + this.mouseYawOffset;
      const dist = Math.max(2.6, 3.2 + zoomAdd * 0.5);
      _camTargetPos.set(p.x + Math.sin(yaw) * dist, p.y + 0.72 + Math.max(0, this.mousePitchOffset * 2.5), p.z + Math.cos(yaw) * dist);
      _camTargetLook.set(p.x - backX * 0.9, p.y + 0.42, p.z - backZ * 0.9);
      desiredFov = 40;
    } else if (this.cameraMode === 'hood') {
      _camTargetPos.set(p.x - backX * 0.45, p.y + 1.24 + spec.cameraHeightOffset, p.z - backZ * 0.45);
      _camTargetLook.set(p.x - backX * 26, p.y + 0.98 + spec.cameraHeightOffset + Math.sin(p.pitchRad) * 18, p.z - backZ * 26);
      desiredFov = 58 + Math.min(12, (p.speedMs * 3.6) / 26) + (p.boostActive ? 6 : 0);
    } else {
      const dist = Math.max(12, 34 + zoomAdd * 1.6);
      const yaw = p.heading + this.mouseYawOffset;
      _camTargetPos.set(p.x + Math.sin(yaw) * 6, p.y + dist, p.z + Math.cos(yaw) * 6);
      _camTargetLook.set(p.x, p.y + 0.2, p.z);
      desiredFov = 46;
    }

    if (!this.paused && p.shakeTrauma > 0.01) {
      const mag = p.shakeTrauma * p.shakeTrauma * 0.72;
      _camTargetPos.x += Math.sin(this.simTime * 57) * mag;
      _camTargetPos.y += Math.cos(this.simTime * 63) * mag * 0.7;
    }

    this.camera.position.lerp(_camTargetPos, this.isDragging ? 0.55 : alpha);
    _curLook.lerp(_camTargetLook, this.isDragging ? 0.55 : alpha);
    this.camera.lookAt(_curLook);

    if (Math.abs(this.camera.fov - desiredFov) > 0.05) {
      this.camera.fov += (desiredFov - this.camera.fov) * alpha;
      this.camera.updateProjectionMatrix();
    }
  }

  private emitTelemetry(dt: number): void {
    const p = this.physics;
    const roadName = getNearestRoadName(p.x, p.z);
    const speedKmh = p.speedMs * 3.6;

    const mergedOutput: BloodVehicleOutput = {
      ...this.lastBloodOutput,
      speedKmh,
      rpm: p.rpm,
      gear: p.gear,
      throttle: this.driveControls.throttle || this.autopilot ? 1 : 0,
      brake: p.brakeLight ? 1 : 0,
      steer: p.steerAngle,
      turboPsi: p.turboPsi,
      wingAngleDeg: (p.wingRad * 180) / Math.PI,
      rotorHeat: p.rotorHeat,
      wheelSlip: p.driftSlip,
      headlights: ENV_PRESETS[this.envMode].isNight ? 1 : 0.7,
      brakeLight: p.brakeLight ? 1 : 0,
      phaseLabel: p.damage.onFire ? 'Engine Fire' : p.damage.integrity < 30 ? 'Heavy Damage' : p.isDrifting ? 'Drifting' : roadName,
    };

    this.onTelemetry?.({
      output: mergedOutput,
      trace: this.lastTrace,
      distanceKm: p.distanceM / 1000,
      simTime: this.simTime,
      fpsEstimate: dt > 0 ? Math.min(144, Math.round(1 / dt)) : 60,
      vehicleId: this.vehicleId,
      x: p.x,
      y: p.y,
      z: p.z,
      heading: p.heading,
      grounded: p.grounded,
      roadName,
      isDrifting: p.isDrifting,
      driftSlip: p.driftSlip,
      driftAngleDeg: p.driftAngleDeg,
      slopePct: p.slopePct,
      climbingState: p.climbingState,
      boostCharge: p.boostCharge,
      boostActive: p.boostActive,
      trafficCount: this.trafficCars.length,
      damage: { ...p.damage },
      justShifted: p.justShifted,
      liftOffPop: p.liftOffPop,
      lastCrash: this.pendingCrash,
    });
    this.pendingCrash = null;
  }

  private stepSimulation(dt: number, snapCamera = false): void {
    const effDt = this.paused ? 0 : dt;
    const spec = getVehicleSpec(this.vehicleId);
    if (!this.paused && this.runtime) {
      this.simTime += effDt;
      const res = this.runtime.stepFrame(this.simTime, effDt);
      this.lastBloodOutput = res.output;
      this.lastTrace = res.trace;
    }

    let aiOverride: { throttle: number; brake: number; steer: number; drift: boolean } | undefined;
    if (this.autopilot) {
      const targetR = 560;
      const dist = Math.hypot(this.physics.x, this.physics.z);
      const tangentAngle = Math.atan2(this.physics.x, this.physics.z) + Math.PI / 2;
      const radialCorr = Math.max(-0.45, Math.min(0.45, (dist - targetR) * 0.012));
      const desiredHeading = dist < 440 ? 0 : tangentAngle + radialCorr;
      let diff = desiredHeading - this.physics.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      aiOverride = {
        throttle: Math.max(0.45, this.lastBloodOutput.throttle),
        brake: this.lastBloodOutput.brake,
        steer: Math.max(-1, Math.min(1, diff * 1.4)),
        drift: this.lastBloodOutput.wheelSlip > 0.35,
      };
    }

    const { crash, events } = stepVehiclePhysics(
      this.physics,
      this.driveControls,
      effDt,
      this.world.circleColliders,
      this.world.boxColliders,
      aiOverride,
      spec,
    );

    if (events.length > 0) {
      for (const evt of events) {
        this.world.spawnCrashSparks(evt);
        if (evt.spawnDebris) this.world.spawnCrashDebris(evt, this.physics.vx, this.physics.vz);
        if (evt.knockedPoleIndex !== undefined) this.world.knockPole(evt.knockedPoleIndex, this.physics.vx, this.physics.vz);
        if (evt.spawnWing) {
          this.world.spawnFlyingWing(this.physics.x, this.physics.y, this.physics.z, this.physics.vx, this.physics.vy, this.physics.vz);
        }
      }
      this.pendingCrash = crash;
    }

    // Step 48 passing AI traffic vehicles with real hill/headway physics & mass-weighted collisions!
    if (!this.paused) {
      const playerMass = this.vehicleId === 'defender' ? 2450 : this.vehicleId === 'm4' ? 1720 : 1480;
      const trafficHits = stepTrafficSystem(
        this.trafficCars,
        effDt,
        this.physics.x,
        this.physics.z,
        this.physics.vx,
        this.physics.vz,
        spec.halfWidth,
        spec.halfLength,
        playerMass,
      );
      for (const hit of trafficHits) {
        const evt = applyExternalImpact(this.physics, hit.nx, hit.nz, hit.impactSpeed, hit.x, hit.z, hit.massRatio);
        if (evt) {
          this.world.spawnCrashSparks(evt);
          if (evt.spawnDebris) this.world.spawnCrashDebris(evt, this.physics.vx, this.physics.vz);
          this.pendingCrash = evt;
        }
      }
    }

    const isNight = ENV_PRESETS[this.envMode].isNight;
    this.trafficRig.sync(this.trafficCars, isNight);

    this.car.updateVisuals({
      x: this.physics.x,
      y: this.physics.y,
      z: this.physics.z,
      heading: this.physics.heading,
      wheelAngleRad: this.physics.wheelSpinRad,
      steer: this.physics.steerAngle,
      pitchRad: this.physics.pitchRad,
      rollRad: this.physics.rollRad,
      heaveM: this.physics.heaveM,
      wingRad: this.physics.wingRad,
      brakeLight: this.physics.brakeLight ? 1 : 0,
      headlights: isNight ? 1 : 0.72,
      highBeam: isNight ? 0.6 : 0,
      leftSignal: 0,
      rightSignal: 0,
      rotorHeat: this.physics.rotorHeat,
      throttle: this.driveControls.throttle || this.autopilot ? 1 : 0,
      rpm: this.physics.rpm,
      isNight,
      simTime: this.simTime,
      damage: this.physics.damage,
      boostActive: this.physics.boostActive,
    });

    this.car.getWorldRearWheelPos(true, _rlWorld);
    this.car.getWorldRearWheelPos(false, _rrWorld);
    this.car.getWorldHoodPos(_hoodWorld);

    if (!this.paused && this.physics.grounded && (this.physics.isDrifting || (this.physics.brakeLight && this.physics.speedMs > 12))) {
      this.skidAccum += effDt;
      if (this.skidAccum >= 0.032) {
        this.skidAccum = 0;
        const amt = this.physics.isDrifting ? 0.95 : 0.65;
        this.world.addSkidmark(_rlWorld.x, this.physics.y, _rlWorld.z, this.physics.heading, amt);
        this.world.addSkidmark(_rrWorld.x, this.physics.y, _rrWorld.z, this.physics.heading, amt);
      }
    }

    this.world.updateFx({
      dt: effDt,
      simTime: this.simTime,
      speedMs: this.physics.speedMs,
      isDrifting: this.physics.isDrifting,
      smoking: this.physics.damage.smoking,
      onFire: this.physics.damage.onFire,
      carX: this.physics.x,
      carY: this.physics.y,
      carZ: this.physics.z,
      rlWorld: _rlWorld,
      rrWorld: _rrWorld,
      hoodWorld: _hoodWorld,
    });

    if (!this.isSoftwareGl) {
      const sunOff = ENV_PRESETS[this.envMode].sunPos;
      this.keyLight.position.set(this.physics.x + sunOff[0], this.physics.y + sunOff[1], this.physics.z + sunOff[2]);
      this.keyLight.target.position.set(this.physics.x, this.physics.y, this.physics.z);
      this.keyLight.target.updateMatrixWorld();
    }

    this.updateCamera(dt, snapCamera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08 || this.paused || crash) {
      this.hudEmitAccum = 0;
      this.emitTelemetry(dt);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 220);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.paused) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 16);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 220);
      }
    };
    this.frameId = window.setTimeout(poll, 16);
  }

  private scheduleNextTick(): void {
    if (this.disposed || this.paused) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed || this.paused) return;
    const now = performance.now();
    const rawDt = (now - this.lastWallTime) / 1000;
    this.lastWallTime = now;
    const dt = Math.max(0.008, Math.min(0.05, rawDt));

    this.stepSimulation(dt);
    this.renderFrame();
    this.scheduleNextTick();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('dblclick', this.handleDoubleClick);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.composer?.dispose();
    this.car.dispose();
    this.trafficRig.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.pmremEnvTexture.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
