// Aurora Run — a dawn ring-run flight game over Vesper Cay.
// Take off from runway 36, thread ten gold rings around the island, land home.
// Keyboard + mouse, static files, no network. ?shot=cover|cockpit|title|landing
// renders the deterministic screenshot scenes through the same engine.

import { RUNWAY, RINGS, RING_R, terrainH, onRunway } from './world.js';
import { Renderer, basis } from './render3d.js';
import { drawHud, drawCockpit, drawTitle, drawEnd, drawHelp } from './hud.js';
import { FlightAudio } from './audio.js';
import { MISSIONS, missionForKey, missionOf, stepSystems,
  touchdownDamage, systemsBonus } from './systems.js';
import { crosswind } from './weather.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const renderer = new Renderer(ctx);
const audio = new FlightAudio();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const shot = new URLSearchParams(location.search).get('shot');

function freshState() {
  return {
    mode: 'title', // title | fly | paused | help | landed | crashed
    pos: [RUNWAY.x, RUNWAY.elev + 4.6, RUNWAY.z0 + 130],
    yaw: 0, pitch: 0, roll: 0, speed: 0, vy: 0,
    throttle: 0, gear: 1, gearTarget: 1, flaps: 0,
    onGround: true, airborne: false, boost: false, brake: false,
    stall: false, terrainWarn: false,
    nextRing: 0, ringsHit: 0, score: 0,
    ringPoints: 0, centrePoints: 0, landingPoints: 0,
    time: 0, started: false, message: '', messageT: 0,
    camera: 'chase', crashReason: '', landingGrade: '',
    best: Number(localStorage.getItem('aurora-run-best') || 0),
    warnCooldown: 0, touchdownVy: 0,
    mission: 'ring', fuel: MISSIONS.ring.fuel, hull: 100, systemsPoints: 0,
    windKt: 0, windLabel: 'LIGHT AIR',
  };
}
let s = freshState();
let particles = [];
let trails = [[], []];
let flyButton = null;
const keys = new Set();
const mouse = { x: 0.5, y: 0.5, active: false };

function say(msg, secs = 2.6) {
  s.message = msg;
  s.messageT = secs;
  statusEl.textContent = msg;
}

function burst(pos, col, n = 42, speed = 26, r = 1.15) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2;
    particles.push({
      pos: [...pos],
      vel: [Math.cos(a) * Math.cos(b) * speed * (0.4 + Math.random()),
        Math.sin(b) * speed, Math.sin(a) * Math.cos(b) * speed * (0.4 + Math.random())],
      life: 1.1 + Math.random() * 0.7, max: 1.8, r, col, alpha: 0.9,
    });
  }
}

function startFlight() {
  const best = s.best, camera = s.camera, mission = s.mission;
  s = freshState();
  s.best = best; s.camera = camera; s.mission = mission;
  s.fuel = missionOf(s).fuel;
  s.mode = 'fly';
  particles = []; trails = [[], []];
  say('Runway 36 — W for throttle, rotate at 65 kt', 4);
  audio.start(); audio.click();
}

