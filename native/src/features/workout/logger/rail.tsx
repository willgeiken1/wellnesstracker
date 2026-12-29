import { useEffect, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { InlineTray } from '@/components/inline-actions';
import { alpha } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useTheme } from '@/design/theme-provider';
import { clock, fmt } from '../training-data';
import { tr, trCount } from '../tr';
import { boxValue } from './keypad';
import { setMark, sideName, type ExerciseView, type SetField, type SetView } from './model';
import { Glyph } from './glyph';
import { LT, NoteField, Pill, PrBadge, wr, type LoggerColors } from './parts';
import { RestInline, RestMini, useRestControls } from './rest';
import { Box, Flash, MoreButton, TagMenu, setLabel } from './rows';
import type { NavProps, RailCtx } from './navs';

/** What a set shows as weight × reps: its own numbers, else today's suggestion. */
const shown = (s: SetView, right = false) => {
  const w = boxValue(s, right ? 'rightWeight' : 'weight', null).text, r = boxValue(s, right ? 'rightReps' : 'reps', null).text;
  return w && r ? wr(Number(w), Number(r)) : w || r;
};
const markWord = (s: SetView) => s.warm ? tr('wkWarm') : s.failure ? tr('wkFail') : tr('wkSetN', { n: s.num });
const markLong = (s: SetView) => s.warm ? tr('wkWarmUp') : s.failure ? tr('wkFailSet') : tr('wkSetN', { n: s.num });

/**
 * The timeline (`.body.rail`): the session as one line, top to bottom. Each exercise is a node on the line; the one in
 * focus opens up with its sets as small rows, and the set to do next as a card with big boxes and a wide Log button.
 */
export function RailNav({ view, focus, col, onFocus, onClose, onBackground, footer, bottom, scroll, onScrollY, reveal, rail }: NavProps) {
  const { c, go } = col, ys = useRef<Record<string, number>>({}), { reduceMotion } = useTheme();
  const id = view.exercises[focus]?.entry.id;
  useEffect(() => {
    if (!reveal || !id) return;
    const t = setTimeout(() => { const y = ys.current[id]; if (y != null) scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: !reduceMotion }); }, 80);
    return () => clearTimeout(t);
  }, [reveal, id, scroll, reduceMotion]);
  const part = view.total ? view.done / view.total : 0;
  return <View style={{ flex: 1 }}>
    <View accessible accessibilityLabel={tr('trainingSetsDoneLabel', { done: view.done, total: view.total })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 }}>
      <View style={{ flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: c['surface-2'] }}>
        <View style={{ width: `${part * 100}%`, height: '100%', borderRadius: 2, backgroundColor: go }} />
      </View>
      <LT w={600} s={12} num color={c['text-muted']}>{tr('wkRailTotals', { done: view.done, total: view.total, vol: fmt(view.volume), unit: view.unit })}</LT>
    </View>
    <ScrollView ref={scroll} testID="logger-exercises" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}
      scrollEventThrottle={32} onScroll={e => onScrollY(e.nativeEvent.contentOffset.y)}
      contentContainerStyle={{ paddingLeft: 20, paddingRight: 18, paddingBottom: bottom }}>
      <Tappable dim="none" accessible={false} onPress={onBackground}>
        <View>
          <View pointerEvents="none" style={{ position: 'absolute', left: 13, top: 14, bottom: 30, width: 2, borderRadius: 1, backgroundColor: c['hair-2'] }} />
          {view.exercises.map((e, ei) => <View key={e.entry.id} onLayout={ev => { ys.current[e.entry.id] = ev.nativeEvent.layout.y; }} style={{ paddingBottom: 18 }}>
            <RailHead e={e} ei={ei} act={ei === focus} target={ei === focus ? rail.target : -1} col={col} open={ei === focus && rail.acts.trayOpen(e)} onPress={() => ei === focus ? onClose() : onFocus(ei)} onMore={() => rail.acts.more(e)} />
            {/* The exercise's actions open as a tray under its name (mockup v35, inline). */}
            {ei === focus && <InlineTray open={rail.acts.trayOpen(e)} gap={8} style={{ marginLeft: 40, marginTop: 8 }} testID={`tray-${ei}`}>{rail.acts.tray(e)}</InlineTray>}
            {ei === focus && <RailSets e={e} ei={ei} col={col} ctx={rail} />}
          </View>)}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg, boxShadow: `inset 0px 0px 0px 2px ${c['hair-2']}` }}>
              <Glyph name="trophy" size={13} weight={2.2} color={c['text-muted']} />
            </View>
            <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('trainingFinishWorkout')} onPress={rail.onFinish}
              style={{ height: 44, paddingHorizontal: 18, borderRadius: 999, justifyContent: 'center', backgroundColor: c['surface-2'] }}>
              <LT w={700} s={15} color={c.text}>{tr('trainingFinishWorkout')}</LT>
            </Tappable>
          </View>
        </View>
        {footer}
      </Tappable>
    </ScrollView>
  </View>;
}

