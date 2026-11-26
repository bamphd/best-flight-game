// Sunwing Skies — missions: ring run, cargo drop, landing challenge.
// One clear job: track each sortie's goal, timer and score, and tell
// the HUD what to show. The world module owns the ring meshes; this
// module owns the rules for passing them.

import * as THREE from '../vendor/three/three.module.min.js';
import { MISSION, PALETTE } from './config.js';

export const MISSION_TYPES = ['rings', 'cargo', 'landing'];

export function makeMissionState(type) {
  return {
    type,
    phase: 'briefing',        // briefing | active | complete | failed
    timeLeft: type === 'rings' ? MISSION.ringTimeLimit : 0,
    elapsed: 0,
    score: 0,
    nextRing: 0,
    ringsPassed: 0,
    cargoLoaded: type === 'cargo',
    cargoDropped: false,
    cargoLandedInZone: false,
    landingGrade: null,       // 'greased' | 'firm' | 'hard' | 'crash'
    message: '',
    messageUntil: 0,
  };
}

export function missionTitle(type) {
  return {
    rings: 'RING RUN — thread every glowing ring before the clock dies',
    cargo: 'CARGO DROP — release the crate over the orange zone, then land',
    landing: 'LANDING CHALLENGE — put her down soft, slow and straight',
  }[type];
}

const _toRing = new THREE.Vector3();

// Advances the active mission. Returns event strings for the HUD/audio
// to react to ('ring', 'cargo-drop', 'complete', 'failed', ...).
export function stepMission(m, state, world, dt, now, dropPressed) {
  const events = [];
  if (m.phase === 'briefing') {
    m.phase = 'active';
    m.message = missionTitle(m.type);
    m.messageUntil = now + 6;
    events.push('start');
    return events;
  }
  if (m.phase !== 'active') return events;

  m.elapsed += dt;

  if (m.type === 'rings') {
    m.timeLeft -= dt;
    const ring = world.rings[m.nextRing];
    if (ring) {
      _toRing.copy(state.position).sub(ring.position);
      const dist = _toRing.length();
      if (dist < MISSION.ringRadius) {
        ring.passed = true;
        ring.mesh.material.color.setHex(0x3ddc84);
        ring.mesh.material.opacity = 0.35;
        m.ringsPassed += 1;
        m.score += 250 + Math.max(0, Math.round(m.timeLeft));
        m.nextRing += 1;
        m.message = `RING ${m.ringsPassed}/${world.rings.length} — +${250} pts`;
        m.messageUntil = now + 2.5;
        events.push('ring');
        const next = world.rings[m.nextRing];
        if (next) next.mesh.material.color.setHex(PALETTE.ringNext);
        if (m.nextRing >= world.rings.length) {
          m.phase = 'complete';
          m.score += Math.round(m.timeLeft) * 10;
          m.message = `COURSE CLEAR — ${m.score} pts. Land to finish the sortie.`;
          m.messageUntil = now + 8;
          events.push('complete');
        }
      }
    }
    if (m.timeLeft <= 0 && m.phase === 'active') {
      m.phase = 'failed';
      m.message = 'OUT OF TIME — the ring run is over. Press R to retry.';
      m.messageUntil = now + 8;
      events.push('failed');
    }
  }

  if (m.type === 'cargo') {
    if (dropPressed && m.cargoLoaded && !m.cargoDropped) {
      m.cargoDropped = true;
      m.cargoLoaded = false;
      events.push('cargo-drop');
      m.message = 'CRATE AWAY — watch it fall…';
      m.messageUntil = now + 3;
    }
    if (m.cargoDropped && !m.cargoLandedInZone) {
      // The crate falls straight down from the release point (light wind).
      const dz = state.position.distanceTo(world.cargoZone);
      if (state.onGround && dz < MISSION.cargoZoneRadius * 3.2) {
        m.cargoLandedInZone = true;
        m.score += 600;
        m.phase = 'complete';
        m.message = 'DELIVERY CONFIRMED — 600 pts. Nice flying, courier.';
        m.messageUntil = now + 8;
        events.push('complete');
      }
    }
  }

  if (m.type === 'landing') {
    if (state.landed && !state.crashed) {
      const sink = Math.abs(state.sinkRate);
      const speed = state.speed;
      if (sink <= MISSION.landingMaxSink && speed <= MISSION.landingMaxSpeed) {
        m.landingGrade = sink <= 2 ? 'GREASED IT' : 'FIRM BUT FAIR';
        m.score += sink <= 2 ? 800 : 500;
        m.phase = 'complete';
        m.message = `${m.landingGrade} — touchdown ${sink.toFixed(1)} m/s at ${Math.round(speed * 3.6)} km/h.`;
        events.push('complete');
      } else {
        m.landingGrade = 'TOO HOT';
        m.phase = 'failed';
        m.message = `TOO HOT — ${Math.round(speed * 3.6)} km/h at touchdown. Go around and retry (R).`;
        events.push('failed');
      }
      m.messageUntil = now + 8;
    }
  }

  if (state.crashed && m.phase === 'active') {
    m.phase = 'failed';
    m.message = 'AIRFRAME LOST — press R to roll a fresh plane out.';
    m.messageUntil = now + 8;
    events.push('failed');
  }

  return events;
}

// Distance + bearing to the current objective, for the HUD arrow.
export function objectiveVector(m, state, world) {
  if (m.type === 'rings') {
    const ring = world.rings[m.nextRing];
    if (!ring) return null;
    return ring.position.clone().sub(state.position);
  }
  if (m.type === 'cargo') {
    return world.cargoZone.clone().sub(state.position);
  }
  return null;
}
