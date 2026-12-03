import { useCallback } from 'react';
import { useAwayStore } from '@/features/shell/scene-away';
import type { Repository } from '../../data/repository';
/** Subscribe without depending on a component's own form state changes; holds still while the tab rests behind another. */
export function useFoodRevision(repository:Repository) {
 const subscribe=useCallback((notify:()=>void)=>repository.subscribe(notify),[repository]);
 return useAwayStore(subscribe,repository.getRevision,repository.getRevision);
}
