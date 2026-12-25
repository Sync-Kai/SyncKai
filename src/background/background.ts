import { initI18n, refreshLanguageSetting, t } from '../i18n';
import { getMalViewer } from './mal/client';
import { getPanelMedia } from './anilist/panel-media';
import { loadFranchise } from './franchise/load';
import { loadListStates } from './franchise/states';
import { getRecommendations } from './recommendations/batch';
import { restoreRecommendations, updateRecommendation } from './recommendations/messages';
import { friendsResponse } from './anilist/friends';
import { getViewer } from './anilist/viewer';
import { getWatchingList } from './anilist/watching';
import { signIn } from './trackers/sign-in';
import { getAgendaWeek } from './agenda';
import { checkNewEpisodes, handleAiringAlarm, handleNotificationButton, handleNotificationClick } from './airing';
import { AIRING_ALARM, ensureAiringAlarm, SEQUEL_ALARM } from '../browser/airing-alarm';
import { checkSequels } from './sequels/check';
import { updateSequels } from './sequels/actions';
import { checkShownSequels } from './sequels/listed';
import { addToList, adjustProgress, handleCommand, setListStatus } from './controls';
import { handleEpisodeCompleted } from './episode-completed';
import { forgetPageResolutions, resolvePageMedia } from './page-media/page-media';
import { applyDiffs, cancelCompareJob, compareServiceLists } from './compare/compare';
import { retryDormantJob, startDormantBulk, undoDormantJob } from './dormant-job';
import { cancelCrImport, createCrReviews, startCrAnalyze, startCrApply } from './history-import/cr-import';
import { checkNetflixTitles } from './history-import/netflix-import';
import { getContentCatalog } from './content-catalog';
import { diagnosticsReport } from './diagnostics-report';
import { listenJobResume } from './job-resume';
import { withKeepAlive } from './keep-alive';
import { declineRewatch, deferRating, getListNotes, rateMedia, removeFromList, setListNotes, startRewatch } from './engagement';
import { withPrompt } from './engagement-prompts';
import { ensureQueueAlarm, processSyncQueue, QUEUE_ALARM, retryQueued } from './sync/queue';
import { reopenReview, searchCandidates } from './sync/sync-service';
import { confirmReview, ignoreReview } from './sync/review-decision';
import { refreshReviewBadge } from '../browser/badge';
import type { MessagePayload, MessageResponse, MessageType, RuntimeMessage } from '../protocol/messages';
import { isAllowedOrigin, isExtensionPageSender, isRuntimeMessage, type MessageOrigin } from './message-guards';
import { createLogger } from '../browser/logger';
import { describeFailedResponse } from './response-errors';
import { resetSidePanel, togglePanelFromCommand } from './side-panel';
import { OPEN_SIDE_PANEL_COMMAND } from '../protocol/commands';
import { listenContentReinjection } from './content-reinjection';
import { listenPlatformAccess } from './platform-access';
import { runUpdateMigrations } from './update-migrations';
import { runPendingOtherSeriesPurge } from './sync/mapping-purge';
import { isDebugTraceMessage, type DebugTraceResponse } from '../protocol/debug-trace';
import { answerTraceMessage, installTraceWriter, traceRuntimeMessage } from './debug-trace';
import { DEV_RELOAD_ALARM, ensureDevReloadAlarm, reloadIfRebuilt } from './dev-reload';

// Trace de débogage (builds de développement seulement, absente des bundles publiés) : événements du service worker et
// lignes de son logger écrits directement, avant tout autre code de ce module
if (__SYNCKAI_DEBUG__) installTraceWriter();

// Rechargement automatique après `npm run build:dev` (builds de développement seulement : dev-reload.ts)
if (__SYNCKAI_DEBUG__) void ensureDevReloadAlarm();

const log = createLogger('background');

chrome.runtime.onInstalled.addListener((details): void => {
  log.info('SyncKai installé et prêt');
  log.info('Redirect URL OAuth :', chrome.identity.getRedirectURL());
  void refreshReviewBadge();
  if (details.reason === 'update') {
    runUpdateMigrations(details.previousVersion).catch((error: unknown) => log.warn('Migration après mise à jour impossible :', error));
  }
});

// Le texte du badge n'est pas conservé au redémarrage du navigateur. Purge des correspondances restée en échec à la
// mise à jour (AniList injoignable) : retentée à chaque démarrage, une lecture du stockage sinon.
chrome.runtime.onStartup.addListener((): void => {
  void refreshReviewBadge();
  void runPendingOtherSeriesPurge();
});

