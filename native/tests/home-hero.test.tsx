import { heroLayout } from '../src/features/home/hero/layout';
import { CHANGE, ENT, GLINT, HeroMotion, SWEEP, lookOf, shiftLook } from '../src/features/home/hero/motion';
import { canGo, swipeDir, swipeDrag, swipeLean, swipeTarget } from '../src/features/home/hero/day-swipe';
import { layerFor, pagerDrag, pagerGo, pagerRest, pagerTo, pagerVisit, put, restStrip, shiftPose, slideLean, type Pager } from '../src/features/home/hero/day-pager';
import { heroView, type HeroDayIn, type HeroInput } from '../src/features/home/hero/model';
import { HERO_DEFAULT_GOALS, heroInput, lastWeek, trainingMinutes } from '../src/features/home/hero/data';
import { MAP_DEFAULTS, readMapPrefs } from '../src/features/home/hero/prefs';
import { backdropPaths } from '../src/features/home/hero/backdrop';
import { dayAt, dayGeometry, weekArcY } from '../src/features/home/hero/week';
import { amountOf, ink, kindOf, ratio, ridgeColors, ridgeScene, staticRidgeState, tokens } from '../src/features/home/hero/ridge-scene';
import { stepSprings } from '../src/features/home/hero/ridge';
import { skyTokens } from '../src/features/home/hero/tones';
import { createTheme } from '../src/design/tokens';

const NOW = new Date(2026, 10, 22, 14, 0);
const week = (today: HeroDayIn): HeroDayIn[] =>
  [...Array.from({ length: 6 }, () => ({ trainMin: 45, kcal: 2000, sleepMin: 450 })), today];
const input = (today: HeroDayIn = { trainMin: 24, kcal: 1364, sleepMin: 413 }, extra: Partial<HeroInput> = {}): HeroInput =>
  ({ now: NOW, days: week(today), goals: { kcal: 2200, trainMin: 60, sleepMin: 480 }, energy: 'kcal', hide: false, ...extra });

describe('the hero numbers', () => {
  test('today reads as the mockup: real values on the arcs, goals under the caps, the day score', () => {
    const v = heroView(input());
    expect(v.caption).toBe('Today');
    expect(v.pct).toBe(63);
    expect(v.pillars.map(p => p.arc.map(x => x[0]).join(''))).toEqual(['24min', '1,364kcal', '6h53m']);
    expect(v.pillars.map(p => p.cap)).toEqual(['60', '2,200', '8h']);
    expect(v.pillars[1].status).toBe('836 kcal left · 62%');
    expect(v.week[6].short).toBe('Today');
    expect(v.week[0].short).toBe('Mon');
  });
  test('no sleep recorded is said as such, never drawn as 0 hours', () => {
    const v = heroView(input({ trainMin: 10, kcal: 500, sleepMin: null }));
    expect(v.pillars[2].arc).toEqual([['No data', 'v', 0]]);
    expect(v.pillars[2].status).toBe('No sleep recorded');
    expect(v.pillars[2].missing).toBe(true);
  });
  test('logged foods with no energy listed read as unknown, never as 0 kcal or nothing logged', () => {
    const v = heroView(input({ trainMin: 0, kcal: null, sleepMin: null, kcalUnknown: true }));
    expect(v.empty).toBe(false);
    expect(v.pillars[1].arc[0][0]).toBe('–');
    expect(v.pillars[1].missing).toBe(true);
    expect(v.pillars[1].status).toBe("Logged foods don't list energy");
    expect(v.pillars[1].spoken).not.toMatch(/0 kcal/);
    expect(v.label).toMatch(/Food unknown|unknown/);
    expect(v.label).not.toMatch(/Nothing logged yet/);
    expect(v.week[6].empty).toBe(false);
    expect(v.week[6].label).toMatch(/unknown/);
  });
  test('a day with food or sleep but no training is a rest day, left out of the score', () => {
    const v = heroView(input({ trainMin: 0, kcal: 2200, sleepMin: 480 }));
    expect(v.rest).toBe(true);
    expect(v.pct).toBe(100);
    expect(v.allMet).toBe(true);
    expect(v.caption).toBe('Today · Rest day · All goals met');
    expect(v.pillars[0].arc).toEqual([['Rest', 'v', 0]]);
  });
  test('an empty day is a clear sky; a past empty day a quiet one', () => {
    const empty = { trainMin: 0, kcal: null, sleepMin: null };
    expect(heroView(input(empty)).empty).toBe(true);
    expect(heroView(input(empty)).emptyTitle).toBe('A clear sky');
    const days = week(empty); days[3] = empty;
    expect(heroView(input(undefined, { days }), 3).emptyTitle).toBe('A quiet day');
  });
  test('energy shown in kJ and hidden numbers', () => {
    expect(heroView(input(undefined, { energy: 'kJ' })).pillars[1].arc[0][0]).toBe('5,710');
    const hidden = heroView(input(undefined, { hide: true })).pillars[1];
    expect(hidden.arc[0][0]).toBe('•••');
    expect(hidden.status).toBe('Hidden · tap a tile to show');
  });
  test('picking an earlier day names it and says how to come back', () => {
    const v = heroView(input(), 2);
    expect(v.today).toBe(false);
    expect(v.caption).toBe('Wednesday');
    expect(v.weekNote).toBe('Showing Wednesday. Tap Today to come back.');
  });
});

