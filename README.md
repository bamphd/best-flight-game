# best-flight-game

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/bamphd/best-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/bamphd/best-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

**Sunwing Skies** — an original island bush-flying game in the browser. Pilot a little prop plane over a golden-hour island with a runway strip, villages, forests and a ring course in the sky. Three sorties: thread 8 glowing rings against the clock, drop a cargo crate into the orange zone, or grease a landing on the strip. The HUD is fully lit — airspeed and altitude tapes, compass, throttle, fuel and hull gauges, mission clock, score and an island chart — and the tank really drains, so every sortie is a small set of decisions: how hard to push the throttle, when to turn, whether the approach is stable enough to land or worth a go-around.

Controls: W/S or ↑/↓ pitch, A/D or ←/→ roll, Q/E rudder, mouse steers after a click, SHIFT/CTRL throttle, G landing gear, C chase/cockpit camera, SPACE drop crate, R reset. Built with Three.js (vendored) and plain ES modules — no build step, no network requests, procedural WebAudio engine and wind sound.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in: writes out/dossier.json
python3 -m http.server 8080 --directory game          # then open http://localhost:8080
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=3r8va27c&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
