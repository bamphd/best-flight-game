// Sunwing Skies — keyboard and mouse input.
// One clear job: turn raw device events into a small, stable control
// state the flight model can read every frame. Edge-triggered actions
// (gear, camera, drop) are queued so a tap is never lost between frames.

import { KEYS } from './config.js';

const held = new Set();
const pressedQueue = [];
let mouseDX = 0;
let mouseDY = 0;
let pointerLocked = false;

function codeFor(action, code) {
  return KEYS[action].includes(code);
}

export function initInput(canvas) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    held.add(e.code);
    for (const action of ['gear', 'camera', 'drop', 'reset', 'pause']) {
      if (codeFor(action, e.code)) pressedQueue.push(action);
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('click', () => {
    if (!pointerLocked) canvas.requestPointerLock?.();
  });
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });
  document.addEventListener('mousemove', (e) => {
    if (!pointerLocked) return;
    mouseDX += e.movementX || 0;
    mouseDY += e.movementY || 0;
  });
}

function axis(negativeAction, positiveAction) {
  let v = 0;
  if (KEYS[negativeAction].some((c) => held.has(c))) v -= 1;
  if (KEYS[positiveAction].some((c) => held.has(c))) v += 1;
  return v;
}

// Reads the current control state. Mouse movement is consumed (reset)
// so each frame only sees fresh deltas.
export function readControls() {
  const mousePitch = clamp(mouseDY * 0.0045, -1, 1);
  const mouseRoll = clamp(mouseDX * 0.0045, -1, 1);
  mouseDX = 0;
  mouseDY = 0;
  return {
    // Stick: pull back (S / ArrowDown / mouse down) climbs, like a real yoke.
    pitch: clamp(axis('pitchDown', 'pitchUp') + mousePitch, -1, 1),
    roll: clamp(axis('rollLeft', 'rollRight') + mouseRoll, -1, 1),
    yaw: axis('yawLeft', 'yawRight'),
    throttleDelta:
      (KEYS.throttleUp.some((c) => held.has(c)) ? 1 : 0) -
      (KEYS.throttleDown.some((c) => held.has(c)) ? 1 : 0),
  };
}

export function takePressed() {
  return pressedQueue.splice(0, pressedQueue.length);
}

export function isPointerLocked() {
  return pointerLocked;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
