import { TRACKER_IDS } from '../shared/tracker.types';
import { getContentSettings } from './storage/content-settings';
import { getPendingRatings } from './storage/engagement-store';
import { getPendingReviews } from './storage/reviews';
import { getSyncQueue } from './storage/sync-queue-store';
import { isSessionExpired } from './storage/tokens';

const BADGE_COLOR = '#f59e0b'; // amber-500, cohérent avec les alertes "à vérifier"
const BADGE_TEXT_COLOR = '#1A0F1C'; // texte sombre : meilleur contraste que le blanc sur l'ambre
const SAVED_FACE_MS = 4_000;

/**
 * Expressions de Kai sur l'icône (images générées par scripts/generate-icons.ts). Chemins absolus (relatifs, ils partiraient
 * du dossier de l'appelant) et écrits en entier : verify:build repère ainsi une image absente ou inutilisée
 */
const FACES = {
  rest: { 16: '/icons/icon-16.png', 32: '/icons/icon-32.png' },
  syncing: { 16: '/icons/kai-syncing-16.png', 32: '/icons/kai-syncing-32.png' },
  saved: { 16: '/icons/kai-saved-16.png', 32: '/icons/kai-saved-32.png' },
  paused: { 16: '/icons/kai-paused-16.png', 32: '/icons/kai-paused-32.png' },
  error: { 16: '/icons/kai-error-16.png', 32: '/icons/kai-error-32.png' },
} as const;

/** Timer de la coche en cours : une nouvelle synchro prolonge l'affichage au lieu de l'empiler */
let flashTimer: ReturnType<typeof setTimeout> | undefined;

/** Purement décoratif : une erreur ne remonte jamais */
async function setFace(face: keyof typeof FACES): Promise<void> {
  try {
    await chrome.action.setIcon({ path: FACES[face] });
  } catch {
    // L'icône garde son expression précédente
  }
}

/**
 * Icône au repos. Badge : nombre d'épisodes à vérifier + synchros abandonnées + séries à noter (vide si aucun). Visage :
 * erreur (synchro abandonnée, session expirée), sinon endormi (synchro automatique coupée), sinon le logo.
 */
export async function refreshReviewBadge(): Promise<void> {
  // Coche de succès en cours : le compteur sera restauré à la fin du flash
  if (flashTimer !== undefined) return;
  const [reviews, queue, ratings, settings, ...expired] = await Promise.all([getPendingReviews(), getSyncQueue(), getPendingRatings(), getContentSettings(), ...TRACKER_IDS.map(isSessionExpired)]);
  // Coche affichée pendant ces lectures : elle reste
  if (flashTimer !== undefined) return;
  const failed = queue.filter((item) => item.status === 'failed').length;
  const count = reviews.length + failed + ratings.length;
  await setFace(failed > 0 || expired.includes(true) ? 'error' : settings.autoSync ? 'rest' : 'paused');
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
  if (count === 0) return;
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  // Chrome 110+, absent de certains navigateurs
  if (typeof chrome.action.setBadgeTextColor === 'function') await chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
}

/** Kai regarde vers la flèche pendant les écritures d'une synchro, jusqu'au `flashSyncBadge` ou `refreshReviewBadge` suivant */
export function showSyncingFace(): Promise<void> {
  return setFace('syncing');
}

/**
 * Œil en coche pendant ~4 s après une synchronisation réussie (visible même en plein écran), sans badge pour ne pas la
 * masquer, puis retour à l'icône au repos. Ne lève jamais.
 */
export async function flashSyncBadge(): Promise<void> {
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flashTimer = undefined;
    refreshReviewBadge().catch(() => undefined);
  }, SAVED_FACE_MS);
  await Promise.all([setFace('saved'), chrome.action.setBadgeText({ text: '' }).catch(() => undefined)]);
}
