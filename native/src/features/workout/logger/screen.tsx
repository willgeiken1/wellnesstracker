import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { View, useWindowDimensions, type ScrollView } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { InlineFoot, InlineRows, InlineSub, InlineTiles, useInlineTray, type InlineItem, type InlineSwitch } from '@/components/inline-actions';
import { alpha } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useLayoutMotion } from '@/components/layout-motion';
import { keypad as typeKey } from '@/core/workout/rules';
import type { Row } from '@/data/rows';
import { sideDone, type WorkoutStore } from '@/data/workout/store';
import { useTheme } from '@/design/theme-provider';
import { useSettingsPrefs } from '@/features/settings/prefs';
import { ShellToast, showToast } from '@/features/shell/toast';
import { actionSheet } from '../action-sheet';
import { FinishSheet } from '../finish';
import { SetupEditor, setupLabel } from '../machine-setup';
import { tick } from '../haptics';
import { trainingNav } from '../nav';
import { SheetHost } from '../primitives';
import { clock, dayLabel } from '../training-data';
import { tr, trCount, trNames } from '../tr';
import { beginWorkout } from '../start-workout';
import { useWorkout } from '../use-workout';
import { warmCount } from '../warmups';
import { batchOf, dropNote, splitDayOf, splitNotes } from '../../splits/notes';
import { SplitStrip } from '../../splits/strip';
import { ElapsedClock } from './chrome';
import { DetailsSheet, StretchView } from './details';
import { Glyph } from './glyph';
import { Keypad, nextField, padLastOf, padValue, type PadKey, type PadState } from './keypad';
import { readWorkoutLook, type WkRest } from './look';
import { addWarmups, barFor, checkSet, checkSide, deleteSet, discardSession, exerciseDetails, focusAfterLog, loggerView, nextIn, nextUnfinished, noteOpenKey, plateText, removeExercise,
  hasWork, rpeKey, stepped, type ExerciseView, type SetField, type SetView } from './model';
import type { Side } from '@/core/workout/sides';
import { BottomFade, ExerciseList, JumpNav, ListNav, PagesNav, SwipeNav, type NavProps } from './navs';
import { loggerShows } from './on-screen';
import { RailNav } from './rail';
import { LT, type LoggerColors, useLoggerColors } from './parts';
import { HeaderRest, RestCapsule, RestKeeper, useRestControls } from './rest';
import { ExerciseCard, FoldLine, foldLine, type CardActs } from './rows';

/** Leave the logger for the Training tab; the workout keeps going. */
export function leaveLogger() {
  if (router.canGoBack()) router.back();
  else router.replace('/workouts');
}

/** The live logger (`workout-active`): starts or resumes the session named by the route, then logs it. */
export function TrainingLogger() {
  const { store } = useWorkout();
  const { routine, id, day } = useLocalSearchParams<{ id?: string; day?: string; routine?: string }>();
  const [error, setError] = useState(false), [pastId, setPastId] = useState<string | null>(null), [liveId, setLiveId] = useState<string | null>(null), started = useRef(false);
  const col = useLoggerColors();
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active || !store || started.current) return;
      started.current = true;
      try {
        if (id) store.beginEditing(id);
        else if (day) setPastId(store.startPast(day).id);
        // A link names a routine to start (the Workout widget's Start): it counts for the plan as Training's own Start does.
        else setLiveId((routine && !store.active() ? beginWorkout(store.repo, routine) : store.start(routine)).id);
      } catch { setError(true); }
    });
    return () => { active = false; };
  }, [store, routine, id, day]);
  // The workout this screen opened stays on it until it is finished or discarded, also once it counts as left open.
  const opened = liveId ? store?.repo.get('sessions', liveId) : undefined;
  const session = id ? store?.repo.get('sessions', id) : day ? (pastId ? store?.repo.get('sessions', pastId) : undefined)
    : opened && opened.deleted_at === null && opened.data.finished_at === null ? opened : store?.active();
  const shown = session?.deleted_at === null ? session.id : undefined;
  useEffect(() => shown ? loggerShows(shown) : undefined, [shown]);
  if (store && session && session.deleted_at === null) return <Logger key={session.id} store={store} session={session} />;
  return <View style={{ flex: 1, backgroundColor: col.c.bg, justifyContent: 'center', padding: 16 }}>
    {/* With nothing to log into (no workout store, or the workout could not start) the page still offers a way out. */}
    {(error || !store) && <EmptyState icon="workouts" color="training" title={tr('trainingNoWorkout')} action={{ label: tr('trainingCloseWorkout'), onPress: leaveLogger }} />}
  </View>;
}

/** Keeps the screen on while it is drawn; the logger draws it only while Settings > Workouts > Keep screen awake is on. */
function StayAwake() {
  useKeepAwake('workout');
  return null;
}

/** The store's repository, read from the store so the memos above follow each new store. */
const readsOf = (store: WorkoutStore) => store.repo;
const isWeight = (f: SetField) => f === 'weight' || f === 'rightWeight';
const PAD_GUESS = 480;

