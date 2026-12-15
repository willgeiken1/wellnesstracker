/* Settings › Delete a date range and routine check-ins, on real SQLite with the app's own migrations. Made-up data only. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canDeleteKind, deleteDateRange, firstLoggedDay } from '../src/features/settings/delete-range';
import '../src/features/routines/range-delete';
import { addDays, clock, emptyState, type RoutinesState } from '../src/features/routines/model';
import { commitRoutinesState } from '../src/features/routines/data/sqlite-store';
import { createLocalRoutinesStore, ROUTINES_KEY } from '../src/features/routines/store';
import { localDatabase } from './server/sqlite';

jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener() { throw new Error('Native live queries are not used in node tests'); } }));

const TODAY = '2026-11-20';
const realNow = clock.now;
let tick = 0;
beforeEach(() => { tick = 0; clock.now = () => new Date(new Date(`${TODAY}T10:00:00`).getTime() + tick++); });
afterAll(() => { clock.now = realNow; });

/** Two made-up items checked off over two weeks. */
function checkedOff(): RoutinesState {
  const s = emptyState();
  const base = { amt: null, unit: '', dose: 'Tick when done', type: 'Other', kind: 'check', days: null, created: addDays(TODAY, -40), h: 8 } as const;
  s.items = [{ ...base, id: 'fa', name: 'Fixture check A', routines: ['morning'] }, { ...base, id: 'fb', name: 'Fixture check B', routines: ['night'] }];
  s.log = { [addDays(TODAY, -12)]: { fa: 'd' }, [addDays(TODAY, -4)]: { fa: 'd', fb: 's' }, [addDays(TODAY, -1)]: { fb: 'd' }, [TODAY]: { fa: 'd' } };
  return s;
}

describe('Delete a date range: routine check-ins', () => {
  test('the app adds the deleter at startup, so the toggle can be picked by anyone with check-ins', () => {
    expect(canDeleteKind('routines')).toBe(true);
    // Before, nothing in the app ever added it, so the toggle was drawn disabled for every account, not just the sample.
    expect(readFileSync(join(__dirname, '../src/app/_layout.tsx'), 'utf8')).toMatch(/import '@\/features\/routines\/range-delete';/);
  });

  test('removes only the check-ins on the picked days, and keeps the routines and items', async () => {
    const { repo } = await localDatabase();
    commitRoutinesState(repo, checkedOff(), null);
    const store = createLocalRoutinesStore(repo);
    expect(store.read().log[addDays(TODAY, -12)]).toEqual({ fa: 'd' });
    expect(firstLoggedDay(repo)).toBe(addDays(TODAY, -12));
    expect(deleteDateRange(repo, addDays(TODAY, -6), addDays(TODAY, -1), ['routines'])).toBe(3);
    // The open store shows it at once, and the check-ins stay gone when the account is read again.
    for (const s of [store.read(), createLocalRoutinesStore(repo).read()]) {
      expect(s.log).toEqual({ [addDays(TODAY, -12)]: { fa: 'd' }, [TODAY]: { fa: 'd' } });
      expect(s.items.map(i => i.id)).toEqual(['fa', 'fb']);
    }
  });

  test('check-ins an earlier build kept as one document go too, and never come back from it', async () => {
    const { repo } = await localDatabase();
    repo.localSave(ROUTINES_KEY, checkedOff());
    expect(firstLoggedDay(repo)).toBe(addDays(TODAY, -12));
    expect(deleteDateRange(repo, addDays(TODAY, -30), addDays(TODAY, -2), ['routines'])).toBe(3);
    expect(createLocalRoutinesStore(repo).read().log).toEqual({ [addDays(TODAY, -1)]: { fb: 'd' }, [TODAY]: { fa: 'd' } });
  });
});
