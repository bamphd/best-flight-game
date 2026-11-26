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

function terrainColor(h, slope) {
  if (h < 1.2) return new THREE.Color(PALETTE.sand);
  if (h > 140) return new THREE.Color(PALETTE.snow);
  if (slope > 0.55) return new THREE.Color(PALETTE.rock);
  if (h > 42) return new THREE.Color(PALETTE.forest).lerp(new THREE.Color(PALETTE.rock), 0.35);
  return new THREE.Color(PALETTE.grass).lerp(new THREE.Color(PALETTE.forest), Math.min(1, h / 45));
}

export function buildWorld(scene) {
  const group = new THREE.Group();
  scene.add(group);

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
    const c = terrainColor(pos.getY(i), 1 - nrm.getY(i));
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
    new THREE.CylinderGeometry(3, 3, 260, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff8c3a, transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
  );
  beacon.position.copy(zonePos).y += 130;
  group.add(beacon);

  return { group, rings, buildingSpots, treeSpots, cargoZone: zonePos, runwayY: strip.position.y };
}
