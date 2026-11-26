// Sunwing Skies — entry point and game loop.
// One clear job: wire the modules together — renderer, sky, camera,
// particles, the fixed-step simulation and the menu → fly → debrief
// flow. Screenshot scenes are driven by ?shot= URL parameters so the
// cover frame can be staged exactly (the game itself never reads
// them during normal play).

import * as THREE from '../vendor/three/three.module.min.js';
import { CAMERA, PALETTE, WORLD } from './config.js';
import { initInput, readControls, takePressed } from './input.js';
import { makeAircraftState, stepFlight, forwardOf, headingDeg } from './flight.js';
import { buildWorld, groundHeightAt } from './world.js';
import { buildAircraft, animateAircraft, updatePanel } from './aircraft.js';
import { makeMissionState, stepMission, MISSION_TYPES, getBests } from './missions.js';
import { updateHud } from './hud.js';
import { initAudio, updateAudio, playEvent } from './audio.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xf2d9b0, 1800, 5200);

const camera = new THREE.PerspectiveCamera(CAMERA.chaseFov, 16 / 9, 0.5, 9000);

// Golden-hour sky: gradient dome + warm sun + hemisphere fill.
const skyGeo = new THREE.SphereGeometry(4200, 24, 14);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    top: { value: new THREE.Color(PALETTE.skyTop) },
    horizon: { value: new THREE.Color(PALETTE.skyHorizon) },
  },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vP;' +
    'void main(){ float h = clamp(normalize(vP).y * 1.6 + 0.12, 0.0, 1.0);' +
    ' gl_FragColor = vec4(mix(horizon, top, pow(h, 0.72)), 1.0); }',
});
scene.add(new THREE.Mesh(skyGeo, skyMat));

const sun = new THREE.DirectionalLight(PALETTE.sun, 2.6);
sun.position.set(-1400, 900, -700);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -260; sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260; sun.shadow.camera.bottom = -260;
sun.shadow.camera.far = 4200;
scene.add(sun);
scene.add(sun.target);
scene.add(new THREE.HemisphereLight(0xbfe0ff, 0x5a6b4a, 0.85));

// Sun disc + halo so the light source reads in frame. Sprites, so
// the disc stays round from every angle.
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,236,180,0.85)');
  grad.addColorStop(0.35, 'rgba(255,205,120,0.38)');
  grad.addColorStop(1, 'rgba(255,190,100,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: glowTexture(), transparent: true, fog: false, depthWrite: false,
}));
sunGlow.scale.set(1500, 1500, 1);
sunGlow.position.set(-2600, 1650, -1300);
scene.add(sunGlow);
const sunCore = new THREE.Sprite(new THREE.SpriteMaterial({
  map: glowTexture(), transparent: true, fog: false, depthWrite: false, color: 0xfff6da,
}));
sunCore.scale.set(420, 420, 1);
sunCore.position.copy(sunGlow.position);
scene.add(sunCore);

// Clouds: soft radial-gradient sprites scattered high.
function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  for (const [x, y, r] of [[80, 78, 52], [128, 64, 62], [176, 78, 50], [104, 84, 44], [152, 84, 46]]) {
    const grad = g.createRadialGradient(x, y, 4, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return new THREE.CanvasTexture(c);
}
const cloudTex = cloudTexture();
for (let i = 0; i < 40; i++) {
  const mat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.8, fog: false, depthWrite: false });
  const cloud = new THREE.Sprite(mat);
  const w = 260 + Math.random() * 420;
  cloud.scale.set(w, w * 0.42, 1);
  cloud.position.set((Math.random() - 0.5) * 5600, 400 + Math.random() * 320, (Math.random() - 0.5) * 5600);
  scene.add(cloud);
}

const world = buildWorld(scene);
const aircraft = buildAircraft();
scene.add(aircraft.group);

