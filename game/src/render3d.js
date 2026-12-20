// Aurora Run renderer — a small software 3D engine on a 2D canvas.
// Everything is drawn with painter-sorted polygons: dawn sky and aurora,
// glittering sea, a shaded island mesh, the airfield, village props, gold
// rings and the aircraft itself. No assets, no library, no network; the
// same code path renders gameplay and the deterministic screenshot scenes.

import {
  RUNWAY, RINGS, RING_R, terrainH, TREES, HOUSES, CLOUDS, BOATS,
  LIGHTHOUSE, SUN,
} from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// ---- tiny vector helpers (plain [x, y, z] arrays) ---------------------------

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/**
 * Orthonormal aircraft basis for a heading/pitch/roll triple.
 * Yaw 0 faces +z, pitch climbs, positive roll banks right (right wing down).
 */
export function basis(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fwd = [sy * cp, sp, cy * cp];
  const right0 = [cy, 0, -sy];
  const up0 = cross(fwd, right0);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = norm(add(scale(right0, cr), scale(up0, -sr)));
  const up = norm(add(scale(up0, cr), scale(right0, sr)));
  return { fwd, right, up };
}

// ---- colour: dawn palette, sun shading and distance haze --------------------

const HAZE = [232, 190, 158]; // peachy dawn haze everything melts into

function rgba(c, a = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}
function blend(c, target, t) {
  return [mix(c[0], target[0], t), mix(c[1], target[1], t), mix(c[2], target[2], t)];
}
/** Shade a base colour by a light factor, then fog it toward the haze. */
function lit(base, light, dist, alpha = 1) {
  const fog = clamp((dist - 900) / 5200, 0, 0.82);
  const c = blend(scale(base, clamp(light, 0.25, 1.25)), HAZE, fog);
  return rgba(c, alpha);
}
/** Lambert term against the low dawn sun, with a soft ambient floor. */
function sunLight(normal) {
  return 0.52 + 0.62 * Math.max(0, dot(norm(normal), SUN));
}

// Terrain colour ramp: wet sand, grass, pine-dark slopes, rock, snowcap.
const RAMP = [
  [-8, [64, 110, 108]], [2, [196, 178, 132]], [14, [150, 166, 96]],
  [70, [104, 142, 78]], [170, [72, 116, 70]], [300, [88, 104, 78]],
  [460, [110, 118, 86]], [640, [168, 172, 164]], [860, [244, 246, 248]],
];
function groundColour(h, slope) {
  let i = 0;
  while (i < RAMP.length - 2 && h > RAMP[i + 1][0]) i++;
  const [h0, c0] = RAMP[i];
  const [h1, c1] = RAMP[i + 1];
  let c = blend(c0, c1, clamp((h - h0) / (h1 - h0), 0, 1));
  // Steep faces shed their grass and show warm rock.
  const rock = clamp((slope - 0.52) * 1.5, 0, 0.55);
  if (h > 6 && rock > 0) c = blend(c, [134, 118, 100], rock);
  return c;
}