// ---- input -------------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  audio.start();
  if (s.mode === 'title' && missionForKey(k)) {
    s.mission = missionForKey(k); s.fuel = missionOf(s).fuel; audio.click();
  } else if (s.mode === 'title' && (k === 'enter' || k === ' ')) startFlight();
  else if ((s.mode === 'landed' || s.mode === 'crashed') && (k === 'r' || k === 'enter')) startFlight();
  else if (k === 'r' && s.mode === 'fly') startFlight();
  else if (k === 'p' && (s.mode === 'fly' || s.mode === 'paused')) {
    s.mode = s.mode === 'fly' ? 'paused' : 'fly';
  } else if (k === 'h' || (k === 'escape' && s.mode === 'help')) {
    s.mode = s.mode === 'help' ? (s.started ? 'fly' : 'title') : 'help';
  } else if (k === 'm') say(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.4);
  else if (k === 'c' && s.mode === 'fly') {
    s.camera = s.camera === 'chase' ? 'cockpit' : 'chase';
    say(s.camera === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.4);
  } else if (k === 'f' && s.mode === 'fly') {
    s.flaps = (s.flaps + 1) % 3;
    say(`Flaps ${s.flaps}`, 1.2); audio.gear();
  } else if (k === 'g' && s.mode === 'fly' && !s.onGround) {
    s.gearTarget = s.gearTarget > 0.5 ? 0 : 1;
    say(s.gearTarget ? 'Gear down' : 'Gear up', 1.2); audio.gear();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
// Losing the window mid-flight should never cost a hull: hold position.
window.addEventListener('blur', () => {
  keys.clear();
  mouse.active = false;
  if (s.mode === 'fly' && s.started) {
    s.mode = 'paused';
    say('Paused — P to resume', 2.6);
  }
});
canvas.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX / W; mouse.y = e.clientY / H; mouse.active = true;
});
canvas.addEventListener('mouseleave', () => { mouse.active = false; });
canvas.addEventListener('click', (e) => {
  audio.start();
  if (s.mode === 'title' && flyButton
    && e.clientX >= flyButton.x && e.clientX <= flyButton.x + flyButton.w
    && e.clientY >= flyButton.y && e.clientY <= flyButton.y + flyButton.h) {
    startFlight();
  } else if (s.mode === 'landed' || s.mode === 'crashed') startFlight();
});

// ---- flight model --------------------------------------------------------------

