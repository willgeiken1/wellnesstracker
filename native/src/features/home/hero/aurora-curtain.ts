import { CH, type Cam } from './camera';
import { c01, field, fieldData, levelValue, pillarH, type Triple } from './field';

/**
 * Aurora's curtains as numbers, for Shift (mockup v27, s9.js "Shift"). Every day's map is one height grid (the swirled field on
 * 151 x 77 points) and a colour grid (each point's pillar weights). The curtains are the isolines of a grid, so two days can be
 * blended point by point and their isolines drawn in between: hills grow and shrink, rings open out of a summit or close into it,
 * colours slide from one pillar to the next. A day at rest is the same grid unblended, so the frames in between meet each day
 * exactly and nothing pops when it settles.
 *
 * A frame is built on the JS thread in a few milliseconds: the contours with typed arrays (only the cells a level crosses are
 * visited), then one triangle strip of two rows per point (just under the base and the top of its column) and a small data image
 * that holds each point's colour mix, strength and column height. The curtain's shader (shaders.ts) works out the line, its glow
 * and the face from those per pixel, so the mesh stays small. Nothing here touches Skia, so it is checked in plain tests.
 */
export const GNX = 150, GNY = 76;
/** Rounds of smoothing on each isoline. */
export const SMOOTH = 1;
const NX1 = GNX + 1, GN = NX1 * (GNY + 1), NCELL = GNX * GNY, NEDGE = GN * 2;

export interface Grid { g: Float32Array; w: Float32Array }

/** A day's height and colour grids. */
export function gridOf(values: Triple): Grid {
  const data = fieldData(values), ps = data.pillars, g = new Float32Array(GN), w = new Float32Array(GN * 3);
  for (let j = 0, q = 0; j <= GNY; j++) for (let i = 0; i <= GNX; i++, q++) {
    const x = i / GNX, y = j / GNY;
    g[q] = field(x, y, data);
    let wa = pillarH(ps[0], 0, x, y), wb = pillarH(ps[1], 1, x, y), wc = pillarH(ps[2], 2, x, y);
    wa *= wa; wb *= wb; wc *= wc; const sum = wa + wb + wc || 1;
    w[q * 3] = wa / sum; w[q * 3 + 1] = wb / sum; w[q * 3 + 2] = wc / sum;
  }
  return { g, w };
}

/**
 * Two days' grids blended at `e` (0 is `a`, 1 is `b`). Only the heights are blended here (the contours need every point); the
 * colour weights are blended at each curtain point as the mesh is built, which is far less work.
 */
export interface Blend { g: Float32Array; a: Grid; b: Grid; e: number }
export function blend(a: Grid, b: Grid, e: number, out?: Blend): Blend {
  const g = out?.g ?? new Float32Array(GN), ga = a.g, gb = b.g, f = 1 - e;
  for (let i = 0; i < GN; i++) g[i] = ga[i] * f + gb[i] * e;
  return { g, a, b, e };
}

/** A grid's isolines: every point in map space (0..1), and each line's first point, length, level and whether it closes. */
export interface Contours {
  x: Float32Array; y: Float32Array; n: number; L: number;
  start: Int32Array; len: Int32Array; k: Int32Array; closed: Uint8Array; lines: number;
}

/* marching squares cases: edge pairs (0 top, 1 right, 2 bottom, 3 left); 5 and 10 are the saddles, settled by the cell centre.
   The same cases and saddle rule as isolines() in field.ts. */
const CASES: (readonly (readonly [number, number])[] | null)[] = [null, [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], null, [[0, 2]], [[3, 0]], [[3, 0]], [[0, 2]], null, [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], null];
const SADDLE_A = [[0, 1], [3, 2]] as const, SADDLE_B = [[3, 0], [2, 1]] as const;

