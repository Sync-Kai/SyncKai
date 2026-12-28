import { t } from '../../i18n';
import { malStats } from '../../shared/account-stats';
import { isRecord } from '../../shared/guards';
import { malProfileStats } from '../../shared/profile-stats';
import type { MalViewer, MalViewerResult } from '../../shared/mal.types';
import { endSessionIfToken } from '../../browser/storage/session-end';
import { getSessionEpoch } from '../../browser/storage/sessions';
import { saveCachedMalViewer } from '../../browser/storage/viewer-cache';
import { dropOtherAccountActivity } from '../../browser/storage/activity-history';
import type { ManualListStatus } from '../../shared/sync.types';
import { toSafeImageUrl } from '../../shared/url';
import { getMalAccessToken } from './auth';
import type { ListEntryState, ListStatus, WriteStatus } from '../sync/rules';
import type { EntryWrite } from '../../shared/compare';
import { MAL_SCORES } from '../../shared/score';
import { readListNotes } from '../../shared/list-notes';
import { decodeEntities } from '../../shared/panel-media';
import { ApiError, isTimeoutError, REQUEST_TIMEOUT_MS } from '../errors';
import { retryDelayMs, sleep } from '../rate-limit';
import { createLogger } from '../../browser/logger';
import { trace } from '../../browser/debug-trace-client';
import { restPathTemplate } from '../../shared/debug-trace';

const log = createLogger('mal');

/** API MAL (connect-src de la CSP, network-csp.test.ts) */
export const MAL_API_URL = 'https://api.myanimelist.net/v2';

type MalListStatus = 'watching' | 'completed' | 'on_hold' | 'dropped' | 'plan_to_watch';

/**
 * Statut commun → statut MAL : seule table des statuts MAL (audit 6-D6), lue dans les deux sens. Un revisionnage MAL
 * reste « completed » avec is_rewatching (voir malStatusFields).
 */
const LIST_STATUS_TO_MAL: Record<ListStatus, MalListStatus> = {
  CURRENT: 'watching',
  PLANNING: 'plan_to_watch',
  COMPLETED: 'completed',
  PAUSED: 'on_hold',
  DROPPED: 'dropped',
  REPEATING: 'completed',
};

/** Statut MAL → statut commun (REPEATING exclu : il se lit sur is_rewatching) */
const MAL_TO_LIST_STATUS = Object.fromEntries(
  Object.entries(LIST_STATUS_TO_MAL).flatMap(([status, mal]) => (status === 'REPEATING' ? [] : [[mal, status]])),
) as Record<MalListStatus, ListStatus>;

/** Statut MAL → statut commun aux règles de mise à jour (un revisionnage MAL = REPEATING). */
export function fromMalStatus(status: unknown, isRewatching: unknown): ListStatus | null {
  if (typeof status !== 'string' || !Object.hasOwn(MAL_TO_LIST_STATUS, status)) return null;
  return isRewatching === true ? 'REPEATING' : MAL_TO_LIST_STATUS[status as MalListStatus];
}

/** Statut commun → statut MAL (un revisionnage MAL reste « completed » avec is_rewatching) */
export function toMalStatus(status: ListStatus): MalListStatus {
  return LIST_STATUS_TO_MAL[status];
}

/**
 * Statut et is_rewatching d'un PATCH my_list_status, toujours écrits ensemble : `rewatching` dit si l'entrée est (ou
 * reste) en revisionnage après l'écriture ; toute autre écriture de statut sort d'un revisionnage MAL.
 */
function malStatusFields(body: URLSearchParams, status: ListStatus, rewatching: boolean): void {
  body.set('status', toMalStatus(status));
  body.set('is_rewatching', String(rewatching));
}

/** my_list_status MAL → état d'entrée commun ; null si l'anime n'est pas dans la liste */
export function parseMalListStatus(value: unknown): ListEntryState | null {
  if (!isRecord(value)) return null;
  const status = fromMalStatus(value.status, value.is_rewatching);
  if (!status) return null;
  const entry: ListEntryState = { status, progress: typeof value.num_episodes_watched === 'number' ? value.num_episodes_watched : 0 };
  if (typeof value.num_times_rewatched === 'number') entry.repeat = value.num_times_rewatched;
  // 0 = pas de note sur MAL
  if (typeof value.score === 'number' && value.score > 0) entry.score = value.score;
  return entry;
}

