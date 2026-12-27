import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Eyebrow, List, ListRow, SectionHeader, font, mix, useKit, Tappable } from '@/components/kit';
import { Icon } from '@/components/icon';
import { t } from '@/i18n/en';
import { addDays, daysBetween, dayKey, finite, weekday } from '@/features/progress/model';
import { clock, clockAt, fill } from '@/features/progress/format';
import { useProgress } from '@/features/progress/use-progress';
import { useClockUnit } from '@/features/settings/prefs';
import type { ClockUnit } from '@/features/settings/clock';
import { Gauge } from '@/features/progress/viz';
import { Card, Cap, Foot, Page, Src, Txt } from '@/features/progress/screens/parts';
import { readinessNow, sleepFacts, wakeSummary, SCORE_ZERO_MIN, type ReadinessNow, type SleepFacts, type WakeSummary } from './sleep-facts';
import { asleepHm, gapLong, goalHm, wakeLine } from './sleep-words';

/*
 * The Sleep screen (Cole's plan, mockup v31 page "recovery"): the Sleep pillar's score and plain facts at the top, then how the
 * score works (the existing formula, on a track), when you woke (a description, never in the score), Oura Readiness on its own
 * card when a ring is connected, the last 7 nights and where the readings come from. Home's Sleep tile, the Oura Readiness tile
 * and the day score's Sleep row open it.
 */

const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** When Insight last checked Oura, said the short way: "9:10 PM", "yesterday at 9:10 PM" or "Mon at 9:10 PM". */
export function checkedWhen(at: Date, ck: ClockUnit, now = new Date()): { day: string | null; at: string } {
  const day = dayKey(at), ago = daysBetween(day, dayKey(now)), time = clockAt(at.getTime(), ck);
  return { day: ago <= 0 ? null : ago === 1 ? t('sleepYesterday') : weekday(day), at: time };
}

/** Where a track label's 84 pt box starts: centred on its mark, but kept inside the track. */
export const trackLabelLeft = (x: number, width: number) => Math.max(0, Math.min(width - 84, x - 42));

/**
 * Whether the track's goal label drops below the bar: only when the two labels, where they are drawn, would be within 14% of the
 * track of each other and run into each other. Near either end both are held inside the track, so they can meet though the marks
 * are apart; the check goes by the labels, not the marks. Otherwise the goal's sits above the bar beside the night's, as in the mockup.
 */
export function goalLabelBelow(nightX: number | null, goalX: number, width: number) {
  return nightX != null && Math.abs(trackLabelLeft(nightX, width) - trackLabelLeft(goalX, width)) < 0.14 * width;
}

/**
 * How the score works, on a track from 3h to 10h: 0 up to 4h, rising to full at the person's own goal (Will, Dec 16, 2026: each
 * person sets their own sleep goal). The goal is the full point, so one mark says both: "Goal 8h" above it, "counts 100" below.
 */
function Track({ f }: { f: SleepFacts }) {
  const k = useKit(), [w, setW] = useState(0), lo = 180, hi = 600;
  const at = (m: number) => (Math.max(lo, Math.min(hi, m)) - lo) / (hi - lo) * w;
  const z = at(SCORE_ZERO_MIN), g = at(f.goalMin), kn = f.minutes == null ? null : at(f.minutes), near = goalLabelBelow(kn, g, w);
  // The goal's label drops below the bar when the two labels would touch.
  const lbl = (x: number) => trackLabelLeft(x, w);
  const goal = goalHm(f.goalMin), aria = f.minutes == null ? fill(t('sleepTrackAriaNone'), { goal })
    : fill(t('sleepTrackAria'), { asleep: asleepHm(f.minutes), score: f.score ?? 0, goal });
  return <View accessible accessibilityRole="image" accessibilityLabel={aria} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
    <View style={{ height: 26 }}>
      {w ? <Text numberOfLines={1} style={[font(700, 11), { position: 'absolute', width: 84, left: lbl(g), textAlign: 'center', color: k.c.text }, near ? { top: 44 } : { bottom: 9 }]}>{fill(t('sleepTrackGoal'), { goal })}</Text> : null}
      {w && kn != null ? <Text numberOfLines={1} style={[font(700, 11), { position: 'absolute', bottom: 9, width: 84, left: lbl(kn), textAlign: 'center', color: k.c.sleep }]}>{asleepHm(f.minutes!)}</Text> : null}
    </View>
    <View style={{ height: 10, borderRadius: 5, backgroundColor: k.c['surface-2'] }}>
      {w ? <>
        <Svg width={w} height={10} style={{ position: 'absolute', left: 0, top: 0 }}>
          <Defs><LinearGradient id="sl-ramp" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={k.c.sleep} stopOpacity={0.08} /><Stop offset="1" stopColor={k.c.sleep} stopOpacity={0.55} /></LinearGradient></Defs>
          <Rect x={z} y={0} width={g - z} height={10} rx={5} fill="url(#sl-ramp)" />
          <Rect x={g} y={0} width={w - g} height={10} rx={5} fill={k.c.sleep} fillOpacity={0.55} />
        </Svg>
        <View style={{ position: 'absolute', top: -6, bottom: -6, width: 2, marginLeft: -1, left: g, borderRadius: 1, backgroundColor: k.c.text, opacity: 0.7 }} />
        {kn != null ? <View style={{ position: 'absolute', top: -5, width: 20, height: 20, marginLeft: -10, left: kn, borderRadius: 10, backgroundColor: k.c.sleep, borderWidth: 3, borderColor: k.c.surface }} /> : null}
      </> : null}
    </View>
    <View style={{ height: 16, marginTop: near ? 30 : 8 }} importantForAccessibility="no-hide-descendants">
      {w ? <>
        <Text numberOfLines={1} style={[font(600, 11), { position: 'absolute', width: 84, left: lbl(z), textAlign: 'center', color: k.c['text-muted'] }]}>{t('sleepTrackZero')}</Text>
        <Text numberOfLines={1} style={[font(600, 11), { position: 'absolute', width: 84, left: lbl(g), textAlign: 'center', color: k.c['text-muted'] }]}>{t('sleepTrackFull')}</Text>
      </> : null}
    </View>
  </View>;
}