describe('the hero data', () => {
  test('minutes trained come from finished sessions and the running one', () => {
    const days = lastWeek(NOW);
    const store = {
      trainingHistory: () => [{ data: { day: days[6], duration_ms: 20 * 60000 } }, { data: { day: days[5], started_at: 0, finished_at: 30 * 60000 } }],
      active: () => ({ data: { day: days[6], started_at: NOW.getTime() - 4 * 60000 } }),
    } as never;
    expect(trainingMinutes(store, days, NOW).slice(5)).toEqual([30, 24]);
  });
  test('logged cardio counts toward the day, as Training and Progress count it', () => {
    const days = lastWeek(NOW);
    const cardio = [{ data: { day: days[6], duration_ms: 25 * 60000 } }, { data: { day: days[4], duration_ms: 40 * 60000 } }, { data: { day: '2020-01-01', duration_ms: 60 * 60000 } }];
    const store = {
      trainingHistory: () => [{ data: { day: days[6], duration_ms: 20 * 60000 } }],
      active: () => null,
      repo: { list: (table: string) => table === 'cardio_sessions' ? cardio : [] },
    } as never;
    expect(trainingMinutes(store, days, NOW).slice(4)).toEqual([40, 0, 45]);
  });
  test('goals fall back to the defaults, and a missing reading stays missing', () => {
    const i = heroInput(null, null, 'kcal', NOW);
    expect(i.goals).toEqual(HERO_DEFAULT_GOALS);
    expect(i.days[6]).toEqual({ trainMin: 0, kcal: null, sleepMin: null });
  });
  test('a day with logged foods but no energy listed comes in as unknown energy', () => {
    const data = { calories: { series: [null, null, null, null, null, null, null], logged: [false, false, false, false, false, false, true], goal: 2200 },
      sleep: { series: [] } } as never;
    const i = heroInput(data, null, 'kcal', NOW);
    expect(i.days[6]).toEqual({ trainMin: 0, kcal: null, sleepMin: null, kcalUnknown: true });
    expect(i.days[5]).toEqual({ trainMin: 0, kcal: null, sleepMin: null });
  });
  test('saved map choices come back clean', () => {
    expect(readMapPrefs(null)).toEqual(MAP_DEFAULTS);
    expect(readMapPrefs({ style: 'ridge', detail: 2, glow: 3, week: false, motion: 'nope' })).toEqual({ ...MAP_DEFAULTS, style: 'ridge', detail: 2, glow: 1, week: false });
  });
});

