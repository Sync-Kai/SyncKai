import { seriesToCatchUp } from '../shared/remaining-time';
import { connectedServices } from './airing-alarm';
import { getPendingRatings } from './storage/engagement-store';
import { getSettings } from './storage/settings-access';
import { getCachedWatching } from './storage/watching-cache';
import { getPendingReviews } from './storage/reviews';
import { getSyncQueue } from './storage/sync-queue-store';

const BADGE_COLOR = '#f59e0b'; // amber-500, cohérent avec les alertes "à vérifier"
const BADGE_TEXT_COLOR = '#1A0F1C'; // texte sombre : meilleur contraste que le blanc sur l'ambre
const SYNC_BADGE_COLOR = '#7EE0C3'; // mint "Yoru Mochi"
const SYNC_BADGE_TEXT_COLOR = '#1A0F1C';
const SYNC_BADGE_MS = 4_000;
const CATCH_UP_BADGE_COLOR = '#ff8fb8'; // sakura, couleur de la marque

/** Timer de la coche en cours : une nouvelle synchro prolonge l'affichage au lieu de l'empiler */
let flashTimer: ReturnType<typeof setTimeout> | undefined;

/** Couleurs du badge ; setBadgeTextColor : Chrome 110+, absent de certains navigateurs */
async function setBadgeColors(background: string, text: string): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color: background });
  if (typeof chrome.action.setBadgeTextColor === 'function') {
    await chrome.action.setBadgeTextColor({ color: text });
  }
}

/**
 * Séries à rattraper de la liste « En cours » en cache (au moins un épisode sorti et pas vu) :
 * service du réglage « Fiche ouverte par défaut » s'il est connecté, sinon le premier connecté. 0 sans cache ou si le
 * réglage « Séries à rattraper sur l'icône » est coupé.
 */
async function countSeriesToCatchUp(): Promise<number> {
  const [settings, connected] = await Promise.all([getSettings(), connectedServices()]);
  if (!settings.catchUpBadge) return 0;
  const service = connected.includes(settings.entryService) ? settings.entryService : connected[0];
  if (service === undefined) return 0;
  const list = await getCachedWatching(service);
  if (!list) return 0;
  // Séries en retard d'au moins un épisode, durée d'épisode connue ou non (sinon une série sans durée sur AniList manque)
  return seriesToCatchUp(list.entries, Date.now());
}

/**
 * Badge de l'icône : épisodes à vérifier + synchros abandonnées + séries à noter (ambre, prioritaire) ; sinon nombre de
 * séries à rattraper (sakura) ; vide si rien.
 */
export async function refreshReviewBadge(): Promise<void> {
  // Coche de succès en cours : le compteur sera restauré à la fin du flash
  if (flashTimer !== undefined) return;
  const [reviews, queue, ratings] = await Promise.all([getPendingReviews(), getSyncQueue(), getPendingRatings()]);
  const count = reviews.length + queue.filter((item) => item.status === 'failed').length + ratings.length;
  if (count > 0) {
    await chrome.action.setBadgeText({ text: String(count) });
    await setBadgeColors(BADGE_COLOR, BADGE_TEXT_COLOR);
    return;
  }
  const catchUp = await countSeriesToCatchUp().catch(() => 0);
  await chrome.action.setBadgeText({ text: catchUp > 0 ? String(catchUp) : '' });
  if (catchUp > 0) await setBadgeColors(CATCH_UP_BADGE_COLOR, BADGE_TEXT_COLOR);
}

/**
 * Coche "✓" sur l'icône pendant ~4 s après une synchronisation réussie (visible même en plein écran),
 * puis restaure le compteur d'épisodes à vérifier. Ne lève jamais.
 */
export async function flashSyncBadge(): Promise<void> {
  try {
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashTimer = undefined;
      refreshReviewBadge().catch(() => undefined);
    }, SYNC_BADGE_MS);
    await chrome.action.setBadgeText({ text: '✓' });
    await setBadgeColors(SYNC_BADGE_COLOR, SYNC_BADGE_TEXT_COLOR);
  } catch {
    // Badge purement décoratif : une erreur ne doit jamais remonter dans la synchronisation
  }
}
