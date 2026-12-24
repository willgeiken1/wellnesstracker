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
import { WorkoutStore } from '@/data/workout/store';
import { saveWeighIn } from '@/features/body/model';
import { readWater, WATER_KEY } from '@/features/food/water';
export function reproSeed(repo: Repository, demo: () => void) {
  const has = () => { const s = new SplitStore(repo); return 'split=' + !!s.chosen() + ' weigh-ins=' + repo.list('weigh_ins').length + ' water=' + Object.keys(readWater(repo).log).length + ' live workout=' + !!new WorkoutStore(repo).active(); };
  console.error('REPRO found at launch:', has());
  try { if (!repo.list('weigh_ins').length) saveWeighIn(repo, 180, 'lb'); } catch (e) { console.error('REPRO weigh-in FAILS', String(e), (globalThis as any).__why); }
  try { if (!Object.keys(readWater(repo).log).length) repo.localSave(WATER_KEY, { ...readWater(repo), log: { '2026-12-24': [{ id: 'a', oz: 16, at: 1 }] } }); } catch (e) { console.error('REPRO water FAILS', String(e)); }
  setTimeout(() => console.error('REPRO after logging:', has()), 9000);
  try {
    const s = new SplitStore(repo), p = SPLIT_PRESETS.find(x => x.key === 'ul')!;
    if (!s.chosen()) { const days = s.presetDrafts(p); s.choose({ key: p.key, name: p.name, mode: 'rotate', perWeek: p.perWeek, week: [...p.week], days, start: s.presetStart(days) }); }
  } catch (e) { console.error('REPRO seed split', String(e)); }
  // Opens Edit split, then a workout's exercise list, at set times, so the test only has to hold and drag.
  console.error('REPRO js seeded');
  setTimeout(() => { try { if (!new WorkoutStore(repo).active()) { const s = new SplitStore(repo); startTraining(repo, s.def()?.days.find(d => !d.rest)?.routineId); } } catch (e) { console.error('REPRO workout FAILS', String(e)); } }, 5000);
}
`);
