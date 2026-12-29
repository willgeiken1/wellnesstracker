import { t } from '@/i18n/en';
import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Icon } from '@/components/icon';
import { alpha, font, mix, tabular, useKit } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { tr } from '../tr';
import { RPE } from './model';
import { Glyph, type GlyphName } from './glyph';

/** The logger's colours, as the mockup names them: `go` is the training colour, `field` the weight and reps boxes, `pill`
 * the floating capsule, `sheet` the number pad's sheet with its keys, and the two greys that stand for last time. */
export function useLoggerColors() {
  const k = useKit();
  const c = k.c, dark = k.dark, go = c.training;
  const sheet = dark ? c.surface : mix(c.text, c.bg, 0.05);
  return {
    k, c, dark, go, train: go,
    card: k.cardBg, field: dark ? c['surface-2'] : c.bg, pill: dark ? c['surface-2'] : c.surface, sheet,
    key: dark ? mix(c.text, sheet, 0.07) : c.bg, keyDown: dark ? mix(c.text, sheet, 0.16) : mix(c.text, c.bg, 0.1),
    /** Last time inside a weight or reps box, until something is typed (`.pf.sug`). */ sug: mix(c['text-muted'], c.bg, 0.85),
    /** Last time in the number pad's big readouts (`.kv b.gh`). */ padGhost: mix(c['text-muted'], sheet, 0.62),
    ghost: mix(c['text-muted'], c.bg, 0.6),
    /** A hairline ring on light controls that sit on the page colour. */ ring: dark ? undefined : `0px 0px 0px 1px ${c.hair}`,
  };
}
export type LoggerColors = ReturnType<typeof useLoggerColors>;

/** How far a number that must stay on one line may shrink to fit its box, rather than end in an ellipsis. */
export const FIT_SCALE = 0.5;
/** Text in an exact mockup style. With `fit` it keeps to its lines by shrinking, never cut off. */
export function LT({ w, s, lh, tr: track, color, num, lines = 1, fit, style, children }: {
  w: 500 | 600 | 700; s: number; lh?: number; tr?: number; color: string; num?: boolean; lines?: number; fit?: boolean; style?: StyleProp<TextStyle>; children: React.ReactNode;
}) {
  return <Text numberOfLines={lines} adjustsFontSizeToFit={fit || undefined} minimumFontScale={fit ? FIT_SCALE : undefined}
    style={[font(w, s, lh, track), { color }, num && tabular, style]}>{children}</Text>;
}

