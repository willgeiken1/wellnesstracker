import { useCallback } from 'react';
import { useAwayStore } from '@/features/shell/scene-away';
import type { Repository } from '../../data/repository';
/** Subscribe without depending on a component's own form state changes; holds still while the tab rests behind another. */
export function useFoodRevision(repository:Repository) {
 const subscribe=useCallback((notify:()=>void)=>repository.subscribe(notify),[repository]);
 return useAwayStore(subscribe,repository.getRevision,repository.getRevision);
}

/** `read()` again whenever `revision` changes. The compiler keeps a call's answer while its arguments stay the same, and the
 * repository is the same object after a save, so a screen that reads it passes the revision along: `fresh(() => combos(repo), revision)`. */
export function fresh<T>(read: () => T, _revision: number): T { return read(); }
