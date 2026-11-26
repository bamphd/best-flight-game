// Sunwing Skies — entry point and game loop.
// One clear job: wire the modules together — renderer, sky, camera,
// particles, the fixed-step simulation and the menu → fly → debrief
// flow. Screenshot scenes are driven by ?shot= URL parameters so the
// cover frame can be staged exactly (the game itself never reads
// them during normal play).

import * as THREE from '../vendor/three/three.module.min.js';
import { CAMERA, PALETTE, WORLD } from './config.js';
import { initInput, readControls, takePressed } from './input.js';
import { makeAircraftState, stepFlight, forwardOf } from './flight.js';
import { buildWorld, groundHeightAt } from './world.js';
import { buildAircraft, animateAircraft } from './aircraft.js';
import { makeMissionState, stepMission, objectiveVector, MISSION_TYPES } from './missions.js';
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
scene.fog = new THREE.Fog(0xcfe3ef, 1800, 5200);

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

// Sun disc sprite so the light source reads in frame.
const sunSprite = new THREE.Mesh(
  new THREE.CircleGeometry(180, 24),
  new THREE.MeshBasicMaterial({ color: 0xfff2cf, fog: false }),
);
sunSprite.position.set(-2600, 1650, -1300);
sunSprite.lookAt(0, 0, 0);
scene.add(sunSprite);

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
for (let i = 0; i < 26; i++) {
  const mat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.8, fog: false, depthWrite: false });
  const cloud = new THREE.Sprite(mat);
  const w = 260 + Math.random() * 320;
  cloud.scale.set(w, w * 0.42, 1);
  cloud.position.set((Math.random() - 0.5) * 5200, 430 + Math.random() * 240, (Math.random() - 0.5) * 5200);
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
function stepParticles(dt) {
  for (const p of smokePool) {
    if (p.life <= 0) continue;
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.scale.addScalar(dt * 1.1);
    p.mesh.material.opacity = Math.max(0, p.life / 1.1) * 0.42;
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
let crate = null;             // falling cargo crate mesh + velocity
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
  if (crate) { scene.remove(crate.mesh); crate = null; }
  mode = 'fly';
  document.getElementById('menu').style.display = 'none';
  document.getElementById('debrief').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
}

function showMenu() {
  mode = 'menu';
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
// ?shot=cover|cockpit|rings|menu parks the plane in a composed frame
// with the HUD lit, so headless captures are deterministic.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
function stageShot(name) {
  initAudio();
  if (name === 'menu') { showMenu(); return; }
  resetSortie(name === 'rings' ? 'rings' : 'rings');
  const ring = world.rings[0];
  if (name === 'cover') {
    // Chase view: plane banked on the ring course, gold ring 6 dead
    // ahead ~190 m out, the big NE hill and the sea behind it.
    CAMERA.chaseDistance = 19;
    state.position.set(934, 166, -1022);
    state.quaternion.setFromEuler(new THREE.Euler(0.02, -2.26, -0.3, 'YXZ'));
    state.speed = 58; state.throttle = 0.72; state.throttleTarget = 0.72;
    state.fuel = 78; state.hull = 92; state.gearDown = false; state.onGround = false;
    mission.phase = 'active'; mission.score = 3750; mission.timeLeft = 64;
    mission.nextRing = 5; mission.ringsPassed = 5;
    for (let i = 0; i < 5; i++) {
      world.rings[i].passed = true;
      world.rings[i].mesh.material.color.setHex(0x3ddc84);
      world.rings[i].mesh.material.opacity = 0.35;
    }
    world.rings[5].mesh.material.color.setHex(PALETTE.ringNext);
    mission.message = 'RING 6 OF 8 — FOLLOW THE GOLD RING'; mission.messageUntil = 1e9;
    cameraMode = 'chase';
    // Park the chase camera already converged so the first frame is composed.
    const f = forwardOf(state);
    camPos.copy(state.position).add(f.multiplyScalar(-CAMERA.chaseDistance)).add(new THREE.Vector3(0, CAMERA.chaseHeight, 0));
  } else if (name === 'cockpit') {
    state.position.set(-570, 155, -1087);
    state.quaternion.setFromEuler(new THREE.Euler(0.01, -0.74, -0.12, 'YXZ'));
    state.speed = 64; state.throttle = 0.8; state.throttleTarget = 0.8;
    state.fuel = 64; state.hull = 100; state.gearDown = false; state.onGround = false;
    mission.phase = 'active'; mission.score = 1750; mission.timeLeft = 121;
    mission.nextRing = 3; mission.ringsPassed = 3;
    for (let i = 0; i < 3; i++) {
      world.rings[i].passed = true;
      world.rings[i].mesh.material.color.setHex(0x3ddc84);
      world.rings[i].mesh.material.opacity = 0.35;
    }
    world.rings[3].mesh.material.color.setHex(PALETTE.ringNext);
    mission.message = 'RING 4 OF 8 — FOLLOW THE GOLD RING'; mission.messageUntil = 1e9;
    cameraMode = 'cockpit';
  } else if (name === 'landing') {
    // Short final over the strip: gear down, runway filling the frame.
    resetSortie('landing');
    CAMERA.chaseDistance = 20;
    state.position.set(WORLD.runway.x + 4, world.runwayY + 27, WORLD.runway.z + 345);
    state.quaternion.setFromEuler(new THREE.Euler(-0.06, 0, 0.02, 'YXZ'));
    state.speed = 34; state.throttle = 0.3; state.throttleTarget = 0.3;
    state.fuel = 41; state.hull = 100; state.gearDown = true; state.onGround = false;
    state.verticalSpeed = -2.8;
    mission.phase = 'active'; mission.score = 0;
    mission.message = 'FINAL — GEAR DOWN, 112 KM/H, SINK 1.9 M/S'; mission.messageUntil = 1e9;
    cameraMode = 'chase';
    const f2 = forwardOf(state);
    camPos.copy(state.position).add(f2.multiplyScalar(-CAMERA.chaseDistance)).add(new THREE.Vector3(0, CAMERA.chaseHeight, 0));
  }
  void ring;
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

    // Cargo crate physics.
    if (crate) {
      crate.vel.y -= 9.8 * dtReal;
      crate.mesh.position.addScaledVector(crate.vel, dtReal);
      const gy = groundHeightAt(crate.mesh.position.x, crate.mesh.position.z);
      if (crate.mesh.position.y <= gy + 0.8) {
        crate.mesh.position.y = gy + 0.8;
        crate.vel.set(0, 0, 0);
      }
    }

    const events = stepMission(mission, state, world, dtReal, simTime, dropPressed);
    for (const e of events) {
      playEvent(e);
      if (e === 'cargo-drop') {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.6, 1.6, 1.6),
          new THREE.MeshLambertMaterial({ color: 0xc98a3d }),
        );
        mesh.position.copy(state.position).y -= 1.5;
        scene.add(mesh);
        crate = { mesh, vel: forwardOf(state).multiplyScalar(state.speed * 0.7) };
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
  } else if (mode === 'menu') {
    // Slow orbit over the island behind the menu.
    const t = simTime * 0.05;
    state.position.set(Math.sin(t) * 700, 210, Math.cos(t) * 700 + 300);
    state.quaternion.setFromEuler(new THREE.Euler(-0.12, t + Math.PI / 2, 0.18, 'YXZ'));
    state.speed = 55; state.throttle = 0.65;
  }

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
  } else {
    aircraft.canopy.visible = true;
    aircraft.group.visible = true;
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
