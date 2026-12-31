import { AppState, Platform } from 'react-native';
import { SplitStore } from '../src/features/splits/store';
import { SPLIT_PRESETS } from '../src/features/splits/presets';
import { WorkoutStore } from '../src/data/workout/store';
import { attributedDay, shiftDay } from '../src/features/food/model';
import { drinksOn, readWater, removeDrink, setWaterUnit, WATER_KEY } from '../src/features/food/water';
import { savePresses, savedPresses, savedWidgetAccount, widgetAccount, type WidgetPress } from '../src/features/phone-widgets/presses';
import { buildSnapshot, signedOutSnapshot, type WidgetSnapshot } from '../src/features/phone-widgets/snapshot';
import { nativeWidgets, watchWidgets, type NativeWidgets } from '../src/features/phone-widgets/sync';
import { phoneSettingsPrefs, SETTINGS_PREFS_KEY, withPref } from '../src/features/settings/prefs-model';
import { memoryRepository } from './workout-repository';

const NOW = new Date(2026, 10, 18, 18, 40).getTime(); // Wednesday evening
const TODAY = '2026-11-18';
const look = { palette: 'orchidEvening' as const, override: 'dark' as const };

/** The storage the app shares with its widgets, as InsightWidgetStore keeps it: one entry a tap, and the snapshot. */
function shared() {
  let presses: WidgetPress[] = [], snapshot: WidgetSnapshot | null = null, n = 0;
  const listeners = new Set<() => void>();
  const native = {
    setWidgets: jest.fn((json: string) => { snapshot = JSON.parse(json) as WidgetSnapshot; return true; }),
    peekWidgetPresses: jest.fn(() => JSON.stringify(presses)),
    ackWidgetPresses: jest.fn((ids: string[]) => { presses = presses.filter(p => !ids.includes(p.id)); }),
    addListener: jest.fn((_e: string, f: () => void) => { listeners.add(f); return { remove: () => { listeners.delete(f); } }; }),
  };
  /** What the Water widget shows now, worked out as it does: waiting taps first, then the snapshot. */
  const shown = () => {
    const waiting = [...presses], s = snapshot!, gone = new Set(waiting.filter(p => p.type === 'undo').map(p => p.target));
    const base = s.water!.days[0].oz;
    const added = waiting.filter(p => p.type === 'water' && !s.saved.includes(p.id) && !gone.has(p.id)).reduce((a, p) => a + p.oz!, 0);
    return base + added;
  };
  const tap = (oz = 8, at = NOW, account = snapshot!.account!): WidgetPress => {
    const p: WidgetPress = { id: `t${++n}`, type: 'water', account, at, container: 'glass', name: 'Glass', oz, icon: 'glass' };
    presses.push(p);
    return p;
  };
  const undo = (target: WidgetPress, at = NOW + 1000) => { const p: WidgetPress = { id: `t${++n}`, type: 'undo', account: target.account, at, target: target.id }; presses.push(p); return p; };
  return { native: native as typeof native & NativeWidgets, shown, tap, undo, fire: () => listeners.forEach(f => f()), waiting: () => presses, snapshot: () => snapshot! };
}
const oz = (repo: ReturnType<typeof memoryRepository>, day = TODAY) => drinksOn(readWater(repo), day).reduce((a, d) => a + d.oz, 0);

beforeEach(() => { jest.useFakeTimers({ now: NOW }); });
afterEach(() => { watchWidgets(null, look, shared().native); jest.useRealTimers(); jest.restoreAllMocks(); });

