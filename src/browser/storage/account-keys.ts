// Registre des données liées au compte dans chrome.storage.local : à quel moment chaque clé est effacée. Ajouter une clé =
// une déclaration ici ; `account-keys.test.ts` exige que chaque clé de STORAGE_KEYS soit classée (liée au compte ou globale).
import { PENDING_RATINGS_KEY, REWATCH_DECLINED_KEY, STORAGE_KEYS, SYNC_QUEUE_KEY } from '../../protocol/storage-keys';
import { PLATFORM_LINKS_KEY } from '../../platforms/links';
import { AIRING_WEEK_PREFIX } from '../../shared/agenda';
import { AIRING_USER_KEYS } from '../../shared/airing-keys';
import type { TrackerId } from '../../shared/tracker.types';

/**
 * Quand la clé est effacée :
 * - `service` : à la fin de la session de ce service (jeton, profil) ;
 * - `account` : à toute fin de session (aperçu et comparaisons reflètent l'état des listes du compte) ET quand plus aucune
 *   session n'est ouverte ;
 * - `user` : quand plus aucune session n'est ouverte (déconnexion du dernier compte).
 */
export type AccountScope = { kind: 'service'; service: TrackerId } | { kind: 'account' } | { kind: 'user' };

export interface AccountBoundStore {
  name: string;
  scope: AccountScope;
  keys: readonly string[];
  /** Clés dont seul le préfixe est connu (une par semaine : `airingWeek:<date>`) */
  prefixes?: readonly string[];
  /** Scope `user` : gardée quand la dernière session expire (jeton refusé ou illisible), effacée à la dernière déconnexion */
  keepOnExpiry?: true;
}

/** Fin de la dernière session : déconnexion volontaire, ou session expirée (jeton refusé ou illisible) */
export type SessionEndReason = 'sign-out' | 'expired';

export const ACCOUNT_STORES: readonly AccountBoundStore[] = [
  { name: 'anilist-session', scope: { kind: 'service', service: 'anilist' }, keys: [STORAGE_KEYS.anilistToken, STORAGE_KEYS.anilistViewer, STORAGE_KEYS.anilistViewerAt] },
  { name: 'mal-session', scope: { kind: 'service', service: 'mal' }, keys: [STORAGE_KEYS.malToken, STORAGE_KEYS.malViewer, STORAGE_KEYS.malViewerAt] },
  // Comparaison AniList ↔ MAL et import d'historique : l'aperçu est l'état des listes du compte
  { name: 'compare', scope: { kind: 'account' }, keys: [STORAGE_KEYS.compareLast, STORAGE_KEYS.compareJob, STORAGE_KEYS.compareJobItems] },
  // Alertes de suite : états et dernier résultat calculés sur les listes du compte, effacés à toute fin de session
  { name: 'sequels', scope: { kind: 'account' }, keys: [STORAGE_KEYS.sequelsState, STORAGE_KEYS.sequelsLastResult] },
  // Suggestions : le lot dépend des listes du compte (effacé à toute fin de session) ; les ids écartés sont un choix de l'utilisateur
  { name: 'reco-batch', scope: { kind: 'account' }, keys: [STORAGE_KEYS.recoBatch] },
  { name: 'reco-dismissed', scope: { kind: 'user' }, keys: [STORAGE_KEYS.recoDismissed] },
  { name: 'history-import', scope: { kind: 'account' }, keys: [STORAGE_KEYS.crImportJob, STORAGE_KEYS.crImportJobItems, STORAGE_KEYS.crImportInput, STORAGE_KEYS.crImportResolutions, STORAGE_KEYS.crImportPlan] },
  // Cartes « À vérifier » et synchros récentes (la part de chaque service est retirée à sa déconnexion par purgeClosedSessions)
  { name: 'reviews', scope: { kind: 'user' }, keys: [STORAGE_KEYS.pendingReviews, STORAGE_KEYS.recentSyncs] },
  // Marques « vu » de la barre d'état (synchros et import terminés de l'utilisateur)
  { name: 'status-bar', scope: { kind: 'user' }, keys: [STORAGE_KEYS.syncsSeenAt, STORAGE_KEYS.importSeenAt] },
  // « Synchro cette semaine » du menu du compte (la part de chaque service est retirée à sa déconnexion par purgeClosedSessions)
  { name: 'weekly-syncs', scope: { kind: 'user' }, keys: [STORAGE_KEYS.weeklySyncs] },
  // Marques « Garder » des séries dormantes (la part de chaque service est retirée à sa déconnexion par purgeClosedSessions)
  { name: 'dormant-keep', scope: { kind: 'user' }, keys: [STORAGE_KEYS.watchingKeptDormant] },
  // « Tout mettre en pause » et son jeu d'annulation : séries des listes du compte, effacés à toute fin de session
  { name: 'dormant-job', scope: { kind: 'account' }, keys: [STORAGE_KEYS.dormantJob, STORAGE_KEYS.dormantJobItems] },
  // Historique d'activité de l'écran Stats : lié au compte par son identifiant (part d'un autre compte retirée à la
  // lecture de son profil), gardé quand la session expire (jusqu'à 400 jours), effacé à la dernière déconnexion
  { name: 'activity-history', scope: { kind: 'user' }, keys: [STORAGE_KEYS.activityHistory], keepOnExpiry: true },
  // Liste « En cours » de chaque service : l'entrée du service déconnecté est retirée à sa déconnexion (removeCachedWatching)
  { name: 'watching-cache', scope: { kind: 'user' }, keys: [STORAGE_KEYS.watchingCache] },
  { name: 'sync-queue', scope: { kind: 'user' }, keys: [SYNC_QUEUE_KEY, PENDING_RATINGS_KEY, REWATCH_DECLINED_KEY] },
  { name: 'platform-links', scope: { kind: 'user' }, keys: [PLATFORM_LINKS_KEY] },
  // Alertes de sortie : épisodes notifiés, cibles des notifications (séries de l'ancien compte), dernière vérification (ALRT-05),
  // semaines de l'agenda en cache (`airingWeek:<date>`, voir agenda.ts)
  { name: 'airing', scope: { kind: 'user' }, keys: AIRING_USER_KEYS, prefixes: [AIRING_WEEK_PREFIX] },
];

