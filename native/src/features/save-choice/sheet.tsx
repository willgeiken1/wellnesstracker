import { useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, GRABBER_ROOM, Icon, KitText, Sheet, useKit, type IconName } from '@/components/kit';
import { useSaveChoice } from '@/core/sync-state';
import { showToast } from '@/features/shell/toast';
import { t, type MessageKey } from '@/i18n/en';

/** What saying yes covers, each with its own row. Whatever else goes up under this answer later gets a row here first, and
 * raises ROUTINE_NOTICE (data/sync/supabase.ts), so nobody's yes covers something they were not shown. */
const KINDS: { icon: IconName; color: string; title: MessageKey; body: MessageKey; existing: MessageKey }[] = [
  { icon: 'routines', color: 'sleep', title: 'saveChoiceRoutines', body: 'saveChoiceRoutinesBody', existing: 'saveChoiceRoutinesBodyExisting' },
];

/**
 * The question before Routines leave the phone. Nothing is uploaded until Save to my account is pressed; closing the sheet
 * answers nothing. With routines already in the account from another phone, it says what happens to both.
 */
export function SaveChoiceSheet() {
  const k = useKit(), choice = useSaveChoice(), pressed = useRef(false);
  const [busy, setBusy] = useState(false);
  // What was asked stays on screen while the answer goes out, though the state behind it moves on.
  const [existing] = useState(choice.existing);
  const yes = async () => {
    if (pressed.current) return; pressed.current = true; setBusy(true);
    try { await choice.choose(true); router.back(); showToast(t('saveChoiceSaved'), { color: 'success' }); }
    catch { showToast(t('saveChoiceFailed'), { color: 'warning' }); pressed.current = false; setBusy(false); }
  };
  const no = () => {
    if (pressed.current) return; pressed.current = true;
    choice.keep(); router.back(); showToast(t('saveChoiceKept'));
  };
  return <Sheet testID="save-choice" gap={0} footer={<View style={{ gap: 8 }}>
    <Button full label={t(existing ? 'saveChoiceYesExisting' : 'saveChoiceYes')} busy={busy} onPress={() => { void yes(); }} testID="save-choice-yes" />
    <Button full variant="plain" label={t(existing ? 'saveChoiceNoExisting' : 'saveChoiceNo')} disabled={busy} onPress={no} testID="save-choice-no" />
  </View>}>
    <KitText weight={700} size={28} lineHeight={1.12} tracking={-0.03} accessibilityRole="header" style={{ marginTop: GRABBER_ROOM + 20, marginBottom: 8 }}>
      {t(existing ? 'saveChoiceTitleExisting' : 'saveChoiceTitle')}</KitText>
    <KitText weight={500} size={15} lineHeight={1.45} color="text-muted" style={{ marginBottom: 18 }}>{t(existing ? 'saveChoiceBodyExisting' : 'saveChoiceBody')}</KitText>
    <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: k.dark ? k.c['surface-2'] : k.c.surface, boxShadow: k.cardEdge }}>
      {KINDS.map((kind, i) => { const c = k.tok(kind.color); return <View key={kind.title} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 16 }}>
        <View style={{ width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: k.tint(c, 0.16) }}>
          <Icon name={kind.icon} size={22} color={c} />
        </View>
        <View style={{ flex: 1, minWidth: 0, minHeight: 68, justifyContent: 'center', paddingVertical: 12, paddingRight: 16, borderTopWidth: i ? 1 : 0, borderTopColor: k.c['hair-2'] }}>
          <KitText weight={700} size={16} lineHeight={1.25} tracking={-0.015}>{t(kind.title)}</KitText>
          <KitText weight={500} size={13.5} lineHeight={1.4} color="text-muted" style={{ marginTop: 3 }}>{t(existing ? kind.existing : kind.body)}</KitText>
        </View>
      </View>; })}
    </View>
    <KitText weight={500} size={13} lineHeight={1.45} color="text-muted" style={{ marginTop: 14, marginBottom: 4 }}>{t('saveChoiceFoot')}</KitText>
  </Sheet>;
}