// Langue de l'interface (messages d'erreur, notifications) : lue au réveil, sans suivre les réglages. Un écouteur
// storage.onChanged, même posé après un await, réveillait le service worker à chaque écriture locale d'une page ou d'un
// script de contenu (mesuré le 2026-10-15, scripts/ext-e2e/worker-wake.ext.ts) : la langue est relue avant chaque
// traitement qui produit du texte (messages, alarmes, reprise des tâches).
const i18nReady = initI18n({ follow: false }).catch((error: unknown) => log.warn('Langue des réglages illisible :', error));

/** Langue des réglages relue et appliquée (changement fait pendant que le worker dormait ou tournait) */
function languageReady(): Promise<unknown> {
  return i18nReady.then(refreshLanguageSetting).catch((error: unknown) => log.warn('Langue des réglages illisible :', error));
}

/** Exécute `run` une fois la langue des réglages relue et chargée */
function afterI18n(run: () => unknown): void {
  void languageReady().then(run);
}

/** Réponse de secours par type de message si un handler lève une exception inattendue (traduite à la demande) */
function unexpectedErrors(): { [K in MessageType]: MessageResponse<K> } {
  const message = t('error.unexpected');
  return {
    LOGIN_ANILIST: { ok: false, code: 'UNKNOWN', message },
    GET_VIEWER: { ok: false, code: 'API_ERROR', message },
    LOGIN_MAL: { ok: false, code: 'UNKNOWN', message },
    GET_MAL_VIEWER: { ok: false, code: 'API_ERROR', message },
    EPISODE_COMPLETED: { status: 'error', message: t('error.unexpectedSync') },
    ADJUST_PROGRESS: { status: 'error', message },
    SET_LIST_STATUS: { status: 'error', message: t('error.unexpectedStatus') },
    RETRY_QUEUED: { status: 'error', message },
    SEARCH_ANIME: { ok: false, code: 'API_ERROR', message },
    RESOLVE_REVIEW: { status: 'error', message: t('error.unexpectedSync') },
    REOPEN_REVIEW: { ok: false, code: 'API_ERROR', message },
    DISMISS_REVIEW: { ok: false, code: 'API_ERROR', message },
    GET_WATCHING: { ok: false, code: 'API_ERROR', message },
    RATE_MEDIA: { status: 'error', message: t('error.unexpectedRating') },
    REMOVE_FROM_LIST: { status: 'error', message: t('error.unexpectedRemove') },
    GET_LIST_NOTES: { ok: false, code: 'API_ERROR', message },
    SET_LIST_NOTES: { status: 'error', message: t('error.unexpectedNotes') },
    DEFER_RATING: { ok: false, code: 'API_ERROR', message },
    START_REWATCH: { status: 'error', message: t('error.unexpectedRewatch') },
    DECLINE_REWATCH: { ok: false, code: 'API_ERROR', message },
    CHECK_AIRING: { checkedAt: 0, notified: 0, skipped: null, error: message },
    CHECK_SEQUELS: { checkedAt: 0, found: 0, notified: 0, skipped: null, error: message },
    CHECK_SHOWN_SEQUELS: null,
    UPDATE_SEQUELS: false,
    RESOLVE_PAGE_MEDIA: { ok: false, code: 'API_ERROR', message },
    MAPPINGS_CHANGED: null,
    ADD_TO_LIST: { status: 'error', message: t('error.unexpectedAdd') },
    COMPARE_LISTS: { ok: false, code: 'API_ERROR', message: t('compare.error.unexpected') },
    APPLY_DIFFS: { ok: false, code: 'API_ERROR', message: t('compare.error.unexpected') },
    CANCEL_COMPARE_JOB: { ok: false, code: 'NOT_FOUND', message },
    START_DORMANT_JOB: { ok: false, code: 'API_ERROR', message },
    UNDO_DORMANT_JOB: { ok: false, code: 'API_ERROR', message },
    RETRY_DORMANT_JOB: { ok: false, code: 'API_ERROR', message },
    GET_PANEL_MEDIA: { ok: false, code: 'API_ERROR', message },
    GET_FRANCHISE: { ok: false, message: t('panel.order.error') },
    GET_LIST_STATES: { anilist: null, mal: null },
    GET_RECOMMENDATIONS: { ok: false, code: 'FAILED', message },
    UPDATE_RECOMMENDATION: false,
    RESTORE_RECOMMENDATIONS: false,
    GET_ANILIST_FRIENDS: { status: 'error', message },
    GET_AGENDA: { ok: false, code: 'API_ERROR', message },
    CR_IMPORT_ANALYZE: { ok: false, code: 'API_ERROR', message: t('crImport.error.unexpected') },
    CR_IMPORT_APPLY: { ok: false, code: 'API_ERROR', message: t('crImport.error.unexpected') },
    CR_IMPORT_CANCEL: { ok: false, code: 'NOT_FOUND', message },
    CR_IMPORT_REVIEWS: { ok: false, code: 'API_ERROR', message: t('crImport.error.unexpected') },
    NETFLIX_IMPORT_TITLES: { ok: false, code: 'API_ERROR', message: t('crImport.error.unexpected') },
    GET_CONTENT_CATALOG: null,
    GET_DIAGNOSTICS_REPORT: { ok: false, code: 'UNKNOWN', message },
  };
}

