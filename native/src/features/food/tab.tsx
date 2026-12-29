import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedRef, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { Button, Icon, IconButton, KitText, PageHeader, Ring, StackGapContext, Tappable, alpha, useKit, useSelectionHaptic } from '@/components/kit';
import type { Repository } from '@/data/repository';
import { useHealthDays } from '@/features/health/use-health-days';
import { lastDays } from '@/features/health/days';
import { pageEndSpace } from '@/features/shell/geometry';
import { useQuickActions, useShellEditMode, type QuickActionHandlers } from '@/features/shell/registry';
import { TileGrid, tileEdit, useTileEdit } from '@/features/tiles';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import { addWater, mealName } from './actions';
import { daySums, dayView, fullDate, nextMealId, plural, shortDate, stripDays } from './day';
import { useSettingsPrefs } from '@/features/settings/prefs';
import { combos, shiftDay } from './model';
import { foodRoutes } from './nav';
import { pickFoodDay, setBurned, useFoodDay } from './selection';
import { setFoodTileRepo } from './tiles';
import { useFoodRevision } from './use-food-revision';
import { quickContainers, readWater, sizeText } from './water';
import { enAmt, useEnergyUnit, type EnergyUnit } from './energy';

/** Apple Health's active calories for the strip's two weeks, kept in memory for the tiles. */
function useBurned(focused: boolean) {
  const health = useHealthDays(focused, undefined, 14);
  useEffect(() => {
    const kcal = health?.activeKcal;
    if (!kcal) { setBurned({}); return; }
    const days = lastDays(new Date(), 14), map: Record<string, number> = {};
    kcal.forEach((v, i) => { if (v != null) map[days[i]] = v; });
    setBurned(map);
  }, [health]);
}

/** What the Food tab reads for today and for the day it shows. `revision` is the repository's: the compiler keeps a call's answer while its arguments
 * stay the same, and the repository is the same object after a save, so without it the tab kept the day as it first read it. */
function tabData(repo: Repository, day: string, today: string, _revision: number) {
  return { todayView: dayView(repo, today, { today }), shown: dayView(repo, day, { today }) };
}

/**
 * The + menu's Food actions, for the day the tab shows (Cole's menus audit, Nov 27, items 1, 2 and 7: on an earlier day
 * they used to suggest today's next meal, add water to today in one tap, and describe yesterday from today). Each one
 * works on `day` and says so when it isn't today:
 * - Log a meal, Scan, Quick add and Saved meals open on that day's next meal, and the hint names the day.
 * - Water adds a drink in one tap only for today; for an earlier day it opens that day's Water sheet, so nothing is
 *   written to a day you didn't mean.
 * - Copy meals describes the day it copies from (the day before `day`), as the Copy sheet does.
 * `_revision` is there for the same reason as tabData's: so a save is read again.
 */
export function foodQuickActions(repo: Repository, day: string, today: string, eu: EnergyUnit, _revision = 0): QuickActionHandlers {
  const isToday = day === today, on = shortDate(day), view = dayView(repo, day, { today });
  const from = shiftDay(day, -1), before = dayView(repo, from, { today });
  const water = readWater(repo), saved = combos(repo), first = isToday ? quickContainers(water)[0] : undefined;
  const next = nextMealId(view), nextName = mealName(repo, next);
  const copied = before.logged ? `${plural(before.logged, t('foodMealWord'), t('foodMealsWord'))}, ${enAmt(before.eaten, eu)}` : undefined;
  return {
    meal: { run: () => foodRoutes.log(next),
      hint: isToday ? fill(t('shellMealNext'), { meal: nextName }) : fill(t('shellMealFor'), { meal: nextName, day: on }),
      hints: isToday ? [fill(t('shellMealNext'), { meal: nextName }), fill(t('shellMealNextShort'), { meal: nextName })]
        : [fill(t('shellMealFor'), { meal: nextName, day: on }), on] },
    scan: { run: () => foodRoutes.barcode(next) },
    water: { run: () => { if (first) addWater(repo, day, { c: first }); else foodRoutes.water(); },
      hint: first ? `${first.name}, ${sizeText(first.oz, water.unit)}` : isToday ? undefined : fill(t('shellWaterFor'), { day: on }),
      hints: first ? [`${first.name}, ${sizeText(first.oz, water.unit)}`, fill(t('foodWaterAdds'), { size: sizeText(first.oz, water.unit) })]
        : isToday ? undefined : [fill(t('shellWaterFor'), { day: on }), on] },
    quick: { run: () => foodRoutes.quick(next) },
    saved: { run: () => foodRoutes.saved(next), hint: saved.length ? fill(t('foodNSaved'), { n: saved.length }) : undefined },
    copy: { run: () => foodRoutes.copy(before.logged),
      hint: isToday ? copied : copied && fill(t('shellCopyFrom'), { day: shortDate(from) }),
      hints: !copied ? undefined : isToday ? [copied, t('shellHint_copy'), t('shellHintShort_copy')]
        : [fill(t('shellCopyFrom'), { day: shortDate(from) }), shortDate(from)] },
    tiles: { run: () => tileEdit.set('food', true) },
  };
}

