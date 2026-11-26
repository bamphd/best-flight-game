// Sunwing Skies — the aircraft model.
// One clear job: build the little prop plane from primitives so it
// reads as a built aircraft from chase view and from the cockpit,
// and animate its moving parts (propeller, control surfaces, gear).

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
  // Wingtip lights: red port, green starboard.
  const lightL = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  lightL.position.set(-5.75, -0.2, -0.6);
  plane.add(lightL);
  const lightR = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0x2fe66b }));
  lightR.position.set(5.75, -0.2, -0.6);
  plane.add(lightR);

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

  return { group: plane, prop, disc, aileronL, aileronR, elevator, rudder, gear, exhaust, canopy };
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
}