// --- Particles: exhaust smoke + ring bursts ------------------------------
const smokeGeo = new THREE.SphereGeometry(0.55, 6, 5);
const smokePool = [];
for (let i = 0; i < 90; i++) {
  const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({
    color: 0xdddddd, transparent: true, opacity: 0,
  }));
  m.visible = false;
  scene.add(m);
  smokePool.push({ mesh: m, life: 0, vel: new THREE.Vector3() });
}
let smokeIdx = 0;
function puffSmoke(pos, dark) {
  const p = smokePool[smokeIdx++ % smokePool.length];
  p.mesh.position.copy(pos);
  p.mesh.material.color.setHex(dark ? 0x333333 : 0xe8e8e8);
  p.mesh.material.opacity = dark ? 0.4 : 0.2;
  p.mesh.scale.setScalar(0.5);
  p.mesh.visible = true;
  p.life = 1.1;
  p.vel.set((Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2);
}

// Gold sparks that burst outward when a ring is threaded.
const sparkGeo = new THREE.SphereGeometry(0.35, 5, 4);
const sparkPool = [];
for (let i = 0; i < 120; i++) {
  const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({
    color: 0xffc93c, transparent: true, opacity: 0,
  }));
  m.visible = false;
  scene.add(m);
  sparkPool.push({ mesh: m, life: 0, vel: new THREE.Vector3() });
}
let sparkIdx = 0;
function burstSparks(pos) {
  for (let i = 0; i < 26; i++) {
    const p = sparkPool[sparkIdx++ % sparkPool.length];
    p.mesh.position.copy(pos);
    const a = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * 10;
    p.vel.set(Math.cos(a) * r, (Math.random() - 0.5) * 8, Math.sin(a) * r);
    p.mesh.material.opacity = 0.95;
    p.mesh.visible = true;
    p.life = 0.9;
  }
}

function stepParticles(dt) {
  for (const p of smokePool) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.scale.addScalar(dt * 0.7);
    p.mesh.material.opacity = Math.max(0, p.life / 1.1) * 0.34;
    if (p.life <= 0) p.mesh.visible = false;
  }
  for (const p of sparkPool) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.vel.y -= 6 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.material.opacity = Math.max(0, p.life / 0.9);
    if (p.life <= 0) p.mesh.visible = false;
  }
}

// --- Game state ------------------------------------------------------------
const SPAWN = {
  position: new THREE.Vector3(WORLD.runway.x, 0, WORLD.runway.z + 240),
  headingRad: 0, // nose toward -Z, the full strip ahead
  speed: 0, throttle: 0, onGround: true,
};
SPAWN.position.y = groundHeightAt(SPAWN.position.x, SPAWN.position.z) + 1.6;

let state = makeAircraftState(SPAWN);
let mission = makeMissionState('rings');
let mode = 'menu';            // menu | fly | debrief
let cameraMode = 'chase';     // chase | cockpit
let missionIndex = 0;
let simTime = 0;
let crate = null;             // falling cargo crate {mesh, chute, vel, landed}
const camPos = new THREE.Vector3(0, 30, 400);
const camTarget = new THREE.Vector3();

function resetSortie(type) {
  state = makeAircraftState(SPAWN);
  mission = makeMissionState(type);
  for (const r of world.rings) {
    r.passed = false;
    r.mesh.material.opacity = 0.92;
  }
  world.rings.forEach((r, i) => r.mesh.material.color.setHex(i === 0 ? PALETTE.ringNext : PALETTE.ringIdle));
  if (crate) { scene.remove(crate.mesh); scene.remove(crate.chute); crate = null; }
  mode = 'fly';
  document.getElementById('menu').style.display = 'none';
  document.getElementById('debrief').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
}

function refreshMenuBests() {
  const bests = getBests();
  for (const type of MISSION_TYPES) {
    const el = document.getElementById(`best-${type}`);
    if (el) el.textContent = bests[type] > 0 ? `BEST ${bests[type]} PTS` : 'NO SCORE YET — SET ONE';
  }
}

function showMenu() {
  mode = 'menu';
  refreshMenuBests();
  document.getElementById('menu').style.display = 'flex';
  document.getElementById('hud').style.display = 'none';
  document.getElementById('debrief').style.display = 'none';
}

function showDebrief() {
  mode = 'debrief';
  const won = mission.phase === 'complete';
  document.getElementById('debrief-title').textContent = won ? 'SORTIE COMPLETE' : 'SORTIE OVER';
  document.getElementById('debrief-line').textContent =
    `${mission.message}  Final score: ${mission.score} pts · Hull ${Math.round(state.hull)}% · Fuel ${Math.round(state.fuel)}%`;
  document.getElementById('debrief').style.display = 'flex';
}