type MessageHandlers = {
  [K in MessageType]: (payload: MessagePayload<K>, sender: chrome.runtime.MessageSender) => Promise<MessageResponse<K>>;
};

const handlers: MessageHandlers = {
  // Connexion puis profil préchargé ; autre compte par-dessus une session enregistrée : données de l'ancien effacées (STO-01)
  LOGIN_ANILIST: () => signIn('anilist'),
  GET_VIEWER: () => getViewer(),
  LOGIN_MAL: () => signIn('mal'),
  GET_MAL_VIEWER: () => getMalViewer(),
  // Accès Netflix / Disney+ retiré → ignoré ; échec passager → mise en file de relance automatique (`queued: true`)
  EPISODE_COMPLETED: (payload, sender) => handleEpisodeCompleted(payload, sender.tab?.id),
  ADJUST_PROGRESS: (payload) => adjustProgress(payload),
  SET_LIST_STATUS: (payload) => setListStatus(payload),
  RETRY_QUEUED: ({ id }) => retryQueued(id),
  SEARCH_ANIME: ({ query }) => searchCandidates(query),
  // Échec passager d'un service après une vérification confirmée : mis en file comme une synchro en direct ; épisode
  // mis de côté pendant une correction rejoué ensuite (review-decision.ts)
  RESOLVE_REVIEW: async (payload) => {
    const outcome = await confirmReview(payload);
    forgetPageResolutions();
    return outcome;
  },
  REOPEN_REVIEW: ({ key }) => reopenReview(key),
  DISMISS_REVIEW: async ({ key }) => {
    const result = await ignoreReview(key);
    forgetPageResolutions();
    return result;
  },
  GET_WATCHING: ({ service, force }) => getWatchingList(service, force === true),
  // Script de contenu : seulement pour l'invite renvoyée à son onglet (SEC-04) ; popup et panneau inchangés
  RATE_MEDIA: ({ media, score, fromCard }, sender) =>
    isExtensionPageSender(sender, chrome.runtime.getURL(''))
      ? rateMedia(media, score, fromCard === true)
      : withPrompt(sender.tab?.id, 'rate', media, () => rateMedia(media, score), t('error.unexpectedRating')),
  // Retrait : la saison choisie sur une page de série (« première non terminée ») dépend des listes, résolution oubliée
  REMOVE_FROM_LIST: async ({ media }) => {
    const outcome = await removeFromList(media);
    forgetPageResolutions();
    return outcome;
  },
  GET_LIST_NOTES: ({ media }) => getListNotes(media),
  SET_LIST_NOTES: ({ media, notes }) => setListNotes(media, notes),
  DEFER_RATING: ({ media, coverUrl }) => deferRating(media, coverUrl),
  START_REWATCH: ({ media, progress }, sender) => withPrompt(sender.tab?.id, 'rewatch', media, () => startRewatch(media, progress), t('error.unexpectedRewatch')),
  DECLINE_REWATCH: ({ media }) => declineRewatch(media),
  RESOLVE_PAGE_MEDIA: (payload) => resolvePageMedia(payload),
  // « Oublier », restauration d'une sauvegarde (pages) : les écritures du service worker oublient d'elles-mêmes (onMappingsWritten)
  MAPPINGS_CHANGED: async () => {
    forgetPageResolutions();
    return null;
  },
  ADD_TO_LIST: (payload) => addToList(payload),
  COMPARE_LISTS: () => compareServiceLists(),
  APPLY_DIFFS: (payload) => applyDiffs(payload),
  CANCEL_COMPARE_JOB: () => cancelCompareJob(),
  START_DORMANT_JOB: (payload) => startDormantBulk(payload),
  UNDO_DORMANT_JOB: (payload) => undoDormantJob(payload),
  RETRY_DORMANT_JOB: (payload) => retryDormantJob(payload),
  GET_PANEL_MEDIA: ({ mediaId }) => getPanelMedia(mediaId),
  GET_FRANCHISE: ({ mediaId }) => loadFranchise(mediaId),
  GET_LIST_STATES: (payload) => loadListStates(payload),
  GET_RECOMMENDATIONS: ({ force }) => getRecommendations(force === true),
  UPDATE_RECOMMENDATION: ({ id, action }) => updateRecommendation(id, action),
  RESTORE_RECOMMENDATIONS: () => restoreRecommendations(),
  GET_ANILIST_FRIENDS: ({ mediaId }) => friendsResponse(mediaId),
  GET_AGENDA: ({ weekStart }) => getAgendaWeek(weekStart),
  CR_IMPORT_ANALYZE: (payload) => startCrAnalyze(payload),
  CR_IMPORT_APPLY: (payload) => startCrApply(payload),
  CR_IMPORT_CANCEL: () => cancelCrImport(),
  CR_IMPORT_REVIEWS: (payload) => createCrReviews(payload),
  NETFLIX_IMPORT_TITLES: (payload) => checkNetflixTitles(payload),
  // Script de contenu dans une autre langue que l'anglais : ses textes, tirés du catalogue chargé à la demande
  GET_CONTENT_CATALOG: ({ locale }) => getContentCatalog(locale),
  // Réglages › Aide : rapport expurgé ici, jetons déchiffrés dans le service worker seulement (SEC-06)
  GET_DIAGNOSTICS_REPORT: () => diagnosticsReport(),
  // Vérification manuelle : (re)crée aussi l'alarme horaire si elle a disparu
  CHECK_AIRING: async () => {
    await ensureAiringAlarm();
    return checkNewEpisodes('interactive');
  },
  CHECK_SEQUELS: () => checkSequels(Date.now(), true),
  CHECK_SHOWN_SEQUELS: () => checkShownSequels(),
  UPDATE_SEQUELS: ({ ids, state, listStatus }) => updateSequels(ids, state, undefined, listStatus),
};

