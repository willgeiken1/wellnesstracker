// Test-only edits to the checked-out app, so a Release build opens the sample account with data and a split in use.
const fs = require('fs'), edit = (f, pairs) => { let s = fs.readFileSync(f, 'utf8'); for (const [a, b] of pairs) { if (!s.includes(a)) throw Error(`${f}: ${a}`); s = s.split(a).join(b); } fs.writeFileSync(f, s); };
edit('src/features/workout/devSampleDays.ts', [['if (!__DEV__ || !context.isDev', 'if (!context.isDev']]);
edit('src/auth/provider.tsx', [["if(owner==='demo')seedDemo(repo);", "if(owner==='demo')seedDemo(repo);if(owner==='guest')reproSeed(repo,()=>seedDemo(database.forOwner('demo')));"],
  ["setGuest(owner==='guest'&&device.localGet?.('guestMode')===true);", "setGuest(owner==='guest');"],
  ["}).catch(()=>{if(active)setDataError(true);});\n    return ()=>{active=false;};\n  },[owner,bootReady]);", "}).catch((e)=>{console.error('REPRO data error',String(e?.stack).slice(0,500),(globalThis as any).__why);if(active)setDataError(true);});\n    return ()=>{active=false;};\n  },[owner,bootReady]);"],
  ["import { seedDemo } from '../../fixtures/demo';", "import { seedDemo } from '../../fixtures/demo';\nimport { reproSeed } from './repro-seed';"],
  ]);
edit('src/data/repository.ts', [['try { return operation(); } catch { throw new Error', 'try { return operation(); } catch (cause) { (globalThis as any).__why ??= String((cause as Error)?.stack).slice(0, 600) + " CAUSE " + String((cause as any)?.cause); throw new Error']]);
fs.writeFileSync('src/auth/repro-seed.ts', `import type { Repository } from '@/data/repository';
import { SPLIT_PRESETS } from '@/features/splits/presets';
import { SplitStore } from '@/features/splits/store';
import { startTraining } from '@/features/workout/start-workout';
import { trainingNav } from '@/features/workout/nav';
import { router } from 'expo-router';
export function reproSeed(repo: Repository, demo: () => void) {
  try {
    const s = new SplitStore(repo), p = SPLIT_PRESETS.find(x => x.key === 'ul')!;
    if (!s.chosen()) { const days = s.presetDrafts(p); s.choose({ key: p.key, name: p.name, mode: 'rotate', perWeek: p.perWeek, week: [...p.week], days, start: s.presetStart(days) }); }
  } catch (e) { console.error('REPRO seed split', String(e)); }
  // Opens Edit split, then a workout's exercise list, at set times, so the test only has to hold and drag.
  console.error('REPRO js seeded');
  const names = () => { const s = new SplitStore(repo), d = s.def(); return d ? d.days.map(x => s.dayName(x.routineId)).join(', ') : 'none'; };
  const first = () => new SplitStore(repo).def()!.days[0].routineId;
  const lifts = (id: string) => repo.list('routine_exercises').filter(r => r.data.routine_id === id).sort((a, b) => Number(a.data.position) - Number(b.data.position)).map(r => r.data.exercise ?? r.data.exercise_name).join(', ');
  const at = (ms: number, name: string, go: () => void) => setTimeout(() => { try { go(); console.error('REPRO place', name); } catch (e) { console.error('REPRO place FAILS', name, String(e)); } }, ms);
  let day = '';
  console.error('REPRO days before:', names());
  at(5000, 'Edit split', () => trainingNav.plan());
  at(50000, 'day exercises', () => { console.error('REPRO days after:', names()); day = first(); console.error('REPRO lifts before:', lifts(day)); trainingNav.splitDay(day); });
  at(95000, 'workout', () => { console.error('REPRO lifts after:', lifts(day)); router.back(); router.back(); startTraining(repo, day); });
  at(140000, 'water containers', () => { router.back(); setTimeout(() => router.push('/food/water-containers' as never), 800); });
}
`);

edit('src/components/drag-list.tsx', [
  ["const onLift = useCallback((key: string) => {", "const onLift = useCallback((key: string) => { console.error('REPRO lift', key.slice(0, 8), 'at', keys.indexOf(key));"],
  ["const onDrop = useCallback((f: number, t: number) => {", "const onDrop = useCallback((f: number, t: number) => { console.error('REPRO drop', f, '->', t);"],
]);
edit('src/features/splits/store.ts', [["  moveDay(from: number, to: number, now = new Date()): Undo {", "  moveDay(from: number, to: number, now = new Date()): Undo {\n    console.error('REPRO moveDay', from, to);"]]);
edit('src/features/splits/ui.tsx', [["catch { showToast(tr('trainingSaveError')", "catch (e) { console.error('REPRO refused', String((e as Error)?.stack).slice(0, 400), (globalThis as any).__why); showToast(tr('trainingSaveError')"]]);
