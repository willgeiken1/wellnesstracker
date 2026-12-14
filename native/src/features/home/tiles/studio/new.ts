// @ts-nocheck -- generated tile drawing code: each style is a pure function from options and data to markup.
/* The newer Home tiles (mockup v32, tiles-new.js): Pinned numbers, Streaks, Week vs last, VO2 max, Workout calendar, Weigh in,
   Goal date, Heart rate today, Bedtime and Quick actions, plus a Ring style for Oura Readiness. Drawn with the shared kit
   (./recovery.ts, TS2.kitR): one 20 pt header, one type scale, one light from above. Every tile reads ctx.data.nt
   (../new-data.ts). A missing reading is never drawn as 0 (it says No data), nothing is cut short at any size, and a picked or
   current state has a second cue besides colour. Buttons inside a tile (data-ql="nt") open the app's own sheets and screens;
   while the page is being edited, or the tile is a preview, they step aside (see ../markup.tsx and ../use-home-tiles.ts). */
import { TILE_ICONS as CATALOG_ICONS } from '@/features/tiles/icons';
import { t } from '@/i18n/en';

export function install(window) {
  'use strict';
  let TS2 = window.TS2, INS = window.INS, KR = TS2 && TS2.kitR;
  if (!KR) return;
  let kit = KR.kit, mixc = KR.mixc, fx = KR.fx, esc = KR.esc, dur = KR.dur, clock = KR.clock, ringPath = KR.ringPath, arcPath = KR.arcPath, rline = KR.rline;
  function P() { return INS && INS.prefs; }
  function num(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  let MINUS = '−', NDASH = '–';
  let LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  /* ---------- icons the new tiles need: the app's own line icons, in the tile icon set ---------- */
  function addIcons() {
    let wrap = function (p) { return '<g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + p + '</g>'; };
    let from = function (n) { let c = CATALOG_ICONS[n]; return c ? (c.stroke ? wrap(c.xml) : c.xml) : ''; };
    ['cal', 'scale', 'camera', 'meal', 'workouts', 'flame', 'swap', 'checks', 'bolt'].forEach(function (n) { if (!TS2.icons['x-' + n]) TS2.icons['x-' + n] = from(n); });
    ['pin', 'vo2', 'pulse', 'bed', 'target'].forEach(function (n) { if (!TS2.icons[n]) TS2.icons[n] = from(n); });
  }
  addIcons();

  /* ---------- small shared pieces ---------- */
  function Dp(k) { return k.D; }
  function hair(k) { return k.dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.07)'; }
  function plate(k, inner, css) { return '<div style="box-sizing:border-box;min-width:0;' + Dp(k).plate(k.T, 14) + (css || '') + '">' + inner + '</div>'; }
  function bar(k, frac, c, h, css) {
    let f = Math.max(0, Math.min(1, frac || 0)), hh = h || 6;
    return '<div style="position:relative;height:' + hh + 'px;' + Dp(k).well(k.T, hh / 2) + (css || '') + '">' + (f > 0 ? '<div style="position:absolute;left:0;top:0;bottom:0;width:' + fx(Math.max(f * 100, 4)) + '%;' + Dp(k).raised(c, k.T, hh / 2) + '"></div>' : '') + '</div>';
  }
  function dotc(c, sz) { return '<span style="flex:none;display:block;width:' + (sz || 7) + 'px;height:' + (sz || 7) + 'px;border-radius:' + ((sz || 7) / 2) + 'px;background:' + c + '"></span>'; }
  function lab(k, s, c, px, w) { return '<span style="font:' + (w || 600) + ' ' + (px || 12) + 'px/' + ((px || 12) + 4) + 'px ' + k.fb + ';color:' + (c || k.T.muted) + ';white-space:nowrap">' + s + '</span>'; }
  function val(k, n, u, px, c) { return '<span style="font-family:' + k.fh + ';font-weight:700;font-size:' + px + 'px;line-height:' + (px + 4) + 'px;letter-spacing:' + (px >= 24 ? '-0.03em' : px >= 18 ? '-0.015em' : '0') + ';font-variant-numeric:tabular-nums;color:' + (c || k.T.text) + ';white-space:nowrap">' + n + (u ? k.unit(u, px >= 24 ? 3 : 2) : '') + '</span>'; }
  function emptyBody(k, title, line, extra) {
    return '<div style="height:100%;display:flex;flex-direction:column;justify-content:center;gap:4px">' + k.t(esc(title), 14, k.T.text, 'font-weight:600;white-space:normal') + k.t(esc(line), 12.5, k.T.muted, 'white-space:normal;line-height:17px') + (extra || '') + '</div>';
  }
  function center(css) { return 'display:flex;align-items:center;justify-content:center;' + (css || ''); }
  function units() { let p = P(); return { w: p ? p.wtU() : 'lb' }; }
  function wtP(lb, d) { let p = P(), v = p ? p.wtV(lb) : lb; return { n: v.toFixed(d == null ? 1 : d), u: units().w }; }
  function goalP(lb) { let p = wtP(lb, 1); return /\.0$/.test(p.n) ? { n: p.n.replace(/\.0$/, ''), u: p.u } : p; }
  function enP(kc) { let p = P(); return p ? p.enParts(kc) : { n: num(kc), u: 'kcal' }; }
  function waterP(l, unit) { return unit === 'ml' ? { n: (Math.round(l * 10) / 10).toFixed(1), u: 'L' } : { n: String(Math.round(l * 33.814)), u: 'oz' }; }
  function hmParts(min) { min = Math.round(min); return { h: Math.floor(min / 60), m: min % 60 }; }
  function hmBig(k, min, px) { let p = hmParts(min); return '<span style="font-family:' + k.fh + ';font-weight:700;font-size:' + px + 'px;line-height:' + (px + 4) + 'px;letter-spacing:' + (px >= 24 ? '-0.03em' : px >= 18 ? '-0.015em' : '0') + ';font-variant-numeric:tabular-nums;color:' + k.T.text + ';white-space:nowrap">' + p.h + k.unit('h', 1) + ' ' + p.m + k.unit('m', 1) + '</span>'; }
  function hmText(min) { let p = hmParts(min); return p.h + 'h ' + (p.m < 10 ? '0' : '') + p.m + 'm'; }
  function minClock(m) { return clock((((m % 1440) + 1440) % 1440) / 60); }
  function clkText(s) { let p = P(); return p ? p.clkText(s) : s; }
  /* The tile's own water unit (the tile editor's Units) arrives on ctx.data.water; the new tiles' water follows it. */
  function NT(ctx) {
    let n = ctx.data && ctx.data.nt, u = ctx.data && ctx.data.water && ctx.data.water.unit;
    if (!n || (u !== 'ml' && u !== 'oz') || n.pin.water.unit === u) return n;
    return Object.assign({}, n, { pin: Object.assign({}, n.pin, { water: Object.assign({}, n.pin.water, { unit: u }) }), actions: Object.assign({}, n.actions, { water: Object.assign({}, n.actions.water, { unit: u }) }) });
  }
  function btnAttrs(id, aria) { return 'type="button" data-ql="nt" data-nt="' + id + '" aria-label="' + esc(aria) + '"'; }

  /* =====================================================================
     1. PINNED NUMBERS: two to four numbers you pick, side by side
     ===================================================================== */
  let PIN_CH = [['steps', 'Steps'], ['left', 'Calories left'], ['protein', 'Protein'], ['sleep', 'Sleep'], ['water', 'Water'], ['hrv', 'HRV'], ['weight', 'Weight'], ['ready', 'Readiness']];
  let PIN_DEF = 'steps,left,protein,sleep';
  function pinOpt() { return { id: 'pick', label: 'Numbers', multi: true, min: 2, max: 4, choices: PIN_CH, def: PIN_DEF }; }
  function picks(v, ch, def, min, max) {
    let ok = {}; ch.forEach(function (c) { ok[c[0]] = 1; });
    let a = String(v || def).split(',').filter(function (x, i, s) { return ok[x] && s.indexOf(x) === i; }).slice(0, max);
    return a.length >= min ? a : String(def).split(',');
  }
  function pinModel(id, k, N) {
    let T = k.T, p = N ? N.pin : null;
    let missing = function (l, c, src, why) { return { l: l, c: c, miss: true, src: src, why: why || 'Nothing recorded' }; };
    switch (id) {
      case 'steps': { let s = p && p.steps; if (!s) return missing('Steps', T.recovery, 'Apple Health'); return { l: 'Steps', c: T.recovery, n: num(s.v), u: '', sub: 'of ' + num(s.goal), ss: 'of ' + (s.goal >= 1000 ? Math.round(s.goal / 1000) + 'k' : num(s.goal)), f: s.v / s.goal, src: s.src || 'Apple Health' }; }
      case 'left': {
        let F = p && p.left, kj = enP(1).u === 'kJ';
        if (!F) return Object.assign(missing(kj ? 'Energy left' : 'Calories left', T.food, 'Your log', 'No target set'), { ls: kj ? 'Energy' : 'Calories' });
        let left = F.goal - F.eaten, ep = enP(Math.abs(left));
        return { l: left >= 0 ? (kj ? 'Energy left' : 'Calories left') : 'Over goal', ls: kj ? 'Energy' : 'Calories', bare: !kj, c: T.food, n: ep.n, u: ep.u, sub: 'of ' + enP(F.goal).n + ' ' + ep.u, ss: left >= 0 ? 'left today' : 'over goal', f: F.eaten / F.goal, src: 'Your log' };
      }
      case 'protein': { let pm = p && p.protein; if (!pm) return missing('Protein', T.food, 'Your log', 'No target set'); return { l: 'Protein', c: T.food, n: String(pm.g), u: 'g', sub: 'of ' + pm.goal + ' g', ss: 'of ' + pm.goal + ' g', f: pm.g / pm.goal, src: 'Your log' }; }
      case 'sleep': { let m = p && p.sleep; if (!m) return missing('Sleep', T.sleep, 'Last night'); let gh = Math.round(m.goalMin / 6) / 10; return { l: 'Sleep', c: T.sleep, hm: m.min, sub: 'of ' + gh + 'h goal', ss: 'of ' + gh + 'h', f: m.min / m.goalMin, src: m.src || 'Apple Health' }; }
      case 'water': { let W = p ? p.water : { l: 0, goal: 0, unit: 'oz' }, wp = waterP(W.l, W.unit), wg = waterP(W.goal, W.unit); return { l: 'Water', c: T.water, n: wp.n, u: wp.u, sub: 'of ' + wg.n + ' ' + wg.u, ss: 'of ' + wg.n, f: W.goal ? W.l / W.goal : 0, src: 'Your log' }; }
      case 'hrv': { let h = p && p.hrv; if (!h) return missing('HRV', T.recovery, 'Last night'); return { l: 'HRV', c: T.recovery, n: String(h.ms), u: 'ms', sub: 'usual ' + h.band[0] + NDASH + h.band[1], ss: h.src || 'HRV', f: null, src: h.src || 'Apple Health' }; }
      case 'weight': { let b = p && p.weight; if (!b) return missing('Weight', T.accent, 'Your weigh-ins', 'No weigh-ins yet'); let wp2 = wtP(b.lb); let when = clkText(String(b.when || '').replace(/,.*$/, '')); return { l: 'Weight', c: T.accent, n: wp2.n, u: wp2.u, sub: when, ss: when, f: null, src: 'Your weigh-ins' }; }
      case 'ready': { let r = p && p.ready; if (!r) return missing('Readiness', T.recovery, 'Oura', p && p.ring ? 'Not in yet today' : 'Connect an Oura ring'); return { l: 'Readiness', c: T.recovery, n: String(r.v), u: '', sub: r.stale ? 'Yesterday' : 'This morning', ss: r.stale ? 'Yesterday' : 'Oura', f: r.v / 100, src: 'Oura' }; }
    }
    return missing(id, T.accent, '');
  }
  function pinValue(k, M, px, bare) {
    if (M.miss) return '<span style="font:600 ' + Math.max(13, Math.round(px * 0.62)) + 'px/' + (px + 4) + 'px ' + k.fb + ';color:' + k.T.muted + ';white-space:nowrap">No data</span>';
    if (M.hm != null) return hmBig(k, M.hm, px);
    if (bare && M.bare) return val(k, M.n, '', px);
    return val(k, M.n, bare && M.u !== 'g' && M.u !== 'ms' ? '' : M.u, px);
  }
  /* A small tile's row has the label and the number side by side: Calories left (the design's label) when the number beside it
     fits, under 1,000 kcal, else the short Calories, so nothing is cut. Over goal always fits. */
  function pinShortRow(M) { return !!M.miss || !M.bare || (String(M.n).length > 3 && M.l !== 'Over goal'); }
  function pinLabel(k, M, px, short) { return '<div style="display:flex;flex-direction:row;align-items:center;gap:6px;min-width:0">' + dotc(M.c, 7) + lab(k, esc(short && M.ls ? M.ls : M.l), k.T.muted, px || 12) + '</div>'; }
  function pinAria(list) { return 'Pinned numbers. ' + list.map(function (M) { return M.l + ' ' + (M.miss ? 'no data' : M.hm != null ? dur(M.hm) : M.n + (M.u ? ' ' + M.u : '')); }).join(', ') + '.'; }
  function pinFoot(M) { return M.miss ? M.why : M.sub || ''; }
  let pinnedTile = {
    id: 'pinned', title: 'Pinned numbers',
    versions: [{
      key: 'A', name: 'Grid', sizes: ['S', 'M', 'L'], options: [pinOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, N = NT(ctx), ids = picks(o.pick, PIN_CH, PIN_DEF, 2, 4), L = ids.map(function (id) { return pinModel(id, k, N); }), n = L.length, body, gap = 8;
        if (k.size === 'S') {
          if (n === 2) body = '<div style="height:100%;display:flex;flex-direction:column;gap:' + gap + 'px">' + L.map(function (M) {
            return plate(k, pinLabel(k, M, 12) + '<div style="margin-top:2px">' + pinValue(k, M, 22) + '</div>', 'flex:1;padding:8px 12px;display:flex;flex-direction:column;justify-content:center'); }).join('') + '</div>';
          else body = '<div style="height:100%;display:flex;flex-direction:column;gap:' + (n === 3 ? 6 : 4) + 'px">' + L.map(function (M) {
            return plate(k, pinLabel(k, M, 12, pinShortRow(M)) + pinValue(k, M, 15, true), 'flex:1;padding:0 10px;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:6px;border-radius:10px'); }).join('') + '</div>';
        } else {
          let big = k.size === 'L', cols = n === 3 ? 3 : 2, rows = n === 4 ? 2 : 1, pw = (k.cw - gap * (cols - 1)) / cols, ph = (k.bh - gap * (rows - 1)) / rows;
          let px = big ? (n === 3 ? 26 : 30) : n === 4 ? 20 : n === 3 ? 22 : 26;
          let cell = function (M) {
            let inner = pinLabel(k, M, 12, n === 3 && !big) + '<div style="margin-top:' + (big ? 6 : 1) + 'px">' + pinValue(k, M, px) + '</div>';
            if (big || n < 4) inner += '<div style="margin-top:auto">' + (M.f != null && !M.miss ? bar(k, M.f, M.c, 5, 'margin-bottom:6px') : '') + k.t(esc(pinFoot(M)), 11.5, T.muted, 'white-space:normal;line-height:14px') + (big ? k.t(esc(M.src), 11, T.muted, 'margin-top:1px') : '') + '</div>';
            return plate(k, inner, 'width:' + fx(pw) + 'px;height:' + fx(ph) + 'px;flex:none;padding:' + (big ? '12px 12px 10px' : n === 4 ? '7px 11px' : '10px 12px 9px') + ';display:flex;flex-direction:column;overflow:hidden');
          };
          let rowsHtml = '';
          for (let r = 0; r < rows; r++) rowsHtml += '<div style="display:flex;flex-direction:row;gap:' + gap + 'px;height:' + fx(ph) + 'px">' + L.slice(r * cols, r * cols + cols).map(cell).join('') + '</div>';
          body = '<div style="display:flex;flex-direction:column;gap:' + gap + 'px;height:100%">' + rowsHtml + '</div>';
        }
        return k.root('ts2-pin-A', pinAria(L), k.head('pin', T.accent, 'Pinned numbers', k.size === 'S' ? '' : 'Today'), body);
      }
    }, {
      key: 'B', name: 'Row', sizes: ['M', 'L'], options: [pinOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, N = NT(ctx), ids = picks(o.pick, PIN_CH, PIN_DEF, 2, 4), L = ids.map(function (id) { return pinModel(id, k, N); }), n = L.length, body;
        if (k.size === 'M') {
          let cw = k.cw / n, px = n === 4 ? 19 : n === 3 ? 23 : 27;
          body = '<div style="display:flex;flex-direction:row;height:100%">' + L.map(function (M, i) {
            return '<div style="width:' + fx(cw) + 'px;box-sizing:border-box;padding:0 ' + (i === n - 1 ? 0 : 8) + 'px 0 ' + (i ? 8 : 0) + 'px;display:flex;flex-direction:column;justify-content:space-between;' + (i ? 'border-left:1px solid ' + hair(k) + ';' : '') + '">' +
              '<div>' + pinLabel(k, M, n === 4 ? 11.5 : 12, n >= 3) + '<div style="margin-top:4px">' + pinValue(k, M, px, n === 4) + '</div></div>' +
              '<div>' + (M.f != null && !M.miss ? bar(k, M.f, M.c, 5, 'margin-bottom:6px') : '<div style="height:11px"></div>') + k.t(esc(M.miss ? 'No reading' : (n >= 3 ? M.ss : M.sub) || ''), 11, T.muted, 'white-space:normal;line-height:14px') + '</div></div>';
          }).join('') + '</div>';
        } else {
          let rh = (k.bh - 14) / n;
          body = '<div style="height:100%;display:flex;flex-direction:column">' + L.map(function (M, i) {
            return '<div style="height:' + fx(rh) + 'px;box-sizing:border-box;display:flex;flex-direction:row;align-items:center;gap:12px;' + (i ? 'border-top:1px solid ' + hair(k) + ';' : '') + '">' +
              '<div style="width:112px;flex:none">' + pinLabel(k, M, 12.5) + '<div style="margin-left:13px">' + k.t(esc(M.src), 11, T.muted, 'margin-top:2px') + '</div></div>' +
              '<div style="flex:1;min-width:0">' + (M.f != null && !M.miss ? bar(k, M.f, M.c, 6) + k.t(esc(M.sub || ''), 11, T.muted, 'margin-top:4px') : k.t(esc(M.miss ? 'No reading' : M.sub || ''), 11.5, T.muted)) + '</div>' +
              '<div style="flex:none;min-width:72px;display:flex;flex-direction:row;justify-content:flex-end">' + pinValue(k, M, 22) + '</div></div>';
          }).join('') + '<div style="margin-top:auto">' + k.foot('Updated ' + clock(ctx.data.now.getHours() + ctx.data.now.getMinutes() / 60), '') + '</div></div>';
        }
        return k.root('ts2-pin-B', pinAria(L), k.head('pin', T.accent, 'Pinned numbers', 'Today'), body);
      }
    }]
  };

  /* =====================================================================
     2. STREAKS: training weeks on plan, logging days and routine days, together
     ===================================================================== */
  function streakModel(N) {
    let S = N ? N.streaks : null;
    let mk = function (id, name, what, s, mUnit, icon, color, none) {
      let n = s ? s.n : 0;
      return { id: id, name: name, what: what, n: n, none: !s, noneText: none, marks: s ? s.marks : [], mUnit: mUnit, unit: mUnit + (n === 1 ? '' : 's'), icon: icon, color: color };
    };
    return {
      training: mk('training', 'Training', 'weeks on plan', S && S.training, 'week', 'x-workouts', 'training', 'No plan yet'),
      logging: mk('logging', 'Logging', 'days with food logged', S && S.logging, 'day', 'x-checks', 'food', 'Nothing logged'),
      routines: mk('routines', 'Routines', 'days with every item done', S && S.routines, 'day', 'x-flame', 'sleep', 'No routines yet')
    };
  }
  function leadOpt() { return { id: 'lead', label: 'Lead with', choices: [['training', 'Training'], ['logging', 'Logging'], ['routines', 'Routines']] }; }
  function orderFor(lead) { return [lead].concat(['training', 'logging', 'routines'].filter(function (x) { return x !== lead; })); }
  function marksRow(k, marks, c, cell, gap) {
    let T = k.T;
    return '<div style="display:flex;flex-direction:row;gap:' + gap + 'px;align-items:center">' + marks.map(function (m) {
      let base = 'flex:none;width:' + cell + 'px;height:' + cell + 'px;box-sizing:border-box;';
      if (m === 1) return '<i style="' + base + Dp(k).raised(c, T, cell / 2) + '"></i>';
      if (m === 'now') return '<i style="' + base + 'border-radius:' + (cell / 2) + 'px;box-shadow:inset 0 0 0 1.5px ' + c + '"></i>'; /* today: an open ring, not yet counted */
      return '<i style="' + base + Dp(k).well(T, cell / 2) + '"></i>';
    }).join('') + '</div>';
  }
  function streakAria(S, ord) { return 'Streaks. ' + ord.map(function (x) { let s = S[x]; return s.name + ': ' + (s.none ? s.noneText.toLowerCase() : s.n + ' ' + s.unit + ' in a row'); }).join('. ') + '.'; }
  function streakVal(k, s, px, unit) { return s.none ? lab(k, esc(s.noneText), k.T.muted, Math.min(13, px), 600) : val(k, String(s.n), unit || '', px); }
  let streaksTile = {
    id: 'streaks', title: 'Streaks',
    versions: [{
      key: 'A', name: 'Stack', sizes: ['S', 'M', 'L'], options: [leadOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, S = streakModel(NT(ctx)), ord = orderFor(o.lead || 'training'), lead = S[ord[0]], body;
        let none = ord.every(function (x) { return !S[x].n; });
        if (k.size === 'S') {
          body = k.stack('<div>' + (lead.none ? k.t(esc(lead.noneText), 15, T.text, 'font-weight:600') : k.big(String(lead.n) + k.unit(lead.unit, 4), 30)) + k.t(esc(lead.name + ' streak'), 12.5, T.muted, 'margin-top:1px') + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:6px">' + ord.slice(1).map(function (x) { let s = S[x]; return '<div style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px">' + '<div style="display:flex;flex-direction:row;align-items:center;gap:6px">' + dotc(T[s.color], 7) + lab(k, esc(s.name), T.muted, 12.5, 500) + '</div>' + (s.none ? lab(k, 'None', T.muted, 12.5, 600) : val(k, String(s.n), s.mUnit === 'week' ? 'wk' : 'd', 15)) + '</div>'; }).join('') + '</div>');
        } else if (k.size === 'M') {
          body = '<div style="display:flex;flex-direction:row;gap:8px;height:100%">' + ord.map(function (x, i) {
            let s = S[x], c = T[s.color];
            return plate(k, '<div style="display:flex;flex-direction:row;align-items:center;gap:6px">' + TS2.icon(s.icon, 15, c) + lab(k, esc(s.name), T.text, 12.5) + '</div>' +
              '<div style="margin-top:6px">' + streakVal(k, s, i ? 24 : 28) + '</div>' + (s.none ? '' : k.t(esc(s.unit + ' in a row'), 11.5, T.muted, 'margin-top:1px')) +
              '<div style="margin-top:auto">' + marksRow(k, s.marks.slice(-7), c, 9, 3) + '</div>', 'flex:1;padding:10px 11px;display:flex;flex-direction:column;' + (i === 0 ? 'box-shadow:inset 0 0 0 1.5px ' + mixc(c, T.surface, 0.35) + ';' : ''));
          }).join('') + '</div>';
        } else {
          let rh = (k.bh - 22) / 3;
          body = '<div style="height:100%;display:flex;flex-direction:column">' + ord.map(function (x, i) {
            let s = S[x], c = T[s.color], mk = s.mUnit === 'week' ? s.marks.slice(-8) : s.marks.slice(-14);
            return '<div style="height:' + fx(rh) + 'px;box-sizing:border-box;display:flex;flex-direction:row;align-items:center;gap:14px;' + (i ? 'border-top:1px solid ' + hair(k) + ';' : '') + '">' +
              '<div style="flex:none;width:34px;height:34px;' + center() + Dp(k).plate(T, 11) + '">' + TS2.icon(s.icon, 18, c) + '</div>' +
              '<div style="width:104px;flex:none"><div>' + streakVal(k, s, i ? 22 : 26, s.unit) + '</div>' + k.t(esc(s.name + (i === 0 ? ' · lead' : '')), 11.5, T.muted) + '</div>' +
              '<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-end;gap:5px">' + (s.none ? '' : marksRow(k, mk, c, s.mUnit === 'week' ? 13 : 9, s.mUnit === 'week' ? 6 : 3) + k.t(esc('Last ' + mk.length + ' ' + s.mUnit + 's'), 10.5, T.muted)) + '</div></div>';
          }).join('') + '<div style="margin-top:auto">' + k.foot(none ? 'A streak starts with one day' : 'Open ring: today, still to go', '') + '</div></div>';
        }
        if (none && k.size !== 'L') body = emptyBody(k, 'No streaks yet', k.size === 'S' ? 'Log food or tick off a routine to start one.' : 'Log food, tick off a routine or train on plan for a week, and your streaks start here.');
        return k.root('ts2-streaks-A', streakAria(S, ord), k.head('x-flame', T.accent, 'Streaks', k.size === 'S' ? '' : 'In a row'), body);
      }
    }, {
      key: 'B', name: 'Calendar', sizes: ['M', 'L'], options: [leadOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, S = streakModel(NT(ctx)), ord = orderFor(o.lead || 'training'), big = k.size === 'L';
        let rh = (k.bh - (big ? 22 : 0)) / 3;
        let body = '<div style="height:100%;display:flex;flex-direction:column">' + ord.map(function (x) {
          let s = S[x], c = T[s.color], wk = s.mUnit === 'week', mk = wk ? s.marks.slice(-8) : s.marks.slice(big ? -21 : -14), cell = big ? (wk ? 16 : 9) : (wk ? 13 : 9), gap = big ? (wk ? 8 : 3) : (wk ? 6 : 3);
          return '<div style="height:' + fx(rh) + 'px;display:flex;flex-direction:row;align-items:center;gap:10px">' +
            '<div style="width:' + (big ? 112 : 96) + 'px;flex:none"><div style="display:flex;flex-direction:row;align-items:baseline;gap:5px">' + (s.none ? lab(k, esc(s.noneText), T.muted, 12.5, 600) : val(k, String(s.n), '', big ? 22 : 19) + lab(k, esc(s.unit), T.muted, 11.5, 600)) + '</div>' + k.t(esc(s.name), 11.5, T.muted) + '</div>' +
            '<div style="flex:1;min-width:0;display:flex;flex-direction:row;justify-content:flex-end">' + (s.none ? '' : marksRow(k, mk, c, cell, gap)) + '</div></div>';
        }).join('') + (big ? '<div style="margin-top:auto">' + k.foot('Training by week, the rest by day', '<span>Open ring: today</span>') + '</div>' : '') + '</div>';
        return k.root('ts2-streaks-B', streakAria(S, ord), k.head('x-flame', T.accent, 'Streaks', big ? 'Last 3 weeks' : 'In a row'), body);
      }
    }]
  };

  /* =====================================================================
     3. WEEK VS LAST: one number, this week against the same days last week
     ===================================================================== */
  let CMP_CH = [['steps', 'Steps'], ['cal', 'Calories'], ['sleep', 'Sleep'], ['train', 'Training']];
  function cmpOpt() { return { id: 'metric', label: 'Number', choices: CMP_CH }; }
  function cmpModel(N, metric) {
    let c = N && N.compare && N.compare[metric];
    let m = c || { a: [null, null, null, null, null, null, null], b: [null, null, null, null, null, null, null], n: 0, ta: null, tb: null, pct: null, lastOnly: false, days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], span: '' };
    return Object.assign({}, m, { m: metric, tot: metric === 'train', sleep: metric === 'sleep' });
  }
  function cmpFmt(m, v, k, px, c) {
    if (v == null) return '';
    if (m.sleep) return hmBig(k, v, px);
    if (m.m === 'cal') { let e = enP(v); return val(k, e.n, e.u, px, c); }
    if (m.m === 'train') return val(k, num(v), 'min', px, c);
    return val(k, num(v), '', px, c);
  }
  function cmpTxt(m, v) {
    if (v == null) return '';
    if (m.sleep) return hmText(v);
    if (m.m === 'cal') { let e = enP(v); return e.n + ' ' + e.u; }
    if (m.m === 'train') return num(v) + ' min';
    return num(v);
  }
  function cmpName(m) { return { steps: 'Steps', cal: enP(1).u === 'kJ' ? 'Energy' : 'Calories', sleep: 'Sleep', train: 'Training' }[m.m]; }
  function cmpPer(m) { return m.tot ? 'in total' : m.sleep ? 'a night' : 'a day'; }
  function cmpSrc(m, ctx) { return { steps: (ctx.data.steps && ctx.data.steps.source) || 'Apple Health', cal: 'Your food log', sleep: (ctx.data.sleep && ctx.data.sleep.source) || 'Apple Health', train: 'Your workouts' }[m.m]; }
  // On a Monday compareOf sets the last full week against the one before (lastOnly): the two are named for what they are.
  function cmpA(m) { return m.lastOnly ? t('homeCmpLastWeek') : 'This week'; }
  function cmpB(m) { return m.lastOnly ? t('homeCmpWeekBefore') : 'Last week'; }
  function cmpVs(m) { return m.lastOnly ? t('homeCmpVsWeekBefore') : 'vs last week'; }
  function pctTxt(p) { let r = Math.round(p * 100); return r === 0 ? 'Same' : (r > 0 ? '+' : MINUS) + Math.abs(r) + '%'; }
  function cmpAria(m) { return 'Week versus last, ' + cmpName(m) + '. ' + (m.pct == null ? 'Nothing to compare yet.' : cmpA(m) + ' ' + cmpTxt(m, m.ta) + ' ' + cmpPer(m) + ', ' + cmpB(m).toLowerCase() + ' ' + cmpTxt(m, m.tb) + ', ' + (Math.round(m.pct * 100) === 0 ? 'the same' : pctTxt(m.pct)) + ', ' + m.span + '.'); }
  function cmpEmpty(k, m) {
    let name = cmpName(m).toLowerCase();
    if (m.lastOnly) return emptyBody(k, 'Nothing to compare yet', t(k.size === 'S' ? 'homeCmpNoneBeforeS' : 'homeCmpNoneBefore').replace('{name}', name));
    return emptyBody(k, 'Nothing to compare yet', k.size === 'S' ? 'Last week has no ' + name + ' to set against.' : 'Last week has no ' + name + ' recorded, so there is nothing to set this week against. It shows from next week.');
  }
  function cmpHero(k, m, px, words) {
    let T = k.T, p = m.pct, up = p > 0.005, dn = p < -0.005, arrow = up ? '↑' : dn ? '↓' : '=';
    return '<div style="display:flex;flex-direction:row;align-items:baseline;gap:6px">' + val(k, Math.round(p * 100) === 0 ? '0%' : pctTxt(p), '', px) + lab(k, arrow + (words ? ' ' + cmpVs(m) : ''), T.muted, 12.5, 600) + '</div>';
  }
  function ghostC(k) { return mixc(k.T.ghost, k.T.surface, k.dark ? 0.15 : 0.3); }
  function cmpCols(k, m, W, H, labels) {
    let T = k.T, c = T.accent, g = ghostC(k), vals = m.a.concat(m.b).filter(function (x) { return x != null; }), hi = Math.max.apply(null, vals.concat([1])) * 1.08;
    let pitch = W / 7, bw = Math.min(10, pitch * 0.26), ph = H - (labels ? 16 : 0);
    return k.svg(W, H, [c, g], function (u) {
      let out = '', cols = '';
      for (let i = 0; i < 7; i++) {
        let cx = i * pitch + pitch / 2, A = m.a[i], B = m.b[i];
        out += k.wellR(u, cx - bw - 1.5, ph - 4, bw * 2 + 3, 4, 2);
        if (B != null) cols += k.rR(u, cx - bw - 1, ph - 4 - Math.max(3, (B / hi) * (ph - 6)), bw, Math.max(3, (B / hi) * (ph - 6)) + 2, Math.min(bw / 2, 3), 1);
        if (A != null) cols += k.rR(u, cx + 1, ph - 4 - Math.max(3, (A / hi) * (ph - 6)), bw, Math.max(3, (A / hi) * (ph - 6)) + 2, Math.min(bw / 2, 3), 0);
        else if (i >= m.n) out += '<rect x="' + fx(cx + 1) + '" y="' + fx(ph - 24) + '" width="' + fx(bw) + '" height="20" rx="' + fx(Math.min(bw / 2, 3)) + '" fill="none" stroke="' + T.ghost + '" stroke-dasharray="2 2.5" stroke-width="1"/>';
        if (labels) out += k.st(cx, H - 2, pitch > 40 ? m.days[i] : m.days[i].charAt(0), 'middle', i === m.n - 1 ? { fill: T.text, w: 600 } : null);
      }
      return out + k.lift(u, cols);
    });
  }
  function cmpKey(k, m) {
    let T = k.T;
    return '<span>' + k.swatch(T.accent) + cmpA(m) + '</span><span>' + k.swatch(ghostC(k)) + cmpB(m) + '</span>';
  }
  let compareTile = {
    id: 'compare', title: 'Week vs last',
    versions: [{
      key: 'A', name: 'Columns', sizes: ['S', 'M', 'L'], options: [cmpOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, m = cmpModel(NT(ctx), o.metric || 'steps'), body;
        if (m.pct == null) body = cmpEmpty(k, m);
        else if (k.size === 'S') {
          let hi = Math.max(m.ta, m.tb);
          body = k.stack('<div>' + cmpHero(k, m, 26) + k.t(esc(cmpName(m) + ', ' + m.span), 12, T.muted, 'margin-top:1px') + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:7px">' +
              '<div><div style="display:flex;flex-direction:row;justify-content:space-between;margin-bottom:3px">' + lab(k, cmpA(m), T.text, 11.5) + lab(k, esc(cmpTxt(m, m.ta)), T.text, 11.5, 700) + '</div>' + bar(k, m.ta / hi, T.accent, 6) + '</div>' +
              '<div><div style="display:flex;flex-direction:row;justify-content:space-between;margin-bottom:3px">' + lab(k, cmpB(m), T.muted, 11.5) + lab(k, esc(cmpTxt(m, m.tb)), T.muted, 11.5, 700) + '</div>' + bar(k, m.tb / hi, mixc(T.ghost, T.surface, k.dark ? 0.1 : 0.25), 6) + '</div></div>');
        } else if (k.size === 'M') {
          body = k.split('<div>' + cmpHero(k, m, 28) + k.t(cmpVs(m), 12, T.muted, 'margin-top:1px') + '</div>' +
            '<div>' + cmpFmt(m, m.ta, k, 17) + k.t(esc(cmpPer(m) + ', ' + (m.lastOnly ? cmpA(m).toLowerCase() : m.span)), 11.5, T.muted, 'margin-top:1px;white-space:normal;line-height:14px') + k.t(cmpB(m) + ' ' + esc(cmpTxt(m, m.tb)), 11.5, T.muted, 'margin-top:3px') + '</div>', cmpCols(k, m, k.cw - 140, k.bh, true), 124);
        } else {
          body = '<div style="height:100%;display:flex;flex-direction:column">' +
            '<div>' + cmpHero(k, m, 34, true) + k.t(esc(cmpName(m) + ' ' + cmpPer(m) + ', ' + m.span), 12.5, T.muted, 'margin-top:2px') + '</div>' +
            '<div style="display:flex;flex-direction:row;gap:18px;margin:12px 0 10px">' +
              '<div>' + k.t(cmpA(m), 11.5, T.muted) + '<div style="margin-top:2px">' + cmpFmt(m, m.ta, k, 20) + '</div></div>' +
              '<div>' + k.t(cmpB(m), 11.5, T.muted) + '<div style="margin-top:2px">' + cmpFmt(m, m.tb, k, 20, T.muted) + '</div></div></div>' +
            '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end">' + cmpCols(k, m, k.cw, 112, true) + '</div>' +
            '<div style="margin-top:8px">' + k.foot(cmpSrc(m, ctx), cmpKey(k, m)) + '</div></div>';
        }
        return k.root('ts2-cmp-A', cmpAria(m), k.head('x-swap', T.accent, 'Week vs last', k.size === 'S' ? '' : cmpName(m)), body);
      }
    }, {
      key: 'B', name: 'Lines', sizes: ['M', 'L'], options: [cmpOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, m = cmpModel(NT(ctx), o.metric || 'steps'), body, big = k.size === 'L';
        if (m.pct == null) body = cmpEmpty(k, m);
        else {
          /* The running total adds up the days with a reading. A day with none has no point and breaks the line there, as
             Columns leaves its column out and compareOf leaves it out of the week's figure: it is never counted as 0. */
          let run = function (arr, upto) { let t = 0, out = []; for (let i = 0; i < 7; i++) { if (i >= upto || arr[i] == null) { out.push(null); continue; } t += arr[i]; out.push(t); } return out; };
          /* The line through the days with a point, broken at a day without one; a day standing alone between two gaps is a dot. */
          let path = function (pts, x, y) { let d = ''; for (let i = 0; i < 7; i++) { if (pts[i] == null) continue; let alone = pts[i - 1] == null && pts[i + 1] == null; d += (pts[i - 1] == null ? 'M' : 'L') + fx(x(i)) + ' ' + fx(y(pts[i])) + (alone ? 'h0.01' : ''); } return d; };
          let A = run(m.a, m.n), B = run(m.b, 7), hi = Math.max.apply(null, A.concat(B).filter(function (x) { return x != null; }).concat([1])) * 1.06;
          let end = -1; A.forEach(function (v, i) { if (v != null) end = i; });
          let W = big ? k.cw : k.cw - 140, H = big ? 128 : k.bh, ph = H - 16, cg = mixc(T.ghost, T.surface, k.dark ? 0.05 : 0.2);
          let chart = k.svg(W, H, [T.accent], function (u) {
            let x = function (i) { return 6 + i * (W - 12) / 6; }, y = function (v) { return ph - 4 - (v / hi) * (ph - 10); };
            let out = k.wellR(u, 0, ph - 4, W, 4, 2), pb = path(B, x, y), pa = path(A, x, y), i;
            for (i = 0; i < 7; i++) { out += k.st(i === 0 ? 0 : i === 6 ? W : x(i), H - 2, W / 7 > 40 ? m.days[i] : m.days[i].charAt(0), i === 0 ? 'start' : i === 6 ? 'end' : 'middle', i === m.n - 1 ? { fill: T.text, w: 600 } : null); }
            if (pb) out += '<path d="' + pb + '" fill="none" stroke="' + cg + '" stroke-width="2.5" stroke-dasharray="1 5" stroke-linecap="round"/>';
            /* The marker sits on the newest day with a reading. */
            if (end >= 0) out += k.lift(u, '<path d="' + pa + '" fill="none" stroke="url(#' + u + '-g-0)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' + k.rC(u, x(end), y(A[end]), 5.5, 0));
            if (end >= 0) out += '<circle cx="' + fx(x(end)) + '" cy="' + fx(y(A[end])) + '" r="2" fill="' + T.surface + '"/>';
            return out;
          });
          let lead = '<div>' + cmpHero(k, m, big ? 34 : 28) + k.t(big ? esc(cmpName(m) + ' so far, added up day by day') : 'Running total', 12, T.muted, 'margin-top:1px') + '</div>';
          if (big) body = '<div style="height:100%;display:flex;flex-direction:column">' + lead + '<div style="display:flex;flex-direction:row;gap:18px;margin:10px 0 8px">' +
              '<div>' + k.t(m.lastOnly ? cmpA(m) : 'This week, ' + esc(m.span), 11.5, T.muted) + '<div style="margin-top:2px">' + cmpFmt(m, m.ta, k, 18) + '</div></div><div>' + k.t(m.lastOnly ? cmpB(m) : 'Same days last week', 11.5, T.muted) + '<div style="margin-top:2px">' + cmpFmt(m, m.tb, k, 18) + '</div></div></div>' +
              '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end">' + chart + '</div><div style="margin-top:8px">' + k.foot(cmpSrc(m, ctx), '<span>' + k.swatch(T.accent) + cmpA(m) + '</span><span style="display:flex;flex-direction:row;align-items:center;gap:5px"><svg width="16" height="4" aria-hidden="true"><path d="M1 2H15" stroke="' + cg + '" stroke-width="2.5" stroke-dasharray="1 5" stroke-linecap="round"/></svg>' + cmpB(m) + '</span>') + '</div></div>';
          else body = k.split(lead + '<div>' + k.t(cmpA(m), 11.5, T.muted) + '<div style="margin-top:1px">' + cmpFmt(m, m.ta, k, 16) + '</div>' + k.t(cmpB(m) + ' ' + esc(cmpTxt(m, m.tb)), 11.5, T.muted, 'margin-top:2px') + '</div>', chart, 124);
        }
        return k.root('ts2-cmp-B', cmpAria(m), k.head('x-swap', T.accent, 'Week vs last', cmpName(m)), body);
      }
    }]
  };

  /* =====================================================================
     4. VO2 MAX: Apple Health's cardio fitness estimate and its trend
     ===================================================================== */
  function vo2Model(N) { return N ? N.vo2 : null; }
  function vo2Change(V) {
    let d = Math.round((V.now - V.first) * 10) / 10;
    if (V.vals.length < 2) return 'First reading';
    return d > 0 ? 'Up ' + d.toFixed(1) + ' since ' + V.since : d < 0 ? 'Down ' + Math.abs(d).toFixed(1) + ' since ' + V.since : 'Level since ' + V.since;
  }
  function vo2Last(V) { return V.last.replace(/^[A-Z][a-z]{2}, /, ''); }
  function vo2Empty(k) { return emptyBody(k, 'No VO2 max yet', k.size === 'S' ? 'Apple Watch works it out from outdoor walks and runs.' : 'Apple Watch works it out from outdoor walks, runs and hikes. It shows here after a few of those.'); }
  function vo2Line(k, V, W, H, axis) {
    let T = k.T, c = T.training, lo = Math.floor(V.lo - 0.6), hi = Math.ceil(V.hi + 0.4), ph = H - (axis ? 16 : 0), n = V.vals.length;
    return k.svg(W, H, [c, mixc(c, T.surface, k.dark ? 0.45 : 0.5)], function (u) {
      let x = function (i) { return n > 1 ? 5 + i * (W - 10) / (n - 1) : W / 2; }, y = function (v) { return 5 + (1 - (v - lo) / (hi - lo)) * (ph - 10); };
      let out = k.wellR(u, 0, 0, W, ph, 10), p = '', dots = '';
      V.vals.forEach(function (v, i) { p += (i ? 'L' : 'M') + fx(x(i)) + ' ' + fx(y(v)); dots += k.rC(u, x(i), y(v), i === n - 1 ? 5 : 2.6, i === n - 1 ? 0 : 1); });
      if (n > 1) out += '<path d="' + p + '" fill="none" stroke="' + mixc(c, T.surface, k.dark ? 0.35 : 0.4) + '" stroke-width="1.75" stroke-linejoin="round"/>';
      out += k.lift(u, dots);
      if (axis && n > 1) {
        /* each month's first reading, as long as its label has room */
        let at = [];
        V.months.forEach(function (mn, i) { if (i === 0 || mn !== V.months[i - 1]) at.push(i); });
        let placed = [];
        at.forEach(function (i, j) {
          let px = x(i), anchor = i === 0 ? 'start' : 'middle';
          if (j === at.length - 1 && px > W - 16) anchor = 'end';
          if (placed.some(function (q) { return Math.abs(q - px) < 30; })) return;
          placed.push(px);
          out += k.st(anchor === 'end' ? W : px, H - 2, V.months[i], anchor);
        });
      }
      return out;
    });
  }
  function vo2Aria(V) { return V ? 'VO2 max ' + V.now.toFixed(1) + ' millilitres per kilogram per minute, from Apple Health, last reading ' + V.last + '. ' + vo2Change(V) + '.' : 'VO2 max: no readings yet.'; }
  let vo2Tile = {
    id: 'vo2', title: 'VO2 max',
    versions: [{
      key: 'A', name: 'Trend', sizes: ['S', 'M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, V = vo2Model(NT(ctx)), body;
        if (!V) body = vo2Empty(k);
        else if (k.size === 'S') body = k.stack('<div>' + k.big(V.now.toFixed(1), 28) + k.t('mL/kg·min', 12, T.muted, 'margin-top:1px') + '</div>' + vo2Line(k, V, k.cw, 40, false) + k.t(esc(vo2Change(V)), 12, T.text, 'font-weight:600'));
        else if (k.size === 'M') body = k.split('<div>' + k.big(V.now.toFixed(1), 30) + k.t('mL/kg·min', 12, T.muted, 'margin-top:1px') + '</div><div>' + k.t(esc(vo2Change(V)), 12.5, T.text, 'font-weight:600;white-space:normal;line-height:16px') + k.t('Apple Health · ' + esc(vo2Last(V)), 11.5, T.muted, 'margin-top:2px') + '</div>', vo2Line(k, V, k.cw - 140, k.bh, true), 124);
        else body = '<div style="height:100%;display:flex;flex-direction:column"><div>' + k.big(V.now.toFixed(1) + k.unit('mL/kg·min', 4), 40) + k.t(esc(vo2Change(V) + (V.vals.length > 1 ? ', from ' + V.first.toFixed(1) : '')), 12.5, T.muted, 'margin-top:2px') + '</div>' +
          '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:12px 0 10px">' + vo2Line(k, V, k.cw, 150, true) + '</div>' + k.foot('Apple Health · Apple Watch', k.fact('Last reading', vo2Last(V))) + '</div>';
        return k.root('ts2-vo2-A', vo2Aria(V), k.head('vo2', T.training, 'VO2 max', k.size === 'S' || !V ? '' : '6 months'), body);
      }
    }, {
      key: 'B', name: 'Gauge', sizes: ['S', 'M'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, V = vo2Model(NT(ctx)), body, c = T.training;
        /* one fixed scale, 30 to 60 mL/kg·min; the six months is the raised band, the newest reading is the knob. No grade or label. */
        let g = function (W, H) {
          let cx = W / 2, r = Math.min(W / 2 - 8, H - 12), cy = r + 6, p = function (v) { return Math.max(0, Math.min(1, (v - 30) / 30)); };
          return k.svg(W, H, [c, mixc(c, T.surface, k.dark ? 0.5 : 0.55)], function (u) {
            let out = '<path d="' + arcPath(cx, cy, r, 0, 1) + '" fill="none" stroke="' + k.well + '" stroke-width="12" stroke-linecap="round" filter="url(#' + u + '-sink)"/>';
            if (V) {
              out += k.lift(u, '<path d="' + arcPath(cx, cy, r, p(V.lo), Math.max(p(V.hi), p(V.lo) + 0.005)) + '" fill="none" stroke="url(#' + u + '-g-1)" stroke-width="12" stroke-linecap="round"/>');
              let a = Math.PI * (1 - p(V.now)), kx = cx + r * Math.cos(a), ky = cy - r * Math.sin(a);
              out += k.lift(u, k.rC(u, kx, ky, 8, 0) + '<circle cx="' + fx(kx) + '" cy="' + fx(ky) + '" r="3" fill="' + T.surface + '"/>');
            }
            out += k.st(cx - r, cy + 16, '30', 'middle') + k.st(cx + r, cy + 16, '60', 'middle');
            return out;
          });
        };
        if (!V) body = vo2Empty(k);
        else if (k.size === 'S') body = '<div style="position:relative;height:100%">' + '<div style="position:absolute;left:0;right:0;top:4px;display:flex;flex-direction:row;justify-content:center">' + g(k.cw, 86) + '</div>' +
          '<div style="position:absolute;left:0;right:0;top:46px;text-align:center">' + val(k, V.now.toFixed(1), '', 22) + '</div>' +
          '<div style="position:absolute;left:0;right:0;bottom:0;text-align:center">' + k.t('mL/kg·min · Apple Health', 11, T.muted, 'text-align:center') + '</div></div>';
        else body = k.split('<div>' + k.big(V.now.toFixed(1), 30) + k.t('mL/kg·min', 12, T.muted, 'margin-top:1px') + '</div><div>' + rline(k, k.swatch(mixc(c, T.surface, k.dark ? 0.5 : 0.55)) + 'Range ' + V.lo.toFixed(1) + NDASH + V.hi.toFixed(1), T.muted) + rline(k, 'Apple Health · ' + esc(vo2Last(V)), T.muted) + '</div>', '<div style="display:flex;flex-direction:row;justify-content:flex-end">' + g(156, 100) + '</div>', 146);
        return k.root('ts2-vo2-B', vo2Aria(V), k.head('vo2', T.training, 'VO2 max', k.size === 'S' || !V ? '' : 'Scale 30' + NDASH + '60'), body);
      }
    }]
  };

  /* =====================================================================
     5. WORKOUT CALENDAR: a month of workouts at a glance
     ===================================================================== */
  function monthModel(N, which) { return N && N.month ? (which === 'last' ? N.month.last : N.month.this) : null; }
  function monthOpt() { return { id: 'month', label: 'Month', choices: [['this', 'This month'], ['last', 'Last month']] }; }
  function monthGrid(k, M, W, H, opt) {
    let T = k.T, c = T.training, gap = opt.gap, cw = (W - gap * 6) / 7, letters = opt.letters ? 16 : 0, ch = Math.min(opt.maxH || 999, (H - letters - gap * (M.rows - 1)) / M.rows), r = Math.min(cw, ch) * 0.32;
    let h = '<div style="width:' + fx(W) + 'px">';
    if (opt.letters) h += '<div style="display:flex;flex-direction:row;gap:' + gap + 'px;height:16px">' + LETTERS.map(function (l) { return '<div style="width:' + fx(cw) + 'px;flex:none;text-align:center;font:600 11px/12px ' + k.fb + ';color:' + T.muted + '">' + l + '</div>'; }).join('') + '</div>';
    let cells = [];
    for (let i = 0; i < M.lead; i++) cells.push('<div style="width:' + fx(cw) + 'px;height:' + fx(ch) + 'px;flex:none"></div>');
    M.cells.forEach(function (x) {
      let base = 'width:' + fx(cw) + 'px;height:' + fx(ch) + 'px;flex:none;box-sizing:border-box;' + center() + 'font:' + (x.kind === 'done' ? 700 : 500) + ' ' + (opt.nums || 10) + 'px/' + Math.round((opt.nums || 10) + 2) + 'px ' + k.fb + ';font-variant-numeric:tabular-nums;';
      let inner = opt.nums ? String(x.d) : '', sty;
      if (x.kind === 'done') sty = Dp(k).raised(c, T, r) + 'color:' + T.onAccent + ';';
      else if (x.kind === 'now') sty = Dp(k).well(T, r) + 'box-shadow:inset 0 0 0 2px ' + c + ';color:' + T.text + ';';
      else if (x.kind === 'future') sty = 'border-radius:' + fx(r) + 'px;box-shadow:inset 0 0 0 1px ' + hair(k) + ';color:' + T.ghost + ';';
      else sty = Dp(k).well(T, r) + 'color:' + T.muted + ';';
      /* today has a second cue besides colour: a ring in the text colour */
      if (x.today && x.kind !== 'now') sty += 'box-shadow:inset 0 0 0 1.5px ' + T.text + ';';
      cells.push('<div style="' + base + sty + '">' + inner + (x.kind === 'now' && !opt.nums ? '<b style="display:block;width:4px;height:4px;border-radius:2px;background:' + c + '"></b>' : '') + '</div>');
    });
    for (let r0 = 0; r0 < cells.length; r0 += 7) h += '<div style="display:flex;flex-direction:row;gap:' + gap + 'px;height:' + fx(ch) + 'px;margin-top:' + (r0 ? gap : 0) + 'px">' + cells.slice(r0, r0 + 7).join('') + '</div>';
    return h + '</div>';
  }
  function calAria(M) { return 'Workout calendar, ' + M.name + ': ' + M.count + (M.count === 1 ? ' workout' : ' workouts') + (M.live ? ', one in progress today' : '') + '.'; }
  let calendarTile = {
    id: 'calendar', title: 'Workout calendar',
    versions: [{
      key: 'A', name: 'Month', sizes: ['S', 'M', 'L'], options: [monthOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, M = monthModel(NT(ctx), o.month), body;
        if (!M) return k.root('ts2-cal-A', 'Workout calendar.', k.head('x-cal', T.training, 'Workout calendar', ''), emptyBody(k, 'No workouts yet', 'Your workouts show here day by day.'));
        let word = M.count === 1 ? 'workout' : 'workouts', none = M.count === 0 && !M.live;
        if (k.size === 'S') {
          body = '<div style="height:100%;display:flex;flex-direction:column;justify-content:space-between">' + '<div style="display:flex;flex-direction:row;align-items:baseline;gap:5px">' + val(k, String(M.count), '', 20) + lab(k, none ? 'workouts yet' : word, T.muted, 12, 600) + '</div>' +
            monthGrid(k, M, k.cw, 88, { gap: 3, maxH: 12 }) + '</div>';
        } else if (k.size === 'M') {
          body = k.split('<div>' + k.big(String(M.count), 30) + k.t(none ? 'No workouts yet' : word, 12, T.muted, 'margin-top:1px') + '</div><div>' +
            (M.last ? rline(k, 'All of ' + M.name, T.muted) : rline(k, M.live ? 'In progress today' : M.thisWeek + ' this week', T.text, 600, M.live ? T.training : null)) + rline(k, 'Your workouts', T.muted) + '</div>',
            '<div style="display:flex;flex-direction:row;justify-content:flex-end">' + monthGrid(k, M, 176, k.bh, { gap: 4, letters: true }) + '</div>', 134);
        } else {
          let liveText = M.live ? (M.liveName && M.liveName.length <= 18 ? M.liveName + ' in progress' : 'Workout in progress') : '';
          body = '<div style="height:100%;display:flex;flex-direction:column">' + '<div style="display:flex;flex-direction:row;align-items:baseline;justify-content:space-between"><div style="display:flex;flex-direction:row;align-items:baseline;gap:6px">' + val(k, String(M.count), '', 28) + lab(k, none ? 'workouts yet' : word, T.muted, 13, 600) + '</div>' + (M.live ? lab(k, esc(liveText), T.text, 12.5, 600) : '') + '</div>' +
            '<div style="margin-top:10px">' + monthGrid(k, M, k.cw, M.rows > 5 ? 190 : 196, { gap: 5, letters: true, nums: 11.5, maxH: 31 }) + '</div>' +
            '<div style="margin-top:auto">' + k.foot('From your workouts', '<span>' + k.swatch(T.training) + 'Workout</span>' + (M.live ? '<span style="display:flex;flex-direction:row;align-items:center;gap:5px"><i style="display:block;width:8px;height:8px;border-radius:3px;box-shadow:inset 0 0 0 1.5px ' + T.training + '"></i>In progress</span>' : '')) + '</div></div>';
        }
        return k.root('ts2-cal-A', calAria(M), k.head('x-cal', T.training, k.size === 'S' ? 'Workouts' : 'Workout calendar', k.size === 'S' ? M.short : k.size === 'L' ? M.name + ' ' + M.y : M.name), body);
      }
    }]
  };

  /* =====================================================================
     6. WEIGH IN: log today's weight in one tap (opens Log weight)
     ===================================================================== */
  function weighModel(N) { return N ? N.weigh : null; }
  function weighBtn(k, label, wide, h) {
    let T = k.T;
    return '<button ' + btnAttrs('weight', label + ', opens Log weight') + ' style="box-sizing:border-box;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:7px;height:' + (h || 40) + 'px;' + (wide ? 'width:100%;' : 'padding:0 16px;') + Dp(k).raised(T.accent, T, 999) + 'color:' + T.onAccent + ';font:700 14px/18px ' + k.fb + ';white-space:nowrap">' + TS2.icon('plus', 17, T.onAccent) + esc(label) + '</button>';
  }
  function weighLine(k, m, W, H) {
    let T = k.T, c = T.accent, v = m.s.map(function (p) { return p.v; }), lo = Math.min.apply(null, v) - 0.3, hi = Math.max.apply(null, v) + 0.3;
    if (!v.length) return '';
    return k.svg(W, H, [c], function (u) {
      let x = function (i) { return 4 + i * (W - 8) / 29; }, y = function (q) { return 4 + (1 - (q - lo) / (hi - lo)) * (H - 8); }, p = '';
      m.s.forEach(function (q, j) { p += (j ? 'L' : 'M') + fx(x(q.i)) + ' ' + fx(y(q.v)); });
      let lastP = m.s[m.s.length - 1];
      return k.wellR(u, 0, 0, W, H, 10) + (m.s.length > 1 ? '<path d="' + p + '" fill="none" stroke="' + mixc(c, T.surface, k.dark ? 0.3 : 0.35) + '" stroke-width="1.75" stroke-linejoin="round"/>' : '') + k.lift(u, k.rC(u, x(lastP.i), y(lastP.v), 4.5, 0));
    });
  }
  function weighWhen(m) { return clkText(m.today ? 'Logged ' + m.last.replace(/^Today, /, '').replace(/^Today$/, 'today') : 'Last ' + m.last); }
  function weighAria(m) { return m ? 'Weigh in. ' + (m.today ? 'Logged today: ' : 'Last weigh-in: ') + wtP(m.lb).n + ' ' + wtP(m.lb).u + ', ' + clkText(m.last) + '.' : 'Weigh in. No weigh-ins yet.'; }
  let weighinTile = {
    id: 'weighin', title: 'Weigh in',
    versions: [{
      key: 'A', name: 'Button', sizes: ['S', 'M'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, m = weighModel(NT(ctx)), body, wp = m && wtP(m.lb);
        let top = !m ? '<div>' + k.t('No weigh-ins yet', 14, T.text, 'font-weight:600') + k.t('Your first one starts the trend.', 12, T.muted, 'margin-top:2px;white-space:normal') + '</div>'
          : '<div>' + k.big(wp.n + k.unit(wp.u, 3), k.size === 'S' ? 26 : 30) + '<div style="display:flex;flex-direction:row;align-items:center;gap:5px;margin-top:2px">' + (m.today ? TS2.icon('check', 14, T.success) : '') + lab(k, esc(weighWhen(m)), m.today ? T.text : T.muted, 12, 500) + '</div></div>';
        let label = m && m.today ? 'Log again' : 'Weigh in';
        if (k.size === 'S') body = k.stack(top + weighBtn(k, label, true, 38));
        else body = '<div style="height:100%;display:flex;flex-direction:row;align-items:center;gap:16px"><div style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:10px">' + top +
          k.t(m ? 'From your scale through Apple Health, or typed in' : 'Type it in, or let your scale send it through Apple Health', 11.5, T.muted, 'white-space:normal;line-height:15px') + '</div><div style="flex:none">' + weighBtn(k, label, false, 44) + '</div></div>';
        return k.root('ts2-weigh-A', weighAria(m), k.head('x-scale', T.accent, 'Weigh in', k.size === 'S' ? '' : m && m.today ? 'Done today' : 'Due today'), body);
      }
    }, {
      key: 'B', name: 'With trend', sizes: ['M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, m = weighModel(NT(ctx)), body, big = k.size === 'L';
        if (!m) body = emptyBody(k, 'No weigh-ins yet', 'Log your first weight and the 30-day trend starts here.', '<div style="margin-top:10px;display:flex;flex-direction:row">' + weighBtn(k, 'Weigh in', false, 40) + '</div>');
        else {
          let wp = wtP(m.lb), chTxt = m.ch == null ? 'One weigh-in in 30 days' : (m.ch < 0 ? 'Down ' : m.ch > 0 ? 'Up ' : 'Level') + (m.ch ? wtP(Math.abs(m.ch)).n + ' ' + wtP(Math.abs(m.ch)).u : '') + ' in 30 days';
          let info = '<div>' + k.big(wp.n + k.unit(wp.u, 3), big ? 36 : 28) + '<div style="display:flex;flex-direction:row;align-items:center;gap:5px;margin-top:2px">' + (m.today ? TS2.icon('check', 14, T.success) : '') + lab(k, esc(weighWhen(m)), m.today ? T.text : T.muted, 12, 500) + '</div></div>';
          let line = m.s.length ? weighLine(k, m, big ? k.cw : k.cw - 142, big ? 104 : 92) : k.t('No weigh-ins in the last 30 days', 11.5, T.muted, 'white-space:normal');
          if (big) body = '<div style="height:100%;display:flex;flex-direction:column">' + info + k.t(esc(chTxt), 12.5, T.text, 'margin-top:8px;font-weight:600') +
            '<div style="flex:1;min-height:0;margin:10px 0 12px;display:flex;flex-direction:row;align-items:flex-end">' + line + '</div>' + weighBtn(k, m.today ? 'Log again' : 'Weigh in', true, 44) + '<div style="margin-top:10px">' + k.foot('Apple Health and your entries', m.goal != null ? k.fact('Goal', goalP(m.goal).n + ' ' + goalP(m.goal).u) : '') + '</div></div>';
          else body = '<div style="height:100%;display:flex;flex-direction:row;gap:14px"><div style="width:128px;flex:none;display:flex;flex-direction:column;justify-content:space-between">' + info + weighBtn(k, m.today ? 'Log again' : 'Weigh in', true, 38) + '</div>' +
            '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">' + k.t(esc(chTxt), 12, T.text, 'font-weight:600') + '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end">' + line + '</div></div></div>';
        }
        return k.root('ts2-weigh-B', weighAria(m), k.head('x-scale', T.accent, 'Weigh in', '30 days'), body);
      }
    }]
  };

  /* =====================================================================
     7. GOAL DATE: when you reach your weight goal at this pace (the same pace the Progress tab uses)
     ===================================================================== */
  let MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function etaModel(N) { return N ? N.eta : { kind: 'nogoal' }; }
  function etaDate(E) { return MON[E.date.getMonth()] + ' ' + E.date.getDate(); }
  function etaWeeks(E) { let w = Math.round(E.days / 7); return E.days < 14 ? E.days + (E.days === 1 ? ' day' : ' days') : w + ' weeks'; }
  function etaAria(E) {
    if (E.kind === 'nogoal') return 'Goal date: no goal weight set.';
    let g = goalP(E.goal);
    if (E.kind === 'none') return 'Goal date: no trend yet.';
    if (E.kind === 'away') return 'Goal date: at this pace you are moving away from ' + g.n + ' ' + g.u + '.';
    if (E.kind === 'done') return 'Goal date: you are at your goal of ' + g.n + ' ' + g.u + '.';
    return 'Goal date ' + etaDate(E) + ', ' + E.date.getFullYear() + ', in about ' + etaWeeks(E) + ' at your 30-day pace.';
  }
  function awayWords(E, short) { let c = wtP(Math.abs(E.ch)), dir = E.ch >= 0 ? 'Up ' : 'Down '; return dir + c.n + ' ' + c.u + ' in 30 days' + (short ? ', so no date.' : '. At this pace there is no date to show; it comes back when the trend turns toward your goal.'); }
  function etaMsg(k, E) {
    if (E.kind === 'nogoal') return emptyBody(k, 'No goal weight yet', k.size === 'S' ? 'Set one in Settings, Goals.' : 'Set a goal weight in Settings, under Goals, and the date you reach it at this pace shows here.');
    let g = goalP(E.goal);
    if (E.kind === 'none') return emptyBody(k, 'No trend yet', k.size === 'S' ? 'Weigh in for 2 weeks and the date shows here.' : 'Weigh in a few times over 2 weeks. The date shows once there is a trend to go on.');
    if (E.kind === 'away') return emptyBody(k, 'Moving away from ' + g.n + ' ' + g.u, awayWords(E, k.size === 'S'));
    return emptyBody(k, 'At your goal', 'You reached ' + g.n + ' ' + g.u + '. Set a new goal in Settings.');
  }
  function etaArc(k, E, W, H) {
    let T = k.T, c = T.accent, cx = W / 2, r = Math.min(W / 2 - 8, H - 8), cy = r + 4;
    return k.svg(W, H, [c], function (u) {
      return '<path d="' + arcPath(cx, cy, r, 0, 1) + '" fill="none" stroke="' + k.well + '" stroke-width="10" stroke-linecap="round" filter="url(#' + u + '-sink)"/>' +
        k.lift(u, '<path d="' + arcPath(cx, cy, r, 0, Math.max(0.03, Math.min(1, E.frac))) + '" fill="none" stroke="url(#' + u + '-g-0)" stroke-width="10" stroke-linecap="round"/>');
    });
  }
  function etaPath(k, E, W, H) {
    let T = k.T, c = T.accent, s = E.s, n = s.length, lastP = s[n - 1], tot = 30 + E.days, vs = s.map(function (p) { return p.v; });
    let lo = Math.min(E.goal, Math.min.apply(null, vs)) - 0.6, hi = Math.max(E.goal, Math.max.apply(null, vs)) + 0.4, ph = H - 16;
    return k.svg(W, H, [c], function (u) {
      let x = function (i) { return 4 + i * (W - 10) / (tot - 1); }, y = function (v) { return 4 + (1 - (v - lo) / (hi - lo)) * (ph - 8); };
      let out = k.wellR(u, 0, 0, W, ph, 10), p = '', gy = y(E.goal);
      out += '<path d="M6 ' + fx(gy) + 'H' + fx(W - 6) + '" stroke="' + T.ghost + '" stroke-width="1" stroke-dasharray="3 3"/>';
      s.forEach(function (q, i) { p += (i ? 'L' : 'M') + fx(x(q.i)) + ' ' + fx(y(q.v)); });
      out += '<path d="' + p + '" fill="none" stroke="' + mixc(c, T.surface, k.dark ? 0.3 : 0.35) + '" stroke-width="1.75" stroke-linejoin="round"/>';
      out += '<path d="M' + fx(x(lastP.i)) + ' ' + fx(y(lastP.v)) + 'L' + fx(x(tot - 1)) + ' ' + fx(gy) + '" stroke="' + c + '" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round" fill="none"/>';
      out += k.lift(u, k.rC(u, x(lastP.i), y(lastP.v), 4.5, 0) + k.rC(u, x(tot - 1), gy, 6, 0)) + '<circle cx="' + fx(x(tot - 1)) + '" cy="' + fx(gy) + '" r="2.2" fill="' + T.surface + '"/>';
      let tx = x(29), mid = tx > 70 && W - tx > 70;
      out += k.st(4, H - 2, E.from) + (mid ? k.st(tx, H - 2, 'Today', 'middle', { fill: T.text, w: 600 }) : '') + k.st(W - 2, H - 2, etaDate(E), 'end', { fill: T.text, w: 600 });
      return out;
    });
  }
  /* the 30-day line against the goal, with no projection, for when the trend runs away from the goal */
  function etaAwayPath(k, E, W, H) {
    let T = k.T, c = T.accent, s = E.s, vs = s.map(function (p) { return p.v; }), lo = Math.min(E.goal, Math.min.apply(null, vs)) - 0.6, hi = Math.max(E.goal, Math.max.apply(null, vs)) + 0.4, ph = H - 16;
    return k.svg(W, H, [c], function (u) {
      let x = function (i) { return 6 + i * (W - 14) / 29; }, y = function (v) { return 4 + (1 - (v - lo) / (hi - lo)) * (ph - 8); };
      let out = k.wellR(u, 0, 0, W, ph, 10), p = '', gy = y(E.goal), lastP = s[s.length - 1];
      out += '<path d="M6 ' + fx(gy) + 'H' + fx(W - 6) + '" stroke="' + T.ghost + '" stroke-width="1" stroke-dasharray="3 3"/>';
      s.forEach(function (q, i) { p += (i ? 'L' : 'M') + fx(x(q.i)) + ' ' + fx(y(q.v)); });
      out += '<path d="' + p + '" fill="none" stroke="' + c + '" stroke-width="1.75" stroke-linejoin="round"/>';
      out += k.lift(u, k.rC(u, x(lastP.i), y(lastP.v), 4.5, 0)) + k.st(10, gy < 16 ? gy + 13 : gy - 5, 'Goal');
      out += k.st(4, H - 2, '30 days ago') + k.st(W - 2, H - 2, 'Today', 'end', { fill: T.text, w: 600 });
      return out;
    });
  }
  let etaTile = {
    id: 'eta', title: 'Goal date',
    versions: [{
      key: 'A', name: 'Countdown', sizes: ['S', 'M'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, E = etaModel(NT(ctx)), body, g = E.kind === 'nogoal' ? null : goalP(E.goal);
        if (E.kind !== 'on') body = etaMsg(k, E);
        else if (k.size === 'S') body = k.stack('<div>' + k.big(etaDate(E), 26) + k.t(E.date.getFullYear() + ' · in ' + etaWeeks(E), 12, T.muted, 'margin-top:1px') + '</div>' +
          '<div>' + bar(k, E.frac, T.accent, 8) + '<div style="display:flex;flex-direction:row;justify-content:space-between;margin-top:5px">' + lab(k, Math.round(E.frac * 100) + '% there', T.text, 11.5) + lab(k, esc(g.n + ' ' + g.u), T.muted, 11.5, 500) + '</div></div>');
        else {
          let left = wtP(Math.abs(E.lb - E.goal)), wk = wtP(E.weekly);
          body = k.split('<div>' + k.big(etaDate(E), 30) + k.t(E.date.getFullYear() + ' · in about ' + etaWeeks(E), 12, T.muted, 'margin-top:1px') + '</div><div>' + rline(k, left.n + ' ' + left.u + ' to go', T.text, 600) + k.t('At ' + wk.n + ' ' + wk.u + ' a week, your 30-day pace', 12, T.muted, 'white-space:normal;line-height:15px;margin-top:2px') + '</div>',
            '<div style="position:relative;display:flex;flex-direction:row;justify-content:center">' + etaArc(k, E, 150, 84) + '<div style="position:absolute;left:0;right:0;top:44px;text-align:center">' + val(k, Math.round(E.frac * 100) + '%', '', 20) + k.t('there', 11, T.muted, 'text-align:center') + '</div></div>', 164);
        }
        return k.root('ts2-eta-A', etaAria(E), k.head('target', T.accent, 'Goal date', k.size === 'S' || !g ? '' : 'Goal ' + g.n + ' ' + g.u), body);
      }
    }, {
      key: 'B', name: 'Path', sizes: ['M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, E = etaModel(NT(ctx)), body, g = E.kind === 'nogoal' ? null : goalP(E.goal), big = k.size === 'L';
        if (E.kind === 'away') {
          let aw = k.t('Moving away from ' + esc(g.n + ' ' + g.u), 14, T.text, 'font-weight:600;white-space:normal');
          if (big) body = '<div style="height:100%;display:flex;flex-direction:column">' + aw + k.t(esc(awayWords(E, false)), 12.5, T.muted, 'white-space:normal;line-height:17px;margin-top:4px') +
            '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:12px 0 10px">' + etaAwayPath(k, E, k.cw, 136) + '</div>' + k.foot('Your 30-day trend', k.fact('Now', wtP(E.lb).n) + k.fact('Goal', g.n + ' ' + g.u)) + '</div>';
          else body = k.split('<div>' + aw + k.t(esc(awayWords(E, true)), 12.5, T.muted, 'white-space:normal;line-height:17px;margin-top:4px') + '</div>', etaAwayPath(k, E, k.cw - 156, k.bh), 140);
        }
        else if (E.kind !== 'on') body = etaMsg(k, E);
        else if (big) body = '<div style="height:100%;display:flex;flex-direction:column"><div>' + k.big(etaDate(E) + k.unit(String(E.date.getFullYear()), 6), 36) + k.t('In about ' + etaWeeks(E) + ', at ' + wtP(E.weekly).n + ' ' + wtP(E.weekly).u + ' a week', 12.5, T.muted, 'margin-top:2px') + '</div>' +
          '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:12px 0 10px">' + etaPath(k, E, k.cw, 150) + '</div>' + k.foot('Your 30-day pace', k.fact('Now', wtP(E.lb).n) + k.fact('Goal', g.n + ' ' + g.u)) + '</div>';
        else body = k.split('<div>' + k.big(etaDate(E), 28) + k.t(E.date.getFullYear() + ' · in ' + etaWeeks(E), 12, T.muted, 'margin-top:1px') + '</div><div>' + rline(k, wtP(Math.abs(E.lb - E.goal)).n + ' ' + g.u + ' to go', T.text, 600) + rline(k, 'Dashed: this pace', T.muted) + '</div>', etaPath(k, E, k.cw - 140, k.bh), 124);
        return k.root('ts2-eta-B', etaAria(E), k.head('target', T.accent, 'Goal date', g ? 'Goal ' + g.n + ' ' + g.u : ''), body);
      }
    }]
  };

  /* =====================================================================
     8. OURA READINESS: a Ring style beside Number and week. (The app keeps only Oura's score, so there are no contributors.)
     ===================================================================== */
  function readyRing(k, r, W) {
    let T = k.T, c = T.recovery, cx = W / 2, rr = W / 2 - 8;
    return k.svg(W, W, [c], function (u) {
      return '<circle cx="' + fx(cx) + '" cy="' + fx(cx) + '" r="' + fx(rr) + '" fill="none" stroke="' + k.well + '" stroke-width="10" filter="url(#' + u + '-sink)"/>' +
        k.lift(u, '<path d="' + ringPath(cx, cx, rr, Math.max(0.01, r.value / 100)) + '" fill="none" stroke="' + (r.stale ? mixc(c, T.surface, 0.45) : 'url(#' + u + '-g-0)') + '" stroke-width="10" stroke-linecap="round"/>');
    });
  }
  function readyAt(r) { return r.checked ? clkText(r.checked) : null; }
  function readyCap(r) { let at = readyAt(r); return r.stale ? 'Today’s shows once your ring syncs' : at ? 'From your ring · checked ' + at : 'From your ring'; }
  function readyAria(r) { return r ? 'Oura Readiness ' + r.value + ' of 100, ' + (r.stale ? 'yesterday’s reading' : 'this morning') + '. Oura’s own number, not in your Insight Score.' : 'Oura Readiness: no ring connected.'; }
  let readinessRing = {
    key: 'B', name: 'Ring', sizes: ['S', 'M'],
    render: function (o, ctx) {
      let k = kit(o, ctx), T = k.T, r = ctx.data.readiness, body;
      if (!r) body = emptyBody(k, 'No ring connected', 'Oura’s Readiness shows here when an Oura ring is connected.');
      else {
        let at = readyAt(r), num2 = '<div style="position:absolute;left:0;top:0;right:0;bottom:0;' + center('flex-direction:column') + '">' + val(k, String(r.value), '', k.size === 'S' ? 26 : 28, r.stale ? T.muted : T.text) + '</div>';
        if (k.size === 'S') body = '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:space-between"><div style="position:relative;width:84px;height:84px">' + readyRing(k, r, 84) + num2 + '</div>' + k.t(esc(r.stale ? 'Not in yet today' : at ? 'Checked ' + at : 'From your ring'), 11.5, T.muted) + '</div>';
        else body = '<div style="height:100%;display:flex;flex-direction:row;align-items:center;gap:18px"><div style="position:relative;width:100px;height:100px;flex:none">' + readyRing(k, r, 100) + num2 + '</div>' +
          '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px">' + k.t(esc(r.stale ? 'Yesterday’s reading' : 'Readiness this morning'), 14, T.text, 'font-weight:600') + k.t(esc(readyCap(r)), 12.5, r.stale ? T.text : T.muted, 'white-space:normal;line-height:16px;font-weight:' + (r.stale ? 600 : 500)) + k.t('Oura’s own number, not in your Insight Score', 11.5, T.muted, 'white-space:normal;line-height:15px;margin-top:2px') + '</div></div>';
      }
      return k.root('ts2-ready-B', readyAria(r), k.head('ring', T.recovery, 'Oura Readiness', k.size === 'S' || !r ? '' : (r.stale ? 'Yesterday' : 'This morning')), body);
    }
  };
  if (KR.readiness && !KR.readiness.versions.some(function (v) { return v.key === 'B'; })) KR.readiness.versions.push(readinessRing);

  /* =====================================================================
     9. HEART RATE TODAY: today's range and average (Apple Watch, through Apple Health)
     ===================================================================== */
  function hrModel(N) { return N ? N.heart : null; }
  function hrAria(H) { return H ? 'Heart rate today ' + H.lo + ' to ' + H.hi + ' beats per minute, average ' + H.avg + ', from Apple Health.' : 'Heart rate today: no readings yet.'; }
  function hrAt(h) { let c = clock(h); return / [AP]M$/.test(c) ? c.replace(':00', '') : c; }
  function hrTimes(H) { return H.loAt != null && H.hiAt != null ? 'Low at ' + hrAt(H.loAt) + ' · high at ' + hrAt(H.hiAt) : ''; }
  function hrEmpty(k) { return emptyBody(k, 'No heart rate yet today', k.size === 'S' ? 'Wear your Apple Watch and it shows here.' : 'Wear your Apple Watch and today’s range and average show here, through Apple Health.'); }
  function hrRange(k, H, W, labels) {
    let T = k.T, c = T.recovery, a = 40, b = 180, x = function (v) { return 6 + (Math.max(a, Math.min(b, v)) - a) / (b - a) * (W - 12); }, h = labels ? 40 : 18;
    return k.svg(W, h, [c], function (u) {
      let out = k.wellR(u, 0, 2, W, 14, 7);
      out += k.lift(u, k.rR(u, x(H.lo) - 6, 2, x(H.hi) - x(H.lo) + 12, 14, 7, 0));
      out += '<rect x="' + fx(x(H.avg) - 1.5) + '" y="0" width="3" height="18" rx="1.5" fill="' + T.text + '"/>';
      if (labels) out += k.st(Math.max(0, x(H.lo) - 6), 34, 'Low ' + H.lo, 'start', { fill: T.text, w: 600 }) + k.st(Math.min(W, x(H.hi) + 6), 34, 'High ' + H.hi, 'end', { fill: T.text, w: 600 });
      return out;
    });
  }
  function hrDay(k, H, W, Hh) {
    let T = k.T, c = T.recovery, a = 40, b = 160, ph = Hh - 16, pitch = (W - 4) / 24, bw = Math.min(7, pitch * 0.55), hours = H.hours || [];
    let y = function (v) { return 4 + (1 - (Math.max(a, Math.min(v, b)) - a) / (b - a)) * (ph - 8); };
    return k.svg(W, Hh, [c, mixc(c, T.surface, k.dark ? 0.4 : 0.45)], function (u) {
      let out = k.wellR(u, 0, 0, W, ph, 10), caps = '';
      for (let i = 0; i < 24; i++) {
        let cx = 2 + i * pitch + pitch / 2, hr = hours[i];
        if (hr) caps += k.rR(u, cx - bw / 2, y(hr[1]), bw, Math.max(bw, y(hr[0]) - y(hr[1])), bw / 2, i === H.hiAt ? 0 : 1);
        else out += '<circle cx="' + fx(cx) + '" cy="' + fx(ph / 2) + '" r="1.3" fill="' + T.ghost + '"/>';
      }
      out += '<path d="M6 ' + fx(y(H.avg)) + 'H' + fx(W - 6) + '" stroke="' + T.text + '" stroke-opacity=".55" stroke-width="1" stroke-dasharray="3 3"/>';
      let nowX = 2 + H.nowH * pitch, labels = [0, 6, 12, 18].filter(function (h) { return 2 + h * pitch + pitch / 2 < nowX - 40 || nowX > W - 40; });
      labels.forEach(function (h) { out += k.st(2 + h * pitch + pitch / 2, Hh - 2, KR.hourLabel(h, true), h ? 'middle' : 'start'); });
      out += k.st(W - 2, Hh - 2, 'Now ' + clock(H.nowH).replace(/ (AM|PM)$/, ''), 'end', { fill: T.text, w: 600 });
      return out + k.lift(u, caps);
    });
  }
  function hrRest(H) { return H.rest != null ? 'Resting ' + H.rest + (H.restSrc ? ' · ' + H.restSrc : '') : 'Apple Watch · Apple Health'; }
  let heartTile = {
    id: 'heart', title: 'Heart rate today',
    versions: [{
      key: 'A', name: 'Range', sizes: ['S', 'M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, H = hrModel(NT(ctx)), body;
        if (!H) body = hrEmpty(k);
        else if (k.size === 'S') body = k.stack('<div>' + k.big(H.lo + NDASH + H.hi, 26) + k.t('bpm · average ' + H.avg, 12, T.muted, 'margin-top:1px') + '</div>' + hrRange(k, H, k.cw, false) + k.t('Apple Health · today', 11, T.muted));
        else if (k.size === 'M') body = k.split('<div>' + k.big(H.lo + NDASH + H.hi, 28) + k.t('bpm today', 12, T.muted, 'margin-top:1px') + '</div><div>' + rline(k, 'Average ' + H.avg + ' bpm', T.text, 600) + rline(k, esc(hrRest(H)), T.muted) + '</div>',
          '<div>' + hrRange(k, H, k.cw - 150, true) + (hrTimes(H) ? '<div style="margin-top:6px">' + lab(k, hrTimes(H), T.muted, 11, 500) + '</div>' : '') + '</div>', 134);
        else body = '<div style="height:100%;display:flex;flex-direction:column"><div>' + k.big(H.lo + NDASH + H.hi + k.unit('bpm', 6), 36) + k.t('Average ' + H.avg + ' bpm' + (H.rest != null ? ' · resting ' + H.rest + (H.restSrc ? ' from ' + esc(H.restSrc) : '') : ''), 12.5, T.muted, 'margin-top:2px') + '</div>' +
          '<div style="margin-top:14px">' + hrRange(k, H, k.cw, true) + '</div><div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:8px 0 10px">' + (H.hours ? hrDay(k, H, k.cw, 104) : '') + '</div>' + k.foot('Apple Watch · Apple Health', H.loAt != null && H.hiAt != null ? k.fact('Low at', hrAt(H.loAt)) + k.fact('High at', hrAt(H.hiAt)) : '') + '</div>';
        return k.root('ts2-hr-A', hrAria(H), k.head('pulse', T.recovery, 'Heart rate today', k.size === 'S' || !H ? '' : 'Apple Health'), body);
      }
    }, {
      key: 'B', name: 'Through the day', sizes: ['M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, H = hrModel(NT(ctx)), body, big = k.size === 'L';
        if (!H) body = hrEmpty(k);
        else if (!H.hours) body = emptyBody(k, H.lo + NDASH + H.hi + ' bpm today, average ' + H.avg, 'Hour by hour shows once Apple Health shares today’s readings by the hour.');
        else if (big) body = '<div style="height:100%;display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;align-items:flex-end;justify-content:space-between"><div>' + k.big(H.lo + NDASH + H.hi + k.unit('bpm', 6), 34) + k.t('Each bar is one hour, low to high', 12.5, T.muted, 'margin-top:2px') + '</div>' + '<div style="display:flex;flex-direction:column;align-items:flex-end">' + val(k, String(H.avg), '', 22) + k.t('average', 11.5, T.muted) + '</div></div>' +
          '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:12px 0 10px">' + hrDay(k, H, k.cw, 160) + '</div>' + k.foot('Apple Watch · Apple Health', '<span style="display:flex;flex-direction:row;align-items:center;gap:5px"><svg width="14" height="2" aria-hidden="true"><path d="M0 1H14" stroke="' + T.text + '" stroke-opacity=".55" stroke-dasharray="3 3"/></svg>Average</span>') + '</div>';
        else body = '<div style="height:100%;display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;align-items:baseline;gap:8px">' + val(k, H.lo + NDASH + H.hi, 'bpm', 20) + lab(k, '· average ' + H.avg, T.muted, 12, 500) + '</div><div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin-top:6px">' + hrDay(k, H, k.cw, 86) + '</div></div>';
        return k.root('ts2-hr-B', hrAria(H), k.head('pulse', T.recovery, 'Heart rate today', H ? 'Apple Health' : ''), body);
      }
    }]
  };

  /* =====================================================================
     10. BEDTIME: when you fell asleep and woke, night by night
     ===================================================================== */
  function bedModel(N) { return N ? N.bed : null; }
  function bedAria(B) { return B ? 'Bedtime. Fell asleep around ' + minClock(B.fell) + ' and woke around ' + minClock(B.wake) + ' on average, ' + B.n + ' of 7 nights' + (B.lastMiss ? '; no record last night' : '') + '. From ' + B.src + '.' : 'Bedtime: no nights recorded yet.'; }
  function bedEmpty(k) { return emptyBody(k, 'No nights yet', k.size === 'S' ? 'Sleep with your ring or watch on.' : 'Sleep with your Oura ring or Apple Watch on, and when you fell asleep and woke shows here.'); }
  function bedLanes(k, B, W, Hh, opt) {
    let T = k.T, c = T.sleep, a = -150, b = 510, gut = opt.gutter || 0, cw = W - gut - (opt.right ? opt.right + 10 : 0), ax = opt.axis ? 16 : 0, rows = 7, gap = opt.gap, rh = (Hh - ax - gap * (rows - 1)) / rows;
    let x = function (m) { return gut + (Math.max(a, Math.min(b, m)) - a) / (b - a) * cw; };
    return k.svg(W, Hh, [c, mixc(c, T.surface, k.dark ? 0.42 : 0.48)], function (u) {
      let out = '', caps = '';
      B.nights.forEach(function (nt, i) {
        let y = i * (rh + gap), lastN = i === 6;
        out += k.wellR(u, gut, y, cw, rh, rh / 2);
        if (gut) out += k.st(0, y + rh / 2 + 4, nt.day, 'start', lastN ? { fill: T.text, w: 600 } : null);
        if (nt.miss) out += k.st(gut + cw / 2, y + rh / 2 + 4, 'No data', 'middle', { px: Math.min(11, Math.max(8, rh - 1)) });
        else caps += k.rR(u, x(nt.fell), y, Math.max(rh, x(nt.wake) - x(nt.fell)), rh, rh / 2, lastN ? 0 : 1);
        if (opt.right && !nt.miss) out += k.st(W, y + rh / 2 + 4, minClock(nt.fell) + ' ' + NDASH + ' ' + minClock(nt.wake), 'end', lastN ? { fill: T.text, w: 600 } : null);
      });
      if (opt.axis) [-120, 0, 120, 240, 360, 480].forEach(function (m) { out += k.st(x(m), Hh - 2, KR.hourLabel(m / 60 + 24, true), 'middle'); });
      return out + k.lift(u, caps);
    });
  }
  let bedtimeTile = {
    id: 'bedtime', title: 'Bedtime',
    versions: [{
      key: 'A', name: 'Nights', sizes: ['M', 'L'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, B = bedModel(NT(ctx)), body, big = k.size === 'L';
        if (!B) body = bedEmpty(k);
        else if (big) body = '<div style="height:100%;display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;gap:22px">' +
            '<div>' + k.t('Fell asleep', 11.5, T.muted) + '<div style="margin-top:2px">' + val(k, minClock(B.fell), '', 24) + '</div></div><div>' + k.t('Woke', 11.5, T.muted) + '<div style="margin-top:2px">' + val(k, minClock(B.wake), '', 24) + '</div></div></div>' +
            '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin:12px 0 10px">' + bedLanes(k, B, k.cw, 168, { gutter: 34, right: 132, gap: 6, axis: true }) + '</div>' + k.foot(B.src + ' · averages of ' + B.n + (B.n === 1 ? ' night' : ' nights'), k.fact('Most nights within', B.spread + ' min')) + '</div>';
        else body = '<div style="height:100%;display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;gap:16px;align-items:baseline">' + lab(k, 'Asleep ' + minClock(B.fell), T.text, 13, 600) + lab(k, 'Woke ' + minClock(B.wake), T.text, 13, 600) + lab(k, 'avg', T.muted, 12, 500) + '</div>' +
            '<div style="flex:1;min-height:0;display:flex;flex-direction:row;align-items:flex-end;margin-top:8px">' + bedLanes(k, B, k.cw, 92, { gap: 3, axis: true }) + '</div></div>';
        return k.root('ts2-bed-A', bedAria(B), k.head('bed', T.sleep, 'Bedtime', B ? 'Last 7 nights' : ''), body);
      }
    }, {
      key: 'B', name: 'Times', sizes: ['S', 'M'],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, B = bedModel(NT(ctx)), body;
        if (!B) body = bedEmpty(k);
        else if (k.size === 'S') body = '<div style="height:100%;display:flex;flex-direction:column;justify-content:space-between">' +
            '<div>' + k.t('Fell asleep', 11.5, T.muted) + val(k, minClock(B.fell), '', 20) + '</div><div>' + k.t('Woke', 11.5, T.muted) + val(k, minClock(B.wake), '', 20) + '</div>' + k.t('Averages · ' + esc(B.src), 11, T.muted) + '</div>';
        else body = '<div style="height:100%;display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;gap:8px">' +
            plate(k, k.t('Fell asleep', 11.5, T.muted) + '<div style="margin-top:2px">' + val(k, minClock(B.fell), '', 22) + '</div>', 'flex:1;padding:9px 12px') + plate(k, k.t('Woke', 11.5, T.muted) + '<div style="margin-top:2px">' + val(k, minClock(B.wake), '', 22) + '</div>', 'flex:1;padding:9px 12px') + '</div>' +
            '<div style="margin-top:auto;display:flex;flex-direction:column;gap:2px">' + rline(k, 'Most nights within ' + B.spread + ' min of these', T.text, 600) + rline(k, 'Averages of ' + B.n + (B.n === 1 ? ' night' : ' nights') + ' · ' + esc(B.src) + (B.lastMiss ? ' · none last night' : ''), T.muted) + '</div></div>';
        return k.root('ts2-bed-B', bedAria(B), k.head('bed', T.sleep, 'Bedtime', k.size === 'S' || !B ? '' : 'Last 7 nights'), body);
      }
    }]
  };

  /* =====================================================================
     11. QUICK ACTIONS: log water, a meal or weight, or start a workout, each in one tap
     ===================================================================== */
  let ACT_CH = [['water', 'Water'], ['meal', 'Meal'], ['weight', 'Weight'], ['workout', 'Workout'], ['routine', 'Routine item'], ['photo', 'Photo']];
  let ACT_DEF = 'water,meal,weight,workout';
  function actOpt() { return { id: 'pick', label: 'Buttons', multi: true, min: 1, max: 4, choices: ACT_CH, def: ACT_DEF }; }
  function actModel(id, T, N) {
    let A = N ? N.actions : { water: { l: 0, goal: 0, unit: 'oz' }, meal: null, weighedToday: false, workout: { active: null, next: null }, routine: null };
    let wp = waterP(A.water.l, A.water.unit), wg = waterP(A.water.goal, A.water.unit), meal = A.meal ? A.meal.toLowerCase() : 'a meal';
    switch (id) {
      case 'water': return { l: 'Water', icon: 'water', c: T.water, sub: wp.n + ' of ' + wg.n + ' ' + wg.u, aria: 'Log water' };
      case 'meal': return { l: 'Meal', icon: 'x-meal', c: T.food, sub: 'Log ' + meal, aria: 'Log ' + meal };
      case 'weight': return { l: 'Weight', icon: 'x-scale', c: T.accent, sub: A.weighedToday ? 'Logged today' : 'Not yet today', aria: 'Log weight' };
      case 'workout': { let a = A.workout.active, nx = A.workout.next; return { l: 'Workout', icon: 'x-workouts', c: T.training, sub: a ? 'Resume ' + a : nx ? 'Start ' + nx : 'Start a workout', aria: a ? 'Resume ' + a : nx ? 'Start ' + nx : 'Start a workout' }; }
      case 'routine': return { l: 'Routine', icon: 'routine', c: T.sleep, sub: A.routine || 'Open Routines', aria: A.routine ? 'Open your next routine item, ' + A.routine : 'Open Routines' };
      case 'photo': return { l: 'Photo', icon: 'x-camera', c: T.accent2, sub: 'Progress photo', aria: 'Take a progress photo' };
    }
    return { l: id, icon: 'plus', c: T.accent, sub: '', aria: id };
  }
  function actBtn(k, id, A, css, inner) {
    return '<button ' + btnAttrs(id, A.aria) + ' style="box-sizing:border-box;min-width:0;' + Dp(k).plate(k.T, 14) + (css || '') + '">' + inner + '</button>';
  }
  function actIcon(k, A, sz) { let T = k.T; return '<div style="flex:none;width:' + sz + 'px;height:' + sz + 'px;' + center() + Dp(k).raised(A.c, T, 999) + '">' + TS2.icon(A.icon, Math.round(sz * 0.55), T.onAccent) + '</div>'; }
  function actAria(L) { return 'Quick actions: ' + L.map(function (A) { return A.aria; }).join(', '); }
  let actionsTile = {
    id: 'actions', title: 'Quick actions',
    versions: [{
      key: 'A', name: 'Buttons', sizes: ['S', 'M', 'L'], options: [actOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, N = NT(ctx), ids = picks(o.pick, ACT_CH, ACT_DEF, 1, 4), n = ids.length, body, gap = 8;
        let L = ids.map(function (id) { return actModel(id, T, N); });
        if (k.size === 'S') {
          if (n === 4) {
            let cell = function (i) { let A = L[i]; return actBtn(k, ids[i], A, 'flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px', actIcon(k, A, 26) + lab(k, esc(A.l), T.text, 12, 600)); };
            body = '<div style="display:flex;flex-direction:column;gap:' + gap + 'px;height:100%">' + [0, 2].map(function (r) { return '<div style="flex:1;display:flex;flex-direction:row;gap:' + gap + 'px">' + cell(r) + cell(r + 1) + '</div>'; }).join('') + '</div>';
          } else body = '<div style="display:flex;flex-direction:column;gap:' + gap + 'px;height:100%">' + ids.map(function (id, i) { let A = L[i]; return actBtn(k, id, A, 'flex:1;display:flex;flex-direction:row;align-items:center;gap:10px;padding:0 12px', actIcon(k, A, n === 1 ? 34 : 26) + lab(k, esc(A.l), T.text, n === 1 ? 15 : 13, 600)); }).join('') + '</div>';
        } else if (k.size === 'M') {
          body = '<div style="display:flex;flex-direction:row;gap:' + gap + 'px;height:100%">' + ids.map(function (id, i) { let A = L[i];
            return actBtn(k, id, A, 'flex:1;display:flex;flex-direction:column;align-items:' + (n > 2 ? 'center' : 'flex-start') + ';justify-content:space-between;padding:12px ' + (n > 3 ? 6 : 12) + 'px 10px;text-align:' + (n > 2 ? 'center' : 'left'), actIcon(k, A, n > 3 ? 34 : 38) +
              '<div style="min-width:0;max-width:100%">' + lab(k, esc(A.l), T.text, 13, 600) + (n <= 2 ? k.t(esc(A.sub), 11.5, T.muted, 'margin-top:1px;white-space:normal;line-height:14px') : '') + '</div>'); }).join('') + '</div>';
        } else {
          let cols = n === 1 ? 1 : 2, rows = Math.ceil(n / cols), rowsHtml = '';
          for (let r = 0; r < rows; r++) rowsHtml += '<div style="flex:1;display:flex;flex-direction:row;gap:' + gap + 'px">' + ids.slice(r * cols, r * cols + cols).map(function (id, j) { let A = L[r * cols + j];
            return actBtn(k, id, A, 'flex:1;display:flex;flex-direction:column;justify-content:space-between;padding:14px', actIcon(k, A, 40) + '<div style="min-width:0">' + lab(k, esc(A.l), T.text, 15, 700) + k.t(esc(A.sub), 12, T.muted, 'margin-top:2px;white-space:normal;line-height:15px') + '</div>'); }).join('') + (cols === 2 && n % 2 && r === rows - 1 ? '<div style="flex:1"></div>' : '') + '</div>';
          body = '<div style="display:flex;flex-direction:column;gap:' + gap + 'px;height:100%">' + rowsHtml + '</div>';
        }
        return k.root('ts2-act-A', actAria(L), k.head('x-bolt', T.accent, 'Quick actions', ''), body);
      }
    }, {
      key: 'B', name: 'Row', sizes: ['M'], options: [actOpt()],
      render: function (o, ctx) {
        let k = kit(o, ctx), T = k.T, N = NT(ctx), ids = picks(o.pick, ACT_CH, ACT_DEF, 1, 4), L = ids.map(function (id) { return actModel(id, T, N); });
        let body = '<div style="height:100%;display:flex;flex-direction:row;align-items:center;justify-content:space-around">' + ids.map(function (id, i) { let A = L[i];
          return '<button ' + btnAttrs(id, A.aria) + ' style="box-sizing:border-box;width:' + fx(Math.min(78, k.cw / ids.length)) + 'px;display:flex;flex-direction:column;align-items:center;gap:7px">' + actIcon(k, A, 52) + lab(k, esc(A.l), T.text, 12.5, 600) + '</button>'; }).join('') + '</div>';
        return k.root('ts2-act-B', actAria(L), k.head('x-bolt', T.accent, 'Quick actions', ''), body);
      }
    }]
  };

  let NEW = [pinnedTile, streaksTile, compareTile, vo2Tile, calendarTile, weighinTile, etaTile, heartTile, bedtimeTile, actionsTile];
  TS2.tiles.push.apply(TS2.tiles, NEW);
}
