export interface BloodPreset {
  id: string;
  name: string;
  subtitle: string;
  code: string;
}

export const BLOOD_PRESETS: BloodPreset[] = [
  {
    id: 'canyon_drift',
    name: 'Canyon Drift',
    subtitle: 'Sweeping S-curves, counter-steer, active aero & chassis roll',
    code: `// Blood GT — Canyon Drift Physics Program
// Uses algebraic effects & stateful deep handlers to drive the 3D car.

struct Telemetry {
    speed: f64, throttle: f64, brake: f64, steer: f64,
    lat_pos: f64, yaw: f64, pitch_deg: f64, roll_deg: f64,
    heave: f64, gear: i32, rpm: f64,
    headlights: f64, high_beam: f64, brake_light: f64,
    left_signal: f64, right_signal: f64,
    wing_deg: f64, rotor_heat: f64, turbo_psi: f64,
    slip: f64, road_curve: f64, phase: str
}

effect Drivetrain {
    op step(throttle: f64, brake: f64, dt: f64) -> f64
    op gear() -> i32
    op rpm() -> f64
    op boost() -> f64
}

effect Chassis {
    op solve(speed: f64, steer: f64, throttle: f64, brake: f64, t: f64, dt: f64) -> f64
    op pitch() -> f64
    op roll() -> f64
    op heave() -> f64
    op yaw() -> f64
    op rotor_heat() -> f64
}

effect Lighting {
    op update(brake: f64, steer: f64, speed: f64, t: f64) -> f64
    op wing() -> f64
}

deep handler TwinTurboV8 for Drivetrain {
    let mut speed: f64
    let mut cur_gear: i32
    let mut cur_rpm: f64
    let mut psi: f64

    return(x) { x }

    op step(throttle, brake, dt) {
        let accel = throttle * 16.5 - brake * 26.0 - speed * speed * 0.0028;
        speed = clamp(speed + accel * dt, 10.0, 64.0);

        let target_gear = if speed < 14.0 { 1 }
            else if speed < 24.0 { 2 }
            else if speed < 35.0 { 3 }
            else if speed < 47.0 { 4 }
            else if speed < 58.0 { 5 }
            else { 6 };
        cur_gear = target_gear;

        let band = speed / (cur_gear * 10.5);
        let target_rpm = clamp(2100.0 + band * 5900.0, 1400.0, 8400.0);
        cur_rpm = lerp(cur_rpm, target_rpm, clamp(dt * 8.0, 0.0, 1.0));
        psi = lerp(psi, throttle * 19.5 * (cur_rpm / 8000.0), clamp(dt * 6.0, 0.0, 1.0));
        resume(speed)
    }
    op gear() { resume(cur_gear) }
    op rpm() { resume(cur_rpm) }
    op boost() { resume(psi) }
}

deep handler ActiveSuspension for Chassis {
    let mut lat_pos: f64
    let mut pitch_deg: f64
    let mut roll_deg: f64
    let mut heave_m: f64
    let mut yaw_rad: f64
    let mut heat: f64

    return(x) { x }

    op solve(speed, steer, throttle, brake, t, dt) {
        let target_lat = sin(t * 0.48) * 2.5;
        lat_pos = lerp(lat_pos, target_lat, clamp(dt * 3.2, 0.0, 1.0));

        let target_pitch = (brake * 3.8) - (throttle * 2.2);
        pitch_deg = lerp(pitch_deg, target_pitch, clamp(dt * 9.0, 0.0, 1.0));

        let lat_g = steer * (speed / 28.0);
        roll_deg = lerp(roll_deg, clamp(-lat_g * 5.8, -5.0, 5.0), clamp(dt * 7.0, 0.0, 1.0));

        heave_m = sin(t * 9.2) * 0.008 + cos(t * 14.5) * 0.004;
        yaw_rad = lerp(yaw_rad, steer * 0.42, clamp(dt * 6.0, 0.0, 1.0));

        heat = clamp(heat + (brake * speed * 0.025 - 0.12) * dt, 0.0, 1.0);
        resume(lat_pos)
    }
    op pitch() { resume(pitch_deg) }
    op roll() { resume(roll_deg) }
    op heave() { resume(heave_m) }
    op yaw() { resume(yaw_rad) }
    op rotor_heat() { resume(heat) }
}

deep handler MatrixLights for Lighting {
    let mut wing_deg: f64
    return(x) { x }

    op update(brake, steer, speed, t) {
        let aero = if brake > 0.35 { 28.0 } else { clamp((speed - 18.0) * 0.35, 3.0, 18.0) };
        wing_deg = lerp(wing_deg, aero, 0.12);
        resume(if brake > 0.08 { 1.0 } else { 0.0 })
    }
    op wing() { resume(wing_deg) }
}

fn animate(t: f64, dt: f64) -> Telemetry / {Drivetrain, Chassis, Lighting} {
    let corner_wave = sin(t * 0.48);
    let corner_rate = cos(t * 0.48);
    let sharpness = abs(corner_rate);

    let brake = if abs(corner_wave) > 0.72 { clamp((abs(corner_wave) - 0.72) * 3.1, 0.0, 0.92) } else { 0.0 };
    let throttle = if brake > 0.1 { 0.05 } else { clamp(0.65 + (1.0 - sharpness) * 0.35, 0.25, 1.0) };
    let steer = clamp(corner_rate * 0.36, -0.36, 0.36);

    let speed = perform Drivetrain.step(throttle, brake, dt);
    let gear = perform Drivetrain.gear();
    let rpm = perform Drivetrain.rpm();
    let boost = perform Drivetrain.boost();

    let lat_pos = perform Chassis.solve(speed, steer, throttle, brake, t, dt);
    let brake_light = perform Lighting.update(brake, steer, speed, t);
    let wing_deg = perform Lighting.wing();

    let phase = if brake > 0.3 { "Trail Braking" }
        else if abs(steer) > 0.2 { "Apex Drift" }
        else { "Full Throttle" };

    Telemetry {
        speed: speed, throttle: throttle, brake: brake, steer: steer,
        lat_pos: lat_pos, yaw: perform Chassis.yaw(),
        pitch_deg: perform Chassis.pitch(), roll_deg: perform Chassis.roll(),
        heave: perform Chassis.heave(), gear: gear, rpm: rpm,
        headlights: 1.0, high_beam: 0.45, brake_light: brake_light,
        left_signal: 0.0, right_signal: 0.0,
        wing_deg: wing_deg, rotor_heat: perform Chassis.rotor_heat(),
        turbo_psi: boost, slip: abs(steer) * 1.4,
        road_curve: corner_rate * 0.0085, phase: phase
    }
}

fn run_frame(t: f64, dt: f64) -> Telemetry {
    handle (
        handle (
            handle animate(t, dt)
            with TwinTurboV8 { speed: 28.0, cur_gear: 3, cur_rpm: 4100.0, psi: 6.0 }
        )
        with ActiveSuspension { lat_pos: 0.0, pitch_deg: 0.0, roll_deg: 0.0, heave_m: 0.0, yaw_rad: 0.0, heat: 0.08 }
    )
    with MatrixLights { wing_deg: 5.0 }
}
`,
  },
  {
    id: 'drag_launch',
    name: 'Drag Launch',
    subtitle: 'Full-boost 0–270 km/h sprint with gear shifts and aero braking',
    code: `// Blood GT — Drag Launch Control Program
// Repeating launch -> 6-gear acceleration -> parachute braking cycle.

struct Telemetry {
    speed: f64, throttle: f64, brake: f64, steer: f64,
    lat_pos: f64, yaw: f64, pitch_deg: f64, roll_deg: f64,
    heave: f64, gear: i32, rpm: f64,
    headlights: f64, high_beam: f64, brake_light: f64,
    left_signal: f64, right_signal: f64,
    wing_deg: f64, rotor_heat: f64, turbo_psi: f64,
    slip: f64, road_curve: f64, phase: str
}

effect Drivetrain {
    op launch(cycle_t: f64, dt: f64) -> f64
    op gear() -> i32
    op rpm() -> f64
    op boost() -> f64
}

effect Chassis {
    op squat(throttle: f64, brake: f64, speed: f64, t: f64, dt: f64) -> f64
    op roll() -> f64
    op heave() -> f64
    op heat() -> f64
}

deep handler LaunchControl for Drivetrain {
    let mut speed: f64
    let mut g: i32
    let mut engine_rpm: f64
    let mut psi: f64

    return(x) { x }

    op launch(cycle_t, dt) {
        if cycle_t < 1.8 {
            speed = lerp(speed, 0.0, clamp(dt * 8.0, 0.0, 1.0));
            g = 1;
            engine_rpm = 4600.0 + sin(cycle_t * 38.0) * 180.0;
            psi = 18.0;
        } else if cycle_t < 10.5 {
            speed = clamp(speed + (19.0 - speed * speed * 0.0021) * dt, 0.0, 76.0);
            g = if speed < 15.0 { 1 }
                else if speed < 27.0 { 2 }
                else if speed < 39.0 { 3 }
                else if speed < 52.0 { 4 }
                else if speed < 64.0 { 5 }
                else { 6 };
            engine_rpm = clamp(2800.0 + (speed / (g * 12.6)) * 5700.0, 2200.0, 8600.0);
            psi = lerp(psi, 24.0, clamp(dt * 4.0, 0.0, 1.0));
        } else {
            speed = clamp(speed - 25.0 * dt, 0.0, 76.0);
            g = max(1, floor(speed / 12.0));
            engine_rpm = clamp(1500.0 + speed * 85.0, 1100.0, 7800.0);
            psi = lerp(psi, 0.0, clamp(dt * 7.0, 0.0, 1.0));
        }
        resume(speed)
    }
    op gear() { resume(g) }
    op rpm() { resume(engine_rpm) }
    op boost() { resume(psi) }
}

deep handler DragChassis for Chassis {
    let mut pitch_deg: f64
    let mut rotor_heat: f64
    let mut heave_m: f64
    return(x) { x }

    op squat(throttle, brake, speed, t, dt) {
        let target = brake * 4.5 - throttle * 3.1;
        pitch_deg = lerp(pitch_deg, target, clamp(dt * 10.0, 0.0, 1.0));
        rotor_heat = clamp(rotor_heat + (brake * speed * 0.032 - 0.1) * dt, 0.0, 1.0);
        heave_m = sin(t * 16.0) * 0.005 * clamp(speed / 40.0, 0.0, 1.0);
        resume(pitch_deg)
    }
    op roll() { resume(0.0) }
    op heave() { resume(heave_m) }
    op heat() { resume(rotor_heat) }
}

fn animate(t: f64, dt: f64) -> Telemetry / {Drivetrain, Chassis} {
    let cycle_t = t % 14.5;
    let is_staging = cycle_t < 1.8;
    let is_sprint = cycle_t >= 1.8 && cycle_t < 10.5;
    let throttle = if is_sprint { 1.0 } else if is_staging { 0.5 } else { 0.0 };
    let brake = if is_staging { 0.8 } else if !is_sprint { 0.96 } else { 0.0 };

    let speed = perform Drivetrain.launch(cycle_t, dt);
    let pitch = perform Chassis.squat(throttle, brake, speed, t, dt);
    let slip = if cycle_t >= 1.8 && cycle_t < 3.4 { 0.9 } else { 0.0 };
    let wing = if !is_sprint && !is_staging { 32.0 } else { clamp(speed * 0.22, 2.0, 14.0) };

    let phase = if is_staging { "Launch Hold" }
        else if is_sprint { "Full Acceleration" }
        else { "Aero Braking" };

    Telemetry {
        speed: speed, throttle: throttle, brake: brake, steer: 0.0,
        lat_pos: 0.0, yaw: 0.0, pitch_deg: pitch, roll_deg: perform Chassis.roll(),
        heave: perform Chassis.heave(),
        gear: perform Drivetrain.gear(), rpm: perform Drivetrain.rpm(),
        headlights: 1.0, high_beam: 0.8,
        brake_light: if brake > 0.1 { 1.0 } else { 0.0 },
        left_signal: 0.0, right_signal: 0.0,
        wing_deg: wing, rotor_heat: perform Chassis.heat(),
        turbo_psi: perform Drivetrain.boost(), slip: slip,
        road_curve: 0.0, phase: phase
    }
}

fn run_frame(t: f64, dt: f64) -> Telemetry {
    handle (
        handle animate(t, dt)
        with LaunchControl { speed: 12.0, g: 1, engine_rpm: 4600.0, psi: 14.0 }
    )
    with DragChassis { pitch_deg: -1.0, rotor_heat: 0.0, heave_m: 0.0 }
}
`,
  },
  {
    id: 'coastal_cruise',
    name: 'Coastal Cruise',
    subtitle: 'Grand touring lane changes with turn signals & smooth damping',
    code: `// Blood GT — Coastal Grand Touring Cruise
// Demonstrates calm lane changes, turn indicators, and adaptive speed.

struct Telemetry {
    speed: f64, throttle: f64, brake: f64, steer: f64,
    lat_pos: f64, yaw: f64, pitch_deg: f64, roll_deg: f64,
    heave: f64, gear: i32, rpm: f64,
    headlights: f64, high_beam: f64, brake_light: f64,
    left_signal: f64, right_signal: f64,
    wing_deg: f64, rotor_heat: f64, turbo_psi: f64,
    slip: f64, road_curve: f64, phase: str
}

effect Cruise {
    op pace(t: f64, dt: f64) -> f64
    op lane_offset(t: f64, dt: f64) -> f64
    op steer_angle() -> f64
}

deep handler AdaptivePilot for Cruise {
    let mut speed: f64
    let mut lat: f64
    let mut steer_rad: f64
    return(x) { x }

    op pace(t, dt) {
        let target = 29.0 + sin(t * 0.25) * 7.0;
        speed = lerp(speed, target, clamp(dt * 1.4, 0.0, 1.0));
        resume(speed)
    }
    op lane_offset(t, dt) {
        let lane_wave = sin(t * 0.35);
        let desired = if lane_wave > 0.3 { 1.85 } else if lane_wave < -0.3 { -1.85 } else { 0.0 };
        let diff = desired - lat;
        steer_rad = clamp(diff * 0.075, -0.14, 0.14);
        lat = lerp(lat, desired, clamp(dt * 1.8, 0.0, 1.0));
        resume(lat)
    }
    op steer_angle() { resume(steer_rad) }
}

fn animate(t: f64, dt: f64) -> Telemetry / {Cruise} {
    let speed = perform Cruise.pace(t, dt);
    let lat_pos = perform Cruise.lane_offset(t, dt);
    let steer = perform Cruise.steer_angle();
    let blink = if (floor(t * 2.4) % 2) == 0 { 1.0 } else { 0.0 };
    let gear = if speed < 23.0 { 4 } else if speed < 31.0 { 5 } else { 6 };

    Telemetry {
        speed: speed,
        throttle: 0.34 + cos(t * 0.25) * 0.12,
        brake: if cos(t * 0.25) < -0.55 { 0.22 } else { 0.0 },
        steer: steer,
        lat_pos: lat_pos,
        yaw: steer * 0.55,
        pitch_deg: -cos(t * 0.25) * 0.8,
        roll_deg: -steer * 9.0,
        heave: sin(t * 5.2) * 0.004,
        gear: gear,
        rpm: 2300.0 + speed * 42.0,
        headlights: 1.0,
        high_beam: 0.25,
        brake_light: if cos(t * 0.25) < -0.55 { 1.0 } else { 0.0 },
        left_signal: if steer < -0.025 { blink } else { 0.0 },
        right_signal: if steer > 0.025 { blink } else { 0.0 },
        wing_deg: 3.0,
        rotor_heat: 0.03,
        turbo_psi: 3.5,
        slip: 0.0,
        road_curve: sin(t * 0.18) * 0.003,
        phase: "Highway Cruise"
    }
}

fn run_frame(t: f64, dt: f64) -> Telemetry {
    handle animate(t, dt) with AdaptivePilot { speed: 28.0, lat: 0.0, steer_rad: 0.0 }
}
`,
  },
  {
    id: 'abs_brake_test',
    name: 'ABS Brake Test',
    subtitle: 'Glowing carbon-ceramic rotors, nose dive & airbrake wing cycles',
    code: `// Blood GT — Carbon-Ceramic ABS Brake Calibration
// Repeated hard stops demonstrating pitch dive & glowing rotors.

struct Telemetry {
    speed: f64, throttle: f64, brake: f64, steer: f64,
    lat_pos: f64, yaw: f64, pitch_deg: f64, roll_deg: f64,
    heave: f64, gear: i32, rpm: f64,
    headlights: f64, high_beam: f64, brake_light: f64,
    left_signal: f64, right_signal: f64,
    wing_deg: f64, rotor_heat: f64, turbo_psi: f64,
    slip: f64, road_curve: f64, phase: str
}

effect Brakes {
    op apply(phase_t: f64, dt: f64) -> f64
    op pressure() -> f64
    op temperature() -> f64
}

deep handler AbsController for Brakes {
    let mut speed: f64
    let mut pedal: f64
    let mut temp: f64
    return(x) { x }

    op apply(phase_t, dt) {
        if phase_t < 5.0 {
            pedal = 0.0;
            speed = clamp(speed + 10.5 * dt, 0.0, 48.0);
            temp = clamp(temp - 0.12 * dt, 0.1, 1.0);
        } else if phase_t < 7.8 {
            let abs_pulse = 0.85 + sin(phase_t * 42.0) * 0.15;
            pedal = abs_pulse;
            speed = clamp(speed - 22.0 * abs_pulse * dt, 2.0, 48.0);
            temp = clamp(temp + 0.55 * dt, 0.0, 1.0);
        } else {
            pedal = 0.0;
            speed = lerp(speed, 14.0, clamp(dt * 3.0, 0.0, 1.0));
            temp = clamp(temp - 0.25 * dt, 0.1, 1.0);
        }
        resume(speed)
    }
    op pressure() { resume(pedal) }
    op temperature() { resume(temp) }
}

fn animate(t: f64, dt: f64) -> Telemetry / {Brakes} {
    let phase_t = t % 9.5;
    let speed = perform Brakes.apply(phase_t, dt);
    let brake = perform Brakes.pressure();
    let heat = perform Brakes.temperature();
    let throttle = if phase_t < 5.0 { 0.88 } else { 0.0 };

    let phase = if brake > 0.2 { "ABS Active" }
        else if phase_t < 5.0 { "Building Speed" }
        else { "Cooling Down" };

    Telemetry {
        speed: speed,
        throttle: throttle,
        brake: brake,
        steer: 0.0,
        lat_pos: 0.0,
        yaw: 0.0,
        pitch_deg: brake * 4.6 - throttle * 1.9,
        roll_deg: 0.0,
        heave: if brake > 0.2 { sin(t * 28.0) * 0.007 } else { sin(t * 7.0) * 0.003 },
        gear: clamp(1 + floor(speed / 9.5), 1, 5),
        rpm: clamp(1600.0 + speed * 120.0, 1200.0, 7900.0),
        headlights: 1.0,
        high_beam: 0.4,
        brake_light: if brake > 0.08 { 1.0 } else { 0.0 },
        left_signal: 0.0,
        right_signal: 0.0,
        wing_deg: if brake > 0.2 { 34.0 } else { 5.0 },
        rotor_heat: heat,
        turbo_psi: throttle * 15.0,
        slip: brake * 0.35,
        road_curve: 0.0,
        phase: phase
    }
}

fn run_frame(t: f64, dt: f64) -> Telemetry {
    handle animate(t, dt) with AbsController { speed: 24.0, pedal: 0.0, temp: 0.32 }
}
`,
  },
];
