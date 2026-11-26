// Sunwing Skies — the aircraft model.
// One clear job: build the little prop plane from primitives so it
// reads as a built aircraft from chase view and from the cockpit,
// and animate its moving parts (propeller, control surfaces, gear).
// The cockpit carries a real instrument panel: six round gauges on a
// canvas texture, redrawn from the live flight state every frame.

import * as THREE from '../vendor/three/three.module.min.js';
import { PALETTE } from './config.js';

export function buildAircraft() {
  const plane = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: PALETTE.planeBody });
  const trim = new THREE.MeshLambertMaterial({ color: PALETTE.planeTrim });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
  const glass = new THREE.MeshPhongMaterial({ color: 0x9fd4e8, shininess: 140, transparent: true, opacity: 0.75 });

  // Fuselage: a tapered tube along -Z (nose at -Z).
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.42, 8.6, 12), body);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.castShadow = true;
  plane.add(fuselage);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.86, 12, 10), trim);
  nose.position.z = -4.3;
  nose.scale.z = 0.7;
  plane.add(nose);
  // Cheatline stripe + window band so the fuselage reads as built.
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.87, 0.6, 5.6, 12, 1, true), trim);
  stripe.rotation.x = Math.PI / 2;
  stripe.position.set(0, -0.08, 0.4);
  plane.add(stripe);
  const windowBand = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.42, 2.6), dark);
  windowBand.position.set(0, 0.34, -0.7);
  plane.add(windowBand);

  // Canopy.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.78, 12, 10), glass);
  canopy.position.set(0, 0.55, -1.1);
  canopy.scale.set(0.9, 0.72, 1.7);
  plane.add(canopy);

  // Main wing (low wing) + ailerons that deflect with roll input.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.22, 1.9), body);
  wing.position.set(0, -0.25, -0.6);
  wing.castShadow = true;
  plane.add(wing);
  const aileronGeo = new THREE.BoxGeometry(2.6, 0.12, 0.7);
  const aileronL = new THREE.Mesh(aileronGeo, trim);
  aileronL.position.set(-4.4, -0.25, 0.62);
  plane.add(aileronL);
  const aileronR = new THREE.Mesh(aileronGeo, trim);
  aileronR.position.set(4.4, -0.25, 0.62);
  plane.add(aileronR);
  // Wing struts from the lower fuselage to mid-wing.
  const strutGeo = new THREE.CylinderGeometry(0.06, 0.06, 3.1, 5);
  for (const sx of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, dark);
    strut.position.set(sx * 1.9, -0.5, -0.6);
    strut.rotation.z = sx * 1.15;
    plane.add(strut);
  }
  // Wingtip lights: red port, green starboard.
  const lightL = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  lightL.position.set(-5.75, -0.2, -0.6);
  plane.add(lightL);
  const lightR = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0x2fe66b }));
  lightR.position.set(5.75, -0.2, -0.6);
  plane.add(lightR);
  // Tail strobe: blinks in animateAircraft.
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  strobe.position.set(0, 0.35, 4.35);
  plane.add(strobe);

  // Tail: horizontal stabiliser + elevator, vertical fin + rudder.
  const stab = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 1.3), body);
  stab.position.set(0, 0.35, 4.1);
  plane.add(stab);
  const elevator = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.1, 0.6), trim);
  elevator.position.set(0, 0.35, 4.95);
  plane.add(elevator);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 1.5), trim);
  fin.position.set(0, 1.15, 4.15);
  plane.add(fin);
  const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.7, 0.6), body);
  rudder.position.set(0, 1.05, 5.05);
  plane.add(rudder);

  // Propeller: two blades + spinner, spins with throttle.
  const prop = new THREE.Group();
  const bladeGeo = new THREE.BoxGeometry(0.34, 3.6, 0.08);
  const blade1 = new THREE.Mesh(bladeGeo, dark);
  const blade2 = new THREE.Mesh(bladeGeo, dark);
  blade2.rotation.z = Math.PI / 2;
  prop.add(blade1, blade2);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 10), trim);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -0.35;
  prop.add(spinner);
  prop.position.z = -5.0;
  plane.add(prop);
  // Translucent prop disc that fades in at high rpm.
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.85, 24),
    new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.0, side: THREE.DoubleSide }),
  );
  disc.position.z = -5.0;
  plane.add(disc);

  // Landing gear: two mains + nose wheel, retracts upward.
  const gear = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.1, 6);
  const wheelGeo = new THREE.TorusGeometry(0.34, 0.14, 8, 14);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, dark);
    leg.position.set(sx * 1.15, -1.0, -0.7);
    gear.add(leg);
    const wheel = new THREE.Mesh(wheelGeo, dark);
    wheel.position.set(sx * 1.15, -1.55, -0.7);
    gear.add(wheel);
  }
  const noseLeg = new THREE.Mesh(legGeo, dark);
  noseLeg.position.set(0, -0.95, -3.4);
  gear.add(noseLeg);
  const noseWheel = new THREE.Mesh(wheelGeo, dark);
  noseWheel.position.set(0, -1.5, -3.4);
  noseWheel.scale.setScalar(0.8);
  gear.add(noseWheel);
  plane.add(gear);

  // Exhaust stub for the smoke trail anchor.
  const exhaust = new THREE.Object3D();
  exhaust.position.set(0.5, -0.5, -3.6);
  plane.add(exhaust);

  // --- Cockpit instrument panel -----------------------------------------
  // Glareshield + gauge panel + canopy posts, shown in cockpit view.
  // The gauges are drawn on a canvas texture from the live state, so
  // the needles move with the flight — instruments that look flown.
  const panelCanvas = document.createElement('canvas');
  panelCanvas.width = 512;
  panelCanvas.height = 256;
  const panelTex = new THREE.CanvasTexture(panelCanvas);
  const panelGroup = new THREE.Group();
  const panelMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.8, 0.08),
    new THREE.MeshBasicMaterial({ map: panelTex }),
  );
  panelMesh.position.set(0, 0.45, -2.0);
  panelMesh.rotation.x = -0.5;
  panelGroup.add(panelMesh);
  const glareshield = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.05, 0.15),
    new THREE.MeshLambertMaterial({ color: 0x1c2126 }),
  );
  glareshield.position.set(0, 0.88, -1.95);
  panelGroup.add(glareshield);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 1.2, 0.04),
      new THREE.MeshLambertMaterial({ color: 0x1c2126 }),
    );
    post.position.set(sx * 0.85, 0.55, -2.2);
    post.rotation.x = 0.3;
    panelGroup.add(post);
  }
  panelGroup.visible = false;
  plane.add(panelGroup);

  return {
    group: plane, prop, disc, aileronL, aileronR, elevator, rudder,
    gear, exhaust, canopy, strobe, panelGroup, panelCanvas, panelTex,
  };
}

