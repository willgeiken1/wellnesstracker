import { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { KitText, List, ListFooter, SegmentedControl, Tappable, useKit } from '@/components/kit';
import { useTheme } from '@/design/theme-provider';
import { useMapPrefs } from '@/features/home/hero/prefs';
import { LOOK_CASES, LOOK_CASE_NAMES, LOOK_DEFAULTS, LOOKS, lookCase, lookColors, lookPick, type LookCase } from '@/features/workout/live-looks';
import { st } from './copy';
import { IslandPill, LookCard, lookSample, type LookMoment } from './live-look-preview';
import { LiveTry } from './live-try';
import { useSettingsPrefs } from './prefs';
import { Cl, H, ListRow, Panel } from './ui';

/** The look in use now: the Home map's case and its pick. */
export function useLiveLook() {
  const [m] = useMapPrefs();
  const [prefs] = useSettingsPrefs();
  const kind = lookCase(m);
  return { kind, pick: lookPick(prefs.look.la, kind) };
}

const MAP_WORD: Record<Exclude<LookCase, 'basic'>, 'settingsMapRidge' | 'settingsMapAurora'> = { ridge: 'settingsMapRidge', aurora: 'settingsMapAurora' };
const THUMB_W = 156, THUMB_H = 68, CARD_W = 366, ROW_GAP = 10;

/** `.st-la-stage`: the dark stage the preview sits on, lit by the accent at the top left and training at the bottom right. */
function Stage({ ac, tr }: { ac: string; tr: string }) {
  return <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
    <Defs>
      <LinearGradient id="st" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#17141D" /><Stop offset="1" stopColor="#0A090D" /></LinearGradient>
      <RadialGradient id="sa" cx="8%" cy="0%" rx="120%" ry="70%"><Stop offset="0" stopColor={ac} stopOpacity={0.3} /><Stop offset=".62" stopColor={ac} stopOpacity={0} /></RadialGradient>
      <RadialGradient id="sb" cx="100%" cy="100%" rx="90%" ry="60%"><Stop offset="0" stopColor={tr} stopOpacity={0.18} /><Stop offset=".64" stopColor={tr} stopOpacity={0} /></RadialGradient>
    </Defs>
    <Rect width="100%" height="100%" fill="url(#st)" /><Rect width="100%" height="100%" fill="url(#sa)" /><Rect width="100%" height="100%" fill="url(#sb)" />
  </Svg>;
}

/**
 * Appearance › Live Activity: a live preview of the Lock Screen card and the Island in the look in use, the moment to preview,
 * the three Home map cases (peeking at another case never changes the map), the five looks of the case shown, and Try it.
 * `peek` is the case shown when it is not the one in use; the page clears it when a Home map is picked.
 */
export function LiveSection({ peek, setPeek }: { peek: LookCase | null; setPeek: (c: LookCase | null) => void }) {
  const k = useKit(), win = useWindowDimensions();
  const { palette, reduceMotion } = useTheme();
  const [prefs, setPref] = useSettingsPrefs();
  const { kind: now } = useLiveLook();
  const [moment, setMoment] = useState<LookMoment>('lift');
  const [stageW, setStageW] = useState(Math.max(280, win.width - 32 - 20));
  const [tryMode, setTryMode] = useState<'lock' | 'island' | null>(null);
  const [visit, setVisit] = useState(0);
  const cs = peek ?? now, picked = lookPick(prefs.look.la, cs), C = lookColors(palette);
  const unit = prefs.units.weight, sample = lookSample(moment, unit);
  const caseName = (c: LookCase) => st(LOOK_CASE_NAMES[c]);
  const hint = cs === now
    ? (now === 'basic' ? st('settingsLiveInUseOff') : st('settingsLiveInUseMap', { map: st(MAP_WORD[now]) }))
    : `${cs === 'basic' ? st('settingsLiveShownOff') : st('settingsLiveShownMap', { map: st(MAP_WORD[cs]) })} ${st('settingsLiveMapStays')}`;
  const spec = LOOKS[cs][picked];
  const open = (mode: 'lock' | 'island') => { setVisit(v => v + 1); setTryMode(mode); };
  return <>
    <H>{st('settingsLive')}</H>
    <Panel testID="appearance-live">
      {/* The preview is a picture of the choice below it: VoiceOver reads the choice, not the picture. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
        onLayout={e => setStageW(Math.round(e.nativeEvent.layout.width) - 20)}
        style={{ gap: 12, paddingTop: 12, paddingHorizontal: 10, paddingBottom: 14 }}>
        <Stage ac={C.ac} tr={C.tr} />
        <IslandPill kind={cs} sample={sample} C={C} />
        <LookCard kind={cs} pick={picked} sample={sample} C={C} width={stageW} />
      </View>
      <View style={{ padding: 12 }}>
        <SegmentedControl testID="appearance-live-moment" label={st('settingsLiveMoment')} value={moment} onChange={setMoment}
          options={[{ value: 'lift', label: st('settingsLiveLifting') }, { value: 'rest', label: st('settingsLiveResting') }, { value: 'done', label: st('settingsLiveAllLogged') }]} />
      </View>
      <Cl>
        <View style={{ paddingTop: 12, paddingHorizontal: 12, paddingBottom: 2 }}>
          <View accessibilityLabel={st('settingsLiveCases')} style={{ flexDirection: 'row', gap: 6 }}>
            {LOOK_CASES.map(c => {
              const on = c === cs, inUse = c === now;
              return <Tappable key={c} dim="none" testID={`appearance-live-case-${c}`} accessibilityRole="button"
                accessibilityLabel={inUse ? `${caseName(c)}, ${st('settingsLiveInUse')}` : caseName(c)} accessibilityState={{ selected: on }}
                onPress={() => setPeek(c === now ? null : c)}
                style={{ flex: 1, minWidth: 0, minHeight: 36, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                  backgroundColor: on ? k.c.text : k.c['surface-2'] }}>
                <KitText weight={600} size={14} color={on ? k.c.bg : 'text-muted'} style={{ textAlign: 'center', flexShrink: 1 }}>{caseName(c)}</KitText>
                {inUse ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: k.c.accent }} /> : null}
              </Tappable>;
            })}
          </View>
          <KitText testID="appearance-live-hint" weight={500} size={13} lineHeight={1.35} color="text-muted" style={{ marginTop: 9, marginHorizontal: 2 }}>{hint}</KitText>
        </View>
      </Cl>
      <ScrollView key={cs} horizontal showsHorizontalScrollIndicator={false} snapToInterval={THUMB_W + ROW_GAP} decelerationRate="fast"
        contentOffset={{ x: Math.max(0, picked * (THUMB_W + ROW_GAP) - 12), y: 0 }}
        accessibilityRole="radiogroup" accessibilityLabel={st('settingsLiveLooks', { case: caseName(cs) })}
        contentContainerStyle={{ gap: ROW_GAP, paddingTop: 12, paddingHorizontal: 12, paddingBottom: 10 }}>
        {LOOKS[cs].map((o, i) => {
          const on = i === picked, name = st(o.name);
          return <Tappable key={o.name} dim="none" testID={`appearance-live-look-${cs}-${i}`} accessibilityRole="radio" accessibilityState={{ checked: on }}
            accessibilityLabel={i === LOOK_DEFAULTS[cs] ? st('settingsLiveSuggested', { name }) : name}
            onPress={() => setPref(`look.la.${cs}`, i)} style={{ width: THUMB_W, gap: 7 }}>
            <View style={{ width: THUMB_W, height: THUMB_H, borderRadius: 12, overflow: 'hidden',
              boxShadow: on ? `0px 0px 0px 2.5px ${k.cardBg}, 0px 0px 0px 4.5px ${k.c.accent}` : `0px 0px 0px 1px ${k.c['hair-2']}` }}>
              <View style={{ width: CARD_W, transform: [{ scale: THUMB_W / CARD_W }], transformOrigin: 'top left' }}>
                <LookCard kind={cs} pick={i} sample={sample} C={C} width={CARD_W} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ minWidth: 18, minHeight: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? k.c.accent : k.c['surface-2'] }}>
                <KitText weight={700} size={11} color={on ? k.c['on-accent'] : 'text-muted'}>{String(i + 1)}</KitText>
              </View>
              <KitText weight={600} size={13.5} color={on ? 'text' : 'text-muted'} style={{ flexShrink: 1 }}>{name}</KitText>
            </View>
          </Tappable>;
        })}
      </ScrollView>
      <KitText testID="appearance-live-desc" weight={500} size={13.5} lineHeight={1.4} color="text-muted" style={{ paddingTop: 2, paddingHorizontal: 16, paddingBottom: 14 }}>
        <KitText weight={600} size={13.5} lineHeight={1.4}>{`${st(spec.name)}.`}</KitText>{` ${st(spec.line)}`}
      </KitText>
    </Panel>
    <ListFooter>{st('settingsLiveFoot')}</ListFooter>
    <View style={{ marginTop: 12 }}>
      <List>
        <ListRow testID="appearance-live-try-lock" title={st('settingsLiveTryLock')} onPress={() => open('lock')} />
        <ListRow testID="appearance-live-try-island" title={st('settingsLiveTryIsland')} onPress={() => open('island')} />
      </List>
    </View>
    <LiveTry key={visit} mode={tryMode} kind={now} pick={lookPick(prefs.look.la, now)} C={C} unit={unit} clock={prefs.units.clock} reduceMotion={reduceMotion} onClose={() => setTryMode(null)} />
  </>;
}