// Scratch kept between frames, so a blended frame allocates almost nothing.
const S = {
  e1: new Int32Array(NEDGE).fill(-1), e2: new Int32Array(NEDGE).fill(-1), ex: new Float32Array(NEDGE), ey: new Float32Array(NEDGE),
  sa: new Int32Array(NCELL * 2), sb: new Int32Array(NCELL * 2), used: new Uint8Array(NCELL * 2),
  cells: [] as number[][], chain: new Int32Array(NCELL * 4), lx: [] as number[], ly: [] as number[],
};

/** The isolines of a grid at `L` levels, joined into lines and smoothed (Chaikin). */
export function contour(G: { g: Float32Array }, L: number, rounds = SMOOTH): Contours {
  const g = G.g, lv: number[] = [];
  for (let k = 1; k <= L; k++) lv.push(levelValue(k, L));
  // Each cell goes on the list of every level that crosses it (some corner at or above the level and some below).
  const cells = S.cells; cells.length = L;
  for (let k = 0; k < L; k++) { if (cells[k]) cells[k].length = 0; else cells[k] = []; }
  const lo = lv[0], step = L > 1 ? lv[1] - lv[0] : 1;
  for (let j = 0, c = 0; j < GNY; j++) for (let i = 0; i < GNX; i++, c++) {
    const q = j * NX1 + i, a = g[q], b = g[q + 1], cc = g[q + NX1 + 1], d = g[q + NX1];
    let mn = a, mx = a;
    if (b < mn) mn = b; else if (b > mx) mx = b;
    if (cc < mn) mn = cc; else if (cc > mx) mx = cc;
    if (d < mn) mn = d; else if (d > mx) mx = d;
    if (mx < lo) continue;
    let k = Math.max(0, Math.floor((mn - lo) / step));
    while (k > 0 && lv[k - 1] > mn) k--;
    for (; k < L && lv[k] <= mx; k++) if (lv[k] > mn) cells[k].push(c);
  }
  let X: number[] = [], Y: number[] = [];
  const st: number[] = [], ln: number[] = [], kk: number[] = [], cl: number[] = [];
  const { e1, e2, ex, ey, sa, sb, used, chain } = S;
  for (let k = 0; k < L; k++) {
    const v = lv[k], list = cells[k];
    let ns = 0;
    const edge = (i: number, j: number, e: number) => {
      let ax = i, ay = j, bx: number, by: number;
      if (e === 0) { bx = i + 1; by = j; } else if (e === 1) { ax = i + 1; bx = i + 1; by = j + 1; } else if (e === 2) { ay = j + 1; bx = i + 1; by = j + 1; } else { bx = i; by = j + 1; }
      const id = (ay * NX1 + ax) * 2 + (e === 1 || e === 3 ? 1 : 0);
      if (e1[id] < 0) {
        const va = g[ay * NX1 + ax], vb = g[by * NX1 + bx];
        let t = va === vb ? 0.5 : (v - va) / (vb - va); t = t < 0 ? 0 : t > 1 ? 1 : t;
        ex[id] = (ax + (bx - ax) * t) / GNX; ey[id] = (ay + (by - ay) * t) / GNY;
      }
      return id;
    };
    const link = (id: number, s: number) => { if (e1[id] < 0) e1[id] = s; else e2[id] = s; };
    for (let c = 0; c < list.length; c++) {
      const cell = list[c], j = (cell / GNX) | 0, i = cell - j * GNX, q = j * NX1 + i;
      const a = g[q], b = g[q + 1], cc = g[q + NX1 + 1], d = g[q + NX1];
      const idx = (a >= v ? 8 : 0) | (b >= v ? 4 : 0) | (cc >= v ? 2 : 0) | (d >= v ? 1 : 0);
      let pairs = CASES[idx];
      if (idx === 5 || idx === 10) { const mid = (a + b + cc + d) / 4 >= v; pairs = (idx === 5) === mid ? SADDLE_A : SADDLE_B; }
      if (!pairs) continue;
      for (let p = 0; p < pairs.length; p++) {
        const s0 = edge(i, j, pairs[p][0]); link(s0, ns);
        const s1 = edge(i, j, pairs[p][1]); link(s1, ns);
        sa[ns] = s0; sb[ns] = s1; used[ns] = 0; ns++;
      }
    }
    for (let s = 0; s < ns; s++) {
      if (used[s]) continue;
      used[s] = 1;
      // The line's edges, grown from both ends of its first segment.
      let n = 0;
      chain[n++] = sa[s]; chain[n++] = sb[s];
      for (let dir = 0; dir < 2; dir++) {
        for (;;) {
          const tail = chain[n - 1];
          const nb = e1[tail] >= 0 && !used[e1[tail]] ? e1[tail] : e2[tail] >= 0 && !used[e2[tail]] ? e2[tail] : -1;
          if (nb < 0) break;
          used[nb] = 1; chain[n++] = sa[nb] === tail ? sb[nb] : sa[nb];
        }
        for (let a = 0, b = n - 1; a < b; a++, b--) { const t = chain[a]; chain[a] = chain[b]; chain[b] = t; }
      }
      const closed = n > 3 && chain[0] === chain[n - 1];
      if (closed) n--;
      const lx = S.lx, ly = S.ly; lx.length = 0; ly.length = 0;
      for (let p = 0; p < n; p++) { lx.push(ex[chain[p]]); ly.push(ey[chain[p]]); }
      const at = X.length;
      const m = smoothen(lx, ly, closed, rounds, X, Y);
      if (m < 3) { X.length = at; Y.length = at; continue; }
      st.push(at); ln.push(m); kk.push(k + 1); cl.push(closed ? 1 : 0);
    }
    // Only the edges this level touched are cleared for the next.
    for (let s = 0; s < ns; s++) { e1[sa[s]] = -1; e2[sa[s]] = -1; e1[sb[s]] = -1; e2[sb[s]] = -1; }
  }
  const out: Contours = {
    x: Float32Array.from(X), y: Float32Array.from(Y), n: X.length, L,
    start: Int32Array.from(st), len: Int32Array.from(ln), k: Int32Array.from(kk), closed: Uint8Array.from(cl), lines: st.length,
  };
  X = []; Y = [];
  return out;
}