/** When you woke against your usual: a dot per night on a line from 90 minutes early to 90 minutes late. */
function WakeStrip({ wk, ck }: { wk: WakeSummary; ck: ClockUnit }) {
  const k = useKit(), [w, setW] = useState(0);
  if (wk.usual == null) return null;
  const off = (m: number) => { let d = m - wk.usual!; if (d > 720) d -= 1440; if (d < -720) d += 1440; return d; };
  const x = (m: number) => w * (0.5 + Math.max(-90, Math.min(90, off(m))) / 90 * 0.46);
  const lbl = (cx: number, width: number) => Math.max(0, Math.min(w - width, cx - width / 2));
  return <View accessible accessibilityRole="image" accessibilityLabel={fill(t('sleepWakeStripAria'), { n: wk.valid, of: wk.of })}
    onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={{ height: 56, marginTop: 6 }}>
    {w ? <>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 22, height: 2, borderRadius: 1, backgroundColor: k.c['surface-2'] }} />
      <View style={{ position: 'absolute', top: 8, height: 30, width: 2, marginLeft: -1, left: w / 2, borderRadius: 1, backgroundColor: k.c['text-muted'], opacity: 0.6 }} />
      {wk.earlier.map((m, i) => <View key={i} style={{ position: 'absolute', top: 17, width: 12, height: 12, marginLeft: -6, left: x(m), borderRadius: 6, backgroundColor: mix(k.c.sleep, k.c.surface, 0.45) }} />)}
      {wk.at != null ? <View style={{ position: 'absolute', top: 15, width: 16, height: 16, marginLeft: -8, left: x(wk.at), borderRadius: 8, backgroundColor: k.c.sleep, borderWidth: 3, borderColor: k.c.surface }} /> : null}
      <Text style={[font(600, 11), { position: 'absolute', top: 40, left: 0, color: k.c['text-muted'] }]}>{t('sleepWakeEarlierLbl')}</Text>
      <Text numberOfLines={1} style={[font(600, 11), { position: 'absolute', top: 40, width: 120, left: lbl(w / 2, 120), textAlign: 'center', color: k.c['text-muted'] }]}>{fill(t('sleepWakeUsualLbl'), { usual: clock(wk.usual, ck) })}</Text>
      <Text style={[font(600, 11), { position: 'absolute', top: 40, right: 0, color: k.c['text-muted'] }]}>{t('sleepWakeLaterLbl')}</Text>
    </> : null}
  </View>;
}

function ReadinessCard({ r, ck }: { r: ReadinessNow; ck: ClockUnit }) {
  const k = useKit(), stale = r.day === 'yesterday', cw = r.checkedAt ? checkedWhen(r.checkedAt, ck) : null;
  const checked = cw ? cw.day ? fill(t('sleepReadyCheckedDay'), { day: cw.day, at: cw.at }) : fill(t('sleepReadyChecked'), { at: cw.at }) : '';
  const aria = fill(t('sleepReadyAria'), { v: r.value, when: stale ? t('sleepReadyWhenYesterday') : t('sleepReadyWhenToday'), checked: checked ? `${checked}. ` : '' });
  return <Card>
    <View accessible accessibilityRole="image" accessibilityLabel={aria}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <Text style={[font(700, 40, 1, -0.03), { color: stale ? k.c['text-muted'] : k.c.text, fontVariant: ['tabular-nums'] }]}>{r.value}<Text style={[font(600, 13), { color: k.c['text-muted'] }]}> / 100</Text></Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[font(700, 14.5, 1.35), { color: k.c.text }]}>{stale ? t('sleepReadyYesterday') : t('sleepReadyToday')}</Text>
        <Text style={[font(500, 13, 1.4), { color: k.c['text-muted'], marginTop: 2 }]}>{stale ? `${t('sleepReadyStale')}${checked ? ` ${checked}.` : ''}` : checked}</Text>
      </View>
    </View>
    <View style={{ height: 1, backgroundColor: k.c.hair, marginTop: 16, marginBottom: 14 }} />
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={{ width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mix(k.c.recovery, 'transparent', 0.16) }}><Icon name="ring" size={16} color={k.c.recovery} /></View>
      <Txt style={{ flex: 1 }}>{t('sleepReadyAbout')}</Txt>
    </View>
  </Card>;
}

