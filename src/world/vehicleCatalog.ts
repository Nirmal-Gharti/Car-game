export type VehicleId = 'm4' | 'gt3' | 'huracan' | 'defender' | 'supra';

export type Drivetrain = 'RWD' | 'AWD' | '4WD';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  shortName: string;
  category: string;
  drivetrain: Drivetrain;
  horsepower: number;
  accel: number; // Base forward m/s² thrust
  driftAccel: number;
  topSpeedMs: number;
  brakePower: number;
  grip: number;
  driftGrip: number;
  hillTorque: number; // Extra low-gear climbing thrust multiplier
  maxClimbSlope: number; // sin(angle): 0.58 (~35°) sports car, 0.88 (~62° visual / ~48° realistic) 4x4 SUV
  tractionFactor: number; // Available uphill tire grip factor
  wheelRadius: number;
  halfWidth: number;
  halfLength: number;
  rideHeightOffset: number;
  audioPitchMult: number;
  maxRpm: number;
  defaultPaintHex: string;
  defaultPaintId: string;
  hasSpoiler: boolean;
  cameraHeightOffset: number;
  cameraDistOffset: number;
}

export const VEHICLE_CATALOG: VehicleSpec[] = [
  {
    id: 'm4',
    name: 'BMW M4 Competition',
    shortName: 'M4 Comp',
    category: 'Sport Coupe',
    drivetrain: 'AWD',
    horsepower: 503,
    accel: 25.5,
    driftAccel: 18.5,
    topSpeedMs: 85, // 306 km/h
    brakePower: 33,
    grip: 8.8,
    driftGrip: 2.15,
    hillTorque: 1.25,
    maxClimbSlope: 0.60, // ~37°
    tractionFactor: 0.92,
    wheelRadius: 0.35,
    halfWidth: 0.96,
    halfLength: 2.24,
    rideHeightOffset: 0.065,
    audioPitchMult: 1.0,
    maxRpm: 7600,
    defaultPaintHex: '#0d5b42',
    defaultPaintId: 'isle_green',
    hasSpoiler: true,
    cameraHeightOffset: 0,
    cameraDistOffset: 0,
  },
  {
    id: 'gt3',
    name: 'Porsche 911 GT3 RS',
    shortName: '911 GT3',
    category: 'Track Coupe',
    drivetrain: 'RWD',
    horsepower: 518,
    accel: 27.8,
    driftAccel: 19.5,
    topSpeedMs: 89, // 320 km/h
    brakePower: 38,
    grip: 10.6,
    driftGrip: 2.45,
    hillTorque: 1.15,
    maxClimbSlope: 0.54, // ~32°
    tractionFactor: 0.84,
    wheelRadius: 0.355,
    halfWidth: 0.98,
    halfLength: 2.20,
    rideHeightOffset: 0.045,
    audioPitchMult: 1.28,
    maxRpm: 9000,
    defaultPaintHex: '#e9ecf2',
    defaultPaintId: 'pearl',
    hasSpoiler: true,
    cameraHeightOffset: -0.05,
    cameraDistOffset: 0,
  },
  {
    id: 'huracan',
    name: 'Huracán STO V10',
    shortName: 'Huracán',
    category: 'Supercar',
    drivetrain: 'AWD',
    horsepower: 631,
    accel: 31.2,
    driftAccel: 22.0,
    topSpeedMs: 96, // 345 km/h
    brakePower: 40,
    grip: 10.2,
    driftGrip: 2.35,
    hillTorque: 1.32,
    maxClimbSlope: 0.56, // ~34°
    tractionFactor: 0.95,
    wheelRadius: 0.34,
    halfWidth: 1.02,
    halfLength: 2.22,
    rideHeightOffset: 0.03,
    audioPitchMult: 1.48,
    maxRpm: 8700,
    defaultPaintHex: '#b31227',
    defaultPaintId: 'rosso',
    hasSpoiler: true,
    cameraHeightOffset: -0.1,
    cameraDistOffset: 0.25,
  },
  {
    id: 'defender',
    name: 'Defender 110 4x4',
    shortName: 'Defender',
    category: 'Off-Road SUV',
    drivetrain: '4WD',
    horsepower: 395,
    accel: 21.0,
    driftAccel: 15.0,
    topSpeedMs: 60, // 216 km/h
    brakePower: 28,
    grip: 8.2,
    driftGrip: 2.7,
    hillTorque: 1.95, // Massive low-range crawl torque!
    maxClimbSlope: 0.84, // Conquers steep mountain hills easily!
    tractionFactor: 1.28,
    wheelRadius: 0.45,
    halfWidth: 1.02,
    halfLength: 2.36,
    rideHeightOffset: 0.14,
    audioPitchMult: 0.68,
    maxRpm: 6200,
    defaultPaintHex: '#181d26',
    defaultPaintId: 'obsidian',
    hasSpoiler: false,
    cameraHeightOffset: 0.95,
    cameraDistOffset: 1.45,
  },
  {
    id: 'supra',
    name: 'Toyota Supra MK4',
    shortName: 'Supra MK4',
    category: 'JDM Tuner',
    drivetrain: 'RWD',
    horsepower: 560,
    accel: 26.8,
    driftAccel: 21.5,
    topSpeedMs: 84, // 302 km/h
    brakePower: 31,
    grip: 7.4,
    driftGrip: 1.85,
    hillTorque: 1.18,
    maxClimbSlope: 0.52, // ~31°
    tractionFactor: 0.78,
    wheelRadius: 0.34,
    halfWidth: 0.94,
    halfLength: 2.22,
    rideHeightOffset: 0.055,
    audioPitchMult: 0.94,
    maxRpm: 7800,
    defaultPaintHex: '#114188',
    defaultPaintId: 'cobalt',
    hasSpoiler: true,
    cameraHeightOffset: -0.05,
    cameraDistOffset: 0,
  },
];

export const VEHICLE_MAP: Record<VehicleId, VehicleSpec> = VEHICLE_CATALOG.reduce(
  (acc, v) => {
    acc[v.id] = v;
    return acc;
  },
  {} as Record<VehicleId, VehicleSpec>,
);

export function getVehicleSpec(id: VehicleId): VehicleSpec {
  return VEHICLE_MAP[id] ?? VEHICLE_MAP.m4;
}