/** `rounds` of Chaikin's corner cutting, appended to X and Y; returns the number of points. */
function smoothen(x: number[], y: number[], closed: boolean, rounds: number, X: number[], Y: number[]) {
  let ax = x, ay = y;
  for (let r = 0; r < rounds && ax.length >= 3; r++) { const bx: number[] = [], by: number[] = []; chaikin(ax, ay, closed, bx, by); ax = bx; ay = by; }
  for (let i = 0; i < ax.length; i++) { X.push(ax[i]); Y.push(ay[i]); }
  return ax.length;
}
function chaikin(x: number[], y: number[], closed: boolean, ox: number[], oy: number[]) {
  const n = x.length;
  if (n < 3) { for (let i = 0; i < n; i++) { ox.push(x[i]); oy.push(y[i]); } return; }
  if (!closed) { ox.push(x[0]); oy.push(y[0]); }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const b = i + 1 === n ? 0 : i + 1;
    ox.push(0.75 * x[i] + 0.25 * x[b], 0.25 * x[i] + 0.75 * x[b]); oy.push(0.75 * y[i] + 0.25 * y[b], 0.25 * y[i] + 0.75 * y[b]);
  }
  if (!closed) { ox.push(x[n - 1]); oy.push(y[n - 1]); }
}

/** How a frame of curtains stands: their rise (2 is fully up), shimmer phase, fade and, mid blend, how much new rings sprout. */
export interface CurtainPose { uT: number; phase: number; fade: number; sprout: number }

/**
 * One frame of curtains, ready for Skia: a triangle strip (two vertices per point, one just under the line and one at the top of
 * its column, with degenerate joins between lines), each vertex's place in the data image and its level and height from the base,
 * and the data image: five 8-bit rows per band of `DATA_W` columns (two pillar weights, strength, column height high and low).
 */
