// Sunwing Skies — procedural audio.
// One clear job: synthesise the engine hum, wind rush and mission
// chimes with WebAudio. No audio files, no network — oscillators and
// filtered noise only. Everything is created lazily on the first
// user gesture, as browsers require.

let ctx = null;
let engineOsc = null;
let engineGain = null;
let windGain = null;
let windFilter = null;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();

  // Engine: a low sawtooth through a low-pass, pitch follows throttle.
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 55;
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 420;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0.0;
  engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
  engineOsc.start();

  // Wind: looping white noise, band-passed, gain follows airspeed.
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const wind = ctx.createBufferSource();
  wind.buffer = buffer;
  wind.loop = true;
  windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 700;
  windFilter.Q.value = 0.6;
  windGain = ctx.createGain();
  windGain.gain.value = 0.0;
  wind.connect(windFilter).connect(windGain).connect(ctx.destination);
  wind.start();
}

export function updateAudio(state) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const rpm = state.engineOn ? state.throttle : 0;
  engineOsc.frequency.setTargetAtTime(48 + rpm * 95, t, 0.12);
  engineGain.gain.setTargetAtTime(state.crashed ? 0 : 0.035 + rpm * 0.09, t, 0.15);
  windFilter.frequency.setTargetAtTime(420 + state.speed * 11, t, 0.2);
  windGain.gain.setTargetAtTime(Math.min(0.14, state.speed * 0.0016), t, 0.2);
}

function blip(freq, dur, type = 'sine', vol = 0.12) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + dur);
}

export function playEvent(name) {
  if (!ctx) return;
  if (name === 'ring') { blip(880, 0.16); blip(1318, 0.22, 'sine', 0.09); }
  if (name === 'cargo-drop') blip(330, 0.3, 'triangle', 0.1);
  if (name === 'complete') { blip(659, 0.18); setTimeout(() => blip(988, 0.3), 130); }
  if (name === 'failed') blip(196, 0.5, 'sawtooth', 0.08);
  if (name === 'gear') blip(440, 0.09, 'square', 0.06);
  if (name === 'crash') blip(90, 0.7, 'sawtooth', 0.16);
}