// Animates the moving parts from the live control + flight state.
export function animateAircraft(parts, state, controls, dt, time) {
  const rpm = state.engineOn ? 6 + state.throttle * 46 : Math.max(0, 6 - time * 0.1);
  parts.prop.rotation.z += rpm * dt * Math.PI;
  parts.disc.material.opacity = state.throttle > 0.25 ? 0.16 : 0.0;
  parts.aileronL.rotation.x = -controls.roll * 0.5;
  parts.aileronR.rotation.x = controls.roll * 0.5;
  parts.elevator.rotation.x = controls.pitch * 0.45;
  parts.rudder.rotation.y = controls.yaw * 0.4;
  const gearTarget = state.gearDown ? 0 : 1.15;
  parts.gear.position.y += (gearTarget - parts.gear.position.y) * Math.min(1, dt * 3);
  parts.gear.visible = parts.gear.position.y < 1.1;
  // Double-blink strobe, like a real anti-collision light.
  const phase = time % 1.4;
  parts.strobe.visible = phase < 0.07 || (phase > 0.16 && phase < 0.23);
}

// Redraws the six cockpit gauges from the flight state. Called every
// frame while the cockpit view is up; the canvas is small so the
// texture upload is cheap.
export function updatePanel(parts, state, heading, pitch, roll) {
  const g = parts.panelCanvas.getContext('2d');
  const W = 512, H = 256;
  g.fillStyle = '#10151b';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2c3944';
  g.lineWidth = 4;
  g.strokeRect(4, 4, W - 8, H - 8);

  const gauge = (cx, cy, r, label, frac, warn) => {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = '#0a0e12';
    g.fill();
    g.strokeStyle = warn ? '#ff5a4e' : '#7dffb0';
    g.lineWidth = 3;
    g.stroke();
    // Tick marks.
    g.strokeStyle = '#9fd8b4';
    g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
      g.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      g.stroke();
    }
    // Needle.
    const a = Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5;
    g.strokeStyle = warn ? '#ff5a4e' : '#ffc93c';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
    g.stroke();
    g.fillStyle = '#eafff2';
    g.beginPath();
    g.arc(cx, cy, 4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#9fd8b4';
    g.font = 'bold 15px Arial';
    g.textAlign = 'center';
    g.fillText(label, cx, cy + r + 20);
  };

  gauge(72, 78, 52, 'SPEED', state.speed / 110, state.speed < 18 && !state.onGround);
  gauge(200, 78, 52, 'ALT', (state.position.y % 400) / 400, false);
  gauge(328, 78, 52, 'HDG', heading / 360, false);
  gauge(456, 78, 52, 'V/S', (state.verticalSpeed + 12) / 24, state.verticalSpeed < -8);
  gauge(136, 196, 40, 'FUEL', state.fuel / 100, state.fuel < 20);
  gauge(376, 196, 40, 'HULL', state.hull / 100, state.hull < 45);

  // Artificial horizon in the middle bottom.
  const hx = 256, hy = 196, hr = 44;
  g.save();
  g.beginPath();
  g.arc(hx, hy, hr, 0, Math.PI * 2);
  g.clip();
  g.translate(hx, hy);
  g.rotate(roll);
  g.translate(0, pitch * 60);
  g.fillStyle = '#3a7bd5';
  g.fillRect(-hr * 2, -hr * 2, hr * 4, hr * 2);
  g.fillStyle = '#8a6a45';
  g.fillRect(-hr * 2, 0, hr * 4, hr * 2);
  g.fillStyle = '#ffffff';
  g.fillRect(-hr * 2, -1.5, hr * 4, 3);
  g.restore();
  g.beginPath();
  g.arc(hx, hy, hr, 0, Math.PI * 2);
  g.strokeStyle = '#7dffb0';
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = '#ffc93c';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(hx - 26, hy); g.lineTo(hx - 8, hy); g.lineTo(hx, hy + 6); g.lineTo(hx + 8, hy); g.lineTo(hx + 26, hy);
  g.stroke();

  parts.panelTex.needsUpdate = true;
}