export interface CurtainMesh {
  pos: Float32Array; tex: Float32Array; nv: number;
  data: Uint8Array; dataW: number; dataH: number;
}
/** Columns per band of the data image, and its rows per band. */
export const DATA_W = 4096, DATA_ROWS = 5;
/** Points under the base where the line's lower edge fades out (anti-aliasing). */
export const UNDER = 0.7;
/** The vertical texture coordinate packs a vertex's level and its height from the base: level * PACK + height + 1. */
export const PACK = 2048;

/** A frame's mesh from a grid's contours, seen through `cam`. */
export function curtainMesh(G: Grid | Blend, C: Contours, cam: Cam, pose: CurtainPose): CurtainMesh {
  const { uT, phase, fade, sprout } = pose, CX = C.x, CY = C.y;
  // The colour weights of one day, or of the two being blended.
  const bl = 'e' in G ? G : null, wa = bl ? bl.a.w : (G as Grid).w, wb = bl ? bl.b.w : wa, we = bl ? bl.e : 0, wf = 1 - we;
  // The camera in locals: this runs for every point of every frame on the JS thread, where each lookup costs.
  const c0x = cam.pos[0], c0y = cam.pos[1], c0z = cam.pos[2], rx = cam.right[0], ry = cam.right[1], rz = cam.right[2];
  const ux0 = cam.up[0], uy0 = cam.up[1], uz0 = cam.up[2], fx0 = cam.fwd[0], fy0 = cam.fwd[1], fz0 = cam.fwd[2];
  const kx = 0.5 * cam.w / (cam.tanY * cam.aspect), ky = 0.5 * cam.h / cam.tanY, hw = 0.5 * cam.w, hh = 0.5 * cam.h;
  const R = 5.0, HS = 0.32, R2 = R * R;
  // Columns in the data image: a closed line repeats its first point at the end, and a line never runs across a band's edge.
  let cols = 0, nv = 0;
  const col0 = new Int32Array(C.lines);
  for (let l = 0; l < C.lines; l++) {
    const m = C.len[l] + C.closed[l];
    if (Math.floor(cols / DATA_W) !== Math.floor((cols + m - 1) / DATA_W)) cols = Math.ceil(cols / DATA_W) * DATA_W;
    col0[l] = cols; cols += m; nv += m * 2 + (l > 0 ? 2 : 0);
  }
  const bands = Math.max(1, Math.ceil(cols / DATA_W)), dataW = bands > 1 ? DATA_W : Math.max(1, cols), dataH = bands * DATA_ROWS;
  const data = new Uint8Array(dataW * dataH), d1 = dataW, d2 = dataW * 2, d3 = dataW * 3, d4 = dataW * 4;
  const pos = new Float32Array(nv * 2), tex = new Float32Array(nv * 2);
  let vi = 0;
  // Per line scratch: each point's screen base and top, and its distance along the line.
  let bx = new Float32Array(256), by = new Float32Array(256), tx = new Float32Array(256), ty = new Float32Array(256), ss = new Float32Array(256);
  for (let l = 0; l < C.lines; l++) {
    const s0 = C.start[l], n = C.len[l], k = C.k[l], closed = C.closed[l] === 1, top = k >= 8.5 ? 1 : 0, last = n - 1;
    if (n > bx.length) { const z = n * 2; bx = new Float32Array(z); by = new Float32Array(z); tx = new Float32Array(z); ty = new Float32Array(z); ss = new Float32Array(z); }
    const lev = R + levelValue(k, C.L) * HS;
    let gi = c01((uT - (k - 1) * 0.07) / 0.44); gi = 1 - (1 - gi) * (1 - gi) * (1 - gi);
    // Mid blend, a ring opening out of a summit (or closing into one) stands only as tall as it is wide, so new rings sprout
    // instead of popping in at full height; sprout is 0 at either day, so a day at rest is drawn exactly as it is.
    let sc = 1;
    if (sprout > 0) {
      let L = 0;
      for (let i = s0 + 1; i < s0 + n; i++) { const dx = (CX[i] - CX[i - 1]) * 2, dy = CY[i] - CY[i - 1]; L += Math.sqrt(dx * dx + dy * dy); }
      const q = c01(L / 0.22); sc = 1 - sprout * (1 - q * q * (3 - 2 * q));
    }
    const chK = CH * (0.42 + 0.58 * k / 9) * (1 + 0.35 * top) * (0.35 + 0.65 * fade) * sc * gi, wK = gi * 0.016;
    const p1 = phase + k * 1.7, p2 = k - phase * 1.6, p3 = phase * 0.8 + k * 2.1;
    let s = 0, x = CX[s0], y = CY[s0];
    for (let i = 0; i < n; i++) {
      if (i > 0) { const qx = CX[s0 + i], qy = CY[s0 + i], dx = (qx - x) * 2, dy = qy - y; s += Math.sqrt(dx * dx + dy * dy); x = qx; y = qy; }
      ss[i] = s;
      // the point on the globe at its level (camera.ts sphere) and the outward normal
      const X = (x - 0.5) * 2, Z = y - 0.5, il = 1 / Math.sqrt(X * X + R2 + Z * Z), nx = X * il, ny = R * il, nz = Z * il;
      const px = nx * lev, py = ny * lev - R, pz = nz * lev;
      const ia = i > 0 ? i - 1 : closed ? last : 0, ib = i < last ? i + 1 : closed ? 0 : last;
      let tgx = (CX[s0 + ib] - CX[s0 + ia]) * 2, tgz = CY[s0 + ib] - CY[s0 + ia];
      const tl = Math.sqrt(tgx * tgx + tgz * tgz) || 1; tgx /= tl; tgz /= tl;
      const ch = chK * (0.74 + 0.16 * Math.sin(s * 9 + p1) + 0.10 * Math.sin(s * 23 + p2)), wob = wK * Math.sin(s * 6 + p3);
      // the top of the column: up the normal, swayed along the side (normal x tangent)
      const qx = px + nx * ch + ny * tgz * wob, qy = py + ny * ch + (nz * tgx - nx * tgz) * wob, qz = pz + nz * ch - ny * tgx * wob;
      // both into hero points (camera.ts toScreen)
      let dx = px - c0x, dy = py - c0y, dz = pz - c0z, iz = 1 / (dx * fx0 + dy * fy0 + dz * fz0);
      bx[i] = (dx * rx + dy * ry + dz * rz) * kx * iz + hw; by[i] = hh - (dx * ux0 + dy * uy0 + dz * uz0) * ky * iz;
      dx = qx - c0x; dy = qy - c0y; dz = qz - c0z; iz = 1 / (dx * fx0 + dy * fy0 + dz * fz0);
      tx[i] = (dx * rx + dy * ry + dz * rz) * kx * iz + hw; ty[i] = hh - (dx * ux0 + dy * uy0 + dz * uz0) * ky * iz;
    }
    const m = n + (closed ? 1 : 0), c0 = col0[l], band = Math.floor(c0 / DATA_W), cx0 = c0 - band * DATA_W, row = band * DATA_ROWS * dataW;
    const vG = gi * fade, kTop = k * PACK + 1, kUnder = kTop - UNDER, u0 = band * DATA_W + cx0 + 0.5;
    if (l > 0) { pos[vi * 2] = pos[vi * 2 - 2]; pos[vi * 2 + 1] = pos[vi * 2 - 1]; tex[vi * 2] = tex[vi * 2 - 2]; tex[vi * 2 + 1] = tex[vi * 2 - 1]; vi++; }
    for (let j = 0; j < m; j++) {
      const i = j === n ? 0 : j, b0 = bx[i], b1 = by[i];
      const hx = tx[i] - b0, hy = ty[i] - b1, hl = Math.sqrt(hx * hx + hy * hy);
      // seen edge on, a ribbon is thinner than a pixel and would sparkle: fade it as its length along the line crowds
      const ia = i > 0 ? i - 1 : closed ? last : 0, ib = i < last ? i + 1 : closed ? 0 : last;
      let dsv = ss[ib] - ss[ia];
      if (dsv <= 0) dsv = 2 * Math.abs(i > 0 ? ss[i] - ss[i - 1] : ss[ib] - ss[i]) || 1e-6;
      const Bx = (bx[ib] - bx[ia]) / dsv, By = (by[ib] - by[ia]) / dsv;
      const pxPerS = hl > 0.05 ? Math.abs(Bx * hy - By * hx) / hl : Math.sqrt(Bx * Bx + By * By);
      let eo = (pxPerS - 5) / 17; eo = eo < 0 ? 0 : eo > 1 ? 1 : eo * eo * (3 - 2 * eo);
      // the point's pillar weights, bilinear from the colour grid
      const gx = CX[s0 + i] * GNX, gy = CY[s0 + i] * GNY;
      let i0 = gx | 0, j0 = gy | 0; if (i0 > GNX - 1) i0 = GNX - 1; if (j0 > GNY - 1) j0 = GNY - 1; if (i0 < 0) i0 = 0; if (j0 < 0) j0 = 0;
      const fx = gx - i0, fy = gy - j0, q00 = (j0 * NX1 + i0) * 3, q01 = q00 + NX1 * 3;
      const a00 = (1 - fx) * (1 - fy), a10 = fx * (1 - fy), a01 = (1 - fx) * fy, a11 = fx * fy;
      let w0 = wa[q00] * a00 + wa[q00 + 3] * a10 + wa[q01] * a01 + wa[q01 + 3] * a11, w1 = wa[q00 + 1] * a00 + wa[q00 + 4] * a10 + wa[q01 + 1] * a01 + wa[q01 + 4] * a11;
      if (we > 0) {
        w0 = w0 * wf + (wb[q00] * a00 + wb[q00 + 3] * a10 + wb[q01] * a01 + wb[q01 + 3] * a11) * we;
        w1 = w1 * wf + (wb[q00 + 1] * a00 + wb[q00 + 4] * a10 + wb[q01 + 1] * a01 + wb[q01 + 4] * a11) * we;
      }
      const at = row + cx0 + j, st = vG * eo;
      let hq = (hl * 64 + 0.5) | 0; if (hq > 65535) hq = 65535;
      data[at] = (w0 >= 1 ? 255 : w0 <= 0 ? 0 : w0 * 255 + 0.5) | 0; data[at + d1] = (w1 >= 1 ? 255 : w1 <= 0 ? 0 : w1 * 255 + 0.5) | 0;
      data[at + d2] = (st >= 1 ? 255 : st <= 0 ? 0 : st * 255 + 0.5) | 0; data[at + d3] = hq >> 8; data[at + d4] = hq & 255;
      // the two vertices: UNDER points below the base along the column (straight down when it is flat), and the top
      const flat = hl <= 0.01, ux = flat ? 0 : hx / hl * UNDER, uy = flat ? -UNDER : hy / hl * UNDER, u = u0 + j, o = vi * 2;
      pos[o] = b0 - ux; pos[o + 1] = b1 - uy; tex[o] = u; tex[o + 1] = kUnder;
      if (j === 0 && l > 0) { pos[o + 2] = pos[o]; pos[o + 3] = pos[o + 1]; tex[o + 2] = u; tex[o + 3] = kUnder; vi++; }
      const t = vi * 2 + 2;
      pos[t] = tx[i]; pos[t + 1] = ty[i]; tex[t] = u; tex[t + 1] = kTop + hl; vi += 2;
    }
  }
  return { pos, tex, nv: vi, data, dataW, dataH };
}
