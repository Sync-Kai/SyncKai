// Progression écrite (+1 / −1 du popup, synchro automatique) reportée dans les listes « En cours » en cache, puis badge
// redessiné : le nombre de séries à rattraper suit sans attendre la prochaine relecture des services.
import { refreshReviewBadge } from '../browser/badge';
import { createLogger } from '../browser/logger';
import { patchCachedWatchingProgress } from '../browser/storage/watching-cache';
import type { SessionEpochs } from '../shared/session-epochs';
import type { ServiceResult } from '../shared/sync.types';

const log = createLogger('watching');

/** Ne lève jamais : l'écriture est faite, seul l'affichage peut rester en retard jusqu'à la prochaine relecture */
export async function afterProgressWrite(media: { mediaId: number | null; malId: number | null }, results: readonly ServiceResult[], epochs: SessionEpochs): Promise<void> {
  try {
    let changed = false;
    for (const { service, outcome } of results) {
      const epoch = epochs[service];
      if (outcome.status !== 'updated' || epoch === undefined) continue;
      if (await patchCachedWatchingProgress(service, epoch, media, outcome.progress, outcome.completed)) changed = true;
    }
    if (changed) await refreshReviewBadge();
  } catch (error: unknown) {
    log.warn('Liste en cache non mise à jour après la progression :', error);
  }
}
