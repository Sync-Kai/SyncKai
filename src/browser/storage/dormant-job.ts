// « Tout mettre en pause » vu par le popup (shared/dormant-job.ts) : la tâche écrite par le service worker, relue à
// l'ouverture et suivie par storage.onChanged (pages seulement : le service worker n'écoute jamais storage.onChanged), et
// son bilan retiré quand son bandeau disparaît.
import { DORMANT_JOB_ITEMS_KEY, DORMANT_JOB_KEY, isDormantJob, isDormantJobItem, type DormantJob, type DormantJobItem } from '../../shared/dormant-job';
import { withStorageLock } from './lock';

const jobOf = (value: unknown): DormantJob | null => (isDormantJob(value) ? value : null);

export async function readDormantJob(): Promise<DormantJob | null> {
  return jobOf((await chrome.storage.local.get(DORMANT_JOB_KEY))[DORMANT_JOB_KEY]);
}

/** Séries de la tâche (écrites une fois à son lancement) ; vide si illisibles */
export async function readDormantJobItems(): Promise<DormantJobItem[]> {
  const value: unknown = (await chrome.storage.local.get(DORMANT_JOB_ITEMS_KEY))[DORMANT_JOB_ITEMS_KEY];
  return Array.isArray(value) && value.every(isDormantJobItem) ? value : [];
}

/** Suit la tâche (null : retirée ou illisible) ; renvoie l'arrêt du suivi */
export function watchDormantJob(onJob: (job: DormantJob | null) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
    const change = changes[DORMANT_JOB_KEY];
    if (area === 'local' && change) onJob(jobOf(change.newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Bilan vu (bandeau masqué ou remplacé, ou trop ancien) : retiré, jamais un lot en cours ni un lot plus récent */
export function dismissDormantJob(startedAt: number): Promise<void> {
  return withStorageLock(async () => {
    const job = jobOf((await chrome.storage.local.get(DORMANT_JOB_KEY))[DORMANT_JOB_KEY]);
    if (job !== null && job.status !== 'running' && job.startedAt === startedAt) await chrome.storage.local.remove([DORMANT_JOB_KEY, DORMANT_JOB_ITEMS_KEY]);
  });
}