/**
 * Corps du PATCH my_list_status pour un statut manuel (pur, testable) : changement de statut
 * ou ajout à la liste (plan_to_watch / watching).
 * is_rewatching toujours à false : mettre en pause, abandonner ou terminer sort d'un revisionnage.
 * `repeat` : nouveau compteur de revisionnages (revisionnage marqué terminé).
 */
export function malStatusBody(status: ManualListStatus, progress: number, repeat?: number): URLSearchParams {
  const body = new URLSearchParams();
  malStatusFields(body, status, false);
  body.set('num_watched_episodes', String(progress));
  if (repeat !== undefined) body.set('num_times_rewatched', String(repeat));
  return body;
}

/**
 * Corps du PATCH my_list_status pour une progression (pur, testable) :
 * REPEATING → completed + is_rewatching ; `repeat` (fin de revisionnage) → is_rewatching false + compteur.
 * is_rewatching toujours explicite : une écriture CURRENT ou COMPLETED (correction, +1) sort d'un revisionnage MAL.
 */
export function malProgressBody(progress: number, status: WriteStatus, repeat?: number): URLSearchParams {
  const body = new URLSearchParams();
  malStatusFields(body, status, status === 'REPEATING' && repeat === undefined);
  body.set('num_watched_episodes', String(progress));
  if (repeat !== undefined) body.set('num_times_rewatched', String(repeat));
  return body;
}

interface RequestOptions {
  method?: 'GET' | 'PATCH' | 'DELETE';
  body?: URLSearchParams;
  /** Token refusé par le 401 précédent : renouvelé s'il est toujours enregistré (voir getMalAccessToken) */
  rejected?: string;
  /** Nouvelles tentatives déjà faites après un 401 */
  authRetries?: number;
  /** Nouvelle tentative déjà faite après un 429 */
  rateRetried?: boolean;
  /** Session sous laquelle l'écriture a été décidée (L2) : SessionChangedError si elle a été fermée ou remplacée */
  session?: number;
}

/** Après un 401 : un renouvellement, puis un essai de plus si le token a été remplacé entre-temps (reconnexion) */
const MAX_AUTH_RETRIES = 2;