// Menu wiring.
document.querySelectorAll('[data-mission]').forEach((btn) => {
  btn.addEventListener('click', () => {
    initAudio();
    missionIndex = MISSION_TYPES.indexOf(btn.dataset.mission);
    resetSortie(btn.dataset.mission);
  });
});
document.getElementById('btn-again').addEventListener('click', () => resetSortie(MISSION_TYPES[missionIndex]));
document.getElementById('btn-menu').addEventListener('click', showMenu);

// --- Screenshot staging ------------------------------------------------------
// ?shot=cover|cockpit|landing|menu parks the plane in a composed frame
// with the HUD lit, so headless captures are deterministic.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
function stageShot(name) {
  initAudio();
  if (name === 'menu') {
    // Scenic orbit backdrop: harbour, boats and the east village with
    // the plane crossing the frame.
    showMenu();
    state.position.set(1650, 190, 320);
    state.quaternion.setFromEuler(new THREE.Euler(-0.08, -1.15, 0.22, 'YXZ'));
    state.speed = 55; state.throttle = 0.65;
    return;
  }
  resetSortie('rings');
  if (name === 'cover') {
    // Chase view heading south over the fields: gold ring 8 ahead,
    // the runway + tower ahead-left, south village beyond, sea on
    // the horizon, hills to the right. (Euler y = -heading.)
    CAMERA.chaseDistance = 16;
    CAMERA.chaseHeight = 9;
    state.position.set(330, 104, 120);
    state.quaternion.setFromEuler(new THREE.Euler(0.05, -3.02, -0.3, 'YXZ'));
    state.speed = 58; state.throttle = 0.72; state.throttleTarget = 0.72;
    state.fuel = 78; state.hull = 92; state.gearDown = false; state.onGround = false;
    mission.phase = 'active'; mission.score = 3750; mission.timeLeft = 64;
    mission.nextRing = 7; mission.ringsPassed = 7; mission.combo = 3;
    for (let i = 0; i < 7; i++) {
      world.rings[i].passed = true;
      world.rings[i].mesh.material.color.setHex(0x3ddc84);
      world.rings[i].mesh.material.opacity = 0.35;
    }
    world.rings[7].mesh.material.color.setHex(PALETTE.ringNext);
    mission.message = 'RING 8 OF 8 — FINAL RING, COMBO ×3 LIVE'; mission.messageUntil = 1e9;
    cameraMode = 'chase';
    // Park the chase camera already converged so the first frame is composed.
    const f = forwardOf(state);
    camPos.copy(state.position).add(f.multiplyScalar(-CAMERA.chaseDistance)).add(new THREE.Vector3(0, CAMERA.chaseHeight, 0));
  } else if (name === 'cockpit') {
    // Over the east village toward ring 7: lit panel, nose + prop in
    // frame, village + water tower below, sea behind the hill.
    state.position.set(1150, 155, -260);
    state.quaternion.setFromEuler(new THREE.Euler(0.01, 2.2, -0.1, 'YXZ'));
    state.speed = 64; state.throttle = 0.8; state.throttleTarget = 0.8;
    state.fuel = 64; state.hull = 100; state.gearDown = false; state.onGround = false;
    mission.phase = 'active'; mission.score = 2250; mission.timeLeft = 121;
    mission.nextRing = 6; mission.ringsPassed = 6; mission.combo = 2;
    for (let i = 0; i < 6; i++) {
      world.rings[i].passed = true;
      world.rings[i].mesh.material.color.setHex(0x3ddc84);
      world.rings[i].mesh.material.opacity = 0.35;
    }
    world.rings[6].mesh.material.color.setHex(PALETTE.ringNext);
    mission.message = 'RING 7 OF 8 — FOLLOW THE GOLD RING'; mission.messageUntil = 1e9;
    cameraMode = 'cockpit';
  } else if (name === 'landing') {
    // Short final from the north: runway + PAPI lights filling the
    // frame, south village + windmills beyond, sea on the horizon.
    resetSortie('landing');
    CAMERA.chaseDistance = 19;
    state.position.set(WORLD.runway.x - 6, world.runwayY + 26, WORLD.runway.z - 330);
    state.quaternion.setFromEuler(new THREE.Euler(-0.06, Math.PI, 0.02, 'YXZ'));
    state.speed = 34; state.throttle = 0.3; state.throttleTarget = 0.3;
    state.fuel = 41; state.hull = 100; state.gearDown = true; state.onGround = false;
    state.verticalSpeed = -1.9;
    mission.phase = 'active'; mission.score = 0;
    mission.message = 'FINAL — GEAR DOWN, 122 KM/H, SINK 1.9 M/S · PAPI 2 RED 2 WHITE'; mission.messageUntil = 1e9;
    cameraMode = 'chase';
    const f2 = forwardOf(state);
    camPos.copy(state.position).add(f2.multiplyScalar(-CAMERA.chaseDistance)).add(new THREE.Vector3(0, CAMERA.chaseHeight, 0));
  }
}

