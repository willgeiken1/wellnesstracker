// Test-only edits to the checked-out app, so a Release build opens the sample account with data and a split in use.
const fs = require('fs'), edit = (f, pairs) => { let s = fs.readFileSync(f, 'utf8'); for (const [a, b] of pairs) { if (!s.includes(a)) throw Error(`${f}: ${a}`); s = s.split(a).join(b); } fs.writeFileSync(f, s); };
edit('src/features/workout/devSampleDays.ts', [['if (!__DEV__ || !context.isDev', 'if (!context.isDev']]);
edit('src/auth/provider.tsx', [["if(owner==='demo')seedDemo(repo);", "if(owner==='demo'){seedDemo(repo);reproSeed(repo);}"],
  ["import { seedDemo } from '../../fixtures/demo';", "import { seedDemo } from '../../fixtures/demo';\nimport { reproSeed } from './repro-seed';"],
  ['[demo,setDemo]=useState(false)', '[demo,setDemo]=useState(true)']]);
fs.writeFileSync('src/auth/repro-seed.ts', `import type { Repository } from '@/data/repository';
import { WorkoutStore } from '@/data/workout/store';
import { createSampleDays } from '@/features/workout/devSampleDays';
import { SPLIT_PRESETS } from '@/features/splits/presets';
import { SplitStore } from '@/features/splits/store';
import { startTraining } from '@/features/workout/start-workout';
import { trainingNav } from '@/features/workout/nav';
import { router } from 'expo-router';
export function reproSeed(repo: Repository) {
  try { createSampleDays(new WorkoutStore(repo), { isDev: true, demo: true, signedIn: false } as never); } catch (e) { console.error('REPRO seed days', String(e)); }
  try {
    const s = new SplitStore(repo), p = SPLIT_PRESETS.find(x => x.key === 'ul')!;
    if (!s.chosen()) { const days = s.presetDrafts(p); s.choose({ key: p.key, name: p.name, mode: 'rotate', perWeek: p.perWeek, week: [...p.week], days, start: s.presetStart(days) }); }
  } catch (e) { console.error('REPRO seed split', String(e)); }
  // Opens Edit split, then a workout's exercise list, at set times, so the test only has to hold and drag.
  console.log('REPRO js seeded');
  setTimeout(() => { console.log('REPRO js Edit split'); trainingNav.plan(); }, 5000);
  setTimeout(() => {
    try { const s = new SplitStore(repo); router.back(); const id = s.def()?.days.find(d => !d.rest)?.routineId; startTraining(repo, id); console.log('REPRO js workout'); } catch (e) { console.error('REPRO workout', String(e)); }
  }, 45000);
}
`);
