import type { Repository } from '@/data/repository';
import type { Row } from '@/data/rows';
import { createTheme, DEFAULT_PALETTE, type Palette, type ThemeMode, type ThemeOverride } from '@/design/tokens';
import { goalsFor, KJ, nutrient, dayItems, weekLetters } from '@/features/food/day';
import { attributedDay, shiftDay } from '@/features/food/model';
import { FLOZ, litresOn, quickContainers, readWater } from '@/features/food/water';
import { loadSettingsPrefs } from '@/features/settings/prefs-model';
import { SplitStore } from '@/features/splits/store';
import { TrainingData, type PlanDayView } from '@/features/workout/training-data';
import { localDay } from '@/core/workout/rules';
import { t } from '@/i18n/en';
import { savedPresses, widgetAccount } from './presses';

/*
 * What the Home Screen and Lock Screen widgets draw (modules/insight-live-activity, InsightWidgetSnapshot in Swift).
 * The app writes it after every change; the widgets only read it. It carries the days ahead too, so a widget turns over
 * by itself at midnight (training) and at 4 AM (food and water) with the app closed.
 *
 * Only food, water and workouts. Never a value from Apple Health or Oura, body weight, sleep or a check-in.
 */

export interface WidgetColors {
  top: string; bottom: string; flat: string; field: string; track: string; dim: string; text: string; muted: string;
  training: string; food: string; water: string; sleep: string; success: string; on: string;
}
export interface WidgetNutrient { eaten: number | null; goal: number }
export interface WidgetFoodDay {
  day: string; start: number; end: number; goal: number; logged: boolean;
  /** Null when food was logged but none of it gave its energy. */
  eaten: number | null;
  /** What had been eaten after each food, as shares of the goal, for the marks along the climb. */
  marks: number[];
  protein: WidgetNutrient; carbs: WidgetNutrient; fat: WidgetNutrient;
}
export interface WidgetWaterDay { day: string; start: number; end: number; oz: number }
export interface WidgetContainer { id: string; name: string; oz: number; icon: string }
export interface WidgetTrainingDay {
  day: string; start: number; end: number; kind: 'plan' | 'rest' | 'done' | 'none';
  name: string; routine: string | null;
  /** Working sets of each exercise, in order: a hill each. */
  sets: number[];
  minutes: number; volume: number;
  /** A rest day's next session, and the weekday it falls on when the split says. */
  next: string | null; nextDay: string | null;
  /** The week so far: a flag for each day in the person's order, the sessions done and the target. */
  week: { letters: string[]; done: boolean[]; today: number; count: number; goal: number };
}
export interface WidgetSnapshot {
  v: 1; writtenAt: number;
  /** Null when signed out: the widgets then show nothing of anyone's. */
  account: string | null;
  theme: ThemeOverride; dark: WidgetColors; light: WidgetColors; words: Record<string, string>;
  /** Hide numbers or Face ID lock is on: food shows its shape without its figures. */
  hideFood: boolean;
  energyUnit: string; weightUnit: string;
  food: WidgetFoodDay[]; training: WidgetTrainingDay[];
  water: { unit: 'oz' | 'ml'; goalOz: number; containers: WidgetContainer[]; days: WidgetWaterDay[] } | null;
  /** The workout going now, as hills: each exercise's id, its working sets and the ones logged. */
  run: { sessionId: string; hills: { id: string; sets: number; done: number }[] } | null;
  /** Widget taps already in the numbers above. */
  saved: string[];
}

/** Days written ahead: a week for training, two for food and water (every later day starts empty the same way). */
const TRAINING_DAYS = 7, FOOD_DAYS = 2;

