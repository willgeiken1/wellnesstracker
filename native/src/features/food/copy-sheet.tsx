import { useState } from 'react';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Badge, Button, EmptyState, KitText, List, SheetHeader, Tappable, useKit, proportional } from '@/components/kit';
import type { Repository } from '@/data/repository';
import { t } from '@/i18n/en';
import { fill } from '../tiles/ui';
import { kcalTail, logFoods } from './actions';
import { dayView, foodsLine, fullDate, plural, shortDate } from './day';
import { shiftDay } from './model';
import { useOpenFoodDay } from './selection';
import { closeSheet, FoodSheet, KcalValue, RowLine } from './sheet';
import { Caption, CheckCircle } from './ui';
import { showToast } from '../shell/toast';
import { useFoodRevision } from './use-food-revision';
import { capitals } from '@/components/kit-style';
import { enAmt, enLabel, enNum, useEnergyUnit } from './energy';

/** Which of yesterday's meals start ticked: the ones not yet logged today. */
export function copyPicks(yesterday: { id: string; empty: boolean }[], today: { id: string; empty: boolean }[]) {
  return Object.fromEntries(yesterday.filter(m => !m.empty).map(m => [m.id, today.find(x => x.id === m.id)?.empty ?? true]));
}

/**
 * Copy yesterday (`copy-day`): yesterday's meals with what was in them, ticked unless that meal already has food
 * today. Copy puts the ticked meals' foods into the same meals on the picked day, with Undo. On an earlier day it copies
 * from the day before that one, and every line names both days rather than saying yesterday and today (Cole's menus
 * audit, Nov 27, item 7). Copying only adds: nothing already logged on either day changes.
 */
export function CopySheet({ repo }: { repo: Repository }) {
  useFoodRevision(repo);
  const k = useKit(), u = useEnergyUnit();
  const { day, today, isToday } = useOpenFoodDay();
  const from = shiftDay(day, -1), y = dayView(repo, from, { today }), now = dayView(repo, day, { today });
  const [pick, setPick] = useState<Record<string, boolean>>(() => copyPicks(y.meals, now.meals));
  const list = y.meals.filter(m => !m.empty), sel = list.filter(m => pick[m.id]), total = sel.some(m => m.kcal != null) ? sel.reduce((a, m) => a + (m.kcal ?? 0), 0) : null;
  const copy = () => {
    if (!sel.length) return;
    const undos = sel.map(m => logFoods(repo, day, m.id, m.items.map(i => ({ food: i.data }))));
    closeSheet(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const to = shortDate(day);
    showToast(isToday ? sel.length === 1 ? fill(t('foodCopiedOne'), { meal: sel[0].name.toLowerCase() }) : fill(t('foodCopiedMany'), { n: sel.length })
      : sel.length === 1 ? fill(t('foodCopiedOneTo'), { meal: sel[0].name.toLowerCase(), day: to }) : fill(t('foodCopiedManyTo'), { n: sel.length, day: to }), {
      color: 'food', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { [...undos].reverse().forEach(u => u()); showToast(t('foodCopyUndone'), { color: 'food' }); } } });
  };
  const header = <SheetHeader title={isToday ? t('foodCopyYesterday') : fill(t('foodCopyFromDay'), { day: shortDate(from) })} left={t('cancel')} onLeft={() => closeSheet()} />;
  const already = isToday ? t('foodLoggedToday') : t('foodAlreadyLogged');
  if (!list.length) return <FoodSheet testID="food-copy-sheet" header={header}>
    <View style={{ marginTop: 24 }}><EmptyState icon="copy" color="food" title={isToday ? t('foodNothingYesterday') : fill(t('foodNothingOnDay'), { day: shortDate(from) })} description={t('foodNothingYesterdayHint')} /></View>
  </FoodSheet>;
  return <FoodSheet testID="food-copy-sheet" header={header}>
    <View style={{ marginHorizontal: 4, marginBottom: 14 }}>{/* .fd-ch: its 2 pt top margin folds into the header's 4 */}
      <KitText weight={700} size={10.5} lineHeight={1} tracking={0.14} color="text-muted" style={capitals}>{fullDate(from)}</KitText>
      <KitText weight={700} size={24} lineHeight={1.1} tracking={-0.02} numeric style={{ marginTop: 6 }}>{enNum(y.eaten, u)}
        <KitText weight={600} tracking={0} size={13} color="text-muted" style={proportional}>{` ${enLabel(u)} · ${plural(list.length, t('foodMealWord'), t('foodMealsWord'))}`}</KitText></KitText>
    </View>
    <List>
      {list.map((m, i) => {
        const on = !!pick[m.id], has = !(now.meals.find(x => x.id === m.id)?.empty ?? true);
        return <Tappable key={m.id} dim="none" accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${m.name}, ${foodsLine(m.items)}, ${enAmt(m.kcal, u)}${has ? `, ${already}` : ''}`}
          onPress={() => setPick(p => ({ ...p, [m.id]: !p[m.id] }))}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: pressed ? k.tint(k.c.text, 0.07) : 'transparent' })}>
          {i > 0 && <RowLine />}
          <CheckCircle on={on} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <KitText weight={600} size={15.5} lineHeight={1.25} tracking={-0.01}>{m.name}</KitText>
              {has ? <Badge label={already} color="text-muted" /> : null}
            </View>
            <KitText weight={500} size={13} lineHeight={1.35} color="text-muted" numberOfLines={1} style={{ marginTop: 2 }}>{foodsLine(m.items)}</KitText>
          </View>
          <KcalValue kcal={m.kcal} strong />
        </Tappable>;
      })}
    </List>
    <Caption>{isToday ? t('foodCopyNote') : fill(t('foodCopyNoteDay'), { day: fullDate(day) })}</Caption>
    <View style={{ marginTop: 16 }}>
      <Button full color="food" icon="copy" disabled={!sel.length} testID="food-copy-go"
        label={sel.length ? isToday ? fill(t('foodCopyN'), { n: plural(sel.length, t('foodMealWord'), t('foodMealsWord')) }) + kcalTail(total, u)
          : fill(t('foodCopyNTo'), { n: plural(sel.length, t('foodMealWord'), t('foodMealsWord')), day: shortDate(day) }) : t('foodChooseToCopy')} onPress={copy} />
    </View>
  </FoodSheet>;
}