/** An exercise's node and name on the line (`.rx .eh`). */
function RailHead({ e, ei, act, target, col, open, onPress, onMore }: { e: ExerciseView; ei: number; act: boolean; target: number; col: LoggerColors; open: boolean; onPress: () => void; onMore: () => void }) {
  const { c, go } = col, sets = trCount('trainingSetCount', e.total), first = e.sets.find(s => !s.warm) ?? e.sets[0];
  const sub = e.all ? tr('wkSetsDone', { sets })
    : act && target >= 0 ? tr('wkRailSet', { n: target + 1, total: e.sets.length, time: clock(e.rest * 1000) })
      : first ? tr('wkSetsLine', { sets, set: shown(first) }) : sets;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <Tappable dim="row" testID={`exercise-${ei}`} accessibilityRole="button" accessibilityState={{ selected: act, expanded: act }} accessibilityLabel={`${e.label}, ${sub}`}
      accessibilityHint={act ? tr('wkClose', { name: e.label }) : tr('wkGoTo', { name: e.label })} onPress={onPress}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        backgroundColor: e.all ? go : act ? c.text : c.bg,
        boxShadow: e.all ? undefined : act ? `0px 0px 0px 5px ${alpha(c.text, 0.12)}` : `inset 0px 0px 0px 2px ${c['hair-2']}` }}>
        {e.all ? <Glyph name="check" size={13} weight={3} color={c['on-accent']} /> : <LT w={700} s={12} lh={1} num color={act ? c.bg : c['text-muted']}>{ei + 1}</LT>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <LT w={700} s={act ? 20 : 16} lh={1.2} tr={act ? -0.01 : 0} lines={3} color={e.all ? c['text-muted'] : c.text}>{e.label}</LT>
        <LT w={600} s={13} num lines={2} color={c['text-muted']}>{sub}</LT>
      </View>
    </Tappable>
    {act && <MoreButton name={e.label} open={open} col={col} onPress={onMore} testID={`more-${ei}`} />}
  </View>;
}