// Générique pour conserver la corrélation type ↔ payload ↔ handler
function dispatch<K extends MessageType>(
  message: RuntimeMessage<K>,
  sender: chrome.runtime.MessageSender,
): Promise<MessageResponse<K>> {
  const handler: MessageHandlers[K] = handlers[message.type];
  return handler(message.payload, sender);
}

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: MessageResponse<MessageType> | DebugTraceResponse) => void,
  ): boolean => {
    // Trace de débogage (builds de développement seulement) : message hors MessageMap, mêmes contrôles dans debug-trace.ts
    if (__SYNCKAI_DEBUG__ && isDebugTraceMessage(message)) return answerTraceMessage(message, sender, sendResponse);
    // N'accepte que les messages provenant de l'extension elle-même (popup ou content scripts)
    if (sender.id !== chrome.runtime.id || !isRuntimeMessage(message)) return false;
    // Liste d'autorisation par type (MESSAGE_ORIGINS, ARCH-07) : un content script n'envoie que les messages de
    // lecture et d'engagement, même s'il tourne dans un onglet comme une page de l'extension
    const origin: MessageOrigin = isExtensionPageSender(sender, chrome.runtime.getURL('')) ? 'extension' : 'content';
    if (!isAllowedOrigin(message.type, origin)) {
      log.warn(`Message refusé (expéditeur ${origin === 'content' ? 'script de contenu' : 'page de l’extension'}) :`, message.type);
      return false;
    }

    const receivedAt = __SYNCKAI_DEBUG__ ? Date.now() : 0;
    // Langue relue à chaque message (réglage modifié juste avant) : réponse traduite dans la nouvelle
    languageReady()
      // Réponse longue (attente du quota AniList) : le worker reste éveillé jusqu'à elle (LIFE-02, Firefox coupait l'import Netflix)
      .then(() => withKeepAlive(() => dispatch(message, sender)))
      .then((response) => {
        // Erreurs prévues (réseau, API…) renvoyées sans log : consignées ici pour le rapport de diagnostic
        const failure = describeFailedResponse(response);
        if (failure !== null) log.warn(`${message.type} :`, failure);
        if (__SYNCKAI_DEBUG__) traceRuntimeMessage(message.type, message.payload, response, sender, origin === 'content', receivedAt);
        sendResponse(response);
      })
      .catch((error: unknown) => {
        log.error('Erreur non gérée pour', message.type, error);
        if (__SYNCKAI_DEBUG__) traceRuntimeMessage(message.type, message.payload, unexpectedErrors()[message.type], sender, origin === 'content', receivedAt);
        sendResponse(unexpectedErrors()[message.type]);
      });
    return true; // Garde le canal ouvert pour la réponse asynchrone
  },
);

