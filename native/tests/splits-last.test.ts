import { memoryRepository } from './workout-repository';
import { WorkoutStore } from '../src/data/workout/store';
import { lastLogs } from '../src/features/splits/last';

// A split day's "Last" line counts working sets only, wherever the warm-up mark is kept. Made-up workouts only.
test('two warm-ups and three working sets read as three sets', () => {
  const repo = memoryRepository(), w = new WorkoutStore(repo);
  const s = w.start(), e = w.addExercise(s.id, 'Squat', 3);
  w.prependWarmups(e.id, 2);
  w.drafts(e.id).forEach((d, i) => {
    w.editDraft(e.id, i, d.warmup ? { weight: '45', reps: '10' } : { weight: '225', reps: '5' });
    w.toggleDone(e.id, i);
  });
  repo.save('sessions', { ...repo.get('sessions', s.id)!.data, finished_at: Date.now() }, s.id);
  expect(lastLogs(w, ['Squat']).get('Squat')).toMatchObject({ sets: 3, reps: 5 });
});