// Deterministic pseudo-random stream for stars and sea glitter, so a
// screenshot scene renders identically on every visit.
function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class Renderer {
  constructor(ctx) {
    this.ctx = ctx;
    this.cam = [0, 300, -2000];
    this.fwd = [0, 0, 1];
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.W = 1280;
    this.H = 720;
    this.focal = 900;
    this.buildIsland();
  }

  // Pre-sample the island once: a height grid plus per-quad colour/light,
  // so each frame only projects and sorts.
  buildIsland() {
    const step = 175;
    const xs = [];
    const zs = [];
    for (let x = -3675; x <= 3675; x += step) xs.push(x);
    for (let z = -4375; z <= 4375; z += step) zs.push(z);
    this.gridX = xs;
    this.gridZ = zs;
    this.heights = zs.map((z) => xs.map((x) => terrainH(x, z)));
    this.quads = [];
    for (let j = 0; j < zs.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        const h00 = this.heights[j][i];
        const h10 = this.heights[j][i + 1];
        const h01 = this.heights[j + 1][i];
        const h11 = this.heights[j + 1][i + 1];
        const avg = (h00 + h10 + h01 + h11) / 4;
        if (avg < -14) continue; // open sea is the sea pass's job
        const gx = (h10 + h11 - h00 - h01) / (2 * step);
        const gz = (h01 + h11 - h00 - h10) / (2 * step);
        const slope = Math.hypot(gx, gz);
        const normal = norm([-gx, 1, -gz]);
        this.quads.push({
          i, j, avg,
          colour: groundColour(avg, slope),
          light: sunLight(normal),
          centre: [xs[i] + step / 2, avg, zs[j] + step / 2],
        });
      }
    }
  }

  /**
   * Aim the camera. Returns a project() closure the HUD uses to pin the
   * next-ring marker: project([x,y,z]) -> {x, y, depth, behind} in pixels.
   */
  setCamera(pos, lookDir, roll, w, h, fovScale = 1) {
    this.cam = pos;
    this.W = w;
    this.H = h;
    this.fwd = norm(lookDir);
    // Camera right/up from the look direction, then rolled about the axis
    // so banking tilts the whole horizon.
    let right = cross(this.fwd, [0, 1, 0]);
    if (Math.hypot(...right) < 0.001) right = [1, 0, 0];
    right = norm(right);
    const up = norm(cross(right, this.fwd));
    const cr = Math.cos(roll), sr = Math.sin(roll);
    this.right = norm(add(scale(right, cr), scale(up, sr)));
    this.up = norm(add(scale(up, cr), scale(right, -sr)));
    this.focal = h * 1.02 * fovScale;
    return (p) => this.project(p);
  }

  toCam(p) {
    const d = sub(p, this.cam);
    return [dot(d, this.right), dot(d, this.up), dot(d, this.fwd)];
  }

  project(p) {
    const [cx, cy, cz] = this.toCam(p);
    if (cz < 1.5) return { x: this.W / 2, y: this.H / 2, depth: cz, behind: true };
    const k = this.focal / cz;
    return {
      x: this.W / 2 + cx * k,
      y: this.H / 2 - cy * k,
      depth: cz,
      behind: false,
    };
  }

  // Clip a camera-space polygon against the near plane (z >= 2) so ground
  // sweeping under the camera never wraps across the screen.
  clipNear(pts) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ain = a[2] >= 2;
      const bin = b[2] >= 2;
      if (ain) out.push(a);
      if (ain !== bin) {
        const t = (2 - a[2]) / (b[2] - a[2]);
        out.push([mix(a[0], b[0], t), mix(a[1], b[1], t), 2]);
      }
    }
    return out;
  }

  screenPt(c) {
    const k = this.focal / c[2];
    return [this.W / 2 + c[0] * k, this.H / 2 - c[1] * k];
  }

  /** Fill a world-space polygon; returns its mean depth, or -1 if culled. */
  poly(pts, fill, stroke = null, lineWidth = 1) {
    const cam = this.clipNear(pts.map((p) => this.toCam(p)));
    if (cam.length < 3) return -1;
    const { ctx } = this;
    ctx.beginPath();
    cam.forEach((c, i) => {
      const [x, y] = this.screenPt(c);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
    return cam.reduce((sum, c) => sum + c[2], 0) / cam.length;
  }

  line3(a, b, style, width = 1) {
    const pa = this.project(a);
    const pb = this.project(b);
    if (pa.behind || pb.behind) return;
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  dot3(p, radiusWorld, style) {
    const s = this.project(p);
    if (s.behind) return;
    const r = clamp(radiusWorld * this.focal / s.depth, 0.6, 26);
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, TAU);
    ctx.fillStyle = style;
    ctx.fill();
  }

  distTo(p) {
    return Math.hypot(p[0] - this.cam[0], p[1] - this.cam[1], p[2] - this.cam[2]);
  }

  // ---- sky, aurora, sun -----------------------------------------------------

  sky(t) {
    const { ctx, W, H } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#12283e');
    grad.addColorStop(0.34, '#274b63');
    grad.addColorStop(0.58, '#7d7f83');
    grad.addColorStop(0.74, '#d99a72');
    grad.addColorStop(0.88, '#f4c48d');
    grad.addColorStop(1, '#f7d9a8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Last stars of the night, fading as the eye drops to the horizon.
    ctx.fillStyle = '#e8f2ff';
    for (let i = 0; i < 150; i++) {
      const x = hash01(i * 3 + 1) * W;
      const y = hash01(i * 3 + 2) * H * 0.46;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.7 + i));
      ctx.globalAlpha = (1 - y / (H * 0.52)) * 0.75 * tw;
      const r = hash01(i * 3 + 3) > 0.92 ? 1.7 : 1;
      ctx.fillRect(x, y, r, r);
    }
    ctx.globalAlpha = 1;

    this.aurora(t);

    // Sun disc and halo, pinned to the true sun direction.
    const sunPt = this.project(add(this.cam, scale(SUN, 9000)));
    if (!sunPt.behind) {
      const halo = ctx.createRadialGradient(
        sunPt.x, sunPt.y, 4, sunPt.x, sunPt.y, H * 0.55);
      halo.addColorStop(0, 'rgba(255,236,190,0.95)');
      halo.addColorStop(0.12, 'rgba(255,205,140,0.55)');
      halo.addColorStop(0.45, 'rgba(244,160,105,0.18)');
      halo.addColorStop(1, 'rgba(244,160,105,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);
      ctx.beginPath();
      ctx.arc(sunPt.x, sunPt.y, Math.max(13, H * 0.032), 0, TAU);
      ctx.fillStyle = '#fff3d0';
      ctx.fill();
    }
  }

  // Three translucent ribbons overhead, breathing slowly. They sit in
  // screen space but lean with the camera roll so banking feels real.
  aurora(t) {
    const { ctx, W, H } = this;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(Math.atan2(this.right[1], this.right[0]) * 0.16);
    ctx.translate(-W / 2, -H / 2);
    const bands = [
      { y: 0.10, amp: 26, col: '110,255,196', a: 0.11, ph: 0 },
      { y: 0.16, amp: 34, col: '84,226,214', a: 0.08, ph: 2.1 },
      { y: 0.23, amp: 22, col: '168,140,255', a: 0.055, ph: 4.4 },
    ];
    for (const b of bands) {
      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        const baseY = H * b.y + layer * 13;
        for (let x = -40; x <= W + 40; x += 28) {
          const y = baseY
            + Math.sin(x * 0.0042 + t * 0.16 + b.ph) * b.amp
            + Math.sin(x * 0.011 - t * 0.09 + b.ph * 2) * b.amp * 0.35;
          if (x === -40) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        for (let x = W + 40; x >= -40; x -= 28) {
          const y = baseY + 58 + layer * 16
            + Math.sin(x * 0.0042 + t * 0.16 + b.ph) * b.amp;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(0, baseY - 20, 0, baseY + 110);
        g.addColorStop(0, `rgba(${b.col},${b.a * (1 - layer * 0.28)})`);
        g.addColorStop(1, `rgba(${b.col},0)`);
        ctx.fillStyle = g;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---- clouds ----------------------------------------------------------------

  clouds(t) {
    const { ctx } = this;
    const sorted = CLOUDS
      .map((c) => ({ c, d: this.distTo([c.x, c.y, c.z]) }))
      .sort((a, b) => b.d - a.d);
    for (const { c, d } of sorted) {
      // Slow eastward drift, wrapped around the island.
      const x = ((c.x + t * 7 + 6600) % 13200) - 6600;
      const p = this.project([x, c.y, c.z]);
      if (p.behind || p.x < -500 || p.x > this.W + 500) continue;
      const w = c.r * 0.58 * this.focal / p.depth;
      if (w < 6) continue;
      const alpha = clamp(0.85 - d / 11000, 0.10, 0.44);
      // A cluster of overlapping puffs, lit pink underneath by the dawn.
      for (let i = 0; i < 6; i++) {
        const ox = (hash01(c.r + i * 7) - 0.5) * w * 1.25;
        const oy = (hash01(c.r + i * 13) - 0.5) * w * 0.22;
        const rw = w * (0.34 + hash01(c.r + i * 29) * 0.3);
        const rh = rw * 0.30;
        const g = ctx.createRadialGradient(
          p.x + ox, p.y + oy - rh * 0.4, 1,
          p.x + ox, p.y + oy, rw);
        g.addColorStop(0, `rgba(252,240,232,${alpha})`);
        g.addColorStop(0.62, `rgba(238,205,196,${alpha * 0.75})`);
        g.addColorStop(1, 'rgba(226,188,188,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(p.x + ox, p.y + oy, rw, rh, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  // ---- sea -------------------------------------------------------------------

  sea(t) {
    const { ctx, W, H } = this;
    const R = 15000;
    const corners = [
      [-R, 0, -R], [R, 0, -R], [R, 0, R], [-R, 0, R],
    ];
    const g = ctx.createLinearGradient(0, H * 0.42, 0, H);
    g.addColorStop(0, '#8fa8a4');
    g.addColorStop(0.25, '#4d7d84');
    g.addColorStop(0.62, '#27586a');
    g.addColorStop(1, '#173d52');
    this.poly(corners, g);

    // Sun glitter: short bright dashes scattered on the water, denser and
    // warmer toward the sun's azimuth, twinkling with time.
    for (let i = 0; i < 340; i++) {
      const a = hash01(i * 5 + 1) * TAU;
      const r = 500 + hash01(i * 5 + 2) ** 1.6 * 8200;
      const x = this.cam[0] + Math.cos(a) * r;
      const z = this.cam[2] + Math.sin(a) * r;
      if (terrainH(x, z) > 1) continue;
      const p = this.project([x, 0.6, z]);
      if (p.behind || p.x < -30 || p.x > W + 30 || p.y < 0 || p.y > H) continue;
      const sunward = clamp(
        (Math.cos(a) * SUN[0] + Math.sin(a) * SUN[2] + 0.4), 0, 1.3);
      const tw = 0.5 + 0.5 * Math.sin(t * 2.6 + i * 1.7);
      const len = clamp(2600 / p.depth, 1.5, 15) * (0.5 + sunward);
      ctx.strokeStyle = `rgba(255,${205 + sunward * 30 | 0},150,${
        0.10 + 0.34 * sunward * tw})`;
      ctx.lineWidth = clamp(160 / p.depth, 0.6, 2.2);
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y);
      ctx.lineTo(p.x + len / 2, p.y);
      ctx.stroke();
    }

    // A soft foam collar where the island meets the water: sample the
    // shoreline ring and dot it with pale flecks.
    for (let i = 0; i < 220; i++) {
      const a = (i / 220) * TAU + hash01(i) * 0.02;
      for (let r = 2400; r < 5200; r += 260) {
        const x = Math.cos(a) * r * 0.92;
        const z = Math.sin(a) * r * 1.06;
        const h = terrainH(x, z);
        if (h > -3 && h < 4) {
          this.dot3([x, 0.8, z], 7,
            `rgba(246,242,228,${0.16 + 0.14 * Math.sin(t * 1.4 + i)})`);
          break;
        }
      }
    }
  }

  // ---- island mesh -------------------------------------------------------------

  terrain() {
    const { gridX, gridZ, heights } = this;
    // Project every grid vertex once, then paint far quads first.
    const proj = gridZ.map((z, j) => gridX.map((x, i) =>
      this.toCam([x, heights[j][i], z])));
    const order = this.quads
      .map((q) => ({ q, d: this.distTo(q.centre) }))
      .filter(({ d }) => d < 9800)
      .sort((a, b) => b.d - a.d);
    for (const { q, d } of order) {
      const cam = this.clipNear([
        proj[q.j][q.i], proj[q.j][q.i + 1],
        proj[q.j + 1][q.i + 1], proj[q.j + 1][q.i],
      ]);
      if (cam.length < 3) continue;
      const { ctx } = this;
      ctx.beginPath();
      cam.forEach((c, k) => {
        const [x, y] = this.screenPt(c);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = lit(q.colour, q.light, d);
      ctx.fill();
      // Hairline in the same tone hides seams between neighbouring quads.
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // ---- airfield ---------------------------------------------------------------

  // An axis-aligned box (optionally yawed) with three shaded faces.
  box(cx, cy, cz, w, h, d, yaw, wall, roof) {
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
    const corner = (lx, ly, lz) => [
      cx + lx * cyaw + lz * syaw,
      cy + ly,
      cz - lx * syaw + lz * cyaw,
    ];
    const hw = w / 2, hd = d / 2;
    const dist = this.distTo([cx, cy, cz]);
    const faces = [
      { pts: [[-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd]], n: [syaw, 0, cyaw] },
      { pts: [[hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd]], n: [-syaw, 0, -cyaw] },
      { pts: [[hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd]], n: [cyaw, 0, -syaw] },
      { pts: [[-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd]], n: [-cyaw, 0, syaw] },
    ];
    // Only faces turned toward the camera need painting.
    for (const f of faces) {
      const toCam = norm(sub(this.cam, [cx, cy + h / 2, cz]));
      if (dot(f.n, toCam) <= 0.02) continue;
      this.poly(f.pts.map(([x, y, z]) => corner(x, y, z)),
        lit(wall, sunLight(f.n), dist));
    }
    this.poly(
      [[-hw, h, -hd], [hw, h, -hd], [hw, h, hd], [-hw, h, hd]]
        .map(([x, y, z]) => corner(x, y, z)),
      lit(roof, 1.02, dist));
    return corner;
  }

  runway(t) {
    const { x, z0, z1, width, elev } = RUNWAY;
    const hw = width / 2;
    const y = elev + 0.35;
    const dist = this.distTo([x, elev, (z0 + z1) / 2]);

    // Grass apron and taxiway apron slab east of the strip.
    this.poly(
      [[x - 150, elev + 0.1, z0 - 190], [x + 260, elev + 0.1, z0 - 190],
       [x + 260, elev + 0.1, z1 + 190], [x - 150, elev + 0.1, z1 + 190]],
      lit([118, 140, 84], 0.96, dist));
    this.poly(
      [[x + hw + 26, y, -1180], [x + hw + 190, y, -1180],
       [x + hw + 190, y, -760], [x + hw + 26, y, -760]],
      lit([104, 106, 108], 0.92, dist));

    // Asphalt strip with pale edge lines.
    this.poly(
      [[x - hw, y, z0], [x + hw, y, z0], [x + hw, y, z1], [x - hw, y, z1]],
      lit([52, 56, 62], 0.95, dist));
    for (const side of [-1, 1]) {
      this.line3([x + side * (hw - 1.6), y + 0.2, z0 + 8],
        [x + side * (hw - 1.6), y + 0.2, z1 - 8],
        'rgba(244,240,228,0.85)', clamp(900 / dist, 1, 3));
    }
    // Centreline dashes.
    for (let z = z0 + 90; z < z1 - 70; z += 92) {
      this.poly(
        [[x - 1.5, y + 0.2, z], [x + 1.5, y + 0.2, z],
         [x + 1.5, y + 0.2, z + 42], [x - 1.5, y + 0.2, z + 42]],
        'rgba(250,246,232,0.92)');
    }
    // Threshold piano keys at both ends, touchdown-zone bars beyond them.
    for (const end of [z0, z1]) {
      const dir = end === z0 ? 1 : -1;
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const bx = x + i * 6.2;
        this.poly(
          [[bx - 1.7, y + 0.2, end + dir * 14], [bx + 1.7, y + 0.2, end + dir * 14],
           [bx + 1.7, y + 0.2, end + dir * 74], [bx - 1.7, y + 0.2, end + dir * 74]],
          'rgba(250,246,232,0.95)');
      }
      for (const dz of [170, 260]) {
        for (const side of [-1, 1]) {
          const bx = x + side * 11;
          const bz = end + dir * dz;
          this.poly(
            [[bx - 2.4, y + 0.2, bz], [bx + 2.4, y + 0.2, bz],
             [bx + 2.4, y + 0.2, bz + dir * 46], [bx - 2.4, y + 0.2, bz + dir * 46]],
            'rgba(250,246,232,0.8)');
        }
      }
    }
    // Runway designator, painted flat and read on final.
    const num = this.project([x, y + 0.4, z0 + 150]);
    if (!num.behind && num.depth < 2600) {
      const { ctx } = this;
      ctx.save();
      ctx.translate(num.x, num.y);
      ctx.scale(1, 0.42);
      ctx.font = `800 ${clamp(52000 / num.depth, 8, 64)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(250,246,232,0.9)';
      ctx.fillText('36', 0, 0);
      ctx.restore();
    }

    // Edge lights, sequenced approach flashers and PAPI boxes.
    for (let z = z0; z <= z1; z += 125) {
      for (const side of [-1, 1]) {
        this.dot3([x + side * (hw + 4), y + 1.2, z], 1.15,
          'rgba(255,224,150,0.95)');
      }
    }
    for (let i = 0; i < 7; i++) {
      const z = z0 - 60 - i * 62;
      const flash = (t * 1.6 + i / 7) % 1 < 0.16;
      this.dot3([x, terrainH(x, z) + 3, z], flash ? 2.6 : 1.2,
        flash ? 'rgba(255,255,240,1)' : 'rgba(255,240,200,0.55)');
      this.line3([x - 13, terrainH(x, z) + 3, z], [x + 13, terrainH(x, z) + 3, z],
        'rgba(255,240,200,0.5)', 1.4);
    }
    for (let i = 0; i < 4; i++) {
      const px = x - hw - 16 - i * 7;
      const pz = z0 + 300;
      this.box(px, elev, pz, 4.5, 3.4, 4.5, 0, [70, 72, 76], [40, 42, 46]);
      // Two white, two red: on the glidepath.
      this.dot3([px, elev + 3.8, pz - 2.6], 1.5,
        i < 2 ? 'rgba(255,252,240,1)' : 'rgba(255,84,70,1)');
    }

    // Hangars, a little tower with a lit cab, fuel drums and a windsock
    // that streams with the same crosswind the flight model feels.
    this.box(x + 150, elev, -1080, 86, 30, 64, 0.12, [176, 168, 152], [96, 104, 110]);
    this.box(x + 158, elev, -930, 70, 24, 54, -0.08, [188, 176, 158], [110, 96, 88]);
    this.box(x + 118, elev, -820, 20, 52, 20, 0, [206, 198, 182], [70, 84, 96]);
    this.box(x + 118, elev + 52, -820, 27, 13, 27, 0, [52, 84, 100], [40, 52, 64]);
    for (let i = 0; i < 5; i++) {
      this.dot3([x + 108 + i * 5.2, elev + 59, -834], 1.7, 'rgba(255,226,160,0.95)');
    }
    for (let i = 0; i < 6; i++) {
      this.box(x + 84 + (i % 3) * 7, elev, -700 + Math.floor(i / 3) * 8,
        5, 8, 5, i * 0.4, i % 2 ? [178, 84, 60] : [72, 110, 128], [60, 60, 64]);
    }
    const sockBase = [x - hw - 42, elev, -640];
    this.line3(sockBase, [sockBase[0], elev + 30, sockBase[2]],
      'rgba(240,238,230,0.9)', 2);
    const sway = Math.sin(t * 1.7) * 0.16;
    const tip = [sockBase[0] + 17, elev + 28.4 + sway * 6, sockBase[2] + 4];
    this.poly([
      [sockBase[0], elev + 31.6, sockBase[2]],
      [sockBase[0], elev + 28.4, sockBase[2]],
      tip,
    ], 'rgba(244,122,62,0.95)');
    this.line3([sockBase[0] + 6, elev + 30.6, sockBase[2] + 1.4],
      [sockBase[0] + 6, elev + 29.4, sockBase[2] + 1.4],
      'rgba(250,246,236,0.9)', 2.4);
  }

  // ---- props: forest, village, lighthouse, boats ------------------------------

  props(t) {
    // Conifers: a trunk and two stacked cones, culled by distance and
    // painted far-to-near so nearer trees overlap correctly.
    const trees = TREES
      .map((tr) => ({ tr, d: this.distTo([tr.x, tr.h, tr.z]) }))
      .filter(({ d }) => d < 5200)
      .sort((a, b) => b.d - a.d);
    for (const { tr, d } of trees) {
      const p = this.project([tr.x, tr.h, tr.z]);
      if (p.behind || p.x < -60 || p.x > this.W + 60) continue;
      const hgt = (26 + tr.s * 22) * this.focal / p.depth;
      if (hgt < 2.2) continue;
      const wid = hgt * 0.34;
      const { ctx } = this;
      const green = blend([34, 78, 52], [86, 128, 66], tr.tone);
      ctx.fillStyle = lit([92, 66, 46], 0.8, d);
      ctx.fillRect(p.x - wid * 0.05, p.y - hgt * 0.16, wid * 0.1, hgt * 0.16);
      for (let tier = 0; tier < 3; tier++) {
        const ty = p.y - hgt * (0.10 + tier * 0.27);
        const tw = wid * (1 - tier * 0.26);
        const th = hgt * 0.42;
        ctx.beginPath();
        ctx.moveTo(p.x - tw / 2, ty);
        ctx.lineTo(p.x + tw / 2, ty);
        ctx.lineTo(p.x, ty - th);
        ctx.closePath();
        ctx.fillStyle = lit(green, 0.72 + tier * 0.17, d);
        ctx.fill();
      }
    }

    // Harbour village: plaster walls, tiled roofs, windows already lit
    // for the dawn shift.
    const houses = HOUSES
      .map((h) => ({ h, d: this.distTo([h.x, h.h, h.z]) }))
      .sort((a, b) => b.d - a.d);
    for (const { h, d } of houses) {
      if (d > 7000) continue;
      const wall = blend([232, 220, 196], [206, 178, 158], h.tone);
      const roof = blend([168, 88, 66], [120, 76, 70], h.tone);
      const corner = this.box(h.x, h.h - 1, h.z, h.w, h.ht, h.d, h.yaw, wall, roof);
      // Roof ridge cap.
      const ridgeA = corner(0, h.ht + h.ht * 0.34, -h.d / 2);
      const ridgeB = corner(0, h.ht + h.ht * 0.34, h.d / 2);
      this.poly([corner(-h.w / 2, h.ht, -h.d / 2), ridgeA, ridgeB,
        corner(-h.w / 2, h.ht, h.d / 2)], lit(roof, 0.82, d));
      this.poly([corner(h.w / 2, h.ht, h.d / 2), ridgeB, ridgeA,
        corner(h.w / 2, h.ht, -h.d / 2)], lit(roof, 1.06, d));
      if (d < 2600) {
        for (let i = 0; i < 4; i++) {
          const lx = (hash01(h.x + i * 3) - 0.5) * h.w * 0.7;
          const ly = h.ht * (0.35 + hash01(h.z + i * 5) * 0.4);
          this.dot3(corner(lx, ly, h.d / 2 + 0.4), 1.35,
            'rgba(255,214,140,0.95)');
        }
      }
    }

    this.lighthouse(t);
    this.boats(t);
  }

  lighthouse(t) {
    const { x, z, h } = LIGHTHOUSE;
    const dist = this.distTo([x, h, z]);
    if (dist > 9000) return;
    // Tapered tower in red/white bands, approximated with stacked quads
    // facing the camera.
    const bands = 5;
    const towerH = 92;
    for (let i = 0; i < bands; i++) {
      const y0 = h + (i / bands) * towerH;
      const y1 = h + ((i + 1) / bands) * towerH;
      const r0 = 13 - i * 1.1;
      const r1 = 13 - (i + 1) * 1.1;
      const toCam = norm(sub(this.cam, [x, y0, z]));
      const side = norm(cross([0, 1, 0], toCam));
      this.poly([
        add([x, y0, z], scale(side, -r0)),
        add([x, y0, z], scale(side, r0)),
        add([x, y1, z], scale(side, r1)),
        add([x, y1, z], scale(side, -r1)),
      ], lit(i % 2 ? [240, 236, 226] : [196, 70, 58], 0.98, dist));
    }
    const lampY = h + towerH + 7;
    this.box(x, h + towerH, z, 15, 13, 15, 0.4, [44, 54, 64], [30, 38, 48]);
    this.dot3([x, lampY, z], 4.6, 'rgba(255,240,190,1)');
    // Rotating beam: a translucent wedge sweeping the bay.
    const ang = t * 0.45;
    const dir = [Math.cos(ang), -0.045, Math.sin(ang)];
    const end = add([x, lampY, z], scale(dir, 1500));
    const side = norm(cross(dir, [0, 1, 0]));
    this.poly([
      [x, lampY, z],
      add(end, scale(side, 130)),
      add(end, scale(side, -130)),
    ], 'rgba(255,238,180,0.13)');
    const back = add([x, lampY, z], scale(dir, -900));
    this.poly([
      [x, lampY, z],
      add(back, scale(side, 80)),
      add(back, scale(side, -80)),
    ], 'rgba(255,238,180,0.07)');
  }

  boats(t) {
    for (const b of BOATS) {
      const dist = this.distTo([b.x, 0, b.z]);
      if (dist > 8000) continue;
      const bob = Math.sin(t * 0.9 + b.x * 0.01) * 0.8;
      const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
      const pt = (lx, ly, lz) => [
        b.x + lx * cy + lz * sy, ly + bob, b.z - lx * sy + lz * cy,
      ];
      // Hull, cabin and a cream sail catching first light.
      this.poly([pt(-16, 1, -4), pt(16, 1, -4), pt(11, 5.5, 0), pt(-12, 5.5, 0)],
        lit([66, 84, 96], 0.9, dist));
      this.poly([pt(-5, 5.5, -3), pt(5, 5.5, -3), pt(5, 9.5, -3), pt(-5, 9.5, -3)],
        lit([236, 228, 210], 1.0, dist));
      this.line3(pt(2, 5, 0), pt(2, 34, 0), 'rgba(70,58,44,0.9)', 1.6);
      this.poly([pt(2.6, 7, 0), pt(2.6, 32, 0), pt(17, 7.5, 0)],
        lit([248, 240, 222], 1.08, dist, 0.96));
      this.poly([pt(1.4, 8, 0), pt(1.4, 29, 0), pt(-11, 8.5, 0)],
        lit([238, 226, 204], 0.94, dist, 0.92));
      // Wake-less mirror smear on the water.
      this.dot3([b.x, 0.4, b.z], 15, 'rgba(240,220,190,0.10)');
    }
  }

  // ---- rings -------------------------------------------------------------------

  rings(state, t) {
    // Far rings first so the gold target always paints on top.
    const order = RINGS
      .map((ring, i) => ({ ring, i, d: this.distTo([ring.x, ring.y, ring.z]) }))
      .sort((a, b) => b.d - a.d);
    for (const { ring, i, d } of order) {
      if (i < state.nextRing) continue; // already threaded: gone
      const isNext = i === state.nextRing;
      const right = [Math.cos(ring.yaw), 0, -Math.sin(ring.yaw)];
      const pulse = isNext ? 1 + Math.sin(t * 3.2) * 0.035 : 1;
      const pts = [];
      const SEG = 44;
      for (let k = 0; k < SEG; k++) {
        const a = (k / SEG) * TAU;
        pts.push([
          ring.x + right[0] * Math.cos(a) * RING_R * pulse,
          ring.y + Math.sin(a) * RING_R * pulse,
          ring.z + right[2] * Math.cos(a) * RING_R * pulse,
        ]);
      }
      if (isNext) {
        // Beacon pillar so the target reads from across the island.
        this.poly([
          [ring.x - 3, ring.y - RING_R, ring.z],
          [ring.x + 3, ring.y - RING_R, ring.z],
          [ring.x + 3, ring.y + 620, ring.z],
          [ring.x - 3, ring.y + 620, ring.z],
        ], 'rgba(255,206,110,0.10)');
        this.poly(pts, 'rgba(255,214,130,0.07)');
      }
      const width = clamp((isNext ? 340 : 170) / Math.max(d, 60), 1.2, 9);
      const col = isNext
        ? 'rgba(255,205,92,0.98)'
        : `rgba(120,224,208,${clamp(1.1 - d / 5200, 0.18, 0.62)})`;
      for (let k = 0; k < SEG; k++) {
        this.line3(pts[k], pts[(k + 1) % SEG], col, width);
      }
      if (isNext) {
        // Inner bright core and four cardinal studs.
        for (let k = 0; k < SEG; k++) {
          this.line3(pts[k], pts[(k + 1) % SEG],
            'rgba(255,244,205,0.95)', Math.max(1, width * 0.36));
        }
        for (let k = 0; k < 4; k++) {
          this.dot3(pts[k * SEG / 4], 2.6, 'rgba(255,240,200,1)');
        }
      }
    }
  }

  // ---- aircraft ------------------------------------------------------------------

  aircraft(state, t, cockpit = false) {
    if (cockpit) { this.cowl(state, t); return; }
    const { right, up, fwd } = basis(state.yaw, state.pitch, state.roll);
    const P = (lx, ly, lz) => [0, 1, 2].map((k) =>
      state.pos[k] + right[k] * lx + up[k] * ly + fwd[k] * lz);
    const dist = this.distTo(state.pos);
    const cream = [246, 238, 220];
    const teal = [28, 112, 116];
    const coral = [232, 104, 72];
    const dark = [38, 52, 64];

    // Collect every face with its own depth, then paint far-to-near so
    // the wing correctly overlaps the fuselage from any angle.
    const faces = [];
    const face = (pts, colour, light = 1, alpha = 1) => {
      const world = pts.map(([x, y, z]) => P(x, y, z));
      const centre = world.reduce(
        (acc, p) => add(acc, p), [0, 0, 0]).map((c) => c / world.length);
      faces.push({ world, colour, light, alpha, d: this.distTo(centre) });
    };

    // Fuselage: a tapered octagonal tube from spinner to tail cone.
    const stations = [
      // [z, halfWidth, centreY, halfHeight]
      [8.6, 0.55, 0.1, 0.75], [6.8, 1.55, 0.25, 1.75],
      [3.6, 1.95, 0.45, 2.15], [-0.6, 2.0, 0.55, 2.2],
      [-4.6, 1.55, 0.75, 1.8], [-8.6, 0.95, 1.05, 1.25],
      [-12.2, 0.42, 1.35, 0.72],
    ];
    const ringPt = (st, k) => {
      const a = (k / 8) * TAU + Math.PI / 8;
      return [Math.cos(a) * st[1], st[2] + Math.sin(a) * st[3], st[0]];
    };
    for (let sIdx = 0; sIdx < stations.length - 1; sIdx++) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + Math.PI / 8;
        const shadeBand = 0.78 + 0.30 * Math.max(0, Math.sin(a));
        // Coral cheatline along the lower flank, teal belly, cream top.
        const colour = Math.sin(a) < -0.55 ? teal
          : Math.abs(Math.sin(a)) < 0.42 && Math.cos(a) !== 0 ? coral
            : cream;
        face([
          ringPt(stations[sIdx], k), ringPt(stations[sIdx], k + 1),
          ringPt(stations[sIdx + 1], k + 1), ringPt(stations[sIdx + 1], k),
        ], colour, shadeBand);
      }
    }
    // Engine cowl face and spinner.
    face([ringPt(stations[0], 0), ringPt(stations[0], 2),
      ringPt(stations[0], 4), ringPt(stations[0], 6)], dark, 0.9);
    face([[0, 0.1, 10.6], [-0.8, 0.85, 8.4], [0.8, 0.85, 8.4]], coral, 1.05);
    face([[0, 0.1, 10.6], [0.8, -0.65, 8.4], [-0.8, -0.65, 8.4]], coral, 0.8);

    // Canopy: a tinted bubble over the cabin, catching the dawn.
    const canopy = [
      [-1.35, 1.9, 3.4], [1.35, 1.9, 3.4], [1.5, 2.1, -0.8],
      [-1.5, 2.1, -0.8], [0, 3.55, 1.1],
    ];
    face([canopy[0], canopy[1], canopy[4]], [120, 190, 205], 1.12, 0.92);
    face([canopy[1], canopy[2], canopy[4]], [96, 168, 192], 1.0, 0.92);
    face([canopy[2], canopy[3], canopy[4]], [76, 140, 170], 0.9, 0.92);
    face([canopy[3], canopy[0], canopy[4]], [104, 176, 198], 1.04, 0.92);

    // Main wing with slight dihedral, teal tips and drooping flaps.
    const flapDrop = state.flaps * 0.55;
    for (const side of [-1, 1]) {
      const tipX = side * 12.2;
      const rootX = side * 1.4;
      const tipY = 0.55;
      const rootY = -0.15;
      face([[rootX, rootY, 2.5], [tipX, tipY, 1.15],
        [tipX, tipY, -1.55], [rootX, rootY, -2.3]], cream, 1.06);
      face([[rootX, rootY - 0.42, 2.5], [tipX, tipY - 0.42, 1.15],
        [tipX, tipY - 0.42, -1.55], [rootX, rootY - 0.42, -2.3]], teal, 0.62);
      face([[tipX, tipY, 1.15], [tipX, tipY - 0.42, 1.15],
        [tipX, tipY - 0.42, -1.55], [tipX, tipY, -1.55]], coral, 0.95);
      face([[rootX, rootY, 2.5], [tipX, tipY, 1.15],
        [tipX, tipY - 0.42, 1.15], [rootX, rootY - 0.42, 2.5]], cream, 0.9);
      // Flap / aileron strip hinged at the trailing edge.
      const fx0 = side * 2.2, fx1 = side * 8.6;
      const fy = (x) => mix(rootY, tipY, Math.abs(x) / 12.2) - 0.1;
      face([[fx0, fy(fx0), -2.3], [fx1, fy(fx1), -1.95],
        [fx1, fy(fx1) - flapDrop, -3.15], [fx0, fy(fx0) - flapDrop, -3.5]],
        coral, 0.88);
    }

    // Tailplane and fin with a coral rudder.
    for (const side of [-1, 1]) {
      face([[side * 0.5, 1.55, -10.2], [side * 5.4, 1.95, -10.9],
        [side * 5.4, 1.95, -12.6], [side * 0.5, 1.55, -12.7]], cream, 1.02);
      face([[side * 0.5, 1.28, -10.2], [side * 5.4, 1.68, -10.9],
        [side * 5.4, 1.68, -12.6], [side * 0.5, 1.28, -12.7]], teal, 0.6);
    }
    face([[0, 1.7, -9.4], [0, 5.6, -11.2], [0, 5.5, -12.9], [0, 1.8, -12.8]],
      teal, 0.96);
    face([[0, 2.4, -11.9], [0, 5.5, -12.2], [0, 5.5, -12.9], [0, 2.2, -12.8]],
      coral, 0.9);

    // Landing gear: legs and wheels scale with the gear transit.
    const gear = clamp(state.gear, 0, 1);
    if (gear > 0.04) {
      const leg = (x, z, r) => {
        const top = P(x, -1.5, z);
        const foot = P(x, -1.5 - 3.1 * gear, z);
        faces.push({
          world: [top, foot, foot], colour: dark, light: 0.8,
          alpha: 1, d: this.distTo(foot), line: [top, foot],
        });
        const wheelC = P(x, -1.9 - 3.1 * gear, z);
        faces.push({
          world: [wheelC, wheelC, wheelC], colour: [26, 28, 32], light: 1,
          alpha: 1, d: this.distTo(wheelC), wheel: { c: wheelC, r },
        });
      };
      leg(-3.4, 0.4, 1.05);
      leg(3.4, 0.4, 1.05);
      leg(0, 6.2, 0.8);
    }

    faces.sort((a, b) => b.d - a.d);
    for (const f of faces) {
      if (f.line) {
        this.line3(f.line[0], f.line[1], 'rgba(52,60,68,0.95)',
          clamp(260 / dist, 1, 4));
      } else if (f.wheel) {
        this.dot3(f.wheel.c, f.wheel.r, 'rgba(24,26,30,0.98)');
        this.dot3(f.wheel.c, f.wheel.r * 0.42, 'rgba(190,196,200,0.95)');
      } else {
        this.poly(f.world, lit(f.colour, f.light, dist, f.alpha));
      }
    }

    // Propeller: translucent disc plus two blurred blades, spinning with
    // throttle. Drawn last so it ghosts over the cowl.
    const propC = P(0, 0.1, 9.4);
    const disc = [];
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * TAU;
      disc.push(P(Math.cos(a) * 4.6, 0.1 + Math.sin(a) * 4.6, 9.4));
    }
    this.poly(disc, `rgba(40,44,50,${0.05 + state.throttle * 0.06})`);
    const spin = t * (6 + state.throttle * 46);
    for (const off of [0, Math.PI]) {
      const a = spin + off;
      const tipA = P(Math.cos(a) * 4.55, 0.1 + Math.sin(a) * 4.55, 9.45);
      const tipB = P(Math.cos(a + 0.16) * 4.55, 0.1 + Math.sin(a + 0.16) * 4.55, 9.45);
      this.poly([propC, tipA, tipB], 'rgba(34,38,44,0.55)');
      this.dot3(tipA, 0.32, 'rgba(246,214,120,0.9)');
    }

    // Navigation lights: red port, green starboard, strobing tail.
    this.dot3(P(-12.2, 0.55, -0.2), 0.42, 'rgba(255,70,60,0.98)');
    this.dot3(P(12.2, 0.55, -0.2), 0.42, 'rgba(80,255,150,0.98)');
    if ((t * 1.4) % 1 < 0.08) {
      this.dot3(P(0, 5.6, -12.6), 0.7, 'rgba(255,255,255,1)');
    }
    // Exhaust shimmer at high throttle.
    if (state.throttle > 0.55 && !state.onGround) {
      this.dot3(P(1.7, -1.2, 5.6), 0.9,
        `rgba(220,214,204,${0.10 + 0.08 * Math.sin(t * 31)})`);
    }
  }

  // Cockpit view: just the cowl, spinner and prop arc over the panel the
  // HUD draws, so the nose still pitches and rolls with the aircraft.
  cowl(state, t) {
    const { ctx, W, H } = this;
    const cx = W / 2;
    const baseY = H * 1.02;
    const noseY = H * 0.80 - state.pitch * H * 0.10;
    ctx.save();
    ctx.translate(cx, H * 0.86);
    ctx.rotate(-state.roll * 0.55);
    ctx.translate(-cx, -H * 0.86);
    const g = ctx.createLinearGradient(0, noseY, 0, baseY);
    g.addColorStop(0, '#2a7d80');
    g.addColorStop(0.55, '#1d5c62');
    g.addColorStop(1, '#123a42');
    ctx.beginPath();
    ctx.moveTo(cx - W * 0.30, baseY);
    ctx.quadraticCurveTo(cx - W * 0.20, noseY + H * 0.05, cx - W * 0.055, noseY);
    ctx.lineTo(cx + W * 0.055, noseY);
    ctx.quadraticCurveTo(cx + W * 0.20, noseY + H * 0.05, cx + W * 0.30, baseY);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    // Coral stripe and panel seams on the cowl.
    ctx.strokeStyle = 'rgba(232,104,72,0.9)';
    ctx.lineWidth = Math.max(3, H * 0.008);
    ctx.beginPath();
    ctx.moveTo(cx - W * 0.16, baseY);
    ctx.quadraticCurveTo(cx - W * 0.10, noseY + H * 0.09, cx - W * 0.03, noseY + 4);
    ctx.moveTo(cx + W * 0.16, baseY);
    ctx.quadraticCurveTo(cx + W * 0.10, noseY + H * 0.09, cx + W * 0.03, noseY + 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(10,30,36,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, noseY + 6);
    ctx.lineTo(cx, baseY);
    ctx.stroke();
    // Prop arc ghosting above the nose.
    const spin = t * (6 + state.throttle * 46);
    ctx.strokeStyle = `rgba(30,34,40,${0.16 + state.throttle * 0.14})`;
    ctx.lineWidth = Math.max(4, H * 0.012);
    ctx.beginPath();
    ctx.arc(cx, noseY - H * 0.015, H * 0.19, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    for (const off of [0, Math.PI]) {
      const a = spin + off;
      const bx = cx + Math.cos(a) * H * 0.19;
      const by = noseY - H * 0.015 + Math.sin(a) * H * 0.19;
      if (by < noseY + H * 0.06) {
        ctx.strokeStyle = 'rgba(34,38,44,0.5)';
        ctx.lineWidth = Math.max(3, H * 0.009);
        ctx.beginPath();
        ctx.moveTo(cx, noseY - H * 0.015);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---- particles and birds -------------------------------------------------------

  particles(list) {
    const sorted = [...list].sort(
      (a, b) => this.distTo(b.pos) - this.distTo(a.pos));
    for (const p of sorted) {
      const fade = clamp(p.life / p.max, 0, 1);
      const style = p.col.replace('A', String((p.alpha * fade).toFixed(3)));
      this.dot3(p.pos, p.r * (1.6 - fade * 0.6), style);
    }
  }

  birds(t) {
    const { ctx } = this;
    // Three dawn flocks wheeling over the water, wings beating.
    const flocks = [
      { cx: -2300, cy: 420, cz: 600, r: 520, n: 9, sp: 0.05 },
      { cx: 1900, cy: 520, cz: -1500, r: 640, n: 7, sp: -0.04 },
      { cx: 300, cy: 640, cz: 2400, r: 760, n: 11, sp: 0.035 },
    ];
    ctx.strokeStyle = 'rgba(38,52,66,0.78)';
    ctx.lineCap = 'round';
    for (const f of flocks) {
      for (let i = 0; i < f.n; i++) {
        const a = t * f.sp * TAU * 0.16 + i * 0.55;
        const x = f.cx + Math.cos(a) * f.r + (i % 3) * 46;
        const z = f.cz + Math.sin(a) * f.r + Math.floor(i / 3) * 52;
        const y = f.cy + Math.sin(t * 0.7 + i) * 14;
        const p = this.project([x, y, z]);
        if (p.behind || p.x < -40 || p.x > this.W + 40) continue;
        const size = clamp(5200 / p.depth, 2.5, 15);
        const flap = Math.sin(t * 7 + i * 1.3) * size * 0.55;
        ctx.lineWidth = clamp(size * 0.16, 1, 2.6);
        ctx.beginPath();
        ctx.moveTo(p.x - size, p.y - flap);
        ctx.quadraticCurveTo(p.x - size * 0.4, p.y + size * 0.18, p.x, p.y);
        ctx.quadraticCurveTo(p.x + size * 0.4, p.y + size * 0.18,
          p.x + size, p.y - flap);
        ctx.stroke();
      }
    }
  }
}