function Logger({ store, session }: { store: WorkoutStore; session: Row }) {
  const [prefs] = useSettingsPrefs();
  const look = readWorkoutLook(prefs.look.wk);
  const insets = useSafeAreaInsets(), col = useLoggerColors(), { reduceMotion } = useTheme(), glide = useLayoutMotion(), { height: winH } = useWindowDimensions();
  const past = store.pastMode(session.id), editing = session.data.finished_at != null;
  // The store is a new read of the repository after every change, so the view is read again exactly when the data moves,
  // and typing on the number pad (which only changes what this screen holds) never reads the whole workout again.
  const view = useMemo(() => loggerView(store, session), [store, session]);
  // An exercise added or swapped in a split day's workout is for today; its card offers to keep it in the day.
  // Read through the store itself (a new one after every change), so a choice made on the strip shows at once.
  const splitDay = useMemo(() => editing ? null : splitDayOf(readsOf(store), session.id), [store, session.id, editing]);
  const notes = useMemo(() => splitDay ? splitNotes(readsOf(store), session.id) : {}, [store, session.id, splitDay]);
  // `closed`: the open exercise was tapped shut, so the list shows every one as a line until another is tapped (Mockup v46).
  const [focusId, setFocusId] = useState<string | null>(null), [closed, setClosed] = useState(false), [reveal, setReveal] = useState(0);
  const [pad, setPad] = useState<PadState | null>(null), [padH, setPadH] = useState(PAD_GUESS);
  const [tagOpen, setTagOpen] = useState<string | null>(null), [flash, setFlash] = useState<{ id: string; index: number } | null>(null);
  const tray = useInlineTray(), [finishSheet, setFinishSheet] = useState(false), [stretch, setStretch] = useState<string | null>(null);
  // The exercise whose tray shows Superset's partners (mockup v36). A tray opened fresh starts with them closed.
  const [ssPick, setSsPick] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ name: string; title: string } | null>(null), [barH, setBarH] = useState(88), [list, setList] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null), scrollY = useRef(0), timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onScrollY = useCallback((y: number) => { scrollY.current = y; }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  const run = (fn: () => void) => { try { fn(); } catch { showToast(tr('trainingSaveError'), { color: 'warning' }); } };

  // Focus: the exercise tapped last, else the one with the next set to do, else the last one.
  const ids = view.exercises.map(e => e.entry.id);
  // None, once the person closed it: only where the exercises are a list, and nothing but a tap opens one again.
  const folds = look.nav === 'list' || look.nav === 'rail', none = closed && folds;
  const focusIdx = none ? -1 : (() => {
    const tapped = focusId ? ids.indexOf(focusId) : -1;
    if (tapped >= 0) return tapped;
    const cur = view.current ? ids.indexOf(view.current.entryId) : -1;
    if (cur >= 0) return cur;
    const open = view.exercises.findIndex(e => !e.all);
    return open >= 0 ? open : Math.max(0, ids.length - 1);
  })();
  const fe: ExerciseView | undefined = view.exercises[focusIdx];
  const target = fe ? nextIn(fe) : -1, nextEx = fe ? nextUnfinished(view, focusIdx) : none ? view.exercises.findIndex(e => view.current ? e.entry.id === view.current.entryId : !e.all) : -1;
  const focusOn = (id: string) => { setFocusId(id); setClosed(false); setReveal(r => r + 1); };

  // Rest: where it shows follows Settings › Appearance › Workout; an exercise with no set left to do hands it to the capsule.
  const timer = store.timer(), resting = !past && !!timer && timer.sessionId === session.id;
  const restPlace: WkRest | null = !resting ? null : look.rest === 'header' || look.rest === 'float' ? look.rest : target >= 0 ? look.rest : 'float';
  const allDone = view.exercises.length > 0 && view.exercises.every(e => e.all) && !editing;

  /* ---------- the number pad ---------- */
  const fresh = (entryId: string, index: number) => {
    const e = loggerView(store, session).exercises.find(x => x.entry.id === entryId);
    return e ? { e, s: e.sets[index] } : null;
  };
  const commit = (p: PadState | null = pad) => {
    if (!p || !p.edited) return;
    const value = p.buf.replace(/\.$/, '');
    if (value !== '') { run(() => store.editDraft(p.entryId, p.index, { [p.field]: value })); return; }
    // Cleared on the pad: the box goes back to its suggestion (a right side follows the left again). A logged set, or a
    // logged side of a unilateral set, keeps a value.
    const d = store.drafts(p.entryId)[p.index];
    if (d && !sideDone(d, p.field === 'rightWeight' || p.field === 'rightReps' ? 'right' : 'left') && (d[p.field] ?? '') !== '') run(() => store.editDraft(p.entryId, p.index, { [p.field]: '' }));
  };
  // The pad and its commit as of the last draw, for what runs outside a draw: an Undo on a toast, or leaving the screen.
  const padRef = useRef<PadState | null>(null), commitRef = useRef(commit);
  useEffect(() => { padRef.current = pad; commitRef.current = commit; });
  const closePad = () => { commit(); padRef.current = null; setPad(null); };
  /** Tuck the pad away as it stands now, even from a handler made several draws ago. */
  const tuckLatest = () => { const p = padRef.current; if (!p) return; padRef.current = null; commitRef.current(p); setPad(null); };
  // Leaving by any way (a swipe down, the system closing the screen) keeps what was typed, as long as the set is still there.
  useEffect(() => () => {
    const p = padRef.current;
    if (p && store.repo.get('entries', p.entryId)?.deleted_at === null) commitRef.current(p);
  }, [store.repo]);
  const padEx = pad ? view.exercises.find(x => x.entry.id === pad.entryId) : undefined;
  const padAt = padEx && pad && padEx.sets[pad.index] ? { e: padEx, s: padEx.sets[pad.index] } : null;
  const openBox = (e: ExerciseView, s: SetView, f: SetField, pageY: number) => {
    commit();
    setTagOpen(null);
    setPad({ entryId: e.entry.id, index: s.index, field: f, buf: '' });
    // Keep the box in view above the pad, as a keyboard would. The offset is the scroller on screen now: it is reset
    // whenever the scroller is a new one (another layout, or another exercise's page).
    const padTop = winH - padH, bottom = pageY + 40;
    if (bottom > padTop - 12) later(() => scroll.current?.scrollTo({ y: scrollY.current + bottom - padTop + 24, animated: !reduceMotion }), 30);
  };
  // Backspace on a box not yet typed in starts from what the box holds, as a text field would; a digit starts fresh.
  const padKey = (k: PadKey) => setPad(p => {
    if (!p) return p;
    const from = !p.edited && k === 'backspace' ? String(store.drafts(p.entryId)[p.index]?.[p.field] ?? '') : p.buf;
    return { ...p, buf: typeKey(from, k, isWeight(p.field), padAt?.e.unit ?? 'lb'), edited: true };
  });
  const padField = (f: SetField) => { commit(); setPad(p => p && { ...p, field: f, buf: '', edited: false }); };
  const padStep = (dir: 1 | -1) => {
    if (!pad || !padAt) return;
    const { e, s } = padAt, v = padValue(s, pad.field, pad);
    const next = isWeight(pad.field) ? stepped(store, e.name, e.unit, v, dir) : Math.max(0, Math.round(v) + dir);
    run(() => store.editDraft(e.entry.id, s.index, { [pad.field]: String(next) }));
    setPad({ ...pad, buf: '', edited: false });
  };
  const steps = (() => {
    if (!pad || !padAt) return { up: 0, down: 0 };
    const v = padValue(padAt.s, pad.field, pad);
    if (!isWeight(pad.field)) return { up: 1, down: 1 };
    return { up: stepped(store, padAt.e.name, padAt.e.unit, v, 1) - v, down: v - stepped(store, padAt.e.name, padAt.e.unit, v, -1) };
  })();
  const padLast = () => {
    if (!pad || !padAt) return;
    const { e, s } = padAt, right = pad.field === 'rightWeight' || pad.field === 'rightReps', last = padLastOf(s, pad.field);
    if (!last) return;
    run(() => store.editDraft(e.entry.id, s.index, right ? { rightWeight: String(last.w), rightReps: String(last.r) } : { weight: String(last.w), reps: String(last.r) }));
    setPad({ ...pad, buf: '', edited: false });
  };
  const padNext = () => {
    if (!pad || !padAt) return;
    commit();
    const next = nextField(padAt.e, pad.field);
    if (next) setPad({ ...pad, field: next, buf: '', edited: false }); else setPad(null);
  };
  const padLog = () => {
    if (!pad) return;
    commit();
    const p = pad;
    setPad(null);
    const now = fresh(p.entryId, p.index);
    // A unilateral set's pad logs the side it types into, as a set of its own.
    if (now) check(now.e, now.s, now.e.unilateral ? (p.field === 'rightWeight' || p.field === 'rightReps' ? 'right' : 'left') : undefined);
  };
  /** Any other action first tucks the pad away, keeping what was typed. */
  const tuck = () => { if (pad) closePad(); };

  /* ---------- logging ---------- */
  const check = (e0: ExerciseView, s0: SetView, side?: Side) => {
    tuck();
    // Read the set again: what the pad just saved must be logged, never a stale copy.
    const now = fresh(e0.entry.id, s0.index) ?? { e: e0, s: s0 };
    let result: ReturnType<typeof checkSet> = 'invalid';
    run(() => { result = side && now.e.unilateral ? checkSide(store, now.e, now.s, side) : checkSet(store, now.e, now.s); });
    if (result === 'invalid') { showToast(tr('trainingSetInvalid'), { color: 'warning' }); return; }
    setTagOpen(null);
    if (result !== 'done') return;
    tick(store.repo);
    const after = loggerView(store, session), ex = after.exercises.find(x => x.entry.id === e0.entry.id), set = ex?.sets[s0.index];
    // A record is told once the set is whole: for a unilateral set, by its weaker side once both are in.
    if (ex && set?.pr && set.done && ex.best) showToast(tr('trainingNewPr', { name: ex.label, set: `${ex.best.w} ${ex.unit} × ${ex.best.r}` }), { color: 'warning' });
    setFlash({ id: e0.entry.id, index: s0.index });
    later(() => setFlash(f => f && f.id === e0.entry.id && f.index === s0.index ? null : f), 900);
    const to = focusAfterLog(after, e0.entry.id);
    if (to !== e0.entry.id) { glide(); setStretch(null); focusOn(to); } else setFocusId(to);
  };
  const tag = (e: ExerciseView, s: SetView, t: 'warmup' | 'failure') => {
    run(() => store.editDraft(e.entry.id, s.index, { tag: (t === 'warmup' ? s.warm : s.failure) ? null : t }));
    setTagOpen(null);
  };
  const removeSet = (e: ExerciseView, s: SetView) => run(() => {
    glide(); setTagOpen(null);
    const undo = deleteSet(store, e.entry.id, s.index);
    // The pad points at a set by its place, which Undo moves: what was typed is kept, then the pad goes.
    showToast(tr('trainingSetDeleted'), { color: 'training', action: { label: tr('trainingUndo'), onAction: () => { tuckLatest(); run(undo); } } });
  });
  /** A logged set goes only after a confirmation; a set not logged yet goes at once, with Undo. */
  const askRemoveSet = (e: ExerciseView, s: SetView) => {
    if (!s.done) { removeSet(e, s); return; }
    actionSheet({ title: s.warm ? tr('trainingWarmTitle', { name: e.label }) : tr('trainingSetTitle', { name: e.label, n: s.num }), message: tr('wkRemoveLoggedBody'),
      actions: [{ label: tr('wkRemoveSet'), destructive: true, run: () => removeSet(e, s) }] });
  };
  /** The exercise's actions (mockup v35, Will Dec 13: inline), as a tray under its title that its ⋯ opens and closes:
   * History and the note; Rest, its bar and steps, Unilateral (a switch, before anything is logged) and Superset; then Swap,
   * and Remove set apart in red. An action closes the tray, then runs; the switch flips in place, and Superset opens its
   * partners right in the tray (mockup v36, Will Dec 15). */
  const exerciseTray = (e: ExerciseView) => {
    const go = (fn: () => void) => () => tray.run(fn);
    const eq = store.preferences().exercise(e.name).equipment, mine = groupOf(e), picking = ssPick === e.entry.id;
    // Superset adds a partner while the group has room (three at most) and someone is left to add.
    const canAdd = mine.length < 3 && view.exercises.length > mine.length;
    const rows: (InlineItem | InlineSwitch)[] = [
      ...(past ? [] : [{ key: 'rest', icon: 'timer' as const, title: tr('wkTrayRest'), value: clock(e.rest * 1000), nav: true, label: tr('trainingRestFor'), testID: 'tray-rest',
        onPress: go(() => trainingNav.restEdit(e.entry.id)) }]),
      // Its own bar, plate step, unit and notes, kept for every workout with this exercise.
      { key: 'bar', icon: 'mo-bar', title: !eq || eq === 'machine' || eq === 'cable' ? tr('machineSetup') : tr('wkTrayBar'), nav: true, testID: 'tray-bar',
        onPress: go(() => setSetup({ name: e.name, title: setupLabel(eq) })) },
      // Unilateral is set before any set or side is logged, as before, so a logged set never changes shape.
      ...(store.hasLogged(e.entry.id) ? [] : [{ key: 'uni', icon: 'mo-uni' as const, title: tr('wkTrayUni'), hint: tr('wkTrayUniHint'), value: e.unilateral, testID: 'tray-uni',
        onChange: (on: boolean) => run(() => store.setUnilateral(e.entry.id, on)) }]),
      ...(e.superset.length ? [{ key: 'unlink', icon: 'mo-ss' as const, title: tr('trainingSupersetUnlink'), hint: tr('trainingSupersetNames', { names: trNames(e.superset) }),
        testID: 'tray-unlink', onPress: go(() => unlink(e)) }] : []),
      // Opens and closes the partners under it; the tray stays open.
      ...(canAdd ? [{ key: 'ss', icon: 'mo-ss' as const, title: mine.length > 1 ? tr('wkTrayAddSuperset') : tr('wkTraySuperset'),
        hint: picking ? tr('wkTraySupersetPick') : undefined, nav: !picking, expanded: picking, testID: 'tray-superset',
        label: mine.length > 1 ? tr('wkTrayAddSupersetLabel') : tr('trainingSupersetLink'),
        onPress: () => setSsPick(p => (p === e.entry.id ? null : e.entry.id)) }] : []),
    ];
    const partners = picking && canAdd ? view.exercises.filter(x => !mine.includes(x.entry.id)) : [];
    return <View style={{ gap: 8 }}>
      <InlineTiles items={[
        { key: 'history', icon: 'history', title: tr('wkTrayHistory'), label: tr('trainingExHistory'), testID: 'tray-history', onPress: go(() => trainingNav.exercise(e.name)) },
        { key: 'note', icon: 'note', title: e.note == null ? tr('trainingAddNote') : tr('trainingRemoveNote'), testID: 'tray-note',
          onPress: go(() => e.note == null ? store.repo.localSave(noteOpenKey(e.entry.id), true) : saveNote(e, null)) },
      ]} />
      <InlineRows items={rows} />
      {partners.length ? <InlineSub lead={tr('trainingSupersetPick')} testID="tray-partners">
        <InlineRows items={partners.map(x => ({ key: `pair:${x.entry.id}`, icon: 'plus' as const, title: x.label,
          hint: x.superset.length ? tr('wkInSuperset', { names: trNames(x.superset) }) : foldLine(x),
          label: tr('supersetWith', { name: x.label }), testID: `tray-pair-${x.entry.id}`, onPress: go(() => linkWith(e, x)) }))} />
      </InlineSub> : null}
      <InlineFoot items={[
        { key: 'swap', icon: 'swap', title: tr('sxSwapExercise'), testID: 'tray-swap', onPress: go(() => trainingNav.picker({ mode: 'replace', entry: e.entry.id })) },
        { key: 'remove', icon: 'trash', title: tr('trainingRemoveExercise'), short: tr('wkTrayRemove'), danger: true, testID: 'tray-remove', onPress: go(() => run(() => {
          glide();
          const undo = removeExercise(store, e.entry.id), back = dropNote(store.repo, session.id, e.entry.id);
          showToast(tr('trainingRemoved', { name: e.label }), { color: 'training', action: { label: tr('trainingUndo'), onAction: () => { tuckLatest(); run(() => { undo(); back(); }); } } });
        })) },
      ]} />
    </View>;
  };
  /** The entries in an exercise's superset, in workout order (just itself when it is in none). */
  const groupOf = (x: ExerciseView) => {
    const g = store.supersetGroup(x.entry);
    return g ? view.exercises.filter(y => store.supersetGroup(y.entry) === g).map(y => y.entry.id) : [x.entry.id];
  };
  /** Its partners' names as the workout reads now, after a change. */
  const partnersNow = (id: string) => loggerView(store, session).exercises.find(x => x.entry.id === id)?.superset ?? [];
  /** Alternate sets with `x`: one superset, of three at most. The partner's own pair comes along when the three fit;
   * otherwise the partner leaves its pair (which stays linked if two are left) and joins this one. */
  const linkWith = (e: ExerciseView, x: ExerciseView) => run(() => {
    const mine = groupOf(e), theirs = groupOf(x), all = [...new Set([...mine, ...theirs])];
    if (all.length <= 3) store.linkSuperset(all);
    else {
      const left = theirs.filter(id => id !== x.entry.id);
      store.repo.atomic(() => {
        store.linkSuperset([...mine, x.entry.id]);
        if (left.length > 1) store.linkSuperset(left);
      });
    }
    showToast(tr('wkSupersetLinked', { name: e.label, names: trNames(partnersNow(e.entry.id)) }), { color: 'training' });
  });
  /** Take it out of its superset; the others stay linked when two are left. Undo puts the superset back as it was. */
  const unlink = (e: ExerciseView) => run(() => {
    const was = groupOf(e), names = trNames(e.superset), rest = was.filter(id => id !== e.entry.id);
    if (rest.length > 1) store.linkSuperset(rest); else store.unlinkSuperset(e.entry.id);
    showToast(tr('wkSupersetUnlinked', { name: e.label, names }), { color: 'training', action: { label: tr('trainingUndo'), onAction: () => run(() => {
      const back = was.filter(id => store.repo.get('entries', id)?.deleted_at === null);
      if (back.length > 1) store.linkSuperset(back);
    }) } });
  });
  const saveNote = (e: ExerciseView, text: string | null) => run(() => {
    const row = store.repo.get('entries', e.entry.id);
    if (!row) return;
    store.repo.atomic(() => {
      store.repo.save('entries', { ...row.data, notes: text == null ? null : text.trim().slice(0, 2000) || null }, row.id);
      store.repo.localSave(noteOpenKey(row.id), text != null);
    });
  });
  /** A note still being typed when its exercise closes is kept, unless the note or the exercise was just removed. */
  const keepNote = (e: ExerciseView, text: string) => {
    const row = store.repo.get('entries', e.entry.id);
    if (row?.deleted_at === null && (row.data.notes != null || store.repo.localGet(noteOpenKey(row.id)) === true)) saveNote(e, text);
  };
  const discard = () => actionSheet({ title: tr('trainingDiscardTitle'), message: tr('trainingDiscardBody'), cancel: tr('trainingKeepLogging'), actions: [
    { label: tr('trainingDiscardWorkout'), destructive: true, run: () => run(() => {
      discardSession(store, session.id); leaveLogger(); showToast(tr('trainingDiscarded'));
    }) },
  ] });
  const finish = () => {
    tuck();
    if (past || editing) { setFinishSheet(true); return; }
    if (!hasWork(view)) {
      actionSheet({ title: tr('trainingNoneChecked'), message: tr('trainingNoneCheckedBody'), cancel: tr('trainingKeepLogging'),
        actions: [{ label: tr('trainingDiscardWorkout'), destructive: true, run: () => run(() => { discardSession(store, session.id); leaveLogger(); showToast(tr('trainingDiscarded')); }) }] });
      return;
    }
    const go = () => run(() => {
      store.finish(session.id, { startedAt: Number(session.data.started_at), finishedAt: store.endTime(session.id), notes: String(session.data.notes ?? '') });
      router.replace({ pathname: '/workout/summary', params: { id: session.id, just: '1' } });
    });
    const left = view.total - view.done;
    if (left) actionSheet({ title: trCount('trainingUnchecked', left), message: tr('trainingUncheckedBody'), cancel: tr('trainingKeepLogging'),
      actions: [{ label: tr('trainingFinishWorkout'), run: go }] });
    else go();
  };
  const addExercise = () => { tuck(); trainingNav.picker({ mode: 'add', session: session.id }); };
  const name = String(session.data.name ?? '') || tr('trainingEmptyWorkout');

  const acts: CardActs = {
    box: openBox,
    num: (e, s) => { tuck(); glide(); setTagOpen(o => o === `${e.entry.id}:${s.index}` ? null : `${e.entry.id}:${s.index}`); },
    log: (e, s, side) => check(e, s, side),
    tag: (e, s, t) => { tuck(); tag(e, s, t); },
    remove: (e, s) => { tuck(); askRemoveSet(e, s); },
    rpe: (e, s, v) => store.repo.localSave(rpeKey(e.entry.id, s.index), s.rpe === v ? null : v),
    more: e => { tuck(); if (!tray.isOpen(e.entry.id)) setSsPick(p => (p === e.entry.id ? null : p)); tray.toggle(e.entry.id); },
    tray: e => exerciseTray(e),
    trayOpen: e => tray.isOpen(e.entry.id),
    addSet: e => { tuck(); run(() => { glide(); store.addSet(e.entry.id); }); },
    warm: e => { tuck(); run(() => { glide(); addWarmups(store, e.entry.id, warmCount(prefs.work.warmN)); }); },
    note: (e, text) => saveNote(e, text),
    noteLeft: (e, text) => keepNote(e, text),
    info: e => { tuck(); setStretch(e.entry.id); },
  };
  const plates = (e: ExerciseView) => {
    const s = e.sets[target];
    if (!e.barbell || !s || s.done) return null;
    const w = Number(s.draft.weight || s.weightHint);
    return w ? plateText(w, e.unit, barFor(store, e.name, e.unit), store.preferences().plateSet(e.unit)) : null;
  };
  const card = (ei: number, opts: { eyebrow?: string; solo?: boolean; closes?: boolean } = {}) => {
    const e = view.exercises[ei], focused = ei === focusIdx, t = focused ? target : -1;
    const tagIdx = tagOpen?.startsWith(`${e.entry.id}:`) ? Number(tagOpen.split(':')[1]) : null;
    const cardEl = <ExerciseCard e={e} ei={ei} target={t} pad={pad} tagOpen={tagIdx} flash={flash?.id === e.entry.id ? flash.index : null}
      plates={focused ? plates(e) : null} rest={focused ? inRow : null}
      info={focused && look.info === 'stretch' ? 'stretch' : null} eyebrow={opts.eyebrow} solo={opts.solo} onClose={opts.closes ? closeOpen : undefined} col={col} acts={acts} />;
    // The split day's strip sits just under the exercise's card, between it and the next (split-editor-final `.keep`).
    const note = strip(ei, opts.solo ? 10 : -2);
    return note ? <View>{cardEl}{note}</View> : cardEl;
  };
  /** The split day's note on an exercise added or swapped in today, with Keep in the day. Nothing once it is put away. */
  const strip = (ei: number, top = 0) => {
    const e = view.exercises[ei], note = notes[e.entry.id];
    if (!splitDay || !note || note.dismissed) return undefined;
    // Exercises added together share one line, under the last of them still in the workout.
    const group = view.exercises.filter(x => batchOf(notes, e.entry.id).includes(x.entry.id));
    if (group.length > 1 && group[group.length - 1].entry.id !== e.entry.id) return undefined;
    return <View style={{ marginTop: top, marginBottom: 10 }}>
      <SplitStrip repo={store.repo} sessionId={session.id} entryId={e.entry.id} names={group.length > 1 ? group.map(x => x.name) : [e.name]} day={splitDay.name} note={note} /></View>;
  };
  /** Closes the open exercise. What was typed on the pad is kept, a rest goes on, and the row tapped stays where it is. */
  const closeOpen = () => { tuck(); glide(); tray.close(); setSsPick(null); setTagOpen(null); setStretch(null); setClosed(true); };
  const inRow = restPlace === 'log' || restPlace === 'inline' ? { store, sessionId: session.id, mode: restPlace } : null;
  /** An exercise moved from place `from` to `to` in the list (a drag, or VoiceOver's Move earlier and Move later). */
  const moveTo = (from: number, to: number) => {
    const e = view.exercises[from];
    if (e && to >= 0 && to < view.exercises.length && to !== from) run(() => store.moveEntryTo(e.entry.id, to));
  };
  // A folded exercise keeps its split note too, so a second swap's line is never hidden behind the focused one.
  const fold = (ei: number, next: boolean, at = ei) => {
    const line = <FoldLine e={view.exercises[ei]} ei={ei} at={at} next={next} col={col} onStep={d => moveTo(ei, ei + d)}
      onPress={() => { tuck(); glide(); setTagOpen(null); setStretch(null); focusOn(view.exercises[ei].entry.id); }} />;
    const note = strip(ei, 8);
    return note ? <View>{line}{note}</View> : line;
  };

  // The details for the focused exercise and for the stretched one. Each exercise in the view is read again after any change
  // to the workout or its setup (a swap, a new unit or step), so they follow it, and stay put while the pad types.
  const details = useMemo(() => fe ? exerciseDetails(store, session, fe) : null, [store, session, fe]);
  const stretchEx = stretch ? view.exercises.find(e => e.entry.id === stretch) : undefined;
  const stretchD = useMemo(() => !stretchEx ? null : stretchEx === fe && details ? details : exerciseDetails(store, session, stretchEx), [store, session, stretchEx, fe, details]);
  const sheetOn = look.info === 'sheet' && !!fe && !!details;
  // A rest that is running keeps its capsule, with its steps and Skip, even once every set is logged: it then sits under
  // the all done card, the two stacked so neither covers the other.
  const floatRest = restPlace === 'float';
  const stackBottom = sheetOn ? barH + 10 : Math.max(16, insets.bottom + 8);
  const stackH = (allDone ? 150 : 0) + (floatRest ? 74 : 0) + (allDone && floatRest ? 10 : 0);
  const listBottom = (pad ? padH + 24 : 0) + (sheetOn ? barH : insets.bottom) + (allDone && floatRest ? 254 : allDone ? 170 : floatRest ? 96 : 40);
  // The scroller on screen is a new one with another layout, or (one exercise at a time) another exercise: its offset
  // starts again from the top. Swipe keeps one per page and reports the page in view itself.
  const scroller = `${look.nav}|${look.nav === 'jump' || look.nav === 'pages' ? fe?.entry.id ?? '' : ''}`;
  useEffect(() => { scrollY.current = 0; }, [scroller]);

  const footer = <View style={{ gap: 10, marginTop: 14 }}>
    {view.exercises.length === 0 && <View style={{ borderRadius: 20, padding: 16, backgroundColor: col.card, boxShadow: col.k.cardEdge, marginBottom: 6 }}>
      <EmptyState icon="workouts" color="training" title={tr('trainingEmptyWorkout')} description={tr('trainingEmptyWorkoutSub')} />
    </View>}
    <Button label={tr('trainingAddExercise')} full variant="secondary" color="training" icon="plus" onPress={addExercise} />
    {/* No Reorder button (mockup v35, Will Dec 13): in the list each exercise drags by its handle, right where it is. */}
    {editing ? null : <Button label={tr('trainingDiscardWorkout')} full variant="destructive" icon="trash" onPress={() => { tuck(); discard(); }} />}
  </View>;
  // Moving to another exercise tucks the pad away first, keeping what was typed: its set may no longer be on screen,
  // and Log must never log a set that can't be seen.
  const nav: NavProps = { view, focus: focusIdx, col, card, fold, next: nextEx, onFocus: i => { tuck(); if (folds) glide(); focusOn(view.exercises[i].entry.id); }, onClose: closeOpen, onBackground: tuck,
    footer, bottom: listBottom, scroll, onScrollY, reveal, onList: () => { tuck(); setList(true); },
    // A drag in the list moves the exercise in place; focus stays on the exercise it was on.
    onMove: moveTo,
    rail: { acts, pad, tagOpen, flash, target, rest: inRow, info: look.info, plates: fe ? plates(fe) : null, strip, onFinish: finish } };
  const Nav = { list: ListNav, swipe: SwipeNav, jump: JumpNav, pages: PagesNav, rail: RailNav }[look.nav];

  return <View style={{ flex: 1, backgroundColor: col.c.bg }}>
    {awake(prefs) && <StayAwake />}
    {!past && <RestKeeper store={store} sessionId={session.id} />}
    <Header name={name} store={store} session={session} past={past} restInHeader={restPlace === 'header'} col={col} top={insets.top} onFinish={finish}
      onLeave={() => { tuck(); leaveLogger(); }} />
    <View style={{ flex: 1 }}>
      <Nav {...nav} />
      {(allDone || floatRest || sheetOn) && <BottomFade col={col} height={stackBottom + stackH + 22} />}
      {(allDone || floatRest) && <View pointerEvents="box-none" style={{ position: 'absolute', left: 14, right: 14, bottom: stackBottom, gap: 10 }}>
        {allDone && <AllDone name={name} startedAt={Number(session.data.started_at)} over={store.wasLeftOpen(session.id) ? store.endTime(session.id) : undefined} col={col} onAdd={addExercise} onFinish={finish} />}
        {floatRest && <FloatRest store={store} sessionId={session.id} col={col} onExpand={() => trainingNav.rest(store.timer()?.entryId)} />}
      </View>}
    </View>
    {sheetOn && fe && details && <DetailsSheet e={fe} d={details} col={col} top={insets.top + 64} bottomInset={insets.bottom} onBar={setBarH} />}
    {stretchEx && stretchD && look.info === 'stretch' && <StretchView e={stretchEx} d={stretchD} eyebrow={stretchD.main ?? ''}
      col={col} top={insets.top} bottomInset={insets.bottom} onClose={() => setStretch(null)} />}
    {pad && padAt && <>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 29, backgroundColor: col.k.scrim, opacity: 0.5 }} />
      <Keypad e={padAt.e} s={padAt.s} pad={pad} steps={steps} col={col} bottom={Math.max(34, insets.bottom + 8)} onKey={padKey} onField={padField} onStep={padStep}
        onLast={padLast} onNext={padNext} onLog={padLog} onClose={closePad} onHeight={setPadH} />
    </>}
    {/* A toast (a record, an undo) sits just above whatever is at the bottom: the number pad, the rest capsule or the sheet's bar. */}
    <ShellToast bottom={Math.max(insets.bottom - 8, (pad ? Math.max(34, insets.bottom + 8) + padH
      : (allDone || floatRest || sheetOn) ? stackBottom + stackH : 0) + 10 - 92)} />
    <SheetHost visible={!!setup} onClose={() => setSetup(null)}>
      {setup && <SetupEditor store={store} name={setup.name} title={setup.title} onClose={() => setSetup(null)} />}
    </SheetHost>
    <SheetHost visible={list && look.nav === 'jump'} onClose={() => setList(false)}>
      {list && <ExerciseList view={view} focus={focusIdx} col={col} onPick={i => { tuck(); setList(false); glide(); setStretch(null); focusOn(view.exercises[i].entry.id); }}
        onAdd={() => { setList(false); addExercise(); }} onClose={() => setList(false)} />}
    </SheetHost>
    <SheetHost visible={finishSheet} onClose={() => setFinishSheet(false)}>
      {finishSheet && <FinishSheet store={store} session={session} onClose={() => setFinishSheet(false)} />}
    </SheetHost>
  </View>;
}