function step(dt, t) {
  if (s.mode !== 'fly') return;
  if (s.started) s.time += dt;
  s.messageT = Math.max(0, s.messageT - dt);
  s.warnCooldown = Math.max(0, s.warnCooldown - dt);

  // Throttle.
  if (keys.has('w')) s.throttle = clamp(s.throttle + dt * 0.55, 0, 1);
  if (keys.has('s')) s.throttle = clamp(s.throttle - dt * 0.7, 0, 1);
  if (s.throttle > 0.05 && !s.started) { s.started = true; }
  s.boost = keys.has(' ') && !s.onGround;
  s.brake = keys.has('b');
  s.gear = lerp(s.gear, s.gearTarget, clamp(dt * 1.6, 0, 1));
  const sysEvent = stepSystems(s, dt);
  if (sysEvent === 'low-fuel') say('Low fuel — throttle discipline pays', 3);
  if (sysEvent === 'flameout') say('Flameout — glide her home', 3.5);
  if (s.fuel <= 0) { s.throttle = 0; s.boost = false; }

  // Steering: keys, or mouse position as a virtual stick.
  let rollTarget = 0, pitchRate = 0;
  if (keys.has('arrowleft') || keys.has('a')) rollTarget -= 0.95;
  if (keys.has('arrowright') || keys.has('d')) rollTarget += 0.95;
  if (keys.has('arrowup')) pitchRate += 0.46;
  if (keys.has('arrowdown')) pitchRate -= 0.46;
  if (mouse.active && !keys.size) {
    rollTarget = clamp((mouse.x - 0.5) * 2.6, -1.05, 1.05);
    pitchRate = clamp((0.5 - mouse.y) * 1.7, -0.75, 0.75);
  }
  if (s.onGround) {
    s.roll = lerp(s.roll, 0, dt * 4);
    if (s.speed > 4) s.yaw += rollTarget * dt * clamp(s.speed / 60, 0, 0.5);
    s.pitch = lerp(s.pitch, 0, dt * 3);
    if (pitchRate > 0 && s.speed > 30) s.pitch = clamp(s.pitch + pitchRate * dt, 0, 0.32);
  } else {
    s.roll = lerp(s.roll, rollTarget, clamp(dt * 3.2, 0, 1));
    s.pitch = clamp(s.pitch + pitchRate * dt * (s.stall ? 0.4 : 1), -0.85, 0.72);
    // Coordinated turn + a whisper of adverse yaw.
    s.yaw += Math.sin(s.roll) * 9.81 / Math.max(s.speed, 24) * dt * 1.55;
  }

  // Speed: thrust, drag (gear / flaps / brake), gravity along the flight path.
  const drag = 0.0016 * s.speed * s.speed
    + s.gear * 1.15 + s.flaps * 0.85 + (s.brake ? 5.5 : 0);
  const thrust = s.throttle * 13.5 + (s.boost ? 7.5 : 0);
  if (s.onGround) {
    s.speed = clamp(s.speed + (thrust - drag * 0.55 - (s.brake ? 7 : 0.7)) * dt, 0, 130);
  } else {
    s.speed = clamp(s.speed + (thrust - drag - Math.sin(s.pitch) * 8.6) * dt, 8, 142);
  }

  const prev = [...s.pos];
  if (s.onGround) {
    s.vy = 0;
    s.pos[0] += Math.sin(s.yaw) * s.speed * dt;
    s.pos[2] += Math.cos(s.yaw) * s.speed * dt;
    s.pos[1] = terrainH(s.pos[0], s.pos[2]) + 4.6;
    // Liftoff.
    const liftSpeed = 34 - s.flaps * 3;
    if (s.speed > liftSpeed && s.pitch > 0.07) {
      s.onGround = false; s.airborne = true;
      say('Airborne — chase the gold ring', 2.6);
      burst([s.pos[0], s.pos[1] - 4, s.pos[2]], 'rgba(240,230,210,A)', 16, 9, 2);
    } else if (s.airborne && s.speed < 6) {
      finishLanding();
      return;
    } else if (!onRunway(s.pos[0], s.pos[2], 26) && s.speed > 26) {
      crash('Off the runway at speed');
      return;
    }
  } else {
    // Lift, stall and sink.
    const stallSpeed = 27 - s.flaps * 3.5;
    s.stall = s.speed < stallSpeed;
    if (s.stall) {
      s.pitch = clamp(s.pitch - dt * 0.55, -0.7, 0.85);
      if (s.warnCooldown <= 0) { audio.warn(); s.warnCooldown = 0.85; }
    }
    const sink = s.stall ? 9.5
      : clamp((38 - s.speed) * 0.16, 0, 4.5) - s.flaps * 0.7
        + Math.abs(Math.sin(s.roll)) * 1.6;
    s.vy = Math.sin(s.pitch) * s.speed - sink;
    const horiz = Math.cos(s.pitch) * s.speed;
    // Gentle dawn crosswind from the east, gusting.
    const wx = crosswind(t, missionOf(s).wind); const gust = wx.kt; s.windKt = wx.kt; s.windLabel = wx.label;
    s.pos[0] += (Math.sin(s.yaw) * horiz - gust * 0.35) * dt;
    s.pos[2] += Math.cos(s.yaw) * horiz * dt;
    s.pos[1] += s.vy * dt;
    s.pos[1] = Math.min(s.pos[1], 1500);

    // Terrain warning: ground close below and closing.
    const ground = terrainH(s.pos[0], s.pos[2]);
    const ahead = terrainH(s.pos[0] + Math.sin(s.yaw) * 260,
      s.pos[2] + Math.cos(s.yaw) * 260);
    s.terrainWarn = s.pos[1] - Math.max(ground, ahead) < 85 && s.vy < 2;
    if (s.terrainWarn && s.warnCooldown <= 0) { audio.warn(); s.warnCooldown = 1.1; }

    checkRing(prev);
    checkGround(ground);
    if (s.mode !== 'fly') return;
  }

  // Wingtip trails in hard turns / boost.
  const { right, up, fwd } = basis(s.yaw, s.pitch, s.roll);
  const pulling = !s.onGround && (Math.abs(s.roll) > 0.55 || s.boost);
  [-12.2, 12.2].forEach((lx, i) => {
    if (pulling) {
      const tip = [0, 1, 2].map((k) =>
        s.pos[k] + right[k] * lx + up[k] * 0.6 - fwd[k] * 1.6);
      trails[i].push({ pos: tip, life: 1.15, max: 1.15, r: 0.28,
        col: 'rgba(246,240,228,A)', alpha: 0.30 });
    }
  });
  for (const p of particles) {
    p.life -= dt;
    p.pos = p.pos.map((c, k) => c + p.vel[k] * dt);
    p.vel[1] -= 5.5 * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  trails = trails.map((tr) => {
    for (const p of tr) p.life -= dt;
    return tr.filter((p) => p.life > 0).slice(-90);
  });
  audio.update(s);
}

function checkRing(prev) {
  const ring = RINGS[s.nextRing];
  if (!ring) return;
  const n = [Math.sin(ring.yaw), 0, Math.cos(ring.yaw)];
  const dPrev = (prev[0] - ring.x) * n[0] + (prev[2] - ring.z) * n[2];
  const dNow = (s.pos[0] - ring.x) * n[0] + (s.pos[2] - ring.z) * n[2];
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return;
  const f = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow));
  const cross = prev.map((c, k) => lerp(c, s.pos[k], f));
  const radial = Math.hypot(cross[0] - ring.x, cross[1] - ring.y, cross[2] - ring.z);
  if (radial > RING_R) {
    say(`Missed ${ring.name} — circle back through the gold`, 2.8);
    return;
  }
  const centre = radial < RING_R * 0.34;
  const base = 1000;
  const bonus = Math.round((1 - radial / RING_R) * 600);
  const paid = Math.round((base + bonus) * missionOf(s).mult);
  s.ringPoints += base;
  s.centrePoints += bonus;
  s.score += paid;
  s.ringsHit++;
  s.nextRing++;
  burst([ring.x, ring.y, ring.z], centre ? 'rgba(255,214,130,A)' : 'rgba(140,230,216,A)',
    centre ? 64 : 40, 30, 1.3);
  audio.ring(centre);
  if (s.nextRing >= RINGS.length) {
    say('Course clear — land on runway 36 for the bonus', 4);
  } else {
    say(`${centre ? 'Dead centre! ' : ''}${ring.name}  +${paid}`, 2.6);
  }
}

