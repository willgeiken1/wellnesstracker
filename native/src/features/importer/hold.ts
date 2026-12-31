import type { SyncStatus } from "../../data/sync/engine";
/** Why a signed-in phone can't check a backup yet: `syncing`, a try that `failed`, or sync turned `off`. */
export type ImportHold = "syncing" | "failed" | "off";
/**
 * A backup is compared with what the account holds, so on a signed-in phone the review waits for the first finished
 * sync since launch, as a file opened while signed out does (auth/provider.tsx). Signed out, there is nothing to wait for.
 */
export function importHold({
  signedIn,
  synced,
  syncOn,
  status,
}: {
  signedIn: boolean;
  synced: boolean;
  syncOn: boolean;
  status: SyncStatus;
}): ImportHold | null {
  if (!signedIn || synced) return null;
  if (!syncOn) return "off";
  return status === "offline" || status === "attention" ? "failed" : "syncing";
}
