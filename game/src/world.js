// Sunwing Skies — the world: island terrain, sea, runway, villages,
// trees and sky rings. One clear job: build every static thing the
// pilot flies over, and answer "how high is the ground here?".
// All placement uses a seeded generator so the island is the same
// on every load (and in every screenshot).

import * as THREE from '../vendor/three/three.module.min.js';
import { WORLD, PALETTE, MISSION } from './config.js';

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const rand = seededRandom(20261126);
const heightGrid = [];
const SEG = WORLD.terrainSegments;
const SIZE = WORLD.terrainSize;

// A lumpy island: a few gaussian hills on a coastal falloff, flattened
// around the runway so takeoffs and landings have a fair strip.
function rawHeight(x, z) {
  const d = Math.sqrt(x * x + z * z) / (SIZE * 0.5);
  let h = Math.max(0, 1 - d * d) * 46;
  h += 68 * Math.exp(-(((x + 900) ** 2) + ((z - 700) ** 2)) / (2 * 620 ** 2));
  h += 92 * Math.exp(-(((x - 1150) ** 2) + ((z + 500) ** 2)) / (2 * 540 ** 2));
  h += 54 * Math.exp(-(((x - 250) ** 2) + ((z - 1500) ** 2)) / (2 * 700 ** 2));
  h += 22 * Math.exp(-(((x + 1600) ** 2) + ((z + 1200) ** 2)) / (2 * 480 ** 2));
  h += Math.sin(x * 0.004) * Math.cos(z * 0.0035) * 6;
  h += Math.sin(x * 0.017 + z * 0.011) * 2.2;
  // Flatten the airfield plateau.
  const rw = WORLD.runway;
  const rd = Math.hypot(x - rw.x, z - rw.z);
  const flat = Math.min(1, Math.max(0, (rd - 240) / 420));
  return h * flat + 9 * (1 - flat);
}