/** The Oura row's value: "Checked 9:10 PM", or just the day once it wasn't today. */
const srcChecked = (cw: { day: string | null; at: string }) => cw.day ? fill(t('sleepSrcCheckedDay'), { day: cw.day }) : fill(t('sleepSrcChecked'), { at: cw.at });

/** The Sleep screen. */
export function SleepPillarScreen() {
  const d = useProgress(), k = useKit(), ck = useClockUnit(), { from } = useLocalSearchParams<{ from?: string }>();
  const sleep = d.days.sleep, n = sleep.length, f = sleepFacts(sleep[n - 1], d.sleepGoalMin);
  const wk = wakeSummary(d.wake.slice(-7)), line = wakeLine(wk, m => clock(m, ck));
  const bed = d.bed?.[d.bed.length - 1], wake = d.wake[d.wake.length - 1];
  const src = d.sleepFrom?.[d.sleepFrom.length - 1] ?? (d.sources.oura ? 'Oura' : 'Apple Health');
  const ready = d.sources.oura ? readinessNow(d.readiness, d.ouraCheckedAt) : null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(d.today, i - 6)), week = sleep.slice(-7).map(h => sleepFacts(h, d.sleepGoalMin));
  const [sel, setSel] = useState(6);
  // Each night goes by the morning it ended, as the day score and the bars below do: "Tue morning" is Monday night's sleep.
  const dayName = (i: number) => i === 6 ? t('sleepLastNight') : fill(t('progressMorning'), { day: weekday(days[i]) });
  const both = d.sources.oura && d.sources.apple, none = !d.sources.oura && !d.sources.apple;
  const missing = f.minutes == null;
  const sw = week[sel];
  return <Page back={from === 'score' ? t('progressMScore') : t('home')} title={t('sleepTitle')}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, paddingTop: 6, paddingBottom: 8 }}>
      <Gauge frac={missing ? 0 : (f.score ?? 0) / 100} size={120} sw={11} color="sleep" label={missing ? t('sleepHeroAriaNone') : fill(t('sleepHeroAria'), { score: f.score ?? 0 })}>
        <View style={{ alignItems: 'center' }}>
          <Text style={[font(700, 38, 1, -0.04), { color: missing ? k.c['text-muted'] : k.c.text, fontVariant: ['tabular-nums'] }]}>{missing ? '–' : f.score}</Text>
          <Text style={[font(600, 11), { color: k.c['text-muted'], marginTop: 3 }]}>{missing ? t('sleepNoNightShort') : t('sleepOf100')}</Text>
        </View>
      </Gauge>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Eyebrow>{t('sleepLastNight')}</Eyebrow>
        <Text style={[font(700, 24, 1.1, -0.02), { color: k.c.text, marginTop: 8, fontVariant: ['tabular-nums'] }]}>{missing ? t('sleepNoNightHero') : fill(t('sleepAsleep'), { hm: asleepHm(f.minutes!) })}</Text>
        <Text style={[font(700, 15, 1.35, -0.005), { color: k.c.text, marginTop: 6 }]}>{missing ? t('sleepLeftOutToday') : cap1(gapLong(f) ?? '')}</Text>
        {missing ? <Cap size={13} style={{ marginTop: 6 }}>{none ? t('sleepNoSource') : both ? t('sleepNothingAny') : fill(t('sleepNothingFrom'), { src })}</Cap>
          // Bed and wake times come from Apple Health; beside Oura's hours they could describe a different night, so they show only with Apple's.
          : finite(bed) && finite(wake) && src !== 'Oura' ? <Cap size={13} style={{ marginTop: 6 }}>{fill(t('sleepBedToWake'), { bed: clock(bed, ck), wake: clock(wake, ck) })}</Cap> : null}
        {none ? null : <View style={{ marginTop: 10, flexDirection: 'row' }}><Src text={src} /></View>}
      </View>
    </View>

    <SectionHeader title={t('sleepHowTitle')} />
    <Card>
      <Track f={f} />
      <View style={{ gap: 10, marginTop: 16 }}>
        {([['sleepHowScoreK', fill(t('sleepHowScore'), { goal: goalHm(f.goalMin) })], ['sleepHowGoalK', t('sleepHowGoal')], ['sleepHowNoneK', t('sleepHowNone')]] as const).map(([key, text]) =>
          <View key={key} style={{ flexDirection: 'row', gap: 10 }}>
            <Text style={[font(700, 13.5, 1.4), { width: 58, color: k.c.text }]}>{t(key)}</Text>
            <Text style={[font(500, 13.5, 1.4), { flex: 1, color: k.c['text-muted'] }]}>{text}</Text>
          </View>)}
      </View>
    </Card>

    {/* Oura sends no wake times: with none all week the card would only ever say so, so it stays away. */}
    {wk.valid ? <>
      <SectionHeader title={t('sleepWakeTitle')} aside={t('sleepWakeAside')} />
      <Card>
        <Txt><Text style={[font(700, 14), { color: k.c.text }]}>{line}.</Text></Txt>
        <WakeStrip wk={wk} ck={ck} />
        <View style={{ height: 1, backgroundColor: k.c.hair, marginTop: 12, marginBottom: 12 }} />
        <Cap>{fill(t(wk.usual == null ? 'sleepWakeAboutFew' : 'sleepWakeAbout'), { n: wk.valid, of: wk.of })} {t('sleepWakeFromApple')}</Cap>
      </Card>
    </> : null}

    {ready ? <><SectionHeader title={t('sleepReadyTitle')} aside={t('sleepReadyAside')} /><ReadinessCard r={ready} ck={ck} /></> : null}

    <SectionHeader title={t('sleepNightsTitle')} />
    <Card>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('sleepNightsAria')} style={{ flexDirection: 'row', gap: 4, alignItems: 'flex-end' }}>
        {week.map((x, i) => { const on = i === sel, v = x.score; return <Tappable dim="fill" key={days[i]} onPress={() => setSel(i)} accessibilityRole="radio" accessibilityState={{ selected: on }}
          accessibilityLabel={x.minutes == null ? fill(t('sleepNightNone'), { day: dayName(i) }) : fill(t('sleepNightRead'), { day: dayName(i), asleep: asleepHm(x.minutes), score: v ?? 0 })}
          style={{ flex: 1, alignItems: 'center', gap: 6, minHeight: 44, paddingTop: 6, paddingBottom: 4, borderRadius: 12, backgroundColor: on ? mix(k.c.sleep, 'transparent', 0.14) : 'transparent' }}>
          <Text style={[font(700, 13), { color: on ? k.c.text : k.c['text-muted'], fontVariant: ['tabular-nums'] }]}>{v == null ? '–' : v}</Text>
          <View style={{ width: 26, height: 96, borderRadius: 8, backgroundColor: k.c['surface-2'], overflow: 'hidden' }}>
            {v != null ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, borderRadius: 8, height: `${Math.max(4, v)}%`, backgroundColor: k.c.sleep, opacity: on ? 1 : 0.5 }} /> : null}
          </View>
          <Text style={[font(600, 11.5), { color: on ? k.c.text : k.c['text-muted'] }]}>{weekday(days[i]).charAt(0)}</Text>
        </Tappable>; })}
      </View>
      <View style={{ height: 1, backgroundColor: k.c.hair, marginTop: 16, marginBottom: 14 }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Cap size={13}><Text style={[font(700, 13), { color: k.c.text }]}>{dayName(sel)}</Text>{sw.minutes == null ? `, ${t('sleepNightNoneShort')}` : `, ${fill(t('sleepAsleep'), { hm: asleepHm(sw.minutes) })}`}</Cap>
        <Text style={[font(700, 15), { color: sw.score == null ? k.c['text-muted'] : k.c.text, fontVariant: ['tabular-nums'] }]}>{sw.score == null ? t('sleepNightLeftOut') : sw.score}</Text>
      </View>
    </Card>

    {none ? null : <>
    <SectionHeader title={t('sleepSources')} />
    <List>
      {d.sources.oura ? <ListRow title="Oura" sub={src === 'Oura' ? t('sleepSrcOuraBoth') : t('sleepSrcOuraReady')} icon="ring" color="recovery"
        value={ready?.checkedAt ? srcChecked(checkedWhen(ready.checkedAt, ck)) : t('progressConnected')} /> : null}
      {d.sources.apple ? <ListRow title="Apple Health" sub={t('sleepSrcApple')} icon="apple" color="sleep" value={missing && src === 'Apple Health' ? t('sleepSrcNothing') : t('progressLive')} /> : null}
    </List>
    </>}
    <Foot>{t('sleepFoot')}</Foot>
  </Page>;
}
