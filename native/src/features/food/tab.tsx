import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { Button, IconButton, KitText, PageHeader, Ring, StackGapContext, Tappable, alpha, useKit, useSelectionHaptic } from '@/components/kit';
import type { Repository } from '@/data/repository';
import { useHealthDays } from '@/features/health/use-health-days';
import { lastDays } from '@/features/health/days';
import { pageEndSpace } from '@/features/shell/geometry';
import { useQuickActions, useShellEditMode, type QuickActionHandlers } from '@/features/shell/registry';
import { TileGrid, tileEdit, useTileEdit } from '@/features/tiles';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import { addWater, mealName } from './actions';
import { daySums, dayView, fullDate, monthDay, nextMealId, plural, shortDate, stripDays, weekdayName } from './day';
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
 * line to come back to today when an earlier day is picked, then the page of Food tiles, which follow the picked day.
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
    {sel.isToday ? null : <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: -2, marginHorizontal: 4, marginBottom: 14 }}>
      <KitText weight={500} size={13} color="text-muted" style={{ flex: 1 }}>{fill(t('foodShowing'), { day: weekdayName(sel.day), date: monthDay(sel.day) })}</KitText>
      <Button variant="secondary" size="sm" color="food" label={t('foodBackToToday')} onPress={() => pickFoodDay(null)} />
    </View>}
    {/* The tiles' headers say the day, the meals logged and what is next: they are worked out again when those change. */}
    <TileGrid refresh={`${sel.day}|${shown.logged}|${next}|${shown.left == null || shown.left > 0}`} page="food" scrollRef={scrollRef} />
  </Animated.ScrollView>;
}

/** Two weeks of days, from the first day of the week the person chose, paged by week; it opens on this week. */
function DayStrip({ repo, day, today, goal, revision }: { repo: Repository; day: string; today: string; goal: number; revision: number }) {
  const k = useKit(), haptic = useSelectionHaptic(), { width } = useWindowDimensions(), eu = useEnergyUnit();
  const wk = useSettingsPrefs()[0].units.week, days = useMemo(() => stripDays(today, wk), [today, wk]);
  const sums = daySums(repo, days.map(d => d.day), revision);
  // contentOffset opens on this week on iOS; the web ignores it, so the first layout scrolls there too.
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  return <ScrollView ref={strip} horizontal pagingEnabled showsHorizontalScrollIndicator={false} accessibilityRole="none" accessibilityLabel={t('foodStripLabel')}
    contentOffset={{ x: width, y: 0 }} onLayout={() => strip.current?.scrollTo({ x: width, animated: false })}
    style={{ flexGrow: 0, marginTop: -6, marginHorizontal: -16, marginBottom: 14 }}>
    {[0, 1].map(w => <View key={w} style={{ width, flexDirection: 'row', gap: 2, paddingHorizontal: 10 }}>
      {days.slice(w * 7, w * 7 + 7).map((d, i) => {
        const on = d.day === day, kcal = sums[w * 7 + i].kcal, logged = sums[w * 7 + i].meals > 0;
        const spoken = `${d.today ? `${t('foodToday')}, ` : ''}${fullDate(d.day)}, ${kcal == null ? logged ? enAmt(null, eu) : t('foodNothingLogged') : enAmt(kcal, eu)}`;
        return <Tappable key={d.day} dim="fill" disabled={d.future} accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ selected: on, disabled: d.future }}
          onPress={() => { if (!on) haptic(); pickFoodDay(d.day); }}
          style={{ flex: 1, minHeight: 70, paddingTop: 8, paddingBottom: 7, borderRadius: 16, alignItems: 'center', gap: 5, backgroundColor: on ? alpha(k.c.food, 0.15) : 'transparent', opacity: d.future ? 0.4 : 1 }}>
          <KitText weight={700} size={11} tracking={0.06} color={d.today || on ? k.c.food : 'text-muted'}>{d.wd}</KitText>
          <Ring value={(kcal ?? 0) / goal} size={38} stroke={3} color="food" label={spoken}>
            <KitText weight={700} size={14} tracking={-0.02} color={d.today ? k.c.food : 'text'}>{d.date}</KitText>
          </Ring>
        </Tappable>;
      })}
    </View>)}
  </ScrollView>;
}