/**
 * The Food tab: the date and title with Scan and Log, a two week strip of days (each a ring of that day's calories), a
 * line saying which day you are logging for and the way back when that isn't today, then the Food tiles, which follow it.
 */
export function FoodTab({ repo }: { repo: Repository }) {
  const k = useKit(), insets = useSafeAreaInsets(), scrollRef = useAnimatedRef<Animated.ScrollView>();
  const focused = useIsFocused();
  const revision = useFoodRevision(repo);
  useBurned(focused);
  setFoodTileRepo(repo);
  const sel = useFoodDay(), eu = useEnergyUnit();
  const { editing } = useTileEdit('food');
  useShellEditMode('food', editing, () => tileEdit.end());
  useEffect(() => { if (!focused) tileEdit.set('food', false); }, [focused]);

  const { todayView, shown } = tabData(repo, sel.day, sel.today, revision);
  // Scan and Log open on the shown day's next meal, as the + menu does.
  const next = nextMealId(shown);
  useQuickActions('food', foodQuickActions(repo, sel.day, sel.today, eu, revision));

  return <Animated.ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: k.c.bg }} testID="food-tab"
    contentContainerStyle={{ paddingTop: insets.top, paddingHorizontal: 16, paddingBottom: pageEndSpace(insets.bottom) }}>
    <StackGapContext.Provider value={0}>
      <PageHeader eyebrow={sel.isToday ? fullDate(sel.today) : fullDate(sel.day)} title={t('food')}
        right={<>
          <IconButton icon="barcode" label={t('foodScanBarcode')} onPress={() => foodRoutes.barcode(next)} />
          <IconButton icon="plus" label={t('foodLogFood')} onPress={() => foodRoutes.log(next)} />
        </>} />
    </StackGapContext.Provider>
    <DayStrip repo={repo} day={sel.day} today={sel.today} goal={todayView.goal} revision={revision} />
    {sel.isToday ? null : <DayBar day={sel.day} />}
    <DayFade day={sel.day} still={!focused}>
      {/* The tiles' headers say the day, the meals logged and what is next: they are worked out again when those change. */}
      <TileGrid refresh={`${sel.day}|${sel.isToday}|${shown.logged}|${next}|${shown.left ?? ''}`} page="food" scrollRef={scrollRef} />
    </DayFade>
  </Animated.ScrollView>;
}

/** The mockup's curve for a change of day, and how long each part takes. */
const DAY_EASE = Easing.bezier(0.22, 1, 0.36, 1), SLIDE_MS = 320, BAR_MS = 260, FADE_MS = 240;

/** Under the strip on an earlier day: which day you are logging for, and the way back. It drops 6 pt into place as it fades
 * in, in the page's own flow (an animated height got stuck on iPhone, see InlineTray). */
function DayBar({ day }: { day: string }) {
  const k = useKit(), { reduceMotion } = k;
  const shown = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => { if (!reduceMotion) shown.set(withTiming(1, { duration: BAR_MS, easing: DAY_EASE })); }, [shown, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: (shown.get() - 1) * 6 }] }));
  return <Animated.View testID="food-day-bar" style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 4, paddingBottom: 14 }, style]}>
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={fill(t('foodLoggingFor'), { date: fullDate(day) })} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <Icon name="cal" size={16} color={k.c.food} />
      <KitText weight={600} size={14} lineHeight={1.3} color="food" style={{ flexShrink: 1 }}>{fill(t('foodLoggingFor'), { date: shortDate(day) })}</KitText>
    </View>
    <Button variant="secondary" size="sm" color="food" label={t('foodBackToToday')} onPress={() => pickFoodDay(null)} />
  </Animated.View>;
}

/** The tiles, which fade up again when the day they show changes. `still` while Food isn't in front: it goes back to today as
 * another tab opens, and shouldn't blink on its way out. */