describe('a glass tapped on the widget counts exactly once', () => {
  test('with the app closed: the widget shows it at once, and opening the app saves it once', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    watchWidgets(null, look, null as never);
    expect(w.shown()).toBe(0);
    w.tap();
    expect(w.shown()).toBe(8);
    w.fire();
    expect(oz(repo)).toBe(8);
    expect(w.shown()).toBe(8);
    expect(w.waiting()).toEqual([]);
    w.fire();
    expect(oz(repo)).toBe(8);
  });

  test('the app stops between saving a tap and letting it go: the same tap arrives again and is not added again', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    w.native.ackWidgetPresses.mockImplementationOnce(() => { throw new Error('killed'); });
    w.tap();
    w.fire();
    expect(w.waiting()).toHaveLength(1);
    expect(oz(repo)).toBe(8);
    // The tap still waits, and the snapshot already counts it: the widget shows 8, not 16.
    expect(w.shown()).toBe(8);
    w.fire();
    expect(oz(repo)).toBe(8);
    expect(w.shown()).toBe(8);
    expect(w.waiting()).toEqual([]);
  });

  test('the app stops after saving a tap and before writing the snapshot: still 8 everywhere', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    w.native.setWidgets.mockImplementationOnce(() => { throw new Error('killed'); });
    w.tap();
    w.fire();
    expect(oz(repo)).toBe(8);
    expect(w.shown()).toBe(8);
    expect(w.waiting()).toHaveLength(1);
    w.fire();
    expect(oz(repo)).toBe(8);
    expect(w.shown()).toBe(8);
  });

  test('a drink from the app and one from the widget at the same moment are two drinks', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    w.tap(8);
    repo.localSave(WATER_KEY, { ...readWater(repo), log: { [TODAY]: [{ id: 'app', c: 'bottle', name: 'Bottle', oz: 16.9, icon: 'bottle', at: NOW }] } });
    jest.advanceTimersByTime(2000);
    expect(oz(repo)).toBeCloseTo(24.9);
    expect(w.shown()).toBeCloseTo(24.9);
  });

  test('two quick taps are two drinks, and three deliveries of them are still two', () => {
    const repo = memoryRepository();
    const account = widgetAccount(repo), a: WidgetPress = { id: 'a', type: 'water', account, at: NOW, name: 'Glass', oz: 8 }, b = { ...a, id: 'b' };
    savePresses(repo, [a, b]); savePresses(repo, [b, a]); savePresses(repo, [a]);
    expect(oz(repo)).toBe(16);
  });

  test('a drink deleted in the app stays deleted when its tap arrives again', () => {
    const repo = memoryRepository(), account = widgetAccount(repo), a: WidgetPress = { id: 'a', type: 'water', account, at: NOW, name: 'Glass', oz: 8 };
    savePresses(repo, [a]);
    removeDrink(repo, TODAY, drinksOn(readWater(repo), TODAY)[0].id);
    savePresses(repo, [a]);
    expect(oz(repo)).toBe(0);
  });

  test('a save that fails keeps that tap and the ones after it', () => {
    const repo = memoryRepository(), account = widgetAccount(repo);
    const press = (id: string, at: number): WidgetPress => ({ id, type: 'water', account, at, name: 'Glass', oz: 8 });
    const save = repo.localSave.bind(repo);
    let calls = 0;
    jest.spyOn(repo, 'localSave').mockImplementation((k, v) => { if (k === WATER_KEY && ++calls === 2) throw new Error('disk full'); save(k, v); });
    const done: string[] = [];
    expect(() => savePresses(repo, [press('a', NOW), press('b', NOW + 1), press('c', NOW + 2)], id => done.push(id))).toThrow('disk full');
    expect(done).toEqual(['a']);
    savePresses(repo, [press('b', NOW + 1), press('c', NOW + 2)]);
    expect(oz(repo)).toBe(24);
  });
});

describe('undo on the widget', () => {
  test('takes a waiting drink back, and neither is ever saved', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    const p = w.tap(); w.undo(p);
    expect(w.shown()).toBe(0);
    w.fire();
    expect(oz(repo)).toBe(0);
    expect(w.shown()).toBe(0);
    expect(w.waiting()).toEqual([]);
  });
  test('takes back a drink the app has saved already', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    const p = w.tap(); w.fire();
    w.undo(p); w.fire();
    expect(oz(repo)).toBe(0);
  });
  test('an undo that arrives before its drink still cancels it', () => {
    const repo = memoryRepository(), account = widgetAccount(repo);
    savePresses(repo, [{ id: 'u', type: 'undo', account, at: NOW, target: 'a' }]);
    savePresses(repo, [{ id: 'a', type: 'water', account, at: NOW - 1, name: 'Glass', oz: 8 }]);
    expect(oz(repo)).toBe(0);
  });
});

