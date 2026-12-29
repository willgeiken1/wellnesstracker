import { Alert } from 'react-native';
import { showToast } from '@/features/shell/toast';
import { crashReportState, sendTestCrash, sendTestError } from '@/telemetry/sdk';
import { st } from './copy';

/* A hidden check that crash reports reach Sentry, for TestFlight only: seven quick taps on the Version row in About.
   Nothing on screen hints at it, and it stops by itself before the App Store build. */

/** From this moment the taps do nothing. */
export const TEST_REPORTS_END = Date.UTC(2027, 0, 4);
const TAPS = 7, QUICK_MS = 600;

/** Asks which test report to send, or says why none can be sent. */
function askForTestReport() {
  const state = crashReportState();
  if (state === 'missing') { Alert.alert(st('testReportMissing'), st('testReportMissingBody')); return; }
  if (state === 'off') { Alert.alert(st('testReportOff'), st('testReportOffBody')); return; }
  Alert.alert(st('testReportTitle'), st('testReportBody'), [
    { text: st('testReportError'), onPress: () => { sendTestError(); showToast(st('testReportOnItsWay')); } },
    { text: st('testReportCrash'), style: 'destructive', onPress: sendTestCrash },
    { text: st('cancel'), style: 'cancel' },
  ]);
}

let taps = 0, last = 0;
/** A touch on the Version row. The seventh quick one in a row asks. */
export function onVersionTap() {
  const now = Date.now();
  if (now >= TEST_REPORTS_END) return;
  taps = now - last <= QUICK_MS ? taps + 1 : 1;
  last = now;
  if (taps < TAPS) return;
  taps = 0;
  askForTestReport();
}