function checkGround(ground) {
  const floor = Math.max(ground, 0) + 4.6;
  if (s.pos[1] > floor) return;
  const overRunway = onRunway(s.pos[0], s.pos[2], 10);
  const gentle = s.vy > -6.5 && Math.abs(s.roll) < 0.32 && s.pitch > -0.16;
  if (ground < 1) { crash('Ditched in the bay'); return; }
  if (overRunway && s.gear > 0.6 && gentle && s.speed < 82) {
    s.touchdownVy = s.vy;
    s.hull = Math.max(0, s.hull - touchdownDamage(s.vy, s.roll));
    s.pos[1] = RUNWAY.elev + 4.6;
    s.onGround = true;
    s.pitch = 0; s.roll = 0;
    audio.thud(s.vy < -4.5);
    burst([s.pos[0], s.pos[1] - 4, s.pos[2]], 'rgba(235,228,214,A)', 26, 11, 2.4);
    say(s.vy > -2.2 ? 'Greased it on — brake with B, S to idle'
      : 'Down — brake with B, S to idle', 3.2);
  } else if (overRunway && s.gear <= 0.6) crash('Belly landing — gear was up');
  else if (overRunway) crash(s.vy <= -6.5 ? 'Arrived too hard' : 'Too fast, too sideways');
  else crash(ground > 240 ? 'Into the mountainside' : 'Into the island');
}