describe('whose tap, and which day', () => {
  test("a tap for another account is left for it, and signing out saves this account's own first", () => {
    const mine = memoryRepository(), w = shared();
    watchWidgets(mine, look, w.native);
    w.tap();
    const other = w.tap(24, NOW, 'someone-else');
    watchWidgets(null, look, w.native);
    expect(oz(mine)).toBe(8);
    expect(w.waiting()).toEqual([other]);
    expect(w.snapshot()).toMatchObject({ account: null, food: [], training: [], water: null, run: null, saved: [] });
  });
  test('an account that was erased takes no taps', () => {
    const repo = memoryRepository();
    expect(savePresses(repo, [{ id: 'a', type: 'water', account: 'gone', at: NOW, name: 'Glass', oz: 8 }])).toEqual([]);
    expect(savedWidgetAccount(repo)).toBeNull();
    expect(repo.localGet(WATER_KEY)).toBeUndefined();
  });
  test('the shared storage never carries the account id', () => {
    const repo = Object.assign(memoryRepository(), { owner: 'aaaaaaaa-0000-4000-8000-000000000001' });
    const s = buildSnapshot(repo, look, NOW);
    expect(JSON.stringify(s)).not.toContain('aaaaaaaa-0000');
    expect(s.account).toBe(savedWidgetAccount(repo));
  });
  test('a tap at 1 AM is on the evening before, as in the app', () => {
    const repo = memoryRepository(), at = new Date(2026, 10, 19, 1).getTime();
    savePresses(repo, [{ id: 'a', type: 'water', account: widgetAccount(repo), at, name: 'Glass', oz: 8 }]);
    expect(oz(repo, TODAY)).toBe(8);
  });
  test('a tap from days ago is saved to its own day', () => {
    const repo = memoryRepository(), day = shiftDay(TODAY, -3);
    savePresses(repo, [{ id: 'a', type: 'water', account: widgetAccount(repo), at: NOW - 3 * 864e5, name: 'Glass', oz: 8 }]);
    expect(oz(repo, day)).toBe(8);
    expect(oz(repo)).toBe(0);
  });
});

describe('the snapshot', () => {
  test('nothing logged and no plan', () => {
    const s = buildSnapshot(memoryRepository(), look, NOW);
    expect(s.food[0]).toMatchObject({ day: TODAY, logged: false, eaten: 0, marks: [] });
    expect(s.food[0].end).toBe(s.food[1].start);
    expect(new Date(s.food[0].end).getHours()).toBe(4);
    expect(s.water).toMatchObject({ unit: 'oz', goalOz: 100 });
    expect(s.water!.containers.map(c => c.oz)).toEqual([8, 16.9, 24]);
    expect(s.training).toHaveLength(7);
    expect(s.training[0]).toMatchObject({ kind: 'none', sets: [] });
    expect(s.run).toBeNull();
  });
  test('food against its goal, in the unit the person chose', () => {
    const repo = memoryRepository();
    for (const kcal of [400, 600]) repo.save('food_entries', { day: TODAY, meal_id: 'm', name: 'Food', energy_kj: kcal * 4.184, protein_g: 30, carbs_g: 40, fat_g: 10 });
    const s = buildSnapshot(repo, look, NOW).food[0];
    expect(s).toMatchObject({ logged: true, eaten: 1000 });
    expect(s.protein.eaten).toBe(60);
    expect(s.marks).toHaveLength(2);
    repo.localSave(SETTINGS_PREFS_KEY, withPref(phoneSettingsPrefs(repo), 'units.energy', 'kJ'));
    const kj = buildSnapshot(repo, look, NOW);
    expect(kj.energyUnit).toBe('kJ');
    expect(kj.food[0].eaten).toBe(4184);
  });
  test('food with no energy given reads as unknown, not 0', () => {
    const repo = memoryRepository();
    repo.save('food_entries', { day: TODAY, meal_id: 'm', name: 'Food' });
    expect(buildSnapshot(repo, look, NOW).food[0]).toMatchObject({ logged: true, eaten: null });
  });
  test('Hide numbers and Face ID lock both keep food figures off', () => {
    const repo = memoryRepository();
    expect(buildSnapshot(repo, look, NOW).hideFood).toBe(false);
    for (const key of ['priv.hide', 'priv.lock']) {
      const r = memoryRepository();
      r.localSave(SETTINGS_PREFS_KEY, withPref(phoneSettingsPrefs(r), key, true));
      expect(buildSnapshot(r, look, NOW).hideFood).toBe(true);
    }
  });
  test('water in mL', () => {
    const repo = memoryRepository();
    setWaterUnit(repo, 'ml');
    expect(buildSnapshot(repo, look, NOW).water).toMatchObject({ unit: 'ml', goalOz: 100 });
  });
  test('the split says today and the days ahead, a finished workout says done, and one going now has its hills', () => {
    const repo = memoryRepository(), split = new SplitStore(repo), store = new WorkoutStore(repo);
    split.choose({ key: SPLIT_PRESETS[0].key, name: SPLIT_PRESETS[0].name, mode: 'rotate', perWeek: 4, days: split.presetDrafts(SPLIT_PRESETS[0]) }, new Date(NOW));
    const before = buildSnapshot(repo, look, NOW).training[0];
    expect(['plan', 'rest']).toContain(before.kind);
    const day = split.view(new Date(NOW))!.days.find(d => !d.rest)!;
    const session = split.startDay(day.routineId, NOW - 600_000);
    const entry = store.entries(session.id)[0];
    store.editDraft(entry.id, 0, { weight: '135', reps: '5' });
    store.toggleDone(entry.id, 0, NOW - 60_000);
    const run = buildSnapshot(repo, look, NOW).run!;
    expect(run.sessionId).toBe(session.id);
    expect(run.hills[0]).toMatchObject({ id: entry.id, done: 1 });
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW);
    const after = buildSnapshot(repo, look, NOW);
    expect(after.run).toBeNull();
    expect(after.training[0]).toMatchObject({ kind: 'done', name: String(session.data.name) });
    expect(after.training[0].week.count).toBe(1);
    expect(after.training[1].kind).not.toBe('done');
  });
  test('it never carries weight, sleep or a health reading', () => {
    const repo = memoryRepository();
    repo.save('weigh_ins', { day: TODAY, weight_kg: 81.23 });
    expect(JSON.stringify(buildSnapshot(repo, look, NOW))).not.toContain('81.23');
    expect(Object.keys(signedOutSnapshot(NOW)).sort()).toEqual(['account', 'dark', 'energyUnit', 'food', 'hideFood', 'light', 'run', 'saved', 'theme', 'training', 'v', 'water', 'weightUnit', 'words', 'writtenAt']);
  });
});