const ch = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) || 0);
const mix = (a: string, b: string, k: number) => { const x = ch(a), y = ch(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('').toUpperCase(); };

export function widgetColors(mode: ThemeMode, palette: Palette, trueBlack = false): WidgetColors {
  const c = createTheme(mode, palette, trueBlack), dark = mode === 'dark';
  return {
    top: c.surface, bottom: dark ? mix(c.surface, '#000000', 0.36) : mix(c.surface, '#19191A', 0.055), flat: dark ? mix(c.surface, '#000000', 0.22) : c.surface,
    field: dark ? c['surface-2'] : mix(c.surface, '#19191A', 0.08), track: c['hair-2'], dim: c.ghost, text: c.text, muted: c['text-muted'],
    training: c.training, food: c.food, water: c.water, sleep: c.sleep, success: c.success, on: dark ? '#111111' : '#FFFFFF',
  };
}

/** The words the widgets show, in the app's language. */
export function widgetWords(): Record<string, string> {
  return {
    today: t('pwToday'), workout: t('workoutName'), food: t('pwFood'), water: t('pwWater'), rest: t('liveRest'), restDone: t('liveRestDone'), done: t('liveDone'), workoutDone: t('liveWorkoutDone'),
    start: t('pwStart'), exercises: t('pwExercises'), exercise: t('pwExercise'), aboutMin: t('pwAboutMin'), min: t('pwMin'), ofWeek: t('pwOfWeek'),
    ofSets: t('pwOfSets'), of: t('pwOf'), setsMin: t('pwSetsMin'), lifted: t('pwLifted'), restDay: t('pwRestDay'), nextUp: t('pwNextUp'), nextUpOn: t('pwNextUpOn'),
    noPlan: t('pwNoPlan'), noPlanHint: t('pwNoPlanHint'), setOf: t('liveSetOf'), warmup: t('liveWarmup'), nextSet: t('pwNextSet'), allLogged: t('liveAllLogged'),
    allLoggedHint: t('pwFinishHint'), more: t('liveMore'), addRest: t('liveAddRest'), skip: t('liveSkip'), log: t('liveLog'),
    lessWeight: t('liveLessWeight'), moreWeight: t('liveMoreWeight'), fewerReps: t('liveFewerReps'), moreReps: t('liveMoreReps'), reps: t('liveReps'),
    left: t('pwLeft'), over: t('pwOver'), forToday: t('pwForToday'), ofGoal: t('pwOfGoal'), goalReached: t('pwGoalReached'), nothing: t('pwNothing'),
    proteinLeft: t('pwProteinLeft'), proteinHad: t('pwProteinHad'), protein: t('pwProtein'), carbs: t('pwCarbs'), fat: t('pwFat'),
    logFood: t('pwLogFood'), logShort: t('pwLogShort'), barcode: t('pwBarcode'), goal: t('pwGoal'), tapToAdd: t('pwTapToAdd'), added: t('pwAdded'), undo: t('pwUndo'),
    signInWorkout: t('pwSignInWorkout'), signInFood: t('pwSignInFood'), signInWater: t('pwSignInWater'), openInsight: t('pwOpenInsight'),
    hidden: t('pwHidden'),
  };
}

/** When a food day starts and ends (4 AM to 4 AM), and a calendar day. */
const at = (day: string, hour: number) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, hour).getTime(); };

function foodDays(repo: Repository, today: string, kj: boolean): WidgetFoodDay[] {
  const unit = kj ? KJ : 1;
  return Array.from({ length: FOOD_DAYS }, (_, i) => {
    const day = shiftDay(today, i), items = i === 0 ? dayItems(repo, day) : [], goals = goalsFor(repo, day);
    const eaten = nutrient(items, 'kcal');
    let sum = 0;
    const marks = items.map(x => { sum += x.kcal ?? 0; return goals.kcal > 0 ? Math.round(sum / goals.kcal * 1000) / 1000 : 0; });
    const n = (v: number | null, goal: number): WidgetNutrient => ({ eaten: v == null ? null : Math.round(v), goal: Math.round(goal) });
    return { day, start: at(day, 4), end: at(shiftDay(day, 1), 4), goal: Math.round(goals.kcal * unit), logged: items.length > 0,
      eaten: eaten == null ? null : Math.round(eaten * unit), marks: marks.slice(-12),
      protein: n(nutrient(items, 'p'), goals.p), carbs: n(nutrient(items, 'c'), goals.c), fat: n(nutrient(items, 'f'), goals.f) };
  });
}

const weekdayWord = (day: string) => new Date(at(day, 12)).toLocaleDateString('en-US', { weekday: 'long' });