/** The focused exercise's sets on the line: small rows, the set to do next as a card, then Add set and Warm-ups. */
function RailSets({ e, ei, col, ctx }: { e: ExerciseView; ei: number; col: LoggerColors; ctx: RailCtx }) {
  const { c, go } = col, { acts } = ctx, canWarm = !e.sets.some(s => s.warm || s.done);
  const open = (s: SetView) => ctx.tagOpen === `${e.entry.id}:${s.index}`;
  return <View style={{ paddingLeft: 40, marginTop: 6 }}>
    {ctx.strip(ei)}
    {e.note != null && <NoteField value={e.note} name={e.label} col={col} onSave={text => acts.note(e, text)} onLeave={text => acts.noteLeft(e, text)} />}
    <View style={{ gap: 2 }}>
      {e.sets.map(s => s.index === ctx.target
        ? <View key={s.index}>
          {ctx.rest?.mode === 'inline' && <RailRest ctx={ctx} col={col} />}
          <RailCurrent e={e} s={s} ei={ei} col={col} ctx={ctx} />
        </View>
        : <View key={s.index}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, borderRadius: 12, paddingRight: 4 }}>
            {ctx.flash?.id === e.entry.id && ctx.flash.index === s.index && <Flash col={col} radius={12} />}
            <View style={{ position: 'absolute', left: -31, width: 10, height: 10, borderRadius: 5, backgroundColor: s.done ? go : c.bg,
              boxShadow: s.done ? undefined : `inset 0px 0px 0px 2px ${c['hair-2']}` }} />
            <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr(s.warm ? 'wkWarmTagged' : s.failure ? 'wkFailTagged' : 'wkTagIt', { label: tr('wkSetN', { n: setMark(s) }) })}
              accessibilityHint={setLabel(e, s)} accessibilityState={{ expanded: open(s) }} onPress={() => acts.num(e, s)} hitSlop={{ top: 6, bottom: 6 }}
              style={{ width: 44, minHeight: 32, justifyContent: 'center' }}>
              <LT w={600} s={13} num color={s.warm ? c.warning : s.failure ? c.danger : c['text-muted']}>{markWord(s)}</LT>
            </Tappable>
            {/* The numbers open the number pad, so a logged set can still be corrected. */}
            <Tappable dim="text" testID={`set-${ei}-${s.index}-weight`} accessibilityRole="button"
              accessibilityLabel={tr('trainingWeightIn', { label: setLabel(e, s), unit: e.unit === 'kg' ? tr('trainingKilograms') : tr('trainingPounds') })}
              accessibilityValue={{ text: shown(s) }} onPress={ev => acts.box(e, s, 'weight', ev.nativeEvent.pageY)}
              style={{ flex: 1, minWidth: 0, minHeight: 36, justifyContent: 'center' }}>
              <LT w={700} s={16} num lines={2} color={s.done ? c['text-muted'] : c.text}>
                {e.unilateral ? <><LT w={600} s={13} color={c['text-muted']}>{`${sideName('left', e.limb)} `}</LT>{shown(s)}<LT w={600} s={13} color={c['text-muted']}>{`  ${sideName('right', e.limb)} `}</LT>{shown(s, true)}</> : shown(s)}
              </LT>
            </Tappable>
            {s.pr && <PrBadge col={col} />}
            <Tappable dim="fill" testID={`set-${ei}-${s.index}-check`} accessibilityRole="button" accessibilityState={{ checked: s.done }}
              accessibilityLabel={tr(s.done ? 'trainingUncheck' : 'trainingCheckOff', { label: setLabel(e, s) })} onPress={() => acts.log(e, s)} hitSlop={4}
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', boxShadow: s.done ? undefined : `inset 0px 0px 0px 1.5px ${c['hair-2']}` }}>
              {s.done ? <Glyph name="check" size={15} weight={2.6} color={go} /> : null}
            </Tappable>
          </View>
          {open(s) && <TagMenu e={e} s={s} col={col} acts={acts} inset={0} />}
        </View>)}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
      <Pill testID={`add-set-${ei}`} label={tr('trainingAddSet')} spoken={`${e.label}, ${tr('trainingAddSet')}`} icon="plus" iconWeight={2.4} w={600} h={34} color={go} bg={alpha(go, 0.12)} onPress={() => acts.addSet(e)} />
      {canWarm && <Pill label={tr('wkWarmups')} spoken={`${e.label}, ${tr('wkWarmups')}`} icon="flame" w={600} h={34} color={c.warning} bg={alpha(c.warning, 0.12)} onPress={() => acts.warm(e)} />}
    </View>
  </View>;
}