describe('keeping in step', () => {
  test('a burst of changes writes once, and no change writes nothing', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    w.native.setWidgets.mockClear();
    for (const id of ['x', 'y', 'z']) repo.save('food_entries', { day: TODAY, meal_id: 'm', name: id, energy_kj: 418.4 });
    expect(w.native.setWidgets).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2000);
    expect(w.native.setWidgets).toHaveBeenCalledTimes(1);
    repo.save('notes' as never, { text: 'nothing the widgets show' });
    jest.advanceTimersByTime(2000);
    expect(w.native.setWidgets).toHaveBeenCalledTimes(1);
  });
  test('with the app in the background a change is written at once', () => {
    const repo = memoryRepository(), w = shared();
    watchWidgets(repo, look, w.native);
    w.native.setWidgets.mockClear();
    const was = AppState.currentState;
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true, writable: true });
    try { repo.save('food_entries', { day: TODAY, meal_id: 'm', name: 'x', energy_kj: 418.4 }); } finally { Object.defineProperty(AppState, 'currentState', { value: was, configurable: true, writable: true }); }
    expect(w.native.setWidgets).toHaveBeenCalledTimes(1);
  });
  test('another account takes over with its own numbers', () => {
    const a = memoryRepository(), b = Object.assign(memoryRepository(), { owner: 'b' }), w = shared();
    watchWidgets(a, look, w.native);
    const first = w.snapshot().account;
    w.tap();
    watchWidgets(b, look, w.native);
    expect(oz(a)).toBe(8);
    expect(oz(b)).toBe(0);
    expect(w.snapshot().account).not.toBe(first);
    expect(w.shown()).toBe(0);
  });
  test('builds without the widgets are left alone', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(nativeWidgets()).toBeNull();
  });
  test('ids of saved taps are kept, and bounded', () => {
    const repo = memoryRepository(), account = widgetAccount(repo);
    for (let i = 0; i < 320; i++) savePresses(repo, [{ id: `p${i}`, type: 'undo', account, at: NOW + i }]);
    expect(savedPresses(repo, 1000)).toHaveLength(300);
    expect(savedPresses(repo)).toHaveLength(60);
    expect(attributedDay(new Date(NOW))).toBe(TODAY);
  });
});