const awake = (prefs: ReturnType<typeof useSettingsPrefs>[0]) => prefs.work.awake;

/** Each side of the header holds at least the back button: chevron 22, gap 1, "Training" at 17 pt (about 62) and its padding. */
const SIDE_MIN = 96;
/** The header (`.nav`): back to Training, the workout's name and clock (or the rest countdown), and Finish. */
function Header({ name, store, session, past, restInHeader, col, top, onFinish, onLeave }: {
  name: string; store: WorkoutStore; session: Row; past: boolean; restInHeader: boolean; col: LoggerColors; top: number; onFinish: () => void; onLeave: () => void;
}) {
  const { c } = col;
  // Left open, it shows the day it was started: a clock still counting from then would say days.
  const over = !past && store.wasLeftOpen(session.id);
  return <View testID="logger-header" style={{ paddingTop: top }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4, paddingHorizontal: 12, paddingBottom: 10 }}>
      {/* The back button as the kit's (.nb .back, 17 pt): both sides keep room for it whole, and a long name wraps instead. */}
      <View style={{ flex: 1, minWidth: SIDE_MIN, alignItems: 'flex-start' }}>
        <Tappable dim="text" testID="logger-back" accessibilityRole="button" accessibilityLabel={tr('trainingMinimize')} onPress={onLeave}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 1, height: 44, paddingRight: 8 }}>
          <Glyph name="down" size={22} color={c.accent} />
          <LT w={500} s={17} tr={-0.01} color={c.accent}>{tr('trainingTitle')}</LT>
        </Tappable>
      </View>
      <View style={{ maxWidth: 180, flexShrink: 1, alignItems: 'center' }} accessibilityRole="header">
        <LT w={700} s={16} lh={1.15} lines={2} color={c.text} style={{ textAlign: 'center' }}>{name}</LT>
        {past ? <LT w={600} s={13} num color={c['text-muted']}>{String(session.data.day)}</LT>
          : over ? <LT w={600} s={13} num color={c['text-muted']}>{dayLabel(String(session.data.day))}</LT>
          : restInHeader ? <HeaderClock store={store} sessionId={session.id} col={col} />
            : <View accessible accessibilityLabel={tr('trainingElapsedTime')}><ElapsedClock startedAt={Number(session.data.started_at)} color={c['text-muted']} /></View>}
      </View>
      <View style={{ flex: 1, minWidth: SIDE_MIN, alignItems: 'flex-end' }}>
        <Tappable dim="fill" testID="finish-button" accessibilityRole="button" accessibilityLabel={tr('trainingFinish')} onPress={onFinish} hitSlop={{ top: 5, bottom: 5 }}
          style={{ height: 34, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center', backgroundColor: c.text }}>
          <LT w={700} s={14} color={c.bg}>{tr('trainingFinish')}</LT>
        </Tappable>
      </View>
    </View>
    {restInHeader && <HeaderBar store={store} sessionId={session.id} col={col} />}
  </View>;
}
function HeaderClock({ store, sessionId, col }: { store: WorkoutStore; sessionId: string; col: LoggerColors }) {
  const rest = useRestControls(store, sessionId);
  return <LT w={700} s={13} num color={col.go}>{tr('wkRestTime', { time: rest?.text ?? clock(0) })}</LT>;
}
function HeaderBar({ store, sessionId, col }: { store: WorkoutStore; sessionId: string; col: LoggerColors }) {
  const rest = useRestControls(store, sessionId);
  return rest ? <HeaderRest rest={rest} col={col} /> : null;
}
function FloatRest({ store, sessionId, col, onExpand }: { store: WorkoutStore; sessionId: string; col: LoggerColors; onExpand: () => void }) {
  const rest = useRestControls(store, sessionId);
  return rest ? <RestCapsule rest={rest} col={col} onExpand={onExpand} /> : null;
}

/** Every set is logged (`.alld`): what's done, and Add exercise or Finish workout. */
function AllDone({ name, startedAt, over, col, onAdd, onFinish }: { name: string; startedAt: number; /** Left open: when its last set was logged. */ over?: number; col: LoggerColors; onAdd: () => void; onFinish: () => void }) {
  const { c, go } = col, { reduceMotion } = useTheme();
  const btn = (label: string, primary: boolean, onPress: () => void, icon?: 'plus') => <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={{ flex: 1, height: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: primary ? go : c['surface-2'] }}>
    {icon && <Glyph name={icon} size={18} weight={2.2} color={c.text} />}
    <LT w={700} s={15} color={primary ? c['on-accent'] : c.text}>{label}</LT>
  </Tappable>;
  return <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(350)} accessibilityRole="summary"
    style={{ borderRadius: 24, backgroundColor: c.surface, padding: 16, boxShadow: `${col.k.lift}, 0px 0px 0px 1px ${c.hair}` }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(c.warning, 0.14) }}>
        <Glyph name="trophy" size={22} weight={2} color={c.warning} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <LT w={700} s={18} lines={2} color={c.text}>{tr('wkAllLogged')}</LT>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <LT w={600} s={13} lines={2} color={c['text-muted']} style={{ flexShrink: 1 }}>{`${name} · `}</LT>
          {over === undefined ? <ElapsedClock startedAt={startedAt} color={c['text-muted']} /> : <LT w={600} s={13} num color={c['text-muted']}>{clock(over - startedAt)}</LT>}
        </View>
      </View>
    </View>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {btn(tr('trainingAddExercise'), false, onAdd, 'plus')}
      {btn(tr('trainingFinishWorkout'), true, onFinish)}
    </View>
  </Animated.View>;
}
