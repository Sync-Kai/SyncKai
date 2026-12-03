import type { AniListErrorCode } from './anilist.types';
import type { SyncPrompts } from './engagement.types';
import type { TrackerId } from './tracker.types';

/** Code d'erreur d'API (absent pour une erreur métier, ex : vérification introuvable) : décide de la relance automatique */
export type SyncErrorCode = AniListErrorCode;
import { isRecord } from './guards';

/** Numéro d'épisode utilisé pour calculer la progression AniList */
export type NumberingMode = 'displayed' | 'season';

/**
 * Correspondance résolue et mise en cache pour une saison d'une plateforme.
 * progression AniList = numéro (selon `numbering`) - `offset`
 */
export interface MediaMapping {
  mediaId: number;
  numbering: NumberingMode;
  offset: number;
  /** Nombre d'épisodes de la fiche au moment de la résolution (null = inconnu / en cours) */
  episodes: number | null;
  /** Affichage dans la page d'options (absents des correspondances enregistrées avant la 1.1) */
  seriesLabel?: string;
  mediaTitle?: string;
  /**
   * Correspondance importée d'une sauvegarde (BAK-02) : revérifiée sur le catalogue AniList (fiche existante, épisode
   * dans la fiche) à son premier usage avant d'être jugée sûre. Absent : apprise ou choisie sur cette installation.
   */
  unverified?: true;
  /**
   * Apprise automatiquement par la résolution (jamais un choix de l'utilisateur) : oubliée puis résolue de nouveau si les
   * signaux de la plateforme la contredisent (voir matching.ts › cachedMappingVerdict).
   */
  learned?: true;
  /**
   * Choisie par l'utilisateur (carte « À vérifier » validée, saison choisie dans le sélecteur) : jamais remise en cause,
   * même si les signaux de la plateforme la contredisent. Ni `learned` ni `chosen` (enregistrée avant la 2.4.0, importée
   * d'une sauvegarde) : origine inconnue ; contredite par les signaux, elle passe par « À vérifier » sans être supprimée,
   * mais un épisode hors de son intervalle (ou un total AniList plus petit) la supprime comme une `learned` (SYNC-02).
   */
  chosen?: true;
}

const isPositiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function isMediaMapping(value: unknown): value is MediaMapping {
  return (
    isRecord(value) &&
    isPositiveInteger(value.mediaId) &&
    (value.numbering === 'displayed' || value.numbering === 'season') &&
    Number.isSafeInteger(value.offset) &&
    (value.episodes === null || isPositiveInteger(value.episodes)) &&
    (value.seriesLabel === undefined || typeof value.seriesLabel === 'string') &&
    (value.mediaTitle === undefined || typeof value.mediaTitle === 'string') &&
    (value.unverified === undefined || value.unverified === true) &&
    (value.learned === undefined || value.learned === true) &&
    (value.chosen === undefined || value.chosen === true) &&
    // Apprise ET choisie : sans signification, jamais écrite par withOrigin (entrée illisible, gardée telle quelle, ARCH-15)
    !(value.learned === true && value.chosen === true)
  );
}

/**
 * Origine d'une correspondance, lue sur les indicateurs stockés (`learned`, `chosen`) : apprise par la résolution, choisie
 * par l'utilisateur, ou inconnue (enregistrée avant la 2.4.0, importée d'une sauvegarde). Seul accès à ces indicateurs.
 */
export type MappingOrigin = 'learned' | 'chosen' | 'unmarked';

export const mappingOrigin = (mapping: MediaMapping): MappingOrigin => (mapping.chosen === true ? 'chosen' : mapping.learned === true ? 'learned' : 'unmarked');

/** Correspondance avec les indicateurs stockés de `origin` (forme stockée inchangée : aucun indicateur pour une origine inconnue) */
export function withOrigin(mapping: MediaMapping, origin: MappingOrigin): MediaMapping {
  const { learned: _learned, chosen: _chosen, ...rest } = mapping;
  if (origin === 'learned') return { ...rest, learned: true };
  if (origin === 'chosen') return { ...rest, chosen: true };
  return rest;
}

/**
 * Décalage admis pour une correspondance importée (épisodes) : au-delà, la progression envoyée n'aurait plus de sens.
 * Positif : numéro affiché au-delà de la fiche (numérotation absolue répartie sur plusieurs fiches, One Piece, Gintama) ;
 * négatif : saison de la plateforme qui reprend au milieu d'une fiche AniList (deuxième partie numérotée depuis 1).
 */
export const IMPORTED_MAPPING_OFFSET_RANGE = { min: -300, max: 5000 } as const;

/** Clé de correspondance produite par mappingKey : "crunchyroll:GRMG8ZQZR:s24", "netflix:80987039:s1" */
export const MAPPING_KEY_PATTERN = /^(crunchyroll|adn|netflix|disney|prime):.+:s\d+$/;