// --- Main loop ---------------------------------------------------------------
initInput(canvas);
if (shot) stageShot(shot); else showMenu();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let accumulator = 0;
let shotFrames = 0;
const STEP = 1 / 60;

function frame(nowMs) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(0.1, (nowMs - last) / 1000);
  last = nowMs;
  simTime += dtReal;
  // Screenshot mode: let the staged scene settle for a few frames,
  // then freeze the simulation so the captured frame is the composed
  // one, however long the capture takes.
  if (shot) {
    shotFrames += 1;
    if (shotFrames > 12) {
      updateCamera(0);
      renderer.render(scene, camera);
      return;
    }
  }

  const controls = readControls();
  const pressed = takePressed();

  if (mode === 'fly') {
    for (const action of pressed) {
      if (action === 'gear' && !state.onGround) { state.gearDown = !state.gearDown; playEvent('gear'); }
      if (action === 'camera') cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
      if (action === 'reset') resetSortie(MISSION_TYPES[missionIndex]);
      if (action === 'pause') showMenu();
    }
    const dropPressed = pressed.includes('drop');

    accumulator += dtReal;
    while (accumulator >= STEP) {
      stepFlight(state, controls, STEP, groundHeightAt);
      accumulator -= STEP;
    }

    // Collisions with buildings and trees (cheap sphere checks).
    if (!state.crashed) {
      for (const b of world.buildingSpots) {
        if (Math.abs(state.position.x - b.x) < b.r && Math.abs(state.position.z - b.z) < b.r &&
            state.position.y < b.top) {
          state.hull = Math.max(0, state.hull - 45);
          state.position.y = b.top + 2;
          state.speed *= 0.6;
          if (state.hull <= 0) { state.crashed = true; playEvent('crash'); }
          break;
        }
      }
      for (const t of world.treeSpots) {
        if (Math.abs(state.position.x - t.x) < 3 && Math.abs(state.position.z - t.z) < 3 &&
            state.position.y < t.top) {
          state.hull = Math.max(0, state.hull - 18);
          state.speed *= 0.8;
          if (state.hull <= 0) { state.crashed = true; playEvent('crash'); }
          break;
        }
      }
    }

    // Cargo crate physics: ballistic for a second, then the parachute
    // opens and the crate sinks at a steady rate, drifting with the
    // island breeze. The mission scores where it finally lands.
    let crateInfo = null;
    if (crate) {
      if (!crate.landed) {
        crate.age += dtReal;
        if (crate.age > 1) {
          crate.vel.y = Math.max(crate.vel.y, -4.5);
          crate.vel.x += (WORLD.wind.x - crate.vel.x) * dtReal * 0.8;
          crate.vel.z += (WORLD.wind.z - crate.vel.z) * dtReal * 0.8;
          crate.chute.visible = true;
        } else {
          crate.vel.y -= 9.8 * dtReal;
        }
        crate.mesh.position.addScaledVector(crate.vel, dtReal);
        crate.chute.position.copy(crate.mesh.position).y += 3.2;
        const gy = groundHeightAt(crate.mesh.position.x, crate.mesh.position.z);
        if (crate.mesh.position.y <= gy + 0.8) {
          crate.mesh.position.y = gy + 0.8;
          crate.landed = true;
          crate.chute.visible = false;
        }
      }
      crateInfo = {
        landed: crate.landed,
        distToZone: crate.mesh.position.distanceTo(world.cargoZone),
      };
    }

    const events = stepMission(mission, state, world, dtReal, simTime, dropPressed, crateInfo);
    for (const e of events) {
      playEvent(e);
      if (e === 'ring') {
        const passed = world.rings[mission.ringsPassed - 1];
        if (passed) burstSparks(passed.position);
      }
      if (e === 'cargo-drop') {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.6, 1.6, 1.6),
          new THREE.MeshLambertMaterial({ color: 0xc98a3d }),
        );
        mesh.position.copy(state.position).y -= 1.5;
        scene.add(mesh);
        const chute = new THREE.Mesh(
          new THREE.ConeGeometry(3.4, 1.6, 10, 1, true),
          new THREE.MeshLambertMaterial({ color: 0xff8c3a, side: THREE.DoubleSide }),
        );
        chute.visible = false;
        scene.add(chute);
        crate = {
          mesh, chute, age: 0, landed: false,
          vel: forwardOf(state).multiplyScalar(state.speed * 0.7),
        };
      }
      if (e === 'complete' || e === 'failed') setTimeout(showDebrief, 2600);
    }

    // Exhaust smoke: white at power, dark when hurt.
    if (state.throttle > 0.2 && !state.crashed) {
      const p = new THREE.Vector3();
      aircraft.exhaust.getWorldPosition(p);
      puffSmoke(p, state.hull < 45);
    }
    updateHud(state, mission, world, groundHeightAt, simTime);
    updateAudio(state);
  } else if (mode === 'menu' && !shot) {
    // Slow orbit over the island behind the menu.
    const t = simTime * 0.05;
    state.position.set(Math.sin(t) * 700, 210, Math.cos(t) * 700 + 300);
    state.quaternion.setFromEuler(new THREE.Euler(-0.12, t + Math.PI / 2, 0.18, 'YXZ'));
    state.speed = 55; state.throttle = 0.65;
  }

  // Living world: lighthouse beam sweeps, windmills turn, boats bob.
  if (world.animated.beam) world.animated.beam.rotation.y = simTime * 0.35;
  for (const rotor of world.animated.rotors) rotor.rotation.z += dtReal * 0.9;
  world.animated.boats.forEach((boat, i) => {
    boat.position.y = 0.2 + Math.sin(simTime * 0.8 + i * 1.7) * 0.18;
    boat.rotation.z = Math.sin(simTime * 0.6 + i) * 0.03;
  });

  // Sync the visible plane + camera.
  aircraft.group.position.copy(state.position);
  aircraft.group.quaternion.copy(state.quaternion);
  animateAircraft(aircraft, state, controls, dtReal, simTime);
  stepParticles(dtReal);
  updateCamera(dtReal);

  sun.position.copy(state.position).add(new THREE.Vector3(-1400, 900, -700));
  sun.target.position.copy(state.position);

  renderer.render(scene, camera);
}