function DayFade({ day, still, children }: { day: string; still: boolean; children: ReactNode }) {
  const { reduceMotion } = useKit(), seen = useRef(day), opacity = useSharedValue(1);
  useEffect(() => {
    if (seen.current === day) return;
    seen.current = day;
    if (reduceMotion || still) return;
    opacity.set(0.35);
    opacity.set(withTiming(1, { duration: FADE_MS, easing: Easing.out(Easing.quad) }));
  }, [day, still, opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** The highlight behind the picked day. It slides along its week, and fades in when the pick comes from the other week. */
function DayPill({ at, step, width }: { at: number; step: number; width: number }) {
  const k = useKit(), { reduceMotion } = k, on = at >= 0;
  const x = useSharedValue(Math.max(0, at)), opacity = useSharedValue(on ? 1 : 0), was = useRef(at);
  useEffect(() => {
    const from = was.current; was.current = at;
    if (from === at) return;
    if (at < 0) { opacity.set(0); return; }
    if (from >= 0 && !reduceMotion) { x.set(withTiming(at, { duration: SLIDE_MS, easing: DAY_EASE })); return; }
    x.set(at);
    opacity.set(reduceMotion ? 1 : withTiming(1, { duration: BAR_MS, easing: Easing.linear }));
  }, [at, reduceMotion, x, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ translateX: x.get() * step }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 10, top: 0, bottom: 0, width, borderRadius: 16, backgroundColor: alpha(k.c.food, 0.15) }, style]} />;
}

/** A day's number, on a filled disc while it is the picked day; the disc grows into place when the day is picked. */
function DayNumber({ date, on, today }: { date: number; on: boolean; today: boolean }) {
  const k = useKit(), { reduceMotion } = k, scale = useSharedValue(1), was = useRef(on);
  useEffect(() => {
    if (was.current === on) return;
    was.current = on;
    if (!on || reduceMotion) return;
    scale.set(0.8);
    scale.set(withTiming(1, { duration: SLIDE_MS, easing: DAY_EASE }));
  }, [on, reduceMotion, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={[{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? k.c.food : 'transparent' }, style]}>
    <KitText weight={700} size={14} tracking={-0.02} color={on ? 'on-accent' : today ? 'food' : 'text'}>{date}</KitText>
  </Animated.View>;
}

/** Two weeks of days, from the first day of the week the person chose, paged by week; it opens on the week of the day shown.
 * A tap opens that day. Days still to come are drawn faint and can't be picked: nothing has been eaten on them yet. */
function DayStrip({ repo, day, today, goal, revision }: { repo: Repository; day: string; today: string; goal: number; revision: number }) {
  const k = useKit(), { reduceMotion } = k, haptic = useSelectionHaptic(), { width } = useWindowDimensions(), eu = useEnergyUnit();
  const wk = useSettingsPrefs()[0].units.week, days = useMemo(() => stripDays(today, wk), [today, wk]);
  const sums = daySums(repo, days.map(d => d.day), revision);
  const at = days.findIndex(d => d.day === day), week = at >= 0 && at < 7 ? 0 : 1, cell = (width - 32) / 7;
  const strip = useRef<ComponentRef<typeof ScrollView>>(null), was = useRef(day), shownWeek = useRef(week);
  // The day can change without a tap here (Back to today, a tapped column in a tile), also after the strip was swiped to the
  // other week: bring the week of the new day in view.
  useEffect(() => {
    shownWeek.current = week;
    if (was.current === day) return;
    was.current = day;
    strip.current?.scrollTo({ x: week * width, animated: !reduceMotion });
  }, [day, week, width, reduceMotion]);
  // contentOffset opens on that week on iOS, and stays as it was: a new one would jump there and leave nothing to slide. The
  // web ignores it, so the first layout scrolls there too.
  const [opensAt] = useState(() => ({ x: week * width, y: 0 }));
  return <ScrollView ref={strip} horizontal pagingEnabled showsHorizontalScrollIndicator={false} accessibilityRole="none" accessibilityLabel={t('foodStripLabel')}
    contentOffset={opensAt} onLayout={() => strip.current?.scrollTo({ x: shownWeek.current * width, animated: false })}
    style={{ flexGrow: 0, marginTop: -6, marginHorizontal: -16, marginBottom: 14 }}>
    {[0, 1].map(w => <View key={w} style={{ width, flexDirection: 'row', gap: 2, paddingHorizontal: 10 }}>
      <DayPill at={week === w ? at - w * 7 : -1} step={cell + 2} width={cell} />
      {days.slice(w * 7, w * 7 + 7).map((d, i) => {
        const on = d.day === day, kcal = sums[w * 7 + i].kcal, logged = sums[w * 7 + i].meals > 0;
        const spoken = `${d.today ? `${t('foodToday')}, ` : ''}${fullDate(d.day)}, ${kcal == null ? logged ? enAmt(null, eu) : t('foodNothingLogged') : enAmt(kcal, eu)}`;
        return <Tappable key={d.day} dim="fill" disabled={d.future} accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ selected: on, disabled: d.future }}
          onPress={() => { if (!on) haptic(); pickFoodDay(d.day); }}
          style={{ flex: 1, minHeight: 70, paddingTop: 8, paddingBottom: 7, borderRadius: 16, alignItems: 'center', gap: 5, opacity: d.future ? 0.4 : 1 }}>
          <KitText weight={700} size={11} tracking={0.06} color={d.today || on ? k.c.food : 'text-muted'}>{d.wd}</KitText>
          <Ring value={(kcal ?? 0) / goal} size={38} stroke={3} color="food" label={spoken}><DayNumber date={d.date} on={on} today={d.today} /></Ring>
        </Tappable>;
      })}
    </View>)}
  </ScrollView>;
}