/** A round pill button with an optional icon (`.ft button`, `.tgm button`, `.rmini button` and their kin). */
export function Pill({ label, icon, iconWeight = 2, color, bg, h = 36, size = 13, w = 700, pad = 12, onPress, spoken, testID, pressed, style }: {
  label: string; icon?: GlyphName; iconWeight?: number; color: string; bg?: string; h?: number; size?: number; w?: 600 | 700; pad?: number;
  onPress: () => void; spoken?: string; testID?: string; pressed?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <Tappable dim="fill" testID={testID} accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityState={pressed != null ? { selected: pressed } : undefined}
    onPress={onPress} hitSlop={h < 44 ? { top: (44 - h) / 2, bottom: (44 - h) / 2 } : undefined}
    style={[{ flexDirection: 'row', alignItems: 'center', gap: 5, height: h, paddingHorizontal: pad, borderRadius: 999, backgroundColor: bg,
      boxShadow: pressed ? `inset 0px 0px 0px 1.5px ${color}` : undefined }, style]}>
    {icon && <Glyph name={icon} size={icon === 'plus' ? 16 : 15} weight={iconWeight} color={color} />}
    <LT w={w} s={size} color={color}>{label}</LT>
  </Tappable>;
}

/** The RPE segmented row: 6 to 10, last time's value outlined until one is picked. */
export function RpeRow({ value, last, col, onPick, size = 40 }: { value: number | null; last: number | null; col: LoggerColors; onPick: (v: number) => void; size?: number }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <LT w={700} s={11} tr={0.08} color={col.c['text-muted']} style={{ width: 32, textAlign: 'center' }}>{tr('trainingRpe')}</LT>
    <View accessibilityRole="radiogroup" accessibilityLabel={last != null ? tr('trainingRpeGroupLast', { n: last }) : tr('trainingRpeGroup')}
      style={{ flex: 1, flexDirection: 'row', gap: 2, padding: 2, borderRadius: 12, backgroundColor: col.field }}>
      {RPE.map(v => {
        const on = value === v, ls = value == null && last != null && Math.round(last) === v;
        return <Tappable key={v} dim="seg" accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={ls ? tr('trainingRpeLast', { n: v }) : String(v)}
          onPress={() => onPick(v)} style={{ flex: 1, height: size, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
            backgroundColor: on ? col.go : ls ? alpha(col.go, 0.1) : 'transparent', boxShadow: ls ? `inset 0px 0px 0px 1.5px ${alpha(col.go, 0.38)}` : undefined }}>
          <LT w={700} s={15} num color={on ? col.c['on-accent'] : ls ? col.c.text : col.c['text-muted']}>{v}</LT>
        </Tappable>;
      })}
    </View>
  </View>;
}

/** The small PR mark (`.prb`). */
export function PrBadge({ col, edge }: { col: LoggerColors; edge?: string }) {
  return <View style={{ height: 16, paddingHorizontal: 5, borderRadius: 5, alignItems: 'center', justifyContent: 'center',
    backgroundColor: edge ? mix(col.c.warning, edge, 0.22) : alpha(col.c.warning, 0.16), boxShadow: edge ? `0px 0px 0px 2px ${edge}` : undefined }}>
    <LT w={700} s={11} lh={1} tr={0.04} color={col.c.warning}>{t('prs')}</LT>
  </View>;
}

/** The note field under an exercise header. */
export function NoteField({ value, name, col, onSave, onLeave }: { value: string; name: string; col: LoggerColors; onSave: (v: string) => void; /** Taken off the screen with words not saved yet. */ onLeave: (v: string) => void }) {
  // Only words typed here are ever saved. Until some are, the field follows the note, which another phone can change.
  const [typed, setTyped] = useState<string | null>(null), [left, setLeft] = useState(false);
  const unsaved = typed !== null && typed.trim() !== value ? typed : null;
  if (left && typed !== null && unsaved === null) setTyped(null);
  // Its exercise can close with the keyboard still up, before the field says it was left.
  const latest = useRef({ unsaved, onLeave });
  useEffect(() => { latest.current = { unsaved, onLeave }; });
  useEffect(() => () => { const l = latest.current; if (l.unsaved !== null) l.onLeave(l.unsaved); }, []);
  return <View style={{ marginBottom: 10, flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 14, backgroundColor: col.field }}>
    <View style={{ marginTop: 2 }}><Icon name="note" size={16} color={col.c['text-muted']} /></View>
    <TextInput multiline value={typed ?? value} onChangeText={v => { setTyped(v); setLeft(false); }}
      onBlur={() => { setLeft(true); if (unsaved !== null) onSave(unsaved); }} placeholder={tr('trainingAddNote')} placeholderTextColor={col.ghost}
      accessibilityLabel={tr('trainingNoteFor', { name })} maxLength={2000}
      style={[font(500, 14, 1.4), { flex: 1, minHeight: 20, padding: 0, color: col.c.text }]} />
  </View>;
}

/** Numbers as the mockup prints them: up to one decimal, with thousands separators. */
/** A number as logged: up to two decimals (101.25), trailing zeros dropped (102.5, 100). */
export function num(n: number) {
  return (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
/** "185 × 8". */
export const wr = (w: number, r: number) => `${num(w)} × ${r}`;
export { tabular };