/**
 * Clés de STORAGE_KEYS qui ne sont PAS effacées avec un compte, avec la raison. Les correspondances appartiennent à
 * l'utilisateur (un changement de compte ne les invalide pas) ; la génération de session est incrémentée, jamais retirée ;
 * l'indicateur de migration ne concerne pas le compte.
 */
export const GLOBAL_STORAGE_KEYS: Readonly<Record<string, string>> = {
  [STORAGE_KEYS.mediaMappings]: 'correspondances de l’utilisateur, conservées entre comptes',
  [STORAGE_KEYS.sessionEpoch]: 'génération de session par service : incrémentée à la déconnexion, jamais retirée',
  [STORAGE_KEYS.otherSeriesPurge]: 'indicateur de migration (SYNC-01)',
};

/** Clés effacées à la fin de la session de `service` : son jeton et son profil, plus les clés du compte (toute session) */
export function keysClearedOnSessionEnd(service: TrackerId): string[] {
  return ACCOUNT_STORES.filter(({ scope }) => (scope.kind === 'service' && scope.service === service) || scope.kind === 'account').flatMap(({ keys }) => keys);
}

/** Magasins effacés quand plus aucune session n'est ouverte : jamais ceux d'un service (jetons) ; `expired` garde les `keepOnExpiry` */
const storesClearedOnLastSession = (reason: SessionEndReason, stores: readonly AccountBoundStore[]): AccountBoundStore[] =>
  stores.filter(({ scope, keepOnExpiry }) => scope.kind !== 'service' && !(reason === 'expired' && keepOnExpiry));

/** Clés effacées quand plus aucune session n'est ouverte : données du compte et de l'utilisateur, jamais les jetons */
export function keysClearedOnLastSession(reason: SessionEndReason = 'sign-out'): string[] {
  return storesClearedOnLastSession(reason, ACCOUNT_STORES).flatMap(({ keys }) => keys);
}

/** Préfixes des clés effacées quand plus aucune session n'est ouverte (même règle que les clés) */
export function prefixesClearedOnLastSession(reason: SessionEndReason = 'sign-out', stores: readonly AccountBoundStore[] = ACCOUNT_STORES): string[] {
  return storesClearedOnLastSession(reason, stores).flatMap(({ prefixes }) => prefixes ?? []);
}