export function groundHeightAt(x, z) {
  const fx = ((x + SIZE / 2) / SIZE) * SEG;
  const fz = ((z + SIZE / 2) / SIZE) * SEG;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  if (ix < 0 || iz < 0 || ix >= SEG || iz >= SEG) return 0;
  const tx = fx - ix, tz = fz - iz;
  const h00 = heightGrid[iz * (SEG + 1) + ix];
  const h10 = heightGrid[iz * (SEG + 1) + ix + 1];
  const h01 = heightGrid[(iz + 1) * (SEG + 1) + ix];
  const h11 = heightGrid[(iz + 1) * (SEG + 1) + ix + 1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

// --- Terrain colouring ---------------------------------------------------
// Low flat land becomes a patchwork of farm fields (a coarse grid hash
// picks the crop), roads are painted dark along the lanes that join
// the airfield, villages, harbour and lighthouse, and a fine hash
// jitter keeps every vertex from looking airbrushed.

function hash2(ix, iz) {
  let n = (ix * 374761393 + iz * 668265263) >>> 0;
  n = ((n ^ (n >> 13)) * 1274126177) >>> 0;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
}

const FIELD_COLORS = [PALETTE.fieldWheat, PALETTE.fieldMeadow, PALETTE.fieldPlough, PALETTE.fieldCrop];

const ROADS = [
  // [x1, z1, x2, z2] — lanes joining the island's landmarks.
  [0, 900, 250, 1750],        // airfield -> south village
  [0, 900, -780, 1150],       // airfield -> west village
  [250, 1750, -780, 1150],    // south -> west village
  [0, 900, 1050, -350],       // airfield -> east village
  [1050, -350, WORLD.harbor.x, WORLD.harbor.z],
  [1050, -350, -980, -640],   // east village -> north hills (under ring 3)
  [-780, 1150, WORLD.lighthouse.x, WORLD.lighthouse.z],
];

function distToSegment(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((px - x1) * dx + (pz - z1) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

function terrainColor(x, z, h, slope) {
  // Fine jitter so flat colour never reads as plastic.
  const jitter = 0.92 + hash2(Math.round(x * 0.35), Math.round(z * 0.35)) * 0.16;
  if (h < 1.2) return _c1.setHex(PALETTE.sand).multiplyScalar(jitter);
  if (h > 118) return _c1.setHex(PALETTE.snow).multiplyScalar(jitter);
  if (slope > 0.5) return _c1.setHex(PALETTE.rock).multiplyScalar(jitter);
  // Roads first: dark lanes over the fields.
  for (const [x1, z1, x2, z2] of ROADS) {
    if (distToSegment(x, z, x1, z1, x2, z2) < 14) {
      return _c1.setHex(PALETTE.road).multiplyScalar(jitter);
    }
  }
  // Patchwork fields on low, gentle ground (not on the airfield
  // plateau, which stays mown grass).
  const nearStrip = Math.hypot(x - WORLD.runway.x, z - WORLD.runway.z) < 420;
  if (h < 72 && slope < 0.34 && !nearStrip) {
    const fx = Math.floor((x + 3000) / 150), fz = Math.floor((z + 3000) / 150);
    const pick = FIELD_COLORS[Math.floor(hash2(fx, fz) * FIELD_COLORS.length) % FIELD_COLORS.length];
    _c1.setHex(pick);
    // Hedgerow lines between plots.
    const edge = Math.min((x + 3000) % 150, (z + 3000) % 150);
    if (edge < 9) _c1.lerp(_c2.setHex(PALETTE.forest), 0.55);
    return _c1.multiplyScalar(jitter);
  }
  if (h > 42) {
    // Two-tone forest: darker stands broken by lighter clearings.
    const stand = hash2(Math.round(x * 0.02), Math.round(z * 0.02));
    return _c1.setHex(PALETTE.forest)
      .lerp(_c2.setHex(PALETTE.grass), stand * 0.45)
      .lerp(_c2.setHex(PALETTE.rock), 0.2)
      .multiplyScalar(jitter);
  }
  return _c1.setHex(PALETTE.grass).lerp(_c2.setHex(PALETTE.forest), Math.min(1, h / 45)).multiplyScalar(jitter);
}

export function buildWorld(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const animated = { beam: null, rotors: [], boats: [] };

  // --- Terrain ---------------------------------------------------------
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = rawHeight(x, z);
    pos.setY(i, h);
    heightGrid[i] = h;
  }
  geo.computeVertexNormals();
  const colors = new Float32Array(pos.count * 3);
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const c = terrainColor(pos.getX(i), pos.getZ(i), pos.getY(i), 1 - nrm.getY(i));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  group.add(terrain);

  // --- Sea -------------------------------------------------------------
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE * 2.4, SIZE * 2.4),
    new THREE.MeshPhongMaterial({ color: PALETTE.sea, shininess: 90, specular: 0x99ccdd }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = WORLD.waterLevel;
  group.add(sea);

  // Offshore islets: rocky cones with a cap of green, for depth on the
  // horizon whichever way the pilot looks.
  for (const [ix, iz, s] of [[-3900, 2600, 1.1], [4200, -2400, 0.8], [3600, 3300, 1.3]]) {
    const isle = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.ConeGeometry(260 * s, 120 * s, 9),
      new THREE.MeshLambertMaterial({ color: PALETTE.rock }),
    );
    rock.position.y = 42 * s;
    isle.add(rock);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(150 * s, 55 * s, 9),
      new THREE.MeshLambertMaterial({ color: PALETTE.forest }),
    );
    cap.position.y = 108 * s;
    isle.add(cap);
    isle.position.set(ix, 0, iz);
    group.add(isle);
  }

  // --- Runway ----------------------------------------------------------
  const rw = WORLD.runway;
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(rw.width, 0.4, rw.length),
    new THREE.MeshLambertMaterial({ color: 0x3c4147 }),
  );
  strip.position.set(rw.x, groundHeightAt(rw.x, rw.z) + 0.2, rw.z);
  strip.receiveShadow = true;
  group.add(strip);
  // Centreline dashes + threshold markings.
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf5f2e8 });
  for (let i = -8; i <= 8; i++) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 16), dashMat);
    dash.position.set(rw.x, strip.position.y + 0.26, rw.z + i * 34);
    group.add(dash);
  }
  for (const end of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3, 0.12, 26), dashMat);
      bar.position.set(rw.x + i * 8, strip.position.y + 0.26, rw.z + end * (rw.length / 2 - 20));
      group.add(bar);
    }
  }
  // Edge lights so the strip reads at a glance from the air.
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffd97a });
  const lightGeo = new THREE.SphereGeometry(0.9, 6, 5);
  for (let i = -9; i <= 9; i++) {
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(lightGeo, lightMat);
      lamp.position.set(rw.x + side * (rw.width / 2 + 2), strip.position.y + 1.1, rw.z + i * 33);
      group.add(lamp);
    }
  }
  // PAPI approach lights beside both touchdown zones: two red, two
  // white — on the glidepath when you see two of each.
  const papiRed = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const papiWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const pz of [rw.z + rw.length / 2 - 90, rw.z - rw.length / 2 + 90]) {
    for (let i = 0; i < 4; i++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), i < 2 ? papiRed : papiWhite);
      lamp.position.set(rw.x - rw.width / 2 - 8 - i * 4, strip.position.y + 1.4, pz);
      group.add(lamp);
    }
  }
  // Windsock + small tower beside the strip.
  const tower = new THREE.Mesh(
    new THREE.BoxGeometry(9, 17, 9),
    new THREE.MeshLambertMaterial({ color: 0xd8d2c4 }),
  );
  tower.position.set(rw.x + 62, groundHeightAt(rw.x + 62, rw.z - 120) + 8.5, rw.z - 120);
  tower.castShadow = true;
  group.add(tower);
  const towerGlass = new THREE.Mesh(
    new THREE.BoxGeometry(10.4, 3.4, 10.4),
    new THREE.MeshPhongMaterial({ color: 0x2a4a63, shininess: 120 }),
  );
  towerGlass.position.copy(tower.position).y += 8;
  group.add(towerGlass);
  const sockPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.25, 11, 6),
    new THREE.MeshLambertMaterial({ color: 0xcccccc }),
  );
  sockPole.position.set(rw.x - 58, groundHeightAt(rw.x - 58, rw.z + 60) + 5.5, rw.z + 60);
  group.add(sockPole);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(1.5, 6, 8),
    new THREE.MeshLambertMaterial({ color: 0xff7a2f }),
  );
  sock.rotation.z = Math.PI / 2.3;
  sock.position.copy(sockPole.position).add(new THREE.Vector3(2.6, 5.2, 0));
  group.add(sock);
  // Hangar + two parked planes so the airfield looks worked, not empty.
  const hangar = new THREE.Mesh(
    new THREE.BoxGeometry(34, 11, 26),
    new THREE.MeshLambertMaterial({ color: 0x7d8a96 }),
  );
  hangar.position.set(rw.x + 95, groundHeightAt(rw.x + 95, rw.z + 40) + 5.5, rw.z + 40);
  hangar.castShadow = true;
  group.add(hangar);
  const hangarRoof = new THREE.Mesh(
    new THREE.BoxGeometry(37, 1.6, 29),
    new THREE.MeshLambertMaterial({ color: 0x9aa7b4 }),
  );
  hangarRoof.position.copy(hangar.position).y += 6.2;
  group.add(hangarRoof);
  for (const [px, pz, col] of [[rw.x - 80, rw.z + 150, 0x3a7bd5], [rw.x - 95, rw.z + 95, 0xe8b13a]]) {
    const parked = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: col });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.4, 8, 10), mat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 1.4;
    parked.add(body);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.2, 1.8), mat);
    wing.position.set(0, 1.5, -0.5);
    parked.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.9, 1.4), mat);
    tail.position.set(0, 2.2, 3.9);
    parked.add(tail);
    parked.position.set(px, groundHeightAt(px, pz), pz);
    parked.rotation.y = 0.6;
    group.add(parked);
  }

  // --- Buildings (villages) ---------------------------------------------
  // Instanced: one draw call for every wall, one for every roof.
  const buildingMat = new THREE.MeshLambertMaterial({ color: 0xe8e0d0 });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xb0533a });
  const villages = [
    { x: -780, z: 1150 }, { x: 1050, z: -350 }, { x: 250, z: 1750 },
  ];
  const buildingSpots = [];
  const wallXforms = [];
  const roofXforms = [];
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  for (const v of villages) {
    for (let i = 0; i < WORLD.buildingCount / WORLD.villageCount; i++) {
      const x = v.x + (rand() - 0.5) * 520;
      const z = v.z + (rand() - 0.5) * 520;
      const h = groundHeightAt(x, z);
      if (h < 2 || h > 58) continue; // villages sit on grass, not the peaks
      const w = 9 + rand() * 14, d = 9 + rand() * 14, bh = 6 + rand() * 16;
      const rot = rand() * Math.PI;
      _q.setFromEuler(_e.set(0, rot, 0));
      wallXforms.push(_m.compose(
        new THREE.Vector3(x, h + bh / 2, z), _q.clone(), new THREE.Vector3(w, bh, d)).clone());
      _q.setFromEuler(_e.set(0, rot + Math.PI / 4, 0));
      roofXforms.push(_m.compose(
        new THREE.Vector3(x, h + bh + 2.2, z), _q.clone(),
        new THREE.Vector3(Math.max(w, d) * 0.72, 4.5, Math.max(w, d) * 0.72)).clone());
      buildingSpots.push({ x, z, r: Math.max(w, d) * 0.75, top: h + bh + 4 });
    }
  }
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), buildingMat, wallXforms.length);
  wallXforms.forEach((m, i) => walls.setMatrixAt(i, m));
  walls.castShadow = true;
  group.add(walls);
  const roofs = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 4), roofMat, roofXforms.length);
  roofXforms.forEach((m, i) => roofs.setMatrixAt(i, m));
  group.add(roofs);

  // A church tower in the south village and a water tower in the east
  // one — vertical landmarks a pilot can navigate by.
  const churchBase = new THREE.Vector3(250, 0, 1750);
  churchBase.y = groundHeightAt(churchBase.x, churchBase.z);
  const church = new THREE.Mesh(
    new THREE.BoxGeometry(10, 26, 10),
    new THREE.MeshLambertMaterial({ color: 0xf0ead8 }),
  );
  church.position.copy(churchBase).y += 13;
  church.castShadow = true;
  group.add(church);
  const spire = new THREE.Mesh(
    new THREE.ConeGeometry(7.5, 14, 4),
    new THREE.MeshLambertMaterial({ color: 0x4a5a68 }),
  );
  spire.position.copy(churchBase).y += 33;
  spire.rotation.y = Math.PI / 4;
  group.add(spire);
  buildingSpots.push({ x: churchBase.x, z: churchBase.z, r: 9, top: churchBase.y + 40 });

  const wtBase = new THREE.Vector3(1050, 0, -350);
  wtBase.y = groundHeightAt(wtBase.x, wtBase.z);
  const wtLegs = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 2.2, 20, 6),
    new THREE.MeshLambertMaterial({ color: 0x8a8f96 }),
  );
  wtLegs.position.copy(wtBase).y += 10;
  group.add(wtLegs);
  const wtTank = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 7, 9, 12),
    new THREE.MeshLambertMaterial({ color: 0xd8dde2 }),
  );
  wtTank.position.copy(wtBase).y += 24.5;
  wtTank.castShadow = true;
  group.add(wtTank);
  buildingSpots.push({ x: wtBase.x, z: wtBase.z, r: 8, top: wtBase.y + 29 });

  // --- Trees --------------------------------------------------------------
  // Instanced: one draw call for every trunk, one for every canopy.
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x2f6b2f });
  const treeSpots = [];
  const trunkXforms = [];
  const leafXforms = [];
  for (let i = 0; i < WORLD.treeCount; i++) {
    const x = (rand() - 0.5) * SIZE * 0.92;
    const z = (rand() - 0.5) * SIZE * 0.92;
    const h = groundHeightAt(x, z);
    if (h < 2.5 || h > 88) continue;
    if (Math.hypot(x - rw.x, z - rw.z) < 330) continue; // keep the strip clear
    const s = 0.8 + rand() * 0.7;
    trunkXforms.push(new THREE.Matrix4().compose(
      new THREE.Vector3(x, h + 2 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
    leafXforms.push(new THREE.Matrix4().compose(
      new THREE.Vector3(x, h + 8 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
    treeSpots.push({ x, z, top: h + 12.5 * s });
  }
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.7, 4, 5), trunkMat, trunkXforms.length);
  trunkXforms.forEach((m, i) => trunks.setMatrixAt(i, m));
  group.add(trunks);
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(3.4, 9, 7), leafMat, leafXforms.length);
  leafXforms.forEach((m, i) => leaves.setMatrixAt(i, m));
  leaves.castShadow = true;
  group.add(leaves);

  // --- Lighthouse ----------------------------------------------------------
  // Striped tower on the NW headland with a rotating beam the main
  // loop sweeps around (animated.beam).
  const lh = WORLD.lighthouse;
  const lhBaseY = Math.max(groundHeightAt(lh.x, lh.z), 4);
  const lhGroup = new THREE.Group();
  lhGroup.position.set(lh.x, lhBaseY, lh.z);
  const lhWhite = new THREE.MeshLambertMaterial({ color: 0xf4f1e8 });
  const lhRed = new THREE.MeshLambertMaterial({ color: 0xc93b2e });
  for (let i = 0; i < 4; i++) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(4.6 - i * 0.5, 5.1 - i * 0.5, 7, 12),
      i % 2 ? lhRed : lhWhite,
    );
    band.position.y = 3.5 + i * 7;
    band.castShadow = true;
    lhGroup.add(band);
  }
  const lampRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.6, 3.4, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
  );
  lampRoom.position.y = 29.7;
  lhGroup.add(lampRoom);
  const lhRoof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 3.4, 10), lhRed);
  lhRoof.position.y = 33;
  lhGroup.add(lhRoof);
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(26, 320, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffedb5, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  beam.rotation.z = Math.PI / 2;
  beam.position.set(160, 29.7, 0);
  const beamPivot = new THREE.Group();
  beamPivot.add(beam);
  lhGroup.add(beamPivot);
  animated.beam = beamPivot;
  group.add(lhGroup);
  buildingSpots.push({ x: lh.x, z: lh.z, r: 7, top: lhBaseY + 35 });

  // --- Windmills -------------------------------------------------------------
  for (const wm of WORLD.windmills) {
    const wy = groundHeightAt(wm.x, wm.z);
    const mill = new THREE.Group();
    mill.position.set(wm.x, wy, wm.z);
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 6, 17, 8),
      new THREE.MeshLambertMaterial({ color: 0xe6dcc4 }),
    );
    body.position.y = 8.5;
    body.castShadow = true;
    mill.add(body);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(5, 4.5, 8),
      new THREE.MeshLambertMaterial({ color: 0xb0533a }),
    );
    cap.position.y = 19;
    mill.add(cap);
    const rotor = new THREE.Group();
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0xf2ead2 });
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.6, 11, 0.18), bladeMat);
      blade.position.y = 5.5;
      const holder = new THREE.Group();
      holder.rotation.z = (i * Math.PI) / 2;
      holder.add(blade);
      rotor.add(holder);
    }
    rotor.position.set(0, 15.5, -5.2);
    mill.add(rotor);
    mill.rotation.y = 0.7;
    animated.rotors.push(rotor);
    group.add(mill);
    buildingSpots.push({ x: wm.x, z: wm.z, r: 8, top: wy + 22 });
  }

  // --- Harbour -----------------------------------------------------------------
  // A timber pier, three sailboats riding at anchor and a line of
  // orange buoys marking the channel.
  const hb = WORLD.harbor;
  const pier = new THREE.Mesh(
    new THREE.BoxGeometry(120, 2, 10),
    new THREE.MeshLambertMaterial({ color: 0x7a5c3e }),
  );
  pier.position.set(hb.x + 60, 1.6, hb.z);
  group.add(pier);
  for (let i = 0; i < 7; i++) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, 4, 6),
      new THREE.MeshLambertMaterial({ color: 0x5c4630 }),
    );
    post.position.set(hb.x + 10 + i * 18, 0.4, hb.z + (i % 2 ? 4.4 : -4.4));
    group.add(post);
  }
  const boatColors = [0xd94f30, 0x3a7bd5, 0xf2f0ea];
  for (let i = 0; i < 3; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 1.6, 9),
      new THREE.MeshLambertMaterial({ color: boatColors[i] }),
    );
    hull.position.y = 0.8;
    boat.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3.4, 4), hull.material);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0.8, -6);
    boat.add(bow);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 9, 5),
      new THREE.MeshLambertMaterial({ color: 0x8a8f96 }),
    );
    mast.position.y = 5.4;
    boat.add(mast);
    const sail = new THREE.Mesh(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 9.4, 0), new THREE.Vector3(0, 1.8, 0), new THREE.Vector3(0, 2.2, 4.2),
      ]),
      new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    );
    sail.geometry.setIndex([0, 1, 2]);
    sail.geometry.computeVertexNormals();
    boat.add(sail);
    boat.position.set(hb.x + 150 + i * 55, 0.2, hb.z - 40 + i * 45);
    boat.rotation.y = 0.4 + i * 0.5;
    animated.boats.push(boat);
    group.add(boat);
  }
  const buoyMat = new THREE.MeshBasicMaterial({ color: 0xff8c3a });
  for (let i = 0; i < 6; i++) {
    const buoy = new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), buoyMat);
    buoy.position.set(hb.x + 190 + i * 42, 0.5, hb.z + 70 - i * 8);
    group.add(buoy);
  }

  // --- Sky rings (ring-run course) ---------------------------------------
  const rings = [];
  const ringGeo = new THREE.TorusGeometry(MISSION.ringRadius, 1.6, 10, 36);
  const course = [
    [0, 90, 250], [-420, 130, -180], [-980, 170, -640], [-420, 150, -1250],
    [420, 190, -1450], [1080, 160, -900], [900, 120, -150], [350, 100, 420],
  ];
  for (let i = 0; i < course.length; i++) {
    const [x, y, z] = course[i];
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: i === 0 ? PALETTE.ringNext : PALETTE.ringIdle, transparent: true, opacity: 0.92,
    }));
    ring.position.set(x, y, z);
    const next = course[(i + 1) % course.length];
    ring.lookAt(next[0], next[1], next[2]);
    group.add(ring);
    rings.push({ mesh: ring, position: new THREE.Vector3(x, y, z), passed: false });
  }

  // --- Cargo drop zone -----------------------------------------------------
  const zonePos = new THREE.Vector3(-1150, 0, 1450);
  zonePos.y = groundHeightAt(zonePos.x, zonePos.z);
  const zone = new THREE.Mesh(
    new THREE.RingGeometry(MISSION.cargoZoneRadius - 6, MISSION.cargoZoneRadius, 40),
    new THREE.MeshBasicMaterial({ color: 0xff8c3a, side: THREE.DoubleSide }),
  );
  zone.rotation.x = -Math.PI / 2;
  zone.position.copy(zonePos).y += 1.2;
  group.add(zone);
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(8, 8, 200, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff8c3a, transparent: true, opacity: 0.14, side: THREE.DoubleSide }),
  );
  beacon.position.copy(zonePos).y += 100;
  group.add(beacon);

  return { group, rings, buildingSpots, treeSpots, cargoZone: zonePos, runwayY: strip.position.y, animated };
}
