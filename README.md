# aurora-run-flight-20261220

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/saiyanmuse996/aurora-run-flight-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/saiyanmuse996/aurora-run-flight-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Aurora Run** — a dawn ring-run flight game over Vesper Cay. You start on
runway 36 in first light, throttle up, rotate, and thread ten gold rings
around a procedural island — west coast, pine shelf, the saddle, Aurora
Peak, the harbour turn, the south shoals — then line up on final and bring
her home. Dead-centre ring passes pay the most; a greased landing with the
course clear pays more. Three sorties share the course — **1 Ring Run**
(full tanks), **2 Mail Run** (short fuel, rings pay 1.5×) and **3 Storm
Rescue** (hard gusts, double pay) — and fuel burn plus hull damage make
every throttle and touchdown a decision; bringing both home intact pays a
systems bonus.

The island is a shaded 3D mesh rendered in software on a 2D canvas: aurora
ribbons overhead fading into the dawn, sea
glitter, a lighthouse with a rotating beam, a harbour village with lit
windows, sailboats, conifer forest, snowfields and a full airfield with
threshold bars, sequenced approach flashers and PAPI lights. The aircraft
has flaps, retracting gear, nav lights and a blurred prop; the HUD carries
a compass tape, speed and altitude tapes, an artificial horizon and lit
gauges, and **C** drops you into a full cockpit panel. Engine and wind are
synthesized with WebAudio — no assets, no library, no network.

**Controls:** W/S throttle · mouse or arrow keys bank and pitch · Space
boost · B air brake · F flaps · G gear · C chase/cockpit · H help ·
P pause · M mute · R restart. Slow flight stalls; the terrain warning is
not decorative.

## Play it

Static files, no build step, no network:

```sh
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. `main.ts`
(Node 22) hands the entry in: it copies `game/` and `screenshots/` to
`/output` and writes `dossier.json` with the vendored make.fun library.
Screenshots are real renders of the game's own code
(`?shot=harbour|cockpit|cover|landing` builds each scene deterministically
through the engine).

Source layout: `game/src/world.js` (island, course, props),
`game/src/render3d.js` (software 3D renderer and the aircraft),
`game/src/hud.js` (instruments, cockpit, overlays),
`game/src/audio.js` (synthesized engine, wind and chimes),
`game/src/main.js` (flight model, input, game flow),
`game/src/systems.js` (fuel, hull, three sorties) and
`game/src/weather.js` (layered crosswind and gust bands).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