function finishLanding() {
  const all = s.ringsHit === RINGS.length;
  const soft = clamp(1 - Math.abs(s.touchdownVy) / 6.5, 0, 1);
  s.landingPoints = Math.round((all ? 1600 : 500) * (0.45 + 0.55 * soft)
    + (all ? Math.max(0, 900 - s.time * 2.2) : 0));
  s.systemsPoints = systemsBonus(s);
  s.score += s.landingPoints + s.systemsPoints;
  s.landingGrade = !all ? 'Down safe — rings remain'
    : soft > 0.8 ? 'A dawn greaser · S'
      : soft > 0.55 ? 'Smooth arrival · A'
        : soft > 0.3 ? 'Firm but fair · B' : 'Any landing you walk from · C';
  s.mode = 'landed';
  if (s.score > s.best) {
    s.best = s.score;
    localStorage.setItem('aurora-run-best', String(s.best));
  }
  audio.fanfare();
  statusEl.textContent = `Landed. Score ${s.score}.`;
}

function crash(reason) {
  s.crashReason = reason;
  s.mode = 'crashed';
  burst(s.pos, 'rgba(255,150,90,A)', 70, 34, 1.5);
  burst(s.pos, 'rgba(90,90,100,A)', 40, 18, 1.9);
  audio.crash();
  if (s.score > s.best) {
    s.best = s.score;
    localStorage.setItem('aurora-run-best', String(s.best));
  }
  statusEl.textContent = `Crashed: ${reason}. Score ${s.score}.`;
}

// ---- render --------------------------------------------------------------------

function render(t) {
  const { fwd, up } = basis(s.yaw, s.pitch, s.roll);
  const cockpit = s.camera === 'cockpit' && s.mode !== 'title';
  let camPos, look, camRoll;
  if (cockpit) {
    camPos = [0, 1, 2].map((k) => s.pos[k] + up[k] * 3.4 + fwd[k] * 1.5);
    look = fwd;
    camRoll = s.roll * 0.92;
  } else {
    const dist = s.mode === 'title' ? 64 : 47;
    const shake = s.stall && s.mode === 'fly' ? Math.sin(t * 47) * 0.35 : 0;
    camPos = [0, 1, 2].map((k) =>
      s.pos[k] - fwd[k] * dist + up[k] * 11 + (k === 1 ? shake : 0));
    look = [0, 1, 2].map((k) => s.pos[k] + fwd[k] * 185 - camPos[k]);
    camRoll = s.roll * 0.55;
  }
  const fov = 1 - clamp((s.speed - 55) / 260, 0, 0.16) - (s.boost ? 0.05 : 0);
  const project = renderer.setCamera(camPos, look, camRoll, W, H, fov);
  renderer.sky(t);
  renderer.clouds(t);
  renderer.sea(t);
  renderer.terrain();
  renderer.runway(t);
  renderer.props(t);
  renderer.rings(s, t);
  renderer.particles([...trails[0], ...trails[1], ...particles]);
  renderer.aircraft(s, t, cockpit);
  renderer.birds(t);

  if (s.mode === 'title') {
    flyButton = drawTitle(ctx, W, H, s);
  } else if (s.mode === 'help') {
    drawHelp(ctx, W, H);
  } else {
    if (cockpit) drawCockpit(ctx, W, H, s, t);
    else drawHud(ctx, W, H, s, project, t);
    if (s.mode === 'paused') {
      ctx.fillStyle = 'rgba(6,18,28,0.45)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f6ecd8';
      ctx.font = '800 40px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Holding pattern', W / 2, H / 2 - 12);
      ctx.font = '600 17px system-ui, sans-serif';
      ctx.fillText('P — resume · R — restart', W / 2, H / 2 + 30);
    }
    if (s.mode === 'landed' || s.mode === 'crashed') drawEnd(ctx, W, H, s);
  }
}

// ---- screenshot scenes (same engine, deterministic state) ----------------------

