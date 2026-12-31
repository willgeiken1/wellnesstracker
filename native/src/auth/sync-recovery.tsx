import type { Repository } from '../data/repository';
import { useLosingVersions } from '../core/losing-versions';
import { Button } from '../components/button';
import { ThemedText } from '../components/themed-text';
import { useClockUnit } from '../features/settings/prefs';
import { restoreVersionLabel, t } from '../i18n/en';

/** Recovery payloads stay in SQLite; the view shows no row values or telemetry. */
export function SyncRecovery({repository}: {repository: Repository | null}) {
  const {versions,failed,copyNumbers,restore}=useLosingVersions(repository), ck=useClockUnit();
  return <>
    {versions.length>0&&<>
      <ThemedText muted accessibilityLiveRegion="polite">{t('changedOtherPhone')}</ThemedText>
      <ThemedText muted>{t('restoreVersionHelp')}</ThemedText>
      {versions.map(version=><Button key={version.key}
        label={restoreVersionLabel(version.row,copyNumbers.get(version.key)!, ck)}
        variant="secondary" onPress={()=>restore(version.key)}/>) }
    </>}
    {failed&&<ThemedText accessibilityRole="alert">{t('restoreVersionFailed')}</ThemedText>}
  </>;
}