/** Correspondance d'une sauvegarde (fichier non fiable) : clé au format de mappingKey, décalage borné */
export function isImportableMapping(key: string, value: unknown): value is MediaMapping {
  return (
    MAPPING_KEY_PATTERN.test(key) &&
    isMediaMapping(value) &&
    value.offset >= IMPORTED_MAPPING_OFFSET_RANGE.min &&
    value.offset <= IMPORTED_MAPPING_OFFSET_RANGE.max
  );
}

/** Résultat de l'écriture sur UN service de suivi */
export type ServiceOutcome =
  | { status: 'updated'; progress: number; completed: boolean }
  | { status: 'up-to-date'; progress: number }
  /** `code` : raison connue du popup (série absente de la liste de ce service) ; `listStatus` : statut de l'entrée déjà dans la liste */
  | { status: 'skipped'; reason: string; code?: 'not-in-list' | 'already-in-list'; listStatus?: ListStatus }
  /** `httpStatus` : statut HTTP de l'erreur d'API (5xx passager, 4xx définitif : voir queue-policy) */
  | { status: 'error'; message: string; code?: SyncErrorCode; httpStatus?: number };

export interface ServiceResult {
  service: TrackerId;
  outcome: ServiceOutcome;
}

/** Résultat d'une synchronisation, renvoyé au content script (toast) et au popup. */
export type SyncOutcome =
  /** Fiche identifiée : un résultat par service connecté (succès partiel possible) */
  /** `queued` : au moins un service en échec a été mis en file de relance automatique */
  | { status: 'synced'; mediaTitle: string; results: ServiceResult[]; queued?: boolean; prompts?: SyncPrompts }
  | { status: 'needs-review'; reason: string }
  | { status: 'not-connected' }
  /** Série exclue par l'utilisateur (Réglages › Séries exclues) : rien n'a été écrit */
  | { status: 'excluded'; mediaTitle: string }
  /**
   * Série hors du périmètre de la plateforme (Netflix sans fiche AniList liée : probablement pas un anime), ignorée en
   * silence. `noAccess` : accès Netflix retiré, l'onglet ouvert avant le retrait envoie encore ses épisodes (refusés
   * sans rien écrire, la série n'est pas retenue comme ignorée : l'accès peut être accordé de nouveau)
   */
  | { status: 'ignored'; noAccess?: true }
  | { status: 'error'; message: string; code?: SyncErrorCode; httpStatus?: number; queued?: boolean };

/** Services à relancer après un échec partiel ("Réessayer" ne réécrit pas les services déjà à jour) */
export function failedServices(outcome: SyncOutcome): TrackerId[] {
  return outcome.status === 'synced' ? outcome.results.filter((r) => r.outcome.status === 'error').map((r) => r.service) : [];
}

/**
 * Nouvel essai d'un +1 / −1 après un échec partiel : la progression ABSOLUE obtenue sur le service qui a réussi,
 * écrite sur les seuls services en échec (réappliquer le delta décalerait le service déjà à jour).
 */
export interface AdjustRetry {
  delta: 1 | -1;
  services: TrackerId[];
  progress: number;
}

/**
 * Changement de statut manuel depuis le popup (menu « … » de « En cours ») ; CURRENT : « Annuler » d'une mise en pause
 * ou d'un abandon de séries en sommeil (jamais proposé dans le menu, voir MenuStatusChange)
 */
export type ListStatusChange = 'PAUSED' | 'DROPPED' | 'COMPLETED' | 'CURRENT';

export const LIST_STATUS_CHANGES: readonly ListStatusChange[] = ['PAUSED', 'DROPPED', 'COMPLETED', 'CURRENT'];

/** Statuts proposés par le menu « … » d'une série */
export type MenuStatusChange = Exclude<ListStatusChange, 'CURRENT'>;

export function isListStatusChange(value: unknown): value is ListStatusChange {
  return typeof value === 'string' && (LIST_STATUS_CHANGES as readonly string[]).includes(value);
}

/** Statut d'une entrée de liste (noms de l'énumération AniList MediaListStatus) */
export type ListStatus = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING';

/** Ajout d'une série absente de la liste depuis la fiche de la page (« À regarder » / « En cours ») */
export type AddListStatus = 'PLANNING' | 'CURRENT';

export const ADD_LIST_STATUSES: readonly AddListStatus[] = ['PLANNING', 'CURRENT'];

export function isAddListStatus(value: unknown): value is AddListStatus {
  return typeof value === 'string' && (ADD_LIST_STATUSES as readonly string[]).includes(value);
}

/** Statut écrit manuellement depuis le popup : changement de statut ou ajout à la liste */
export type ManualListStatus = ListStatusChange | AddListStatus;
