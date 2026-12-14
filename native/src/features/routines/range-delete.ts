import { registerRangeDeleter } from '@/features/settings/delete-range';
import { deleteRoutineCheckIns, firstRoutineCheckIn } from './data/sqlite-store';
import { ROUTINES_KEY } from './store';

/* Settings › Delete a date range can remove routine check-ins: they live in the Routines tab's own tables, so this adds
 * their deleter. Imported once from the root layout, as the tile registries are. */
registerRangeDeleter('routines', (repo, from, to) => deleteRoutineCheckIns(repo, ROUTINES_KEY, from, to), repo => firstRoutineCheckIn(repo, ROUTINES_KEY));