// ─── File de relance et raccourci clavier ─────────────────────────────────

// Alarme du rechargement automatique traitée ici : pas d'écouteur de plus (nombre d'écouteurs figé, architecture.test.ts)
chrome.alarms.onAlarm.addListener((alarm): void => {
  if (alarm.name === QUEUE_ALARM) afterI18n(processSyncQueue);
  else if (__SYNCKAI_DEBUG__ && alarm.name === DEV_RELOAD_ALARM) void reloadIfRebuilt();
});

chrome.commands.onCommand.addListener((command, tab): void => {
  // Panneau latéral (Chrome) : ouverture synchrone, sans attendre la langue (geste utilisateur perdu au premier await) ;
  // un panneau déjà ouvert se ferme lui-même ensuite (bascule). Firefox : `_execute_sidebar_action` (manifest-target.ts),
  // bascule native du navigateur, n'arrive jamais ici.
  if (__SYNCKAI_TARGET__ === 'chrome' && command === OPEN_SIDE_PANEL_COMMAND) {
    togglePanelFromCommand(tab);
    return;
  }
  void handleCommand(command);
});

chrome.runtime.onStartup.addListener((): void => {
  void ensureQueueAlarm();
});
chrome.runtime.onInstalled.addListener((): void => {
  void ensureQueueAlarm();
});

// ─── Alertes de nouveaux épisodes ──────────────────────────────────────────

chrome.alarms.onAlarm.addListener((alarm): void => {
  if (alarm.name === AIRING_ALARM) afterI18n(handleAiringAlarm);
  // Passe quotidienne des suites (PERF-04) : même écouteur, reprogrammée par checkSequels
  else if (alarm.name === SEQUEL_ALARM) afterI18n(() => checkSequels());
});
chrome.notifications.onClicked.addListener((id): void => {
  void handleNotificationClick(id);
});
chrome.notifications.onButtonClicked.addListener((id, index): void => {
  // Le texte de la notification mise à jour (« Ajoutée… ») suit la langue des réglages
  afterI18n(() => handleNotificationButton(id, index));
});
chrome.runtime.onStartup.addListener((): void => {
  void ensureAiringAlarm();
});
chrome.runtime.onInstalled.addListener((): void => {
  void ensureAiringAlarm();
});
// Réglage modifié ou compte (dé)connecté : pas d'écouteur storage.onChanged ici, il réveillait le service worker à
// chaque écriture locale (PERF-17). L'alarme est tenue à jour là où ses conditions changent (browser/airing-alarm.ts).

// ─── Tâches de fond (alignement AniList ↔ MAL, import Crunchyroll) : reprise après une interruption ───
// Par leur alarme, au démarrage du navigateur et après une mise à jour de l'extension (voir job-resume.ts)

listenJobResume(afterI18n);

// ─── Panneau latéral (Chrome) : disponible sur tous les onglets, ouvert seulement par l'utilisateur ───
// Option globale (un seul panneau, partagé par les onglets de la fenêtre) ; la page du panneau suit elle-même l'onglet
// actif. Pas de tabs.onUpdated ici : sans filtre sur Chrome, il réveillerait le service worker à chaque navigation.

if (__SYNCKAI_TARGET__ === 'chrome') {
  chrome.runtime.onInstalled.addListener(resetSidePanel);
  chrome.runtime.onStartup.addListener(resetSidePanel);
}

// ─── Onglets Crunchyroll / ADN déjà ouverts : script de contenu réinjecté à l'installation et à la mise à jour ───
// Chrome seulement : Firefox exécute lui-même les scripts du manifeste dans les onglets ouverts (content-reinjection.ts).
// Netflix, Disney+ (accès accordé) : repris sur les deux navigateurs par platform-access.ts

listenContentReinjection();

// ─── Netflix, Disney+ (accès optionnel) : scripts enregistrés quand l'accès est accordé, retirés sinon ───

listenPlatformAccess();
