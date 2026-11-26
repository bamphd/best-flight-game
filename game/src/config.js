// Sunwing Skies — shared constants for the whole game.
// One clear job: every tunable number lives here so the other modules
// never hard-code a magic value of their own.

export const WORLD = {
  terrainSize: 6000,          // metres, square island
  terrainSegments: 160,       // heightmap resolution
  waterLevel: 0,              // sea height in metres
  runway: { x: 0, z: 900, length: 620, width: 46, headingDeg: 0 },
  villageCount: 3,
  treeCount: 1400,
  buildingCount: 170,
  // Landmarks: a lighthouse on the NW headland, a harbour on the
  // east coast, windmills on the south fields.
  lighthouse: { x: -2050, z: -1750 },
  harbor: { x: 2380, z: -180 },
  windmills: [{ x: -620, z: 1980 }, { x: 780, z: 2150 }],
  wind: { x: 2.6, z: -1.4 },  // steady breeze, m/s — drifts the cargo crate
};

export const FLIGHT = {
  maxSpeed: 95,               // m/s at full throttle, level
  stallSpeed: 18,             // m/s; below this the nose drops
  cruiseSpeed: 52,            // m/s where the model is happiest
  maxClimbRate: 16,           // m/s
  pitchRate: 0.85,            // rad/s at full elevator
  rollRate: 1.9,              // rad/s at full aileron
  yawRate: 0.45,              // rad/s rudder
  throttleLag: 0.9,           // seconds for the engine to spool
  fuelBurnPerSecond: 0.55,    // percent of tank at full throttle
  startFuel: 100,             // percent
  gearDrag: 0.12,             // extra drag fraction with gear down
  groundEffectHeight: 14,     // metres above ground where lift firms up
};

export const DAMAGE = {
  hardLandingSink: 6.5,       // m/s descent that starts hurting the airframe
  crashSink: 14,              // m/s descent that writes the plane off
  buildingStrike: 45,         // hull percent lost clipping a building
  treeStrike: 18,            // hull percent lost through a tree crown
  waterStrike: 100,           // ditching is fatal to the sortie
};

export const CAMERA = {
  chaseDistance: 26,
  chaseHeight: 7.5,
  chaseLag: 3.2,              // position smoothing per second
  cockpitFov: 72,
  chaseFov: 62,
  fovKick: 10,                // extra FOV at top speed for a sense of pace
};

export const MISSION = {
  ringCount: 8,
  ringRadius: 26,
  ringTimeLimit: 150,         // seconds for the ring run
  cargoZoneRadius: 90,
  landingMaxSink: 4.2,        // m/s for a graded landing
  landingMaxSpeed: 46,        // m/s touchdown ceiling for a grade
};

export const KEYS = {
  pitchUp: ['ArrowDown', 'KeyS'],
  pitchDown: ['ArrowUp', 'KeyW'],
  rollLeft: ['ArrowLeft', 'KeyA'],
  rollRight: ['ArrowRight', 'KeyD'],
  yawLeft: ['KeyQ'],
  yawRight: ['KeyE'],
  throttleUp: ['ShiftLeft', 'ShiftRight', 'Equal'],
  throttleDown: ['ControlLeft', 'ControlRight', 'Minus'],
  gear: ['KeyG'],
  camera: ['KeyC'],
  drop: ['Space'],
  reset: ['KeyR'],
  pause: ['KeyP', 'Escape'],
};

export const PALETTE = {
  skyTop: 0x2e6fb7,
  skyHorizon: 0xf7c873,
  sun: 0xffe3b3,
  sea: 0x1d6f8e,
  sand: 0xe6cf9a,
  grass: 0x5f9e4e,
  forest: 0x356b35,
  rock: 0x8a7f74,
  snow: 0xf4f6f8,
  // Patchwork fields: wheat, meadow, ploughed earth, young crop.
  fieldWheat: 0xe3c15e,
  fieldMeadow: 0xa8c95a,
  fieldPlough: 0x96684a,
  fieldCrop: 0x3f7d3a,
  road: 0x6e6257,
  planeBody: 0xf2f0ea,
  planeTrim: 0xd94f30,
  ringNext: 0xffc93c,
  ringIdle: 0x7fd4ff,
  hudGreen: '#7dffb0',
  hudAmber: '#ffc93c',
  hudRed: '#ff5a4e',
};