describe('the Aurora clock', () => {
  const day = { values: [0.4, 0.62, 1] as const, rest: false };
  test('Reduce Motion starts at the final frame with met goals already lit', () => {
    const m = new HeroMotion(393, { reduceMotion: true });
    m.start(day, 0);
    const { f, busy } = m.frame(16);
    expect(busy).toBe(false);
    expect(f.globe).toBe(1);
    expect(f.fill).toEqual([0.4, 0.62, 1]);
    expect(f.lit).toEqual([0, 0, 1]);
  });
  test('the opening build runs, glints the met goal, then rests', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0);
    const early = m.frame(100);
    expect(early.busy).toBe(true);
    expect(early.f.fill[1]).toBe(0);
    expect(early.f.globe).toBeGreaterThan(0);
    m.frame(ENT.flare + 10);
    const glinting = m.frame(ENT.flare + 100);
    expect(glinting.f.ign[2]).toBeGreaterThan(0);
    let t = ENT.flare + 100, last = glinting;
    while (last.busy && t < 10000) { t += 16; last = m.frame(t); }
    expect(t).toBeLessThan(ENT.end + GLINT + 100);
    expect(last.f.fill).toEqual([0.4, 0.62, 1]);
    expect(last.f.lit).toEqual([0, 0, 1]);
  });
  test('calm motion skips the opening build', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0, true);
    expect(m.frame(10).busy).toBe(false);
  });
  test('a new day turns with the map (Shift): the limb follows the blend and the day lands lit once the strip settles', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0, true, 6);
    const before = m.frame(990).f;
    m.setDay({ values: [1, 1, 1], rest: false }, true, 1000, 5, true);
    // Until the strip moves, the limb holds what it showed: no jump to the new day, and no easing of its own.
    const held = m.frame(1000);
    expect(held.f.values).toEqual(before.values);
    expect(held.f.fill).toEqual(before.fill);
    expect(held.f.lit).toEqual(before.lit);
    expect(held.busy).toBe(false);
    const A = lookOf([0.4, 0.62, 1]), B = lookOf([1, 1, 1]);
    m.setShift(shiftLook(A, B, 0.5, 5));
    const mid = m.frame(1100).f;
    expect(mid.values).toEqual([0.7, 0.81, 1]);
    expect(mid.fill).toEqual([0.7, 0.81, 1]);
    // the shown day's light fades out over the first 65% of the way and the next day's in over the last 65%
    expect(mid.lit[2]).toBeCloseTo(2 * 0.135184, 5);
    expect(mid.lit[0]).toBeCloseTo(0.135184, 5);
    m.setShift(shiftLook(A, B, 1, 5));
    expect(m.frame(1200).f.lit).toEqual([1, 1, 1]);
    // the map comes to rest on the day: what it showed stays, and a strip settling on another day lights nothing
    m.setShift(null);
    expect(m.frame(1210).f.fill).toEqual([1, 1, 1]);
    m.settle(4, 1700);
    expect(m.frame(1710).busy).toBe(false);
    // on this one, the lights stay on (no glint: they came up with the map) and the light runs along the limb
    m.settle(5, 1720);
    let t = 1720, r = m.frame(t);
    expect(r.busy).toBe(true);
    while (r.busy && t < 6000) { t += 16; r = m.frame(t); expect(r.f.ign).toEqual([0, 0, 0]); if (r.f.joinGlint > 0) expect(r.f.join).toBeGreaterThan(0); }
    expect(t).toBeLessThan(1720 + 320 + SWEEP + 100);
    expect(r.f.join).toBe(1e4);
    expect(r.f.lit).toEqual([1, 1, 1]);
  });
  test('a new day picked mid change turns on from what is on screen instead of snapping', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0, true);
    m.setDay({ values: [1, 1, 1], rest: false }, true, 1000, 5, true);
    m.setShift(shiftLook(lookOf([0.4, 0.62, 1]), lookOf([1, 1, 1]), 0.3, 5));
    const before = m.frame(1200).f;
    m.setDay({ values: [0.2, 0.3, 0.4], rest: false }, true, 1200, 4, true);
    const after = m.frame(1200).f;
    expect(after.fill).toEqual(before.fill);
    expect(after.values).toEqual(before.values);
  });
  test('a change that swaps at once is not undone when the map stops turning', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0, true, 6);
    m.setDay({ values: [1, 1, 1], rest: false }, true, 1000, 5, true);
    m.setShift(shiftLook(lookOf([0.4, 0.62, 1]), lookOf([1, 1, 1]), 0.4, 5));
    m.setDay({ values: [0.2, 0.3, 0.4], rest: false }, false, 1100, 3);
    m.setShift(null);
    expect(m.frame(1110).f.fill).toEqual([0.2, 0.3, 0.4]);
    expect(m.frame(1120).f.values).toEqual([0.2, 0.3, 0.4]);
  });
  // Regression: the JS thread can skip the blend's last frame; the arcs used to stay at the last blend drawn.
  test('a Shift that ends before its last blend was drawn still lands the arcs on the day', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start({ values: [1, 1, 1], rest: false }, 0, true, 6);
    m.setDay({ values: [0.4, 0.5, 0.6], rest: false }, true, 1000, 5, true);
    m.setShift(shiftLook(lookOf([1, 1, 1]), lookOf([0.4, 0.5, 0.6]), 0.9, 5));
    m.frame(1100);
    // the strip settles on the day, then the map's pose catches up without the blend's last frame
    m.settle(5, 1200);
    m.setShift(null);
    const f = m.frame(1210).f;
    expect(f.fill).toEqual([0.4, 0.5, 0.6]);
    expect(f.lit).toEqual([0, 0, 0]);
    // and the same when the pose ends before the strip settles
    const n = new HeroMotion(393, { reduceMotion: false });
    n.start({ values: [0.4, 0.5, 0.6], rest: false }, 0, true, 6);
    n.setDay({ values: [1, 1, 1], rest: false }, true, 1000, 5, true);
    n.setShift(shiftLook(lookOf([0.4, 0.5, 0.6]), lookOf([1, 1, 1]), 0.9, 5));
    n.frame(1100);
    n.setShift(null);
    expect(n.frame(1110).f.fill).toEqual([1, 1, 1]);
    n.settle(5, 1200);
    expect(n.frame(1210).f.lit).toEqual([1, 1, 1]);
  });
  test('a rest day leaves its Training arc empty and marks it resting', () => {
    expect(lookOf([0, 0.5, 1.2])).toEqual({ values: [0, 0.5, 1.2], fill: [0, 0.5, 1], met: [0, 0, 1], rest: [1, 0, 0] });
    const s = shiftLook(lookOf([0, 0.5, 1.2]), lookOf([1, 0.5, 0.2]), 0.25, 4);
    expect(s.rest[0]).toBe(0.75);
    expect(shiftLook(lookOf([1, 1, 0]), lookOf([0, 0, 1]), 0, 1).lit).toEqual([1, 1, 0]);
  });
  test('new data for the shown day glints once it has eased in, with no strip to wait for', () => {
    const m = new HeroMotion(393, { reduceMotion: false });
    m.start(day, 0, true);
    m.setDay({ values: [1, 0.62, 1], rest: false }, true, 1000);
    m.frame(1000 + CHANGE + 1);
    expect(m.frame(1000 + CHANGE + 60).f.ign[0]).toBeGreaterThan(0);
  });
  test('a swipe on the map: past 64 pt or a flick goes to the day on that side, never past today or the week', () => {
    expect(swipeTarget(-80, 0, 3)).toBe(4);
    expect(swipeTarget(80, 0, 3)).toBe(2);
    expect(swipeTarget(-30, 0, 3)).toBeNull();
    expect(swipeTarget(-30, -900, 3)).toBe(4);
    expect(swipeTarget(-30, 900, 3)).toBeNull();
    expect(swipeTarget(-200, -2000, 6)).toBeNull();
    expect(swipeTarget(200, 2000, 0)).toBeNull();
    expect(swipeDrag(-100, 6)).toBeCloseTo(-30, 5);
    expect(swipeDrag(-100, 3)).toBe(-100);
    expect(swipeLean(-60)).toEqual({ x: -21, opacity: expect.closeTo(1 - 60 / 180, 5) });
    expect(swipeLean(-400).opacity).toBe(0.45);
    // Shift (Aurora): the words move 12% of the way and fade to 40% at most.
    expect(slideLean(-60)).toEqual({ x: expect.closeTo(-7.2, 5), opacity: expect.closeTo(1 - 60 / 180, 5) });
    expect(slideLean(-400).opacity).toBe(0.4);
  });
  test('the day pager: the map between two days is their blend, eased around each day; three layers at most', () => {
    expect(shiftPose(restStrip(6), 0, 1)).toMatchObject({ a: 6, b: 6, active: false, draw: 6 });
    const two = { vsel: -1, day: 5, layers: [{ v: 0, day: 6 }, { v: -1, day: 5 }] };
    // the pair runs from the earlier place to the later one; halfway the blend needs its own picture
    expect(shiftPose(two, -0.5, 1)).toMatchObject({ a: 5, b: 6, e: 0.5, active: true, draw: -1, k: '5/-1>6/-1' });
    expect(shiftPose(two, -0.25, 1).e).toBeCloseTo(0.84375, 6);
    // at either day the day's own picture shows, while the limb still follows the pair
    expect(shiftPose(two, 0, 1)).toMatchObject({ e: 1, active: true, draw: 6 });
    expect(shiftPose(two, -1, 1)).toMatchObject({ e: 0, active: true, draw: 5 });
    expect(shiftPose(two, -1.2, 1)).toMatchObject({ a: 5, b: 5, active: false, draw: 5 });
    let s = restStrip(6);
    s = layerFor(s, -0.3, -1, 5);
    expect(s.layers).toEqual([{ v: 0, day: 6 }, { v: -1, day: 5 }]);
    expect(layerFor(s, -0.3, -1, 5)).toBe(s);
    s = layerFor(s, -1.2, -2, 4);
    // a fourth day takes the place of the one farthest from where the strip stands
    s = layerFor(s, -1.8, -3, 3);
    expect(s.layers).toEqual([{ v: -3, day: 3 }, { v: -1, day: 5 }, { v: -2, day: 4 }]);
  });
  test('a day that takes a place still in view turns from the day it replaces', () => {
    // On day 6, tap day 2 (one place left), then day 5 while the strip is still at -0.2: day 5 takes place 0, where day 6 still shows.
    let s = restStrip(6);
    s = { ...layerFor(s, 0, -1, 2), vsel: -1, day: 2 };
    const n = layerFor(s, -0.2, 0, 5, 1);
    expect(n.layers).toEqual([{ v: 0, day: 5, was: 6 }, { v: -1, day: 2 }]);
    // taken again early in that fade, it fades from day 6, which still shows more; late in it, from day 5
    expect(layerFor(n, -0.2, 0, 4, 0.3).layers[0]).toEqual({ v: 0, day: 4, was: 6 });
    expect(layerFor(n, -0.2, 0, 4, 0.8).layers[0]).toEqual({ v: 0, day: 4, was: 5 });
    // a place out of view is simply replaced
    expect(layerFor(s, -1, 0, 5).layers[0]).toEqual({ v: 0, day: 5 });
    // at rest on that place, the map turns from day 6 into day 5 as the swap runs; mid move, the pair carries it
    expect(shiftPose({ vsel: 0, day: 5, layers: [{ v: 0, day: 5, was: 6 }] }, 0, 0.3)).toMatchObject({ a: 6, b: 5, e: 0.3, active: true, draw: -1 });
    expect(shiftPose(n, -0.2, 0.4)).toMatchObject({ a: 2, b: 5, bw: 6, bt: 0.4, active: true, draw: -1 });
    expect(shiftPose(n, -0.2, 1)).toMatchObject({ a: 2, b: 5, bw: -1 });
  });
  test('taps faster than the strip can follow never leave it crossing an empty place', () => {
    // On day 6, tap 5, 4 and 3 while the strip has only reached -0.1: 4 and then 3 take the place one beyond (-1), each
    // cross-fading from the day before, instead of the strip running on to -3 through places it has let go.
    const p = { vc: { value: -0.1 }, strip: { value: restStrip(6) }, off: { value: 0 }, swap: { value: 1 } } as unknown as Pager;
    pagerTo(p, -1, 5); pagerTo(p, -1, 4);
    expect(p.strip.value).toEqual({ vsel: -1, day: 4, layers: [{ v: 0, day: 6 }, { v: -1, day: 4, was: 5 }] });
    pagerTo(p, -1, 3);
    expect(p.strip.value).toEqual({ vsel: -1, day: 3, layers: [{ v: 0, day: 6 }, { v: -1, day: 3, was: 4 }] });
    // every point from where the strip stands to where it is going lies between two days, so the map keeps turning
    for (let x = -0.1; x > -1; x -= 0.05) expect(shiftPose(p.strip.value, x, 1)).toMatchObject({ a: 3, b: 6, active: true });
  });
  test('without motion a new day swaps at once', () => {
    const m = new HeroMotion(393, { reduceMotion: true });
    m.start(day, 0);
    m.setDay({ values: [0, 0.5, 0.5], rest: true }, true, 50, 5);
    const { f } = m.frame(60);
    expect(f.rest).toEqual([1, 0, 0]);
    expect(f.fill).toEqual([0, 0.5, 0.5]);
  });
  test('focusing one pillar dims the other arcs to 38%', () => {
    const m = new HeroMotion(393, { reduceMotion: true });
    m.start(day, 0);
    m.focus(1); // Food is the third arc on screen
    expect(m.frame(10).f.dim).toEqual([0.38, 0.38, 1]);
    m.focus(-1);
    expect(m.frame(20).f.dim).toEqual([1, 1, 1]);
  });
});