/** The set to do next (`.rcur .cc`): its name (tap to tag it), last time, big boxes and a wide Log button. */
function RailCurrent({ e, s, ei, col, ctx }: { e: ExerciseView; s: SetView; ei: number; col: LoggerColors; ctx: RailCtx }) {
  const { c, go } = col, { acts } = ctx, label = setLabel(e, s), unitName = e.unit === 'kg' ? tr('trainingKilograms') : tr('trainingPounds');
  const open = ctx.tagOpen === `${e.entry.id}:${s.index}`, tone = s.warm ? c.warning : s.failure ? c.danger : c.text;
  const leftName = sideName('left', e.limb), rightName = sideName('right', e.limb);
  const left = e.unilateral ? `${label}, ${leftName}` : label, rightL = `${label}, ${rightName}`;
  const box = (f: SetField, l: string, id: string, up = true) => <Box e={e} s={s} f={f} pad={ctx.pad} target={up} col={col} testID={id} label={l} big onPress={y => acts.box(e, s, f, y)} />;
  // A unilateral set names each side above its boxes, the side up next in full colour.
  const cap = (name: string, up: boolean, first: boolean) => <LT w={600} s={12} lh={1.35} color={up ? c.text : c['text-muted']} style={{ paddingHorizontal: 4, paddingTop: first ? 0 : 8, paddingBottom: 4 }}>{name}</LT>;
  const x = <LT w={500} s={14} color={c['text-muted']} style={{ width: 14, textAlign: 'center' }}>×</LT>;
  return <View style={{ marginTop: 4, marginBottom: 6 }}>
    <View style={{ position: 'absolute', left: -33, top: 22, width: 12, height: 12, borderRadius: 6, backgroundColor: go, boxShadow: `0px 0px 0px 5px ${alpha(go, 0.22)}` }} />
    <View style={{ borderRadius: 22, padding: 12, backgroundColor: col.card, boxShadow: [col.k.cardEdge, `inset 0px 0px 0px 1.5px ${alpha(go, 0.4)}`].filter(Boolean).join(', ') }}>
      {ctx.flash?.id === e.entry.id && ctx.flash.index === s.index && <Flash col={col} radius={22} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingBottom: 10, minHeight: 30 }}>
        <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr(s.warm ? 'wkWarmTagged' : s.failure ? 'wkFailTagged' : 'wkTagIt', { label: tr('wkSetN', { n: setMark(s) }) })}
          accessibilityHint={label} accessibilityState={{ expanded: open }} onPress={() => acts.num(e, s)} hitSlop={{ top: 8, bottom: 8 }}>
          <LT w={700} s={15} num color={tone}>{markLong(s)}</LT>
        </Tappable>
        {s.lastW != null && s.lastR != null && <LT w={600} s={12} num lines={2} color={c['text-muted']} style={{ marginLeft: 'auto', flexShrink: 1, textAlign: 'right' }}>
          {tr('trainingLastTime', { set: wr(s.lastW, s.lastR) })}
        </LT>}
        {ctx.info === 'stretch' && <Tappable dim="none" accessibilityRole="button" accessibilityLabel={tr('wkPullUp', { name: e.label })} onPress={() => acts.info(e)}
          style={{ width: 36, height: 30, alignItems: 'center', justifyContent: 'center', marginLeft: s.lastW != null ? 0 : 'auto' }}>
          <View style={{ width: 22, height: 5, borderRadius: 3, backgroundColor: c['hair-2'] }} />
        </Tappable>}
      </View>
      {open && <TagMenu e={e} s={s} col={col} acts={acts} inset={0} />}
      {e.unilateral && cap(leftName, s.side === 'left', true)}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {box('weight', tr('trainingWeightIn', { label: left, unit: unitName }), `set-${ei}-${s.index}-weight`, !e.unilateral || s.side === 'left')}{x}
        {box('reps', tr('trainingRepsField', { label: left }), `set-${ei}-${s.index}-reps`, !e.unilateral || s.side === 'left')}
      </View>
      {e.unilateral && cap(rightName, s.side === 'right', false)}
      {e.unilateral && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {box('rightWeight', tr('trainingWeightIn', { label: rightL, unit: unitName }), `set-${ei}-${s.index}-right-weight`, s.side === 'right')}{x}
        {box('rightReps', tr('trainingRepsField', { label: rightL }), `set-${ei}-${s.index}-right-reps`, s.side === 'right')}
      </View>}
      {ctx.plates && <LT w={500} s={12.5} num color={c['text-muted']} style={{ marginTop: 8, marginHorizontal: 4 }}>
        <LT w={600} s={12.5} color={c.text}>{`${tr('trainingPlates')} `}</LT>{ctx.plates}
      </LT>}
      {ctx.rest?.mode === 'log' && <RailMini ctx={ctx} col={col} />}
      <RailLog e={e} s={s} ei={ei} col={col} ctx={ctx} />
    </View>
  </View>;
}