export async function malRequest<T>(path: string, isData: (data: unknown) => data is T, options: RequestOptions = {}): Promise<T> {
  const accessToken = await getMalAccessToken({ rejected: options.rejected, session: options.session });
  if (!accessToken) throw new ApiError('NOT_AUTHENTICATED', t('api.notAuthenticated', { service: 'MyAnimeList' }));

  // Trace de débogage (builds de développement seulement) : méthode et chemin sans paramètres ni identifiants, statut, durée
  const sentAt = __SYNCKAI_DEBUG__ ? Date.now() : 0;
  const traceRequest = (status: number | 'network' | 'timeout'): void =>
    trace('network', 'request', { service: 'mal', op: `${options.method ?? 'GET'} ${restPathTemplate(path)}`, status, ms: Date.now() - sentAt, authRetries: options.authRetries ?? 0, rateRetried: options.rateRetried === true });
  let response: Response;
  try {
    response = await fetch(`${MAL_API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(options.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: options.body,
      // Le jeton suffit : aucun cookie de myanimelist.net ne part avec la requête
      credentials: 'omit',
      // MAL surchargé peut garder la requête ouverte longtemps (puis répondre 504) : abandon après le délai
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    if (__SYNCKAI_DEBUG__) traceRequest(isTimeoutError(error) ? 'timeout' : 'network');
    if (isTimeoutError(error)) throw new ApiError('NETWORK', t('api.timeout', { service: 'MyAnimeList' }), { timedOut: true });
    throw new ApiError('NETWORK', t('api.network', { service: 'MyAnimeList' }));
  }
  if (__SYNCKAI_DEBUG__) traceRequest(response.status);

  if (response.status === 401) {
    // Token révoqué ou expiré plus tôt que prévu : un renouvellement (ou le token déjà renouvelé par un autre appel)
    const retries = options.authRetries ?? 0;
    const retry = (): Promise<T> => malRequest(path, isData, { ...options, rejected: accessToken, authRetries: retries + 1 });
    if (retries === 0) return retry();
    // Refusé encore : session fermée seulement si ce token est toujours enregistré (AUTH-02), sinon essai avec le nouveau
    if (!(await endSessionIfToken('mal', accessToken)) && retries < MAX_AUTH_RETRIES) return retry();
    throw new ApiError('TOKEN_INVALID', t('api.sessionExpired', { service: 'MyAnimeList' }));
  }

  if (response.status === 429) {
    const delay = options.rateRetried ? null : retryDelayMs(response.headers.get('Retry-After'));
    if (__SYNCKAI_DEBUG__) trace('network', 'rate-limited', { service: 'mal', op: restPathTemplate(path), delayMs: delay, willRetry: delay !== null });
    if (delay !== null) {
      log.warn(`Limite de requêtes MyAnimeList atteinte, nouvelle tentative dans ${Math.ceil(delay / 1000)} s`);
      await sleep(delay);
      return malRequest(path, isData, { ...options, rateRetried: true });
    }
    throw new ApiError('RATE_LIMITED', t('api.rateLimited', { service: 'MyAnimeList' }));
  }

  if (response.status === 404) throw new ApiError('API_ERROR', t('api.malNotFound'), { httpStatus: 404 });
  if (!response.ok) {
    log.error('Erreur API MyAnimeList :', response.status);
    throw new ApiError('API_ERROR', t('api.httpError', { service: 'MyAnimeList', status: response.status }), { httpStatus: response.status });
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch (error: unknown) {
    // Le délai couvre aussi la lecture du corps : c'est un délai dépassé, pas une réponse invalide (AUTH-09)
    if (isTimeoutError(error)) throw new ApiError('NETWORK', t('api.timeout', { service: 'MyAnimeList' }), { timedOut: true });
    // Corps non JSON : traité ci-dessous
  }
  if (!isData(body)) {
    log.error('Réponse MyAnimeList inattendue :', body);
    throw new ApiError('INVALID_RESPONSE', t('api.invalidResponse.mal'));
  }
  return body;
}

// ─── Profil ───────────────────────────────────────────────────────────────

interface RawMalUser {
  id: number;
  name: string;
  picture?: unknown;
  /** Validé à part (shared/account-stats.ts › malStats, shared/profile-stats.ts) : illisible, le profil reste valide */
  anime_statistics?: unknown;
}

function isRawMalUser(data: unknown): data is RawMalUser {
  return isRecord(data) && typeof data.id === 'number' && typeof data.name === 'string';
}

/** Profil de l'utilisateur MAL connecté et ses statistiques (menu du compte, même requête), mis en cache. Ne lève jamais. */
export async function getMalViewer(): Promise<MalViewerResult> {
  try {
    // Génération relevée avant la requête : une déconnexion pendant celle-ci rend le profil obsolète (AUTH-04)
    const epoch = await getSessionEpoch('mal');
    const user = await malRequest('/users/@me?fields=picture,anime_statistics', isRawMalUser);
    const viewer: MalViewer = {
      id: user.id,
      name: user.name,
      pictureUrl: toSafeImageUrl(user.picture),
      stats: malStats(user.anime_statistics),
      profile: malProfileStats(user.anime_statistics),
    };
    if (!(await saveCachedMalViewer(viewer, epoch))) {
      return { ok: false, code: 'NOT_AUTHENTICATED', message: t('api.notAuthenticated', { service: 'MyAnimeList' }) };
    }
    // Historique de l'écran Stats : part d'un autre compte MAL retirée ; un échec ne fait jamais échouer le profil
    try {
      await dropOtherAccountActivity('mal', viewer.id);
    } catch (error: unknown) {
      log.warn('Historique d’activité non vérifié :', error);
    }
    return { ok: true, data: viewer };
  } catch (error: unknown) {
    if (error instanceof ApiError) return { ok: false, code: error.code, message: error.message };
    log.error('Erreur inattendue (getMalViewer) :', error);
    return { ok: false, code: 'API_ERROR', message: t('api.profileLoadFailed') };
  }
}

// ─── Liste de l'utilisateur ───────────────────────────────────────────────

export interface MalAnimeInfo {
  title: string;
  episodes: number | null;
  entry: ListEntryState | null;
  /** Commentaire de l'entrée (my_list_status.comments), null s'il est vide ou hors liste */
  notes: string | null;
}

function isRawMalAnime(data: unknown): data is { id: number; title: string; num_episodes?: unknown; my_list_status?: unknown } {
  return isRecord(data) && typeof data.id === 'number' && typeof data.title === 'string';
}

// Champs imbriqués : num_times_rewatched et comments ne sont pas renvoyés par défaut dans my_list_status (comments :
// détail d'un anime seulement, « You cannot contain this field in a list » sur /users/{user}/animelist)
const MY_LIST_FIELDS = 'my_list_status{status,score,num_episodes_watched,is_rewatching,num_times_rewatched,comments}';

/** `session` (ici et dans les écritures suivantes) : session de la lecture ou de l'écriture, voir RequestOptions */
export async function getMalAnime(malId: number, session?: number): Promise<MalAnimeInfo> {
  const anime = await malRequest(`/anime/${malId}?fields=num_episodes,${MY_LIST_FIELDS}`, isRawMalAnime, { session });
  const episodes = typeof anime.num_episodes === 'number' && anime.num_episodes > 0 ? anime.num_episodes : null; // 0 = inconnu
  const entry = parseMalListStatus(anime.my_list_status);
  const comments = isRecord(anime.my_list_status) ? anime.my_list_status.comments : null;
  // MAL rend les commentaires échappés (« &eacute; ») et les reçoit en clair : enregistrés ainsi, ils seraient abîmés
  const notes = entry && typeof comments === 'string' ? readListNotes(decodeEntities(comments)) : null;
  return { title: anime.title, episodes, entry, notes };
}

async function patchMalListStatus(malId: number, body: URLSearchParams, session: number | undefined): Promise<ListEntryState> {
  const saved = await malRequest(`/anime/${malId}/my_list_status`, isRecord, { method: 'PATCH', body, session });
  const entry = parseMalListStatus(saved);
  if (!entry) throw new ApiError('INVALID_RESPONSE', t('api.invalidAfterUpdate.mal'));
  return entry;
}

/** `repeat` : nouveau nombre de revisionnages (fin d'un revisionnage), sinon inchangé */
export function saveMalProgress(malId: number, progress: number, status: WriteStatus, repeat?: number, session?: number): Promise<ListEntryState> {
  return patchMalListStatus(malId, malProgressBody(progress, status, repeat), session);
}

/** Statut manuel (on_hold, dropped, completed, ajout plan_to_watch / watching) */
export function saveMalListStatus(malId: number, status: ManualListStatus, progress: number, repeat?: number, session?: number): Promise<ListEntryState> {
  return patchMalListStatus(malId, malStatusBody(status, progress, repeat), session);
}

/** `score` déjà converti (entier 1 à 10, voir toMalScore) */
export function saveMalScore(malId: number, score: number, session?: number): Promise<ListEntryState> {
  return patchMalListStatus(malId, new URLSearchParams({ score: String(score) }), session);
}

/** Commentaire de l'entrée (texte déjà normalisé, "" l'efface) : seul champ écrit */
export function saveMalNotes(malId: number, notes: string, session?: number): Promise<ListEntryState> {
  return patchMalListStatus(malId, new URLSearchParams({ comments: notes }), session);
}

/** Corps de la réponse au DELETE ignoré (`null` ou vide selon la doc) */
const anyBody = (_data: unknown): _data is unknown => true;

/**
 * Retire l'anime de la liste MAL. Doc MAL v2 : « If the specified anime does not exist in user's anime list, this
 * endpoint does nothing and returns 404 Not Found » : un 404 veut dire déjà absent, donc succès.
 */
export async function deleteMalEntry(malId: number, session?: number): Promise<void> {
  try {
    await malRequest(`/anime/${malId}/my_list_status`, anyBody, { method: 'DELETE', session });
  } catch (error: unknown) {
    if (error instanceof ApiError && error.httpStatus === 404) return;
    throw error;
  }
}

// ─── Alignement depuis la comparaison des listes ──────────────────────────

/**
 * Corps du PATCH my_list_status pour un alignement (pur, testable) : seuls les champs fournis sont écrits.
 * Statut écrit → is_rewatching suit (true pour REPEATING, false sinon ; `repeat` est ici le compteur recopié, pas une
 * fin de revisionnage). Note convertie en entier MAL (arrondi inférieur).
 */
export function malEntryBody(write: EntryWrite): URLSearchParams {
  const body = new URLSearchParams();
  if (write.status !== undefined) malStatusFields(body, write.status, write.status === 'REPEATING');
  if (write.progress !== undefined) body.set('num_watched_episodes', String(write.progress));
  if (write.repeat !== undefined) body.set('num_times_rewatched', String(write.repeat));
  if (write.score !== undefined) body.set('score', String(MAL_SCORES.encode(write.score)));
  return body;
}

/** Écrit (ou crée) l'entrée de liste MAL avec les champs fournis, en une requête */
export function saveMalEntry(malId: number, write: EntryWrite, session?: number): Promise<ListEntryState> {
  return patchMalListStatus(malId, malEntryBody(write), session);
}
