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
    combo: 1,                 // ring-run multiplier, grows on quick passes
    lastRingAt: -99,
    cargoLoaded: type === 'cargo',
    cargoDropped: false,
    cargoLandedInZone: false,
    cargoScore: 0,
    landingGrade: null,       // 'S' | 'A' | 'B' | 'C' | 'TOO HOT'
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

// Best score per mission, kept across sorties (and page loads when
// storage is available). Shown on the menu so every run has a mark
// to beat.
const bests = { rings: 0, cargo: 0, landing: 0 };
try {
  const saved = JSON.parse(localStorage.getItem('sunwing-bests') || '{}');
  for (const k of MISSION_TYPES) if (typeof saved[k] === 'number') bests[k] = saved[k];
} catch { /* storage unavailable: session bests only */ }

export function getBests() {
  return bests;
}

function recordBest(m) {
  if (m.score > bests[m.type]) {
    bests[m.type] = m.score;
    try { localStorage.setItem('sunwing-bests', JSON.stringify(bests)); } catch { /* ignore */ }
    return true;
  }
  return false;
}

const _toRing = new THREE.Vector3();

// Advances the active mission. Returns event strings for the HUD/audio
// to react to ('ring', 'cargo-drop', 'complete', 'failed', ...).
// crateInfo (cargo only): { landed, distToZone } from the crate's
// physics in the main loop, or null while the crate is still aboard.
export function stepMission(m, state, world, dt, now, dropPressed, crateInfo) {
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
        // Combo: rings threaded within 22 s of each other multiply.
        m.combo = (now - m.lastRingAt <= 22) ? Math.min(4, m.combo + 1) : 1;
        m.lastRingAt = now;
        const gained = 250 * m.combo;
        m.ringsPassed += 1;
        m.score += gained;
        m.timeLeft += 4; // every ring buys four more seconds
        m.nextRing += 1;
        m.message = `RING ${m.ringsPassed}/${world.rings.length} — +${gained} pts${m.combo > 1 ? ` (COMBO ×${m.combo})` : ''} · +4s`;
        m.messageUntil = now + 2.5;
        events.push('ring');
        const next = world.rings[m.nextRing];
        if (next) next.mesh.material.color.setHex(PALETTE.ringNext);
        if (m.nextRing >= world.rings.length) {
          m.phase = 'complete';
          m.score += Math.round(m.timeLeft) * 10;
          const isBest = recordBest(m);
          m.message = `COURSE CLEAR — ${m.score} pts${isBest ? ' · NEW BEST!' : ''}. Land to finish the sortie.`;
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
      m.message = 'CRATE AWAY — the chute will drift with the breeze…';
      m.messageUntil = now + 3;
    }
    if (m.cargoDropped && !m.cargoLandedInZone && crateInfo && crateInfo.landed) {
      // The crate is down: score by how close it fell to the zone
      // centre — a bullseye pays 1000, the rim still pays something.
      m.cargoLandedInZone = true;
      const d = crateInfo.distToZone;
      m.cargoScore = d <= MISSION.cargoZoneRadius
        ? Math.max(150, Math.round(1000 - d * 6))
        : 0;
      m.score += m.cargoScore;
      m.phase = 'complete';
      const isBest = recordBest(m);
      m.message = m.cargoScore > 0
        ? `DELIVERY CONFIRMED — ${m.cargoScore} pts (${Math.round(d)} m from centre)${isBest ? ' · NEW BEST!' : ''}`
        : `CRATE DOWN ${Math.round(d)} m FROM THE ZONE — no points. Aim upwind of the beacon.`;
      m.messageUntil = now + 8;
      events.push('complete');
    }
  }

  if (m.type === 'landing') {
    if (state.landed && !state.crashed) {
      const sink = Math.abs(state.sinkRate);
      const speed = state.speed;
      // Centreline offset from the strip, in metres.
      const offset = Math.abs(state.position.x - 0);
      if (sink <= MISSION.landingMaxSink && speed <= MISSION.landingMaxSpeed) {
        // Letter grade from sink, speed and centreline discipline.
        let points = 1000;
        points -= Math.round(sink * 90);
        points -= Math.round(Math.max(0, speed - 26) * 14);
        points -= Math.round(offset * 6);
        points = Math.max(200, points);
        m.landingGrade = points >= 820 ? 'S' : points >= 680 ? 'A' : points >= 520 ? 'B' : 'C';
        m.score += points;
        m.phase = 'complete';
        const isBest = recordBest(m);
        m.message = `GRADE ${m.landingGrade} — ${points} pts · touchdown ${sink.toFixed(1)} m/s at ${Math.round(speed * 3.6)} km/h, ${Math.round(offset)} m off centre${isBest ? ' · NEW BEST!' : ''}`;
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
