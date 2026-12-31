import { routineColumns, routineWireColumns } from './routine-catalog';
// Physical columns shared by local repositories and wire validation. No arbitrary payload blobs.
const wireColumns = {
  "profile": {
    "name": "text",
    "dob": "text",
    "weight_unit": "text",
    "height_m": "real"
  },
  "weigh_ins": {
    "day": "text",
    "weight_kg": "real",
    "entered_value": "real",
    "entered_unit": "text",
    "source": "text"
  },
  "measurements": {
    "day": "text",
    "waist_m": "real",
    "hips_m": "real",
    "chest_m": "real",
    "arm_m": "real",
    "thigh_m": "real"
  },
  "routines": {
    "name": "text",
    "position": "integer"
  },
  "routine_exercises": {
    "routine_id": "text",
    "exercise": "text",
    "position": "integer",
    "target_sets": "integer",
    "target_reps": "integer",
    "rep_min": "integer",
    "rep_max": "integer",
    "superset_group": "text"
  },
  "sessions": {
    "day": "text",
    "routine_id": "text",
    "name": "text",
    "origin": "text",
    "started_at": "integer",
    "finished_at": "integer",
    "duration_ms": "integer",
    "notes": "text"
  },
  "entries": {
    "session_id": "text",
    "exercise": "text",
    "position": "integer",
    "notes": "text",
    "superset_group": "text"
  },
  "sets": {
    "entry_id": "text",
    "position": "integer",
    "weight_kg": "real",
    "entered_value": "real",
    "entered_unit": "text",
    "reps": "integer",
    "left_weight_kg": "real",
    "left_entered_value": "real",
    "left_entered_unit": "text",
    "left_reps": "integer",
    "right_weight_kg": "real",
    "right_entered_value": "real",
    "right_entered_unit": "text",
    "right_reps": "integer",
    "rpe": "real",
    "tag": "text"
  },
  "cardio_sessions": {
    "day": "text",
    "kind": "text",
    "duration_ms": "integer",
    "distance_m": "real",
    "notes": "text"
  },
  "food_entries": {
    "day": "text",
    "meal_id": "text",
    "saved_food_id": "text",
    "name": "text",
    "amount_g": "real",
    "energy_kj": "real",
    "protein_g": "real",
    "carbs_g": "real",
    "fat_g": "real",
    "fiber_g": "real",
    "sugar_g": "real",
    "sodium_mg": "real"
  },
  "saved_foods": {
    "name": "text",
    "serving_g": "real",
    "energy_kj": "real",
    "protein_g": "real",
    "carbs_g": "real",
    "fat_g": "real",
    "fiber_g": "real",
    "sugar_g": "real",
    "sodium_mg": "real"
  },
  "food_targets": {
    "day": "text",
    "energy_kj": "real",
    "protein_g": "real",
    "carbs_g": "real",
    "fat_g": "real"
  },
  "meals": {
    "name": "text",
    "position": "integer"
  },
  "goals": {
    "kind": "text",
    "target_value": "real",
    "target_unit": "text",
    "target_day": "text"
  },
  "plan_days": {
    "day": "text",
    "routine_id": "text",
    "status": "text"
  },
  "machine_notes": {
    "exercise": "text",
    "text": "text",
    "step": "real",
    "bar_weight": "real",
    "unit_override": "text"
  },
  "home_layout": {
    "widget": "text",
    "position": "integer",
    "hidden": "integer"
  },
  "settings": {
    "theme_override": "text",
    "accent": "text",
    "rest_seconds": "integer",
    "plate_set": "text",
    "rest_per_exercise": "text",
    "rest_style": "text"
  },
  "photos": {
    "file_name": "text",
    "captured_at": "integer",
    "width": "integer",
    "height": "integer"
  },
  "custom_exercises": {
    "name": "text",
    "main_muscle": "text",
    "helpers": "text",
    "equipment": "text"
  },
  "plans": {
    "mode": "text",
    "days_per_week": "integer"
  },
  "pauses": {
    "start_day": "text",
    "end_day": "text"
  },
  "purges": {
    "from_day": "text",
    "to_day": "text",
    "cutoff_ms": "integer",
    "tz": "text"
  }
} as const;
export const columns = { ...wireColumns, ...routineColumns } as const;
export type Table = keyof typeof columns;
/** Daily routines. They stay on this phone unless routine sync is built in and the person says yes. */
export const routineTables = Object.keys(routineColumns) as Table[];
/** The routine tables that sync when it is on: the ones the app writes. */
export const syncedRoutineTables = Object.keys(routineWireColumns) as Table[];
/** The wire catalog. The server's ordinary sync has exactly these tables. */
export const syncedTables = Object.keys(wireColumns) as Table[];
/** Every owner-scoped row table in the phone database. */
export const localTables: Table[] = [...syncedTables, ...routineTables];