describe('where the words sit', () => {
  test('the limb readout follows the camera: apex in the middle, three 46 pt targets in screen order', () => {
    const L = heroLayout(393);
    expect(L.apex.x).toBeCloseTo(196.5, 0);
    expect(L.apex.y).toBeGreaterThan(80);
    expect(L.apex.y).toBeLessThan(96);
    expect(L.targets.map(t => t.pillar)).toEqual([0, 2, 1]);
    L.targets.forEach(t => { expect(t.h).toBe(46); expect(t.w).toBeGreaterThan(44); });
    expect(L.valueAt[0]).toBeLessThan(L.valueAt[1]);
    expect(L.valueAt[1]).toBeLessThan(L.valueAt[2]);
    expect(L.above.startsWith('M')).toBe(true);
  });
  test('the week: a day per seventh, the limb highest in the middle', () => {
    expect(dayAt(0, 393)).toBe(0);
    expect(dayAt(393, 393)).toBe(6);
    expect(dayAt(393 / 2, 393)).toBe(3);
    expect(weekArcY(196.5, 393)).toBeCloseTo(84, 5);
    expect(weekArcY(0, 393)).toBeGreaterThan(weekArcY(100, 393));
    const g = dayGeometry(3, 393);
    expect(g.beams[0]).toBeLessThan(g.cx);
    expect(g.beams[1]).toBeGreaterThan(g.cx);
  });
  test('the backdrop draws today\'s isobars in three depths and the far graticule', () => {
    const b = backdropPaths([0.4, 0.62, 0.86], 9, 393, 852);
    expect(b.layers.flat().length).toBeGreaterThan(3);
    expect(b.grat).toHaveLength(9);
    expect(b.stars).toHaveLength(18);
  });
  test('the sky tokens follow the theme', () => {
    const dark = skyTokens(createTheme('dark') as unknown as Record<string, string>, 'dark');
    const light = skyTokens(createTheme('light') as unknown as Record<string, string>, 'light');
    expect(dark.glow).toBe(1);
    expect(light.glow).toBe(0);
    expect(light.air).toBe(createTheme('light').accent);
  });
});

