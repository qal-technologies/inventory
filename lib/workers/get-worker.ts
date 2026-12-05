import type { AWorker } from '@/lib/firebase/converters';

/** Resolve a stable worker ID only within the selected branch's worker list. */
export function getWorker(workers: readonly AWorker[] | undefined, workerId: string | undefined) {
  if (!workers || !workerId) return undefined;
  return workers.find((worker) => worker.id === workerId);
}
