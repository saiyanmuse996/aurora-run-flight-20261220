// Aurora Run instruments — chase-view HUD, cockpit panel, title, help and
// debrief overlays, all drawn on the game canvas. The HUD is deliberately
// readable at a glance: compass tape up top, speed and altitude tapes at
// the edges, score and ring progress in the corners, and one gold marker
// that always points at the next ring, on screen or off.

import { RINGS, RUNWAY } from './world.js';
import { MISSIONS, missionOf } from './systems.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CREAM = '#f7edd6';
const GOLD = '#ffcd5c';
const TEAL = '#63e2cf';
const CORAL = '#ff8a66';
const RED = '#ff5a4e';
const PANEL = 'rgba(8,26,36,0.72)';
const EDGE = 'rgba(140,220,205,0.35)';

export const fmtTime = (secs) => {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const headingDeg = (yaw) =>
  ((Math.round(yaw * 180 / Math.PI) % 360) + 360) % 360;
const knots = (s) => s.speed * 1.944;
const feet = (s) => Math.max(0, s.pos[1] * 3.281);

function panel(ctx, x, y, w, h, r = 12, fill = PANEL) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1;
  ctx.stroke();
}
function label(ctx, text, x, y, size, colour = CREAM, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}
function serif(ctx, text, x, y, size, colour = CREAM, align = 'center') {
  ctx.font = `800 ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

// ---- shared instruments -------------------------------------------------------

function compass(ctx, cx, y, w, yaw) {
  panel(ctx, cx - w / 2, y, w, 42, 10);
  const hdg = headingDeg(yaw);
  const pxPerDeg = w / 130;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y, w, 42, 10);
  ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let degRaw = Math.floor((hdg - 70) / 5) * 5; degRaw <= hdg + 70; degRaw += 5) {
    const deg = ((degRaw % 360) + 360) % 360;
    const d = degRaw - hdg;
    const x = cx + d * pxPerDeg;
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? GOLD : 'rgba(230,240,235,0.55)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y + (major ? 8 : 14));
    ctx.lineTo(x, y + 22);
    ctx.stroke();
    if (major) label(ctx, names[deg], x, y + 32, 12, GOLD, 'center', 800);
    else if (deg % 30 === 0) {
      label(ctx, String(deg / 10).padStart(2, '0'), x, y + 32, 10,
        'rgba(230,240,235,0.7)', 'center', 700);
    }
  }
  ctx.restore();
  // Lubber line and digital readout under the tape.
  ctx.beginPath();
  ctx.moveTo(cx - 7, y + 42);
  ctx.lineTo(cx + 7, y + 42);
  ctx.lineTo(cx, y + 33);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.fill();
  label(ctx, `${String(hdg).padStart(3, '0')}°`, cx, y + 56, 15, CREAM, 'center', 800);
}

function tape(ctx, x, y, w, h, value, step, title, unit, colour) {
  panel(ctx, x, y, w, h, 10);
  const pxPer = h / (step * 6.4);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.clip();
  const base = Math.floor(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0 || y + h / 2 - (v - value) * pxPer < y + 26) continue;
    const yy = y + h / 2 - (v - value) * pxPer;
    ctx.strokeStyle = 'rgba(230,240,235,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + w - 16, yy);
    ctx.lineTo(x + w - 6, yy);
    ctx.stroke();
    label(ctx, String(v), x + w - 20, yy, 11.5,
      'rgba(238,244,240,0.85)', 'right', 700);
  }
  ctx.restore();
  // Current value in a lit window at the centre of the tape.
  ctx.beginPath();
  ctx.roundRect(x + 5, y + h / 2 - 18, w - 10, 36, 8);
  ctx.fillStyle = 'rgba(5,22,30,0.95)';
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, String(Math.round(value)), x + w / 2, y + h / 2 - 1, 22, CREAM, 'center', 800);
  label(ctx, `${title} ${unit}`, x + w / 2, y + 16, 10.5, colour, 'center', 800);
}

function bar(ctx, x, y, w, title, frac, colour, valueText) {
  label(ctx, title, x, y, 10.5, 'rgba(228,240,236,0.8)', 'left', 800);
  label(ctx, valueText, x + w, y, 10.5, CREAM, 'right', 800);
  ctx.beginPath();
  ctx.roundRect(x, y + 8, w, 7, 3.5);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x, y + 8, Math.max(0, w * clamp(frac, 0, 1)), 7, 3.5);
  ctx.fillStyle = colour;
  ctx.fill();
}

function horizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const dy = clamp(pitch * r * 1.45, -r, r);
  ctx.fillStyle = '#3d7ea6';
  ctx.fillRect(-r * 1.7, -r * 1.7 + dy, r * 3.4, r * 1.7);
  ctx.fillStyle = '#8a6b4a';
  ctx.fillRect(-r * 1.7, dy, r * 3.4, r * 1.7);
  ctx.strokeStyle = '#f7edd6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.7, dy);
  ctx.lineTo(r * 1.7, dy);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(247,237,214,0.75)';
  ctx.lineWidth = 1.2;
  for (const off of [-0.5, -0.25, 0.25, 0.5]) {
    const yy = dy + off * r;
    const half = Math.abs(off) > 0.4 ? r * 0.34 : r * 0.2;
    ctx.beginPath();
    ctx.moveTo(-half, yy);
    ctx.lineTo(half, yy);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.22, cy);
  ctx.lineTo(cx - r * 0.22, cy + r * 0.16);
  ctx.moveTo(cx + r * 0.62, cy);
  ctx.lineTo(cx + r * 0.22, cy);
  ctx.lineTo(cx + r * 0.22, cy + r * 0.16);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
}

function gauge(ctx, cx, cy, r, frac, title, value, colour = TEAL) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,28,38,0.92)';
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = i >= 8 ? CORAL : 'rgba(230,240,235,0.65)';
    ctx.lineWidth = i % 5 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2.4, r * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.16, cy - Math.sin(a) * r * 0.16);
  ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.09, 0, Math.PI * 2);
  ctx.fillStyle = CREAM;
  ctx.fill();
  label(ctx, value, cx, cy - r * 0.44, Math.max(12, r * 0.4), CREAM, 'center', 800);
  label(ctx, title, cx, cy + r * 0.47, Math.max(8.5, r * 0.24),
    'rgba(220,236,232,0.78)', 'center', 800);
}

// ---- chase-view HUD --------------------------------------------------------------

export function drawHud(ctx, w, h, s, project, t) {
  compass(ctx, w / 2, 14, Math.min(470, w * 0.44), s.yaw);
  tape(ctx, 16, h * 0.30, 94, h * 0.34, knots(s), 20, 'SPEED', 'kt', TEAL);
  tape(ctx, w - 110, h * 0.30, 94, h * 0.34, feet(s), 200, 'ALT', 'ft', GOLD);

  // Score block, top left.
  panel(ctx, 16, 14, 204, 92);
  label(ctx, 'SCORE', 30, 32, 10.5, TEAL, 'left', 800);
  label(ctx, s.score.toLocaleString('en-US'), 30, 58, 30, CREAM, 'left', 800);
  label(ctx, `BEST ${Math.max(s.best, s.score).toLocaleString('en-US')}`,
    30, 86, 11.5, 'rgba(230,240,235,0.75)', 'left', 700);
  label(ctx, fmtTime(s.time), 206, 86, 13, GOLD, 'right', 800);

  // Ring progress pips, top right, with the mission name.
  const mission = missionOf(s);
  panel(ctx, w - 236, 14, 220, 92);
  label(ctx, mission.name.toUpperCase(), w - 222, 32, 11, GOLD, 'left', 800);
  label(ctx, `RINGS ${s.ringsHit}/${RINGS.length}`, w - 30, 32, 11, CREAM, 'right', 800);
  for (let i = 0; i < RINGS.length; i++) {
    const x = w - 214 + i * 19.5;
    ctx.beginPath();
    ctx.arc(x, 60, 7, 0, Math.PI * 2);
    if (i < s.ringsHit) {
      ctx.fillStyle = GOLD;
      ctx.fill();
    } else if (i === s.nextRing) {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.4 + Math.sin(t * 4) * 0.8;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(140,224,208,0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  const next = RINGS[s.nextRing];
  label(ctx, next ? `NEXT · ${next.name}` : 'COURSE CLEAR · LAND 36',
    w - 126, 88, 11.5, next ? TEAL : GOLD, 'center', 800);

  ringMarker(ctx, w, h, s, project, t);
  systemsStrip(ctx, w, h, s);
  minimap(ctx, w, h, s, t);
  warnings(ctx, w, h, s, t);
  messageBanner(ctx, w, h, s);
}

function ringMarker(ctx, w, h, s, project, t) {
  const ring = RINGS[s.nextRing];
  if (!ring) return;
  const p = project([ring.x, ring.y, ring.z]);
  const dist = Math.hypot(ring.x - s.pos[0], ring.y - s.pos[1], ring.z - s.pos[2]);
  const margin = 74;
  let x = p.x;
  let y = p.y;
  let offscreen = p.behind;
  if (p.behind) {
    // Mirror through the centre so the arrow still points the right way.
    x = w - x;
    y = h * 0.42;
  }
  if (x < margin || x > w - margin || y < margin || y > h - margin) offscreen = true;
  x = clamp(x, margin, w - margin);
  y = clamp(y, margin + 30, h - margin - 40);
  const pulse = 1 + Math.sin(t * 4.2) * 0.10;
  ctx.save();
  ctx.translate(x, y);
  if (offscreen) {
    const ang = Math.atan2(p.behind ? 0 : p.y - y, p.behind ? (x < w / 2 ? -1 : 1) : p.x - x);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(20 * pulse, 0);
    ctx.lineTo(-8, -11);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-8, 11);
    ctx.closePath();
    ctx.fillStyle = GOLD;
    ctx.fill();
  } else {
    ctx.rotate(Math.PI / 4);
    const r = 15 * pulse;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.strokeRect(-r, -r, r * 2, r * 2);
    ctx.rotate(-Math.PI / 4);
    ctx.beginPath();
    ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
  }
  ctx.restore();
  label(ctx, `${ring.name} · ${Math.round(dist)} m`, x, y + 34, 12.5,
    GOLD, 'center', 800);
}

function systemsStrip(ctx, w, h, s) {
  const bw = Math.min(430, w * 0.42);
  const x = w / 2 - bw / 2;
  const y = h - 74;
  panel(ctx, x, y, bw, 60, 12);
  const colW = (bw - 48) / 3;
  bar(ctx, x + 16, y + 15, colW, 'THROTTLE', s.throttle,
    s.boost ? CORAL : TEAL, `${Math.round(s.throttle * 100)}%`);
  bar(ctx, x + 32 + colW, y + 15, colW, 'FUEL', s.fuel / 100,
    s.fuel <= 18 ? RED : GOLD, String(Math.round(s.fuel)));
  bar(ctx, x + 48 + colW * 2, y + 15, colW, 'HULL', s.hull / 100,
    s.hull < 55 ? RED : '#7ee787', String(Math.round(s.hull)));
  // Gear / flap / wind readouts under the bars.
  const gearText = s.gear > 0.85 ? 'GEAR ▾' : s.gear < 0.15 ? 'GEAR ▴' : 'GEAR …';
  label(ctx, gearText, x + 16, y + 47, 11,
    s.gear > 0.85 ? '#7ee787' : GOLD, 'left', 800);
  label(ctx, `FLAPS ${s.flaps}`, x + bw / 2, y + 47, 11, CREAM, 'center', 800);
  const wind = s.windLabel
    ? `${s.windLabel} ${Math.abs(s.windKt || 0).toFixed(0)} kt` : 'LIGHT AIR';
  label(ctx, wind, x + bw - 16, y + 47, 11, TEAL, 'right', 800);
}

function minimap(ctx, w, h, s, t) {
  const mw = 148;
  const mh = 168;
  const x = w - mw - 16;
  const y = h - mh - 16;
  panel(ctx, x, y, mw, mh, 12, 'rgba(8,26,36,0.62)');
  const toMap = (wx, wz) => [
    x + mw / 2 + (wx / 4200) * (mw / 2 - 10),
    y + mh / 2 - (wz / 4700) * (mh / 2 - 10),
  ];
  // Island silhouette.
  ctx.beginPath();
  ctx.ellipse(x + mw / 2, y + mh / 2, mw * 0.40, mh * 0.44, 0.06, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(112,150,92,0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(196,220,190,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Runway tick.
  const [rx, rz0] = toMap(RUNWAY.x, RUNWAY.z0);
  const [, rz1] = toMap(RUNWAY.x, RUNWAY.z1);
  ctx.strokeStyle = '#f7edd6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rx, rz0);
  ctx.lineTo(rx, rz1);
  ctx.stroke();
  // Course rings.
  RINGS.forEach((ring, i) => {
    const [mx, my] = toMap(ring.x, ring.z);
    ctx.beginPath();
    ctx.arc(mx, my, i === s.nextRing ? 4.6 + Math.sin(t * 4) : 3.2, 0, Math.PI * 2);
    if (i < s.ringsHit) { ctx.fillStyle = GOLD; ctx.fill(); }
    else if (i === s.nextRing) {
      ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(140,224,208,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    }
  });
  // Aircraft arrow.
  const [px, py] = toMap(s.pos[0], s.pos[2]);
  ctx.save();
  ctx.translate(clamp(px, x + 8, x + mw - 8), clamp(py, y + 8, y + mh - 8));
  ctx.rotate(s.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  label(ctx, 'VESPER CAY', x + mw / 2, y + 13, 9.5,
    'rgba(230,240,235,0.75)', 'center', 800);
}

function warnings(ctx, w, h, s, t) {
  const blink = Math.sin(t * 7) > -0.25;
  let wy = h * 0.30;
  const warn = (text, colour) => {
    if (!blink) { wy += 40; return; }
    const tw = ctx.measureText(text).width;
    panel(ctx, w / 2 - 118, wy - 17, 236, 34, 9, 'rgba(60,10,8,0.78)');
    label(ctx, text, w / 2, wy, 17, colour, 'center', 900);
    void tw;
    wy += 40;
  };
  if (s.stall && !s.onGround) warn('⚠ STALL', RED);
  if (s.terrainWarn && !s.onGround) warn('⚠ TERRAIN', CORAL);
  if (s.fuel <= 0 && s.started) warn('FLAMEOUT', RED);
  else if (s.fuel <= 18 && s.started && !s.onGround) warn('LOW FUEL', GOLD);
}

function messageBanner(ctx, w, h, s) {
  if (!s.message || s.messageT <= 0) return;
  const alpha = clamp(s.messageT / 0.7, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '700 19px system-ui, sans-serif';
  const tw = ctx.measureText(s.message).width;
  panel(ctx, w / 2 - tw / 2 - 22, h * 0.185, tw + 44, 40, 20,
    'rgba(8,26,36,0.66)');
  label(ctx, s.message, w / 2, h * 0.185 + 20, 19, CREAM, 'center', 700);
  ctx.restore();
}

// ---- cockpit panel ---------------------------------------------------------------

export function drawCockpit(ctx, w, h, s, t) {
  compass(ctx, w / 2, 14, Math.min(470, w * 0.44), s.yaw);

  // Glareshield and instrument panel across the bottom of the screen.
  const panelY = h - Math.min(238, h * 0.34);
  const grad = ctx.createLinearGradient(0, panelY, 0, h);
  grad.addColorStop(0, '#22343f');
  grad.addColorStop(0.14, '#16262f');
  grad.addColorStop(1, '#0b181f');
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, panelY + 44);
  ctx.quadraticCurveTo(w / 2, panelY - 34, w, panelY + 44);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,205,0.28)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const cy = panelY + (h - panelY) * 0.56;
  const r = Math.min(66, (h - panelY) * 0.34, w * 0.062);
  const cx = w / 2;
  gauge(ctx, cx - r * 4.55, cy, r, knots(s) / 240, 'AIRSPEED kt',
    String(Math.round(knots(s))), TEAL);
  horizon(ctx, cx - r * 2.28, cy, r * 1.04, s.pitch, s.roll);
  gauge(ctx, cx, cy, r, feet(s) / 5000, 'ALTITUDE ft',
    String(Math.round(feet(s))), GOLD);
  gauge(ctx, cx + r * 2.28, cy, r, clamp((s.vy * 196.85 + 2000) / 4000, 0, 1),
    'VERT ft/min', String(Math.round(s.vy * 196.85)), '#9fd8ff');
  gauge(ctx, cx + r * 4.55, cy, r, s.throttle, 'THROTTLE',
    `${Math.round(s.throttle * 100)}%`, s.boost ? CORAL : TEAL);

  // Annunciator lamps along the glareshield.
  const lamp = (x, on, text, colour) => {
    ctx.beginPath();
    ctx.roundRect(x - 52, panelY + 8, 104, 24, 6);
    ctx.fillStyle = on ? 'rgba(84,26,18,0.92)' : 'rgba(16,34,42,0.85)';
    ctx.fill();
    ctx.strokeStyle = on ? colour : EDGE;
    ctx.lineWidth = 1;
    ctx.stroke();
    label(ctx, text, x, panelY + 20, 11.5, on ? colour : 'rgba(220,236,232,0.55)',
      'center', 800);
  };
  lamp(cx - 330, s.stall && !s.onGround, 'STALL', RED);
  lamp(cx - 210, s.terrainWarn && !s.onGround, 'TERRAIN', CORAL);
  lamp(cx - 90, s.fuel <= 18, `FUEL ${Math.round(s.fuel)}`, s.fuel <= 18 ? RED : TEAL);
  lamp(cx + 90, s.hull < 60, `HULL ${Math.round(s.hull)}`, s.hull < 60 ? RED : '#7ee787');
  lamp(cx + 210, s.gear > 0.85, s.gear > 0.85 ? 'GEAR ▾' : 'GEAR ▴',
    s.gear > 0.85 ? '#7ee787' : GOLD);
  lamp(cx + 330, s.flaps > 0, `FLAPS ${s.flaps}`, TEAL);

  // Score and next ring, kept small above the panel.
  label(ctx, `SCORE ${s.score.toLocaleString('en-US')}`, 22, 30, 15, CREAM, 'left', 800);
  const next = RINGS[s.nextRing];
  label(ctx, next ? `NEXT · ${next.name}` : 'COURSE CLEAR · LAND 36',
    w - 22, 30, 15, GOLD, 'right', 800);
  label(ctx, `${fmtTime(s.time)} · ${missionOf(s).name}`,
    w - 22, 54, 12, 'rgba(230,240,235,0.8)', 'right', 700);
  warnings(ctx, w, h, s, t);
  messageBanner(ctx, w, h, s);
}

// ---- title -----------------------------------------------------------------------

export function drawTitle(ctx, w, h, s) {
  // Soft vignette so the type sits over the dawn scene.
  const vg = ctx.createRadialGradient(w / 2, h * 0.42, h * 0.18, w / 2, h * 0.5, h * 0.95);
  vg.addColorStop(0, 'rgba(6,18,28,0.05)');
  vg.addColorStop(1, 'rgba(6,18,28,0.52)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  label(ctx, 'VESPER CAY · FIRST LIGHT', w / 2, h * 0.135, 13, GOLD, 'center', 800);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 4;
  serif(ctx, 'Aurora Run', w / 2, h * 0.225, Math.min(92, w * 0.085), '#fdf3da');
  ctx.restore();
  label(ctx, 'Thread ten gold rings around the island, then bring her home to runway 36.',
    w / 2, h * 0.305, Math.min(17, w * 0.016), 'rgba(247,237,214,0.92)', 'center', 600);
  if (s.best > 0) {
    label(ctx, `BEST ${s.best.toLocaleString('en-US')}`, w / 2, h * 0.345, 13,
      TEAL, 'center', 800);
  }

  // Sortie cards: keys 1/2/3 pick the mission, the lit card is live.
  const cards = Object.entries(MISSIONS);
  const cardW = Math.min(252, w * 0.27);
  const cardH = 104;
  const gap = 16;
  const totalW = cardW * 3 + gap * 2;
  const startX = w / 2 - totalW / 2;
  const cardY = h * 0.40;
  cards.forEach(([id, m], i) => {
    const x = startX + i * (cardW + gap);
    const active = s.mission === id;
    panel(ctx, x, cardY, cardW, cardH, 14,
      active ? 'rgba(24,62,66,0.88)' : 'rgba(8,26,36,0.66)');
    if (active) {
      ctx.beginPath();
      ctx.roundRect(x, cardY, cardW, cardH, 14);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    label(ctx, m.key, x + 20, cardY + 24, 15, active ? GOLD : TEAL, 'left', 900);
    label(ctx, m.name, x + 42, cardY + 24, 15, CREAM, 'left', 800);
    label(ctx, `×${m.mult} pay · fuel ${m.fuel}`, x + cardW - 14, cardY + 24, 11,
      active ? GOLD : 'rgba(230,240,235,0.7)', 'right', 800);
    // Wrap the blurb by hand at a fixed character budget.
    const words = m.blurb.split(' ');
    let line = '';
    let ly = cardY + 52;
    for (const word of words) {
      if ((line + word).length > 34) {
        label(ctx, line.trim(), x + 16, ly, 12.5,
          'rgba(238,244,240,0.88)', 'left', 550);
        ly += 19;
        line = '';
      }
      line += `${word} `;
    }
    if (line.trim()) {
      label(ctx, line.trim(), x + 16, ly, 12.5,
        'rgba(238,244,240,0.88)', 'left', 550);
    }
  });

  // Fly button (returned so main.js can hit-test clicks).
  const bw = 248;
  const bh = 56;
  const bx = w / 2 - bw / 2;
  const by = cardY + cardH + 34;
  const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
  bg.addColorStop(0, '#ffd98a');
  bg.addColorStop(1, '#f0a84e');
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 28);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,210,0.9)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, '▶  FLY', w / 2, by + bh / 2 + 1, 21, '#3a2410', 'center', 900);

  label(ctx, 'W/S throttle · mouse or arrows steer · Space boost · B brake · F flaps · G gear · C cockpit',
    w / 2, by + bh + 34, 13.5, 'rgba(247,237,214,0.88)', 'center', 600);
  label(ctx, 'H help · P pause · M mute · R restart — dead-centre rings and a greased landing pay most',
    w / 2, by + bh + 58, 12.5, 'rgba(220,236,232,0.72)', 'center', 550);
  return { x: bx, y: by, w: bw, h: bh };
}

// ---- debrief -----------------------------------------------------------------------

export function drawEnd(ctx, w, h, s) {
  ctx.fillStyle = 'rgba(5,16,24,0.46)';
  ctx.fillRect(0, 0, w, h);
  const pw = Math.min(520, w * 0.86);
  const ph = 430;
  const x = w / 2 - pw / 2;
  const y = h / 2 - ph / 2;
  panel(ctx, x, y, pw, ph, 18, 'rgba(9,28,38,0.92)');
  ctx.beginPath();
  ctx.roundRect(x, y, pw, ph, 18);
  ctx.strokeStyle = s.mode === 'landed' ? GOLD : CORAL;
  ctx.lineWidth = 2;
  ctx.stroke();

  if (s.mode === 'landed') {
    serif(ctx, 'Home for breakfast', w / 2, y + 52, 36, '#fdf3da');
    label(ctx, s.landingGrade, w / 2, y + 92, 16, GOLD, 'center', 800);
  } else {
    serif(ctx, 'The island wins', w / 2, y + 52, 36, '#ffe2d6');
    label(ctx, s.crashReason, w / 2, y + 92, 16, CORAL, 'center', 800);
  }
  label(ctx, `${missionOf(s).name} · ${fmtTime(s.time)} · rings ${s.ringsHit}/${RINGS.length}`,
    w / 2, y + 120, 13.5, 'rgba(230,240,235,0.85)', 'center', 700);

  const rows = [
    ['Ring points', s.ringPoints],
    ['Dead-centre bonus', s.centrePoints],
    ['Landing', s.landingPoints],
    ['Fuel & hull kept', s.systemsPoints],
  ];
  let ry = y + 158;
  for (const [name, value] of rows) {
    label(ctx, name, x + 52, ry, 15, 'rgba(238,244,240,0.9)', 'left', 600);
    label(ctx, value.toLocaleString('en-US'), x + pw - 52, ry, 15, CREAM, 'right', 800);
    ctx.strokeStyle = 'rgba(140,220,205,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 52, ry + 17);
    ctx.lineTo(x + pw - 52, ry + 17);
    ctx.stroke();
    ry += 38;
  }
  label(ctx, 'SCORE', x + 52, ry + 14, 14, TEAL, 'left', 900);
  label(ctx, s.score.toLocaleString('en-US'), x + pw - 52, ry + 14, 34,
    GOLD, 'right', 900);
  const isBest = s.score >= s.best && s.score > 0;
  label(ctx, isBest ? '★ New personal best' : `Best ${s.best.toLocaleString('en-US')}`,
    w / 2, ry + 52, 14, isBest ? GOLD : 'rgba(230,240,235,0.75)', 'center', 800);
  label(ctx, 'R or Enter — fly again · 1/2/3 on the title picks the sortie',
    w / 2, y + ph - 30, 13, 'rgba(220,236,232,0.8)', 'center', 600);
}

// ---- help ---------------------------------------------------------------------------

export function drawHelp(ctx, w, h) {
  ctx.fillStyle = 'rgba(5,16,24,0.55)';
  ctx.fillRect(0, 0, w, h);
  const pw = Math.min(640, w * 0.9);
  const ph = Math.min(560, h * 0.88);
  const x = w / 2 - pw / 2;
  const y = h / 2 - ph / 2;
  panel(ctx, x, y, pw, ph, 18, 'rgba(9,28,38,0.94)');
  serif(ctx, 'Flying Aurora Run', w / 2, y + 46, 32, '#fdf3da');
  label(ctx, 'Take off from runway 36, thread the gold rings in order, land back home.',
    w / 2, y + 82, 14, 'rgba(238,244,240,0.9)', 'center', 600);

  const rows = [
    ['W / S', 'Throttle up / down — rotate near 65 kt'],
    ['Mouse / ← → ↑ ↓', 'Bank and pitch (mouse is a virtual stick)'],
    ['Space', 'Boost — fast, thirsty'],
    ['B', 'Air brake, then wheel brake on the ground'],
    ['F', 'Flaps 0 → 1 → 2: slower stall, shorter landing'],
    ['G', 'Gear up / down — belly landings end the day'],
    ['C', 'Chase view ⇄ cockpit panel'],
    ['1 / 2 / 3', 'On the title: Ring Run, Mail Run, Storm Rescue'],
    ['P · M · R · H', 'Pause · mute · restart · this help'],
  ];
  let ry = y + 124;
  for (const [key, what] of rows) {
    ctx.beginPath();
    ctx.roundRect(x + 44, ry - 14, 132, 28, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = EDGE;
    ctx.stroke();
    label(ctx, key, x + 110, ry, 13, GOLD, 'center', 800);
    label(ctx, what, x + 196, ry, 14, 'rgba(240,246,242,0.94)', 'left', 550);
    ry += 40;
  }
  label(ctx, 'Dead-centre ring passes pay up to 600 extra. Slow flight stalls;',
    w / 2, ry + 14, 13.5, TEAL, 'center', 700);
  label(ctx, 'the terrain warning is not decorative. H or Esc — back to the sky.',
    w / 2, ry + 38, 13.5, TEAL, 'center', 700);
}
