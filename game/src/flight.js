// Sunwing Skies — the flight model.
// One clear job: integrate the aircraft state (position, attitude,
// speed, fuel, hull) from the pilot's controls, one fixed step at a
// time. It knows nothing about rendering; the world module tells it
// how high the ground is underneath.

import * as THREE from '../vendor/three/three.module.min.js';
import { FLIGHT, DAMAGE } from './config.js';

export function makeAircraftState(spawn) {
  return {
    position: spawn.position.clone(),
    quaternion: new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, spawn.headingRad || 0, 0, 'YXZ'),
    ),
    velocity: new THREE.Vector3(),
    speed: spawn.speed ?? 0,
    throttle: spawn.throttle ?? 0,
    throttleTarget: spawn.throttle ?? 0,
    fuel: FLIGHT.startFuel,
    hull: 100,
    gearDown: true,
    onGround: spawn.onGround ?? false,
    crashed: false,
    landed: false,
    sinkRate: 0,          // m/s, negative when descending
    verticalSpeed: 0,
    gForce: 1,
    stallWarning: false,
    engineOn: true,
  };
}

const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();

export function forwardOf(state) {
  return _fwd.set(0, 0, -1).applyQuaternion(state.quaternion).clone();
}

export function headingDeg(state) {
  const f = forwardOf(state);
  let deg = Math.atan2(f.x, -f.z) * (180 / Math.PI);
  if (deg < 0) deg += 360;
  return deg;
}

export function stepFlight(state, controls, dt, groundHeightAt) {
  if (state.crashed) return;

  // Throttle spools toward its target; the lever moves at a fixed rate.
  state.throttleTarget = clamp(
    state.throttleTarget + controls.throttleDelta * dt * 0.55, 0, 1,
  );
  const spool = dt / FLIGHT.throttleLag;
  state.throttle += clamp(state.throttleTarget - state.throttle, -spool, spool);
  if (state.fuel <= 0) {
    state.engineOn = false;
    state.throttle = Math.max(0, state.throttle - dt * 0.4);
  } else {
    state.engineOn = true;
    state.fuel = Math.max(0, state.fuel - state.throttle * FLIGHT.fuelBurnPerSecond * dt);
  }

  // Attitude: pitch and roll rates scale with airspeed so the controls
  // answer at every speed but never snap at low speed.
  _euler.setFromQuaternion(state.quaternion, 'YXZ');
  const authority = 0.45 + 0.55 * clamp(state.speed / FLIGHT.cruiseSpeed, 0, 1.4);
  const stallFactor = state.speed < FLIGHT.stallSpeed && !state.onGround ? 0.35 : 1;
  _euler.x = clamp(_euler.x + controls.pitch * FLIGHT.pitchRate * authority * stallFactor * dt, -1.25, 1.25);
  _euler.z = clamp(_euler.z - controls.roll * FLIGHT.rollRate * authority * stallFactor * dt, -1.9, 1.9);
  // Coordinated turn: bank bleeds into yaw, rudder adds on top.
  // Bank right (negative z) turns right (heading up, euler.y down).
  _euler.y += (Math.sin(_euler.z) * 0.55 * authority + controls.yaw * FLIGHT.yawRate) * dt;
  // Below stall speed the nose drops on its own.
  state.stallWarning = state.speed < FLIGHT.stallSpeed && !state.onGround;
  if (state.stallWarning) _euler.x = Math.min(_euler.x + dt * 0.55, 0.9);
  // Gentle self-levelling when the stick is centred.
  if (Math.abs(controls.roll) < 0.05) _euler.z -= _euler.z * dt * 0.7;
  state.quaternion.setFromEuler(_euler);

  // Speed: thrust pushes toward a throttle-set target, gravity trades
  // height for speed, drag (plus gear) bleeds it off.
  _fwd.set(0, 0, -1).applyQuaternion(state.quaternion);
  const climbComponent = _fwd.y; // +1 straight up, -1 straight down
  const target = state.throttle * FLIGHT.maxSpeed;
  let accel = (target - state.speed) * 0.45;
  accel -= climbComponent * 9.8 * 0.62;
  if (state.gearDown) accel -= state.speed * FLIGHT.gearDrag * 0.35;
  state.speed = clamp(state.speed + accel * dt, 0, FLIGHT.maxSpeed * 1.25);

  // Velocity follows the nose, with a little sideslip forgiveness.
  const prevY = state.position.y;
  state.velocity.copy(_fwd).multiplyScalar(state.speed);
  if (state.onGround) {
    // On the runway the plane rolls along its heading, flat.
    _right.set(1, 0, 0).applyQuaternion(state.quaternion);
    state.velocity.y = 0;
    state.velocity.x = _fwd.x * state.speed;
    state.velocity.z = _fwd.z * state.speed;
  }
  state.position.addScaledVector(state.velocity, dt);
  state.verticalSpeed = dt > 0 ? (state.position.y - prevY) / dt : 0;
  state.sinkRate = state.verticalSpeed;
  state.gForce = 1 + Math.abs(Math.sin(_euler.z)) * (state.speed / FLIGHT.cruiseSpeed) * 0.9;

  // Ground contact: landing, rolling, or crashing.
  const groundY = groundHeightAt(state.position.x, state.position.z);
  const clearance = state.position.y - groundY;
  const agl = clearance;
  if (agl <= 1.6) {
    const sink = -state.verticalSpeed;
    const wasAirborne = !state.onGround;
    if (groundY <= 0.4) {
      // Ditching in the sea ends the sortie.
      state.hull = 0;
      state.crashed = true;
      state.position.y = Math.max(state.position.y, 0.6);
      return;
    }
    if (wasAirborne && sink > DAMAGE.crashSink) {
      state.hull = 0;
      state.crashed = true;
    } else if (wasAirborne && sink > DAMAGE.hardLandingSink) {
      state.hull = Math.max(0, state.hull - (sink - DAMAGE.hardLandingSink) * 7);
      if (state.hull <= 0) state.crashed = true;
    }
    state.position.y = groundY + 1.6;
    state.onGround = true;
    state.landed = wasAirborne && !state.crashed;
    // Flatten attitude on the ground.
    _euler.setFromQuaternion(state.quaternion, 'YXZ');
    _euler.x *= Math.max(0, 1 - dt * 6);
    _euler.z *= Math.max(0, 1 - dt * 6);
    state.quaternion.setFromEuler(_euler);
    // Rolling friction.
    state.speed = Math.max(0, state.speed - dt * (state.throttle > 0.15 ? 0.4 : 3.2));
    // Lift off again once fast enough with the nose raised.
    if (state.speed > FLIGHT.stallSpeed + 6 && _euler.x < -0.06) {
      state.onGround = false;
      state.landed = false;
    }
  } else {
    state.onGround = false;
    // Ground effect firms the lift near the surface.
    if (agl < FLIGHT.groundEffectHeight) {
      state.position.y += dt * 1.1 * (1 - agl / FLIGHT.groundEffectHeight);
    }
  }
}

export function altitudeAgl(state, groundHeightAt) {
  return Math.max(0, state.position.y - groundHeightAt(state.position.x, state.position.z));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
