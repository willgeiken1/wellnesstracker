/* Daily routines (not workout templates, which are `routines`). Names, doses, units, notes, sites and
   supply are medication data: never to AI, Sentry, PostHog or logs. They stay on the phone unless routine sync is
   built in (sync/flags.ts, off) and the person says yes to it.
   These tables are not in catalog.ts's wire catalog because the server checks itself against that one, and routines
   have their own (routineWireColumns below, server/row-sync/0003_daily_routines.sql).
   Migration 0006 added columns and daily_pauses on the phone only, for the Routines screens' store
   (features/routines/data/sqlite-store.ts), and migration 0007 added daily_logs.on_hand_used, what a done check-off
   took off the item's on-hand count. Migration 0008 added daily_items.on_hand_total, which on_hand gives way to while routine
   sync is built in: what is on hand plus everything check-offs have used, so ticking an item changes only its check-off
   and two phones never overwrite each other's count (features/routines/data/sqlite-store.ts). */
export const routineColumns = {
  "daily_blocks": {
    "name": "text",
    "color": "text",
    "position": "integer",
    "start_min": "integer",
    "end_min": "integer",
    "days_mask": "integer",
    "hidden": "integer",
    "app_id": "text",
    "remind": "integer",
    "hidden_sub": "text"
  },
  "daily_items": {
    "name": "text",
    "kind": "text",
    "type": "text",
    "compound_id": "text",
    "note": "text",
    "time_min": "integer",
    "start_day": "text",
    "on_hand": "real",
    "on_hand_day": "text",
    "on_hand_at": "integer",
    "mixed_day": "text",
    "calc_vial": "real",
    "calc_vial_unit": "text",
    "calc_water": "real",
    "app_id": "text",
    "position": "integer",
    "dose": "text",
    "days_mask": "integer",
    "per_day": "real",
    "vial": "real",
    "supply_word": "text",
    "site": "text",
    "mixed": "text",
    "on_hand_total": "real"
  },
  "daily_placements": {
    "block_id": "text",
    "item_id": "text",
    "position": "integer",
    "item_rank": "integer"
  },
  "daily_compounds": {
    "name": "text",
    "amount": "real",
    "unit": "text",
    "start_day": "text",
    "archived_at": "integer",
    "chart_line": "integer"
  },
  "daily_logs": {
    "item_id": "text",
    "compound_id": "text",
    "day": "text",
    "status": "text",
    "amount": "real",
    "unit": "text",
    "note": "text",
    "at": "integer",
    "site": "text",
    "rest": "integer",
    "undone": "integer",
    "on_hand_used": "real"
  },
  "daily_types": {
    "name": "text",
    "position": "integer"
  },
  "daily_prefs": {
    "last_block_id": "text",
    "day_rollover_hour": "integer",
    "focus_mode": "integer",
    "tips_hidden": "integer",
    "history_graph": "text",
    "home_next_hidden": "integer",
    "setup_status": "text",
    "setup_answers": "text",
    "setup_at": "integer",
    "added": "text",
    "type_tabs": "text",
    "collapsed_blocks": "text",
    "reveal_blocks": "text"
  },
  "daily_pauses": {
    "block_id": "text",
    "from_day": "text",
    "until_day": "text",
    "why": "text",
    "position": "integer"
  }
} as const;
/* What routine sync sends: the tables and columns the app writes, and nothing else. The server has exactly these
   (0003_daily_routines.sql). A column left out here stays on the phone it was written on. */
export const routineWireColumns = {
  daily_blocks: ['app_id', 'name', 'color', 'position', 'start_min', 'end_min', 'days_mask', 'hidden', 'hidden_sub', 'remind'],
  daily_pauses: ['block_id', 'from_day', 'until_day', 'why', 'position'],
  daily_items: ['app_id', 'name', 'kind', 'type', 'compound_id', 'note', 'dose', 'time_min', 'start_day', 'days_mask', 'position',
    'on_hand_total', 'per_day', 'vial', 'supply_word', 'site', 'mixed'],
  daily_compounds: ['name', 'amount', 'unit', 'start_day'],
  daily_placements: ['block_id', 'item_id', 'position', 'item_rank'],
  // A person's own item types; daily_items.type points at one as "type_" plus its row id (routines/model/ids.ts).
  daily_types: ['name', 'position'],
  daily_logs: ['item_id', 'day', 'status', 'at', 'undone', 'on_hand_used'],
} as const satisfies { [T in keyof typeof routineColumns]?: readonly (keyof (typeof routineColumns)[T])[] };