function setupShot(name) {
  s = freshState();
  s.best = 18450;
  if (name === 'cover') {
    Object.assign(s, {
      pos: [150, 618, 1222], yaw: 1.55, pitch: 0.03, roll: -0.40,
      speed: 66, throttle: 0.88, gear: 0, gearTarget: 0, flaps: 0,
      onGround: false, airborne: true, started: true, time: 138,
      nextRing: 3, ringsHit: 3, score: 5620, vy: 2.4,
      mission: 'mail', fuel: 41, hull: 96,
      message: 'Aurora Peak — dead centre pays double', messageT: 3,
    });
    s.mode = 'fly';
  } else if (name === 'harbour' || name === 'title') {
    Object.assign(s, {
      pos: [2076, 374, 238], yaw: 3.0, pitch: -0.01, roll: 0.34,
      speed: 61, throttle: 0.8, gear: 0, gearTarget: 0, flaps: 0,
      onGround: false, airborne: true, started: true, time: 196,
      nextRing: 5, ringsHit: 5, score: 11240, vy: 0.8,
      mission: 'storm', fuel: 52, hull: 88,
      message: name === 'harbour' ? 'Harbour Turn — squall on the beam' : '', messageT: 3,
    });
    s.mode = name === 'title' ? 'title' : 'fly';
  } else if (name === 'cockpit') {
    Object.assign(s, {
      pos: [-620, 552, 598], yaw: 0.75, pitch: 0.05, roll: 0.24,
      speed: 63, throttle: 0.82, gear: 0, gearTarget: 0, flaps: 0,
      onGround: false, airborne: true, started: true, time: 96,
      nextRing: 2, ringsHit: 2, score: 3180, vy: 3.4, camera: 'cockpit',
      mission: 'mail', fuel: 47, hull: 100,
      message: 'The Saddle — thread the gold', messageT: 3,
    });
    s.mode = 'fly';
  } else if (name === 'landing') {
    Object.assign(s, {
      pos: [-1906, 118, -2075], yaw: 0.012, pitch: -0.055, roll: 0.03,
      speed: 39, throttle: 0.34, gear: 1, gearTarget: 1, flaps: 2,
      onGround: false, airborne: true, started: true, time: 284,
      nextRing: 10, ringsHit: 10, score: 15920, vy: -2.4, fuel: 23, hull: 92,
      message: 'Final — runway 36, gear down', messageT: 3,
    });
    s.mode = 'fly';
  }
  // Pre-fill wingtip trails + a sparkle of particles for a lived-in frame.
  const { right, up, fwd } = basis(s.yaw, s.pitch, s.roll);
  trails = [-12.2, 12.2].map((lx) => Array.from({ length: 34 }, (_, i) => {
    const back = i * 3.4;
    return {
      pos: [0, 1, 2].map((k) => s.pos[k] + right[k] * lx + up[k] * (0.6 + i * 0.05)
        - fwd[k] * (1.6 + back)),
      life: 1.15 - i * 0.03, max: 1.15, r: 0.28,
      col: 'rgba(246,240,228,A)', alpha: 0.30,
    };
  }));
  render(12.5);
  window.__shotReady = true;
}

if (shot) {
  setupShot(shot);
} else {
  // Title backdrop: airborne over the west coast, slowly banking.
  Object.assign(s, {
    pos: [-1745, 302, -1395], yaw: 0.14, pitch: 0.035, roll: -0.20,
    speed: 59, throttle: 0.78, gear: 0, gearTarget: 0,
    onGround: false, airborne: true, vy: 2.1,
  });
  let last = performance.now();
  const frame = (now) => {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    const t = now / 1000;
    if (s.mode === 'title') {
      // Gentle scenic drift behind the title.
      s.yaw += dt * 0.016;
      s.roll = -0.20 + Math.sin(t * 0.35) * 0.07;
      s.pos[0] += Math.sin(s.yaw) * s.speed * dt * 0.55;
      s.pos[2] += Math.cos(s.yaw) * s.speed * dt * 0.55;
      s.pos[1] = 302 + Math.sin(t * 0.4) * 9;
      if (Math.hypot(s.pos[0], s.pos[2]) > 3100) {
        s.pos = [-1745, 302, -1395]; s.yaw = 0.14;
      }
    }
    step(dt, t);
    render(t);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
