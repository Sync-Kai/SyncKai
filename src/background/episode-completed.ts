// Épisode terminé envoyé par un script de contenu (EPISODE_COMPLETED) : garde d'accès, synchro, file de relance.
import type { EpisodeCompletedPayload } from '../protocol/messages';
import { hasPlatformAccess } from '../browser/platform-access';
import { isOptionalPlatform, PLATFORMS } from '../platforms/registry';
import { getOpenSessions } from '../browser/storage/sessions';
import { createLogger } from '../browser/logger';
import { trace } from '../browser/debug-trace-client';
import { episodeTraceData, summarizeOutcome } from '../shared/debug-trace';
import type { SyncOutcome } from '../shared/sync.types';
import { forgetPageResolutions, refreshTabPageMedia } from './page-media/page-media';
import { recordSyncOutcome } from './sync/queue';
import { recordCompletion } from './sync/episode-rate';
import { recordPrompts } from './engagement-prompts';
import { syncEpisode } from './sync/sync-service';
import { exclusionKey } from '../platforms/series-identity';
import { t } from '../i18n';

const log = createLogger('background');

/**
 * Accès Netflix ou Disney+ retiré (Réglages, chrome://extensions, about:addons) : les scripts déjà exécutés dans les
 * onglets ouverts tournent encore jusqu'au rechargement. Leurs épisodes sont refusés ici, sans écriture ni mise en file
 * (la file garde, elle, les épisodes regardés quand l'accès était accordé).
 */
async function accessRevoked(episode: EpisodeCompletedPayload['episode']): Promise<boolean> {
  return isOptionalPlatform(episode.platform) && !(await hasPlatformAccess(episode.platform));
}

/** Échec passager → mise en file de relance automatique (le résultat porte alors `queued: true`) */
export async function handleEpisodeCompleted({ episode, services }: EpisodeCompletedPayload, tabId: number | undefined): Promise<SyncOutcome> {
  // Trace de débogage (builds de développement seulement)
  const traceContext = __SYNCKAI_DEBUG__ ? { platform: episode.platform, ...(tabId !== undefined ? { tabId } : {}) } : {};
  if (__SYNCKAI_DEBUG__) trace('sync', 'received', { ...episodeTraceData(episode), services, signals: episode.signals !== undefined }, traceContext);
  if (await accessRevoked(episode)) {
    log.info(`Accès ${PLATFORMS[episode.platform].label} retiré : épisode ignoré, rien n’est écrit`, episode.animeTitle);
    if (__SYNCKAI_DEBUG__) trace('sync', 'access-revoked', { episodeId: episode.episodeId }, traceContext);
    return { status: 'ignored', noAccess: true };
  }
  // Sessions capturées avant la synchro : un échec n'est relancé que sur elles (jamais sur un compte connecté depuis)
  const epochs = await getOpenSessions();
  // Limite de débit par onglet et par série (SEC-01) : au-delà, « À vérifier » au lieu d'écrire
  const burst = await recordCompletion([...(tabId !== undefined ? [`tab:${tabId}`] : []), `series:${exclusionKey(episode)}`]);
  if (burst) log.warn('Épisodes terminés en rafale : vérification demandée', episode.animeTitle);
  const outcome = burst ? await syncEpisode(episode, services, epochs, { review: t('sync.review.burst') }) : await syncEpisode(episode, services, epochs);
  // Correspondance saison → fiche peut-être apprise : les résolutions en mémoire sont oubliées
  forgetPageResolutions();
  if (outcome.status === 'synced' && tabId !== undefined) {
    // Fiche de l'onglet recalculée sans retarder le toast de la page (panneau et popup la lisent dans le cache)
    refreshTabPageMedia(tabId, episode).catch((error: unknown) => log.warn('Fiche de l’onglet non mise à jour :', error));
  }
  const recorded = await recordSyncOutcome(episode, services, outcome, epochs);
  // Invite de note ou de revisionnage renvoyée à cet onglet : seule à autoriser RATE_MEDIA / START_REWATCH de la page (SEC-04)
  if (recorded.status === 'synced' && recorded.prompts && tabId !== undefined) await recordPrompts(tabId, recorded.prompts);
  if (__SYNCKAI_DEBUG__) trace('sync', 'outcome', { episodeId: episode.episodeId, ...summarizeOutcome(recorded) }, traceContext);
  return recorded;
}