describe('Ridgeline', () => {
  test('real amounts are read back from each value line and count in the same units', () => {
    expect(kindOf([['1,364', 'v', 0], ['kcal', 'u', 2.5]], false)).toBe('kcal');
    expect(amountOf([['6', 'v', 0], ['h', 'u', 0.5], ['53', 'v', 3], ['m', 'u', 0.5]], false)).toBe(413);
    expect(kindOf([['•••', 'v', 0], ['kcal', 'u', 2.5]], false)).toBe('mask');
    expect(tokens('sleep', 413).map(x => x[0]).join('')).toBe('6h53m');
    expect(tokens('kj', 5712).map(x => x[0]).join('')).toBe('5,710kJ');
  });
  test('muted and pillar inks are raised until they read on the page', () => {
    const t = createTheme('light') as unknown as Record<string, string>;
    const K = ridgeColors(t, 'light');
    K.ink.forEach(c => expect(ratio(c, t.bg)).toBeGreaterThanOrEqual(4.5));
    expect(ink('#ffffff', '#ffffff', '#000000', 4.5)).not.toBe('#ffffff');
  });
  test('springs settle on the target and stop', () => {
    const s = { x: { v: [0, 0, 0], a: [0, 0, 0], p: [0], f: [1, 1, 1] }, vel: { v: [0, 0, 0], a: [0, 0, 0], p: [0], f: [0, 0, 0] }, tg: { v: [0.4, 0.6, 1], a: [24, 1364, 413], p: [63], f: [1, 1, 1] } };
    let moving = true, t = 0;
    while (moving && t < 5000) { t += 16; moving = stepSprings(s, 0.016, 8.4, t, [0, 0, 0]); }
    expect(moving).toBe(false);
    expect(s.x.p[0]).toBe(63);
    expect(s.x.a).toEqual([24, 1364, 413]);
  });
  test('the scene carries the score, three readouts and a lit summit for a met goal', () => {
    const v = heroView(input({ trainMin: 24, kcal: 1364, sleepMin: 480 }));
    const svg = ridgeScene(393, 352, staticRidgeState(v, 'of ', 'Recovery day'), ridgeColors(createTheme('dark') as unknown as Record<string, string>, 'dark'), { uid: 't', detail: 1, labels: true, glow: 0.6 });
    expect(svg).toContain('>' + v.pct + '</text>');
    expect(svg).toContain('of 2,200 kcal');
    expect((svg.match(/r="2.8"/g) ?? []).length).toBe(1);
  });
});

// Regression: the swipe's gesture handlers and the map's picture call these on the UI thread, where a plain function throws on
// device (jest runs them on the JS thread, so only the worklet tag shows it).
test('the swipe and pager helpers the gestures and the map call are worklets', () => {
  for (const fn of [swipeDir, canGo, swipeDrag, swipeLean, swipeTarget, put, shiftPose, slideLean, layerFor, pagerRest, pagerDrag, pagerTo, pagerGo, pagerVisit])
    expect([fn.name, (fn as { __workletHash?: number }).__workletHash]).toEqual([fn.name, expect.any(Number)]);
});
