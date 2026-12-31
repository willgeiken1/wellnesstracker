// Reserved row-sync tables; parity is checked against the native catalog.
export const rowSyncTables = [
  "profile",
  "weigh_ins",
  "measurements",
  "routines",
  "routine_exercises",
  "sessions",
  "entries",
  "sets",
  "cardio_sessions",
  "food_entries",
  "saved_foods",
  "food_targets",
  "meals",
  "goals",
  "plan_days",
  "machine_notes",
  "home_layout",
  "settings",
  "photos",
  "custom_exercises",
  "plans",
  "pauses",
  "purges",
] as const;

// The tables of server/row-sync/0003_daily_routines.sql: the person's answer about saving routines to the account, and
// the routines themselves. Their own list, because they arrive later than the tables above. Parity with the app is
// checked in native/tests/server/routine-sync-server.test.ts.
export const routineSyncTables = [
  "save_choice",
  "daily_blocks",
  "daily_pauses",
  "daily_items",
  "daily_compounds",
  "daily_placements",
  "daily_types",
  "daily_logs",
] as const;

// Only absent schema is optional during rollout. Permission/network failures remain errors.
export function rowSyncNotSetUp(error: { code?: string } | null | undefined): boolean {
  return !!error?.code && ["42883", "42P01", "PGRST202", "PGRST205"].includes(error.code);
}