/** The wide Log button (`.logc`); with rest on the Log button it drains and shows the time left. */
function RailLog({ e, s, ei, col, ctx }: { e: ExerciseView; s: SetView; ei: number; col: LoggerColors; ctx: RailCtx }) {
  return ctx.rest?.mode === 'log' ? <CountingRailLog e={e} s={s} ei={ei} col={col} ctx={ctx} /> : <RailLogFace e={e} s={s} ei={ei} col={col} ctx={ctx} now={null} />;
}
function CountingRailLog(p: { e: ExerciseView; s: SetView; ei: number; col: LoggerColors; ctx: RailCtx }) {
  const now = useRestControls(p.ctx.rest!.store, p.ctx.rest!.sessionId);
  return <RailLogFace {...p} now={now ? { part: now.part, text: now.text } : null} />;
}
function RailLogFace({ e, s, ei, col, ctx, now }: { e: ExerciseView; s: SetView; ei: number; col: LoggerColors; ctx: RailCtx; now: { part: number; text: string } | null }) {
  // A unilateral set logs the side up next, as a set of its own: "Log Right arm 50 × 10".
  const { c, go } = col, side = e.unilateral ? s.side : null, set = side ? `${sideName(side, e.limb)} ${shown(s, side === 'right')}` : shown(s);
  return <Tappable dim="fill" testID={`set-${ei}-${s.index}-check`} accessibilityRole="button" accessibilityState={{ checked: false }}
    accessibilityLabel={tr('trainingCheckOff', { label: side ? `${setLabel(e, s)}, ${sideName(side, e.limb)}` : setLabel(e, s) })} onPress={() => ctx.acts.log(e, s, side ?? undefined)}
    style={{ marginTop: 10, height: 52, borderRadius: 999, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: go,
      boxShadow: `0px 10px 24px -12px ${alpha(go, 0.8)}` }}>
    {now && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${now.part * 100}%`, backgroundColor: alpha(c['on-accent'], 0.18) }} />}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 }}>
      <Glyph name="check" size={18} weight={2.8} color={c['on-accent']} />
      <LT w={700} s={16} lh={1.15} num lines={2} color={c['on-accent']} style={{ flexShrink: 1, textAlign: 'center' }}>{`${set ? tr('wkLogWR', { set }) : tr('wkLog')}${now ? ` · ${now.text}` : ''}`}</LT>
    </View>
  </Tappable>;
}
function RailMini({ ctx, col }: { ctx: RailCtx; col: LoggerColors }) {
  const now = useRestControls(ctx.rest!.store, ctx.rest!.sessionId);
  return now ? <View style={{ paddingTop: 10 }}><RestMini rest={now} col={col} inset={0} /></View> : null;
}
/** The countdown on the line, right above the set to do next (`.rrest`). */
function RailRest({ ctx, col }: { ctx: RailCtx; col: LoggerColors }) {
  const now = useRestControls(ctx.rest!.store, ctx.rest!.sessionId);
  return now ? <View style={{ marginVertical: 2, marginLeft: -4 }}><RestInline rest={now} col={col} /></View> : null;
}