function trainingDays(repo: Repository, now: Date, letters: string[], first: 'mon' | 'sun' | 'sat'): WidgetTrainingDay[] {
  const data = new TrainingData(repo, now.getTime()), plan = data.plan(), split = new SplitStore(repo), today = localDay(now);
  const byId = new Map(plan.days.map(d => [d.routineId, d])), history = data.history();
  const offset = { mon: 1, sun: 0, sat: 6 }[first];
  const planned = (day: PlanDayView | null | undefined): Pick<WidgetTrainingDay, 'name' | 'routine' | 'sets' | 'minutes'> => day
    ? { name: day.name, routine: day.routineId, sets: day.exercises.map(e => Math.max(1, e.sets)).slice(0, 12), minutes: data.estimate(day) }
    : { name: '', routine: null, sets: [], minutes: 0 };
  const hasPlan = !!split.def() || data.plans.read().days.length > 0;
  return Array.from({ length: TRAINING_DAYS }, (_, i) => {
    const day = shiftDay(today, i), start = at(day, 0), end = at(shiftDay(day, 1), 0), noon = i === 0 ? now : new Date(at(day, 12));
    const todayAt = (noon.getDay() - offset + 7) % 7, weekFrom = shiftDay(day, -todayAt);
    const inWeek = history.filter(s => String(s.data.day) >= weekFrom && String(s.data.day) <= day);
    const doneDays = new Set(inWeek.map(s => String(s.data.day)));
    const week = { letters, done: letters.map((_l, k) => doneDays.has(shiftDay(weekFrom, k))), today: todayAt, count: inWeek.length, goal: plan.perWeek };
    const base = { day, start, end, volume: 0, next: null, nextDay: null, week };
    // Trained today: the last workout finished, however many there were.
    const last: Row | undefined = history.find(s => String(s.data.day) === day);
    if (last) {
      const sets = data.workout.entries(last.id).map(e => data.workout.working(e).filter(w => !w.warmup && w.reps > 0).length).filter(n => n > 0);
      return { ...base, kind: 'done' as const, name: String(last.data.name ?? '') || t('workoutName'), routine: null, sets: sets.slice(0, 12), minutes: data.minutes(last), volume: Math.round(data.sessionVolume(last)) };
    }
    if (!hasPlan) return { ...base, kind: 'none' as const, ...planned(null) };
    const view = split.def() ? split.view(noon) : null;
    if (!view) return { ...base, kind: 'plan' as const, ...planned(plan.next) };
    const name = (k: number) => view.days[k]?.name ?? '';
    // A workout going now moves the split on once it ends: the days ahead start from the session after it.
    const focus = view.now.kind === 'live' && i > 0 ? view.now.then[0] ?? -1 : view.now.focus;
    if (view.now.kind === 'planned' || view.now.kind === 'live') {
      const d = view.days[focus], known = d ? byId.get(d.routineId) : undefined;
      if (!d) return { ...base, kind: 'none' as const, ...planned(null) };
      // A split day the plan doesn't list (Set weekdays, a day with no weekday) has its exercises from the split itself.
      return { ...base, kind: 'plan' as const, ...(known ? planned(known) : { minutes: d.min, sets: d.exercises.map(e => Math.max(1, e.sets)).slice(0, 12) }), name: known?.name || d.name, routine: d.routineId };
    }
    return { ...base, kind: 'rest' as const, ...planned(null), next: focus >= 0 ? name(focus) || null : null, nextDay: view.now.nextDay ? weekdayWord(view.now.nextDay) : null };
  });
}

/** Everything the widgets draw for this account, as of `now`. */
export function buildSnapshot(repo: Repository, look: { palette: Palette; override: ThemeOverride; trueBlack?: boolean }, now = Date.now()): WidgetSnapshot {
  const date = new Date(now), prefs = loadSettingsPrefs(repo), foodToday = attributedDay(date), kj = prefs.units.energy === 'kJ';
  const water = readWater(repo), live = new TrainingData(repo, now).live();
  return {
    ...shell(look, now), account: widgetAccount(repo), hideFood: prefs.priv.hide || prefs.priv.lock,
    energyUnit: kj ? 'kJ' : 'kcal', weightUnit: prefs.units.weight,
    food: foodDays(repo, foodToday, kj), training: trainingDays(repo, date, weekLetters(prefs.units.week), prefs.units.week),
    water: { unit: water.unit, goalOz: Math.round(water.goal * FLOZ * 100) / 100,
      containers: quickContainers(water).slice(0, 3).map(c => ({ id: c.id, name: c.name, oz: c.oz, icon: c.icon })),
      days: Array.from({ length: FOOD_DAYS }, (_, i) => { const day = shiftDay(foodToday, i); return { day, start: at(day, 4), end: at(shiftDay(day, 1), 4), oz: Math.round(litresOn(water, day) * FLOZ * 100) / 100 }; }) },
    run: live ? { sessionId: live.id, hills: live.exercises.map(e => ({ id: e.entryId, sets: e.total, done: e.done })).slice(0, 12) } : null,
    saved: savedPresses(repo),
  };
}

function shell(look: { palette: Palette; override: ThemeOverride; trueBlack?: boolean }, now: number): WidgetSnapshot {
  return { v: 1, writtenAt: now, account: null, theme: look.override, dark: widgetColors('dark', look.palette, look.trueBlack), light: widgetColors('light', look.palette),
    words: widgetWords(), hideFood: false, energyUnit: 'kcal', weightUnit: 'lb', food: [], training: [], water: null, run: null, saved: [] };
}
/** Signed out: the app's colours and words, and nothing else. */
export const signedOutSnapshot = (now = Date.now()): WidgetSnapshot => shell({ palette: DEFAULT_PALETTE, override: 'dark' }, now);