function updateCamera(dt) {
  const fwd = forwardOf(state);
  if (cameraMode === 'cockpit' && mode === 'fly') {
    // Eye just behind the canopy: nose, prop disc and wing roots stay
    // in frame so the view reads as flown from the cockpit. The glass
    // itself is hidden so it does not wash out the view.
    const eye = state.position.clone().add(new THREE.Vector3(0, 1.05, -0.9).applyQuaternion(state.quaternion));
    camera.position.copy(eye);
    camera.quaternion.copy(state.quaternion);
    camera.fov = CAMERA.cockpitFov;
    aircraft.group.visible = true;
    aircraft.canopy.visible = false;
    aircraft.panelGroup.visible = true;
    const euler = new THREE.Euler().setFromQuaternion(state.quaternion, 'YXZ');
    updatePanel(aircraft, state, headingDeg(state), -euler.x, -euler.z);
  } else {
    aircraft.canopy.visible = true;
    aircraft.group.visible = true;
    aircraft.panelGroup.visible = false;
    const back = fwd.clone().multiplyScalar(-CAMERA.chaseDistance);
    const desired = state.position.clone().add(back).add(new THREE.Vector3(0, CAMERA.chaseHeight, 0));
    camPos.lerp(desired, Math.min(1, dt * CAMERA.chaseLag));
    camera.position.copy(camPos);
    camTarget.copy(state.position).add(fwd.clone().multiplyScalar(30));
    camera.lookAt(camTarget);
    camera.fov = CAMERA.chaseFov + (state.speed / 95) * CAMERA.fovKick;
  }
  camera.updateProjectionMatrix();
}

requestAnimationFrame(frame);
