import { t } from '../../i18n';
import { isRecord } from '../../shared/guards';
import { endSessionIfToken } from '../../browser/storage/session-end';
import { getValidToken } from '../../browser/tokens/access';
import { ApiError, isTimeoutError, REQUEST_TIMEOUT_MS } from '../errors';
import { aniListBudget, MAX_RETRY_WAIT_MS, penaltyMs, readRateLimitHeaders, retryDelayMs, sleep, type RequestLane } from '../rate-limit';
import { createLogger } from '../../browser/logger';
import { trace } from '../../browser/debug-trace-client';
import { graphqlOperation } from '../../shared/debug-trace';

const log = createLogger('anilist');

/**
 * Trace de débogage (builds de développement seulement) : opération GraphQL (jamais ses variables ni les en-têtes),
 * file, statut HTTP (0 : réseau, délai dépassé), durée de la requête et attente avant son envoi (pénalité 429, budget partagé),
 * quota de fond de la minute au moment de l'envoi (PERF-21 : 45 si AniList annonce 90/min, 20 en mode dégradé ou inconnu).
 * Requête d'une tâche à place réservée (import, alignement) : son attente est dans waitReadSlot / waitWriteSlot, pas ici.
 */
function traceRequest(query: string, lane: RequestLane, status: number | 'network' | 'timeout', startedAt: number, sentAt: number, isRetry: boolean, authenticated: boolean): void {
  const backgroundQuota = aniListBudget.backgroundPerMinute();
  trace('network', 'request', { service: 'anilist', op: graphqlOperation(query), lane, status, ms: Date.now() - sentAt, waitMs: sentAt - startedAt, retry: isRetry, authenticated, backgroundQuota });
}

/** Seule origine contactée pour AniList (connect-src de la CSP, network-csp.test.ts) */
export const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';

/**
 * En-tête d'identification de SyncKai sur chaque requête, y compris publique (règles d'AniList pour les extensions :
 * « Must use a uniquely identifiable header per plugin for API requests »). Pas User-Agent : Chrome ignore celui d'une
 * extension. Pas de version, pour rester une constante sans API du navigateur.
 */
const CLIENT_HEADER = { 'X-Client': 'SyncKai (+https://synckai.app)' } as const;

/** "required" : compte AniList indispensable ; "optional" : catalogue public, token joint s'il existe */
type AuthMode = 'required' | 'optional';

async function request<T>(
  query: string,
  isData: (data: unknown) => data is T,
  variables: Record<string, unknown>,
  auth: AuthMode,
  isRetry: boolean,
  lane: RequestLane,
  session: number | undefined,
  cost: number,
): Promise<T> {
  const startedAt = __SYNCKAI_DEBUG__ ? Date.now() : 0;
  // Requête liée à une session (écritures, L2) : SessionChangedError si elle a été fermée ou remplacée, rien n'est envoyé
  const token = await getValidToken(session);
  if (!token && auth === 'required') throw new ApiError('NOT_AUTHENTICATED', t('api.notAuthenticated', { service: 'AniList' }));

  // Pénalité 429 en cours : une requête interactive attend si c'est court, échoue aussitôt sinon (erreur visible)
  if (lane === 'interactive') {
    const cooldown = aniListBudget.cooldownLeft();
    if (__SYNCKAI_DEBUG__ && cooldown > 0) trace('network', 'cooldown', { service: 'anilist', op: graphqlOperation(query), cooldownMs: cooldown, refused: cooldown > MAX_RETRY_WAIT_MS });
    if (cooldown > MAX_RETRY_WAIT_MS) throw new ApiError('RATE_LIMITED', t('api.rateLimited', { service: 'AniList' }));
    if (cooldown > 0) await sleep(cooldown);
  }
  // Budget partagé : les tâches de fond attendent leur tour, les requêtes interactives passent en priorité
  const release = await aniListBudget.acquire(lane, cost);
  // Requête liée à une session (TRK-02) : l'attente ci-dessus peut durer une minute ; session revérifiée juste avant
  // l'envoi (SessionChangedError si elle a été fermée ou remplacée entre-temps : même génération = même jeton)
  if (session !== undefined) {
    try {
      await getValidToken(session);
    } catch (error: unknown) {
      release();
      throw error;
    }
  }
  const sentAt = __SYNCKAI_DEBUG__ ? Date.now() : 0;
  let response: Response;
  try {
    response = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...CLIENT_HEADER,
        ...(token ? { Authorization: `Bearer ${token.accessToken}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
      // Le jeton suffit : aucun cookie d'anilist.co (dont ceux de mesure d'audience du site) ne part avec la requête
      credentials: 'omit',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    if (__SYNCKAI_DEBUG__) traceRequest(query, lane, isTimeoutError(error) ? 'timeout' : 'network', startedAt, sentAt, isRetry, token !== null);
    if (isTimeoutError(error)) throw new ApiError('NETWORK', t('api.timeout', { service: 'AniList' }), { timedOut: true });
    throw new ApiError('NETWORK', t('api.network', { service: 'AniList' }));
  } finally {
    release();
  }
  if (__SYNCKAI_DEBUG__) traceRequest(query, lane, response.status, startedAt, sentAt, isRetry, token !== null);
  aniListBudget.observe(readRateLimitHeaders(response.headers));

  let body: unknown = null;
  try {
    body = await response.json();
  } catch (error: unknown) {
    // Le délai couvre aussi la lecture du corps : c'est un délai dépassé, pas une réponse invalide (AUTH-09)
    if (isTimeoutError(error)) throw new ApiError('NETWORK', t('api.timeout', { service: 'AniList' }), { timedOut: true });
    // Corps non JSON (page d'erreur proxy…) : traité plus bas via le statut HTTP
  }

  const errors: unknown[] = isRecord(body) && Array.isArray(body.errors) ? body.errors : [];

  // AniList répond souvent 400 + "Invalid token" (et pas 401) pour un token révoqué
  const isTokenInvalid =
    token !== null &&
    (response.status === 401 ||
      errors.some((e) => isRecord(e) && typeof e.message === 'string' && /invalid token/i.test(e.message)));
  if (isTokenInvalid) {
    // Session fermée seulement si le token refusé est toujours celui enregistré (AUTH-02) : sinon reconnexion ou
    // déconnexion pendant la requête, rejouée avec le token actuel
    const ended = await endSessionIfToken('anilist', token.accessToken);
    // Catalogue public : on rejoue la requête sans token plutôt que d'échouer
    if (!ended || auth === 'optional') return request(query, isData, variables, auth, isRetry, lane, session, cost);
    throw new ApiError('TOKEN_INVALID', t('api.sessionExpired', { service: 'AniList' }));
  }

  if (response.status === 429) {
    // Pénalité commune du délai demandé (au moins 5 s : `Retry-After: 0` relancerait aussitôt ; au plus 65 s), puis une
    // seule nouvelle tentative si l'attente est courte (requête non traitée : sans risque). Les tâches de fond attendent aussi.
    const [retryAfter, reset, now] = [response.headers.get('Retry-After'), response.headers.get('X-RateLimit-Reset'), Date.now()];
    const delay = retryDelayMs(retryAfter, now, reset);
    const penalty = penaltyMs(retryAfter, now, reset);
    aniListBudget.penalize(penalty);
    if (__SYNCKAI_DEBUG__) trace('network', 'rate-limited', { service: 'anilist', op: graphqlOperation(query), lane, delayMs: delay, penaltyMs: penalty, willRetry: delay !== null && !isRetry });
    if (delay !== null && !isRetry) {
      log.warn(`Limite de requêtes AniList atteinte, nouvelle tentative dans ${Math.ceil(delay / 1000)} s`);
      return request(query, isData, variables, auth, true, lane, session, cost);
    }
    throw new ApiError('RATE_LIMITED', t('api.rateLimited', { service: 'AniList' }));
  }

  if (!response.ok || errors.length > 0) {
    log.error('Erreur API AniList :', response.status, errors);
    // 403 (hors token refusé) = API suspendue par AniList (docs AniList, « Considerations ») : passager, comme une coupure réseau (TRK-02)
    if (response.status === 403) throw new ApiError('NETWORK', t('api.httpError', { service: 'AniList', status: 403 }), { httpStatus: 403 });
    throw new ApiError('API_ERROR', t('api.httpError', { service: 'AniList', status: response.status }), { httpStatus: response.status });
  }

  const data: unknown = isRecord(body) ? body.data : undefined;
  if (!isData(data)) {
    log.error('Réponse AniList inattendue :', body);
    throw new ApiError('INVALID_RESPONSE', t('api.invalidResponse.anilist'));
  }
  return data;
}

/**
 * Requête authentifiée (liste de l'utilisateur, mutations). Lève une ApiError typée. `session` : génération de la session
 * sous laquelle l'écriture a été décidée (L2), SessionChangedError si ce n'est plus celle du token enregistré.
 */
export function anilistQuery<T>(
  query: string,
  isData: (data: unknown) => data is T,
  variables: Record<string, unknown> = {},
  lane: RequestLane = 'interactive',
  session?: number,
): Promise<T> {
  return request(query, isData, variables, 'required', false, lane, session, 1);
}

/**
 * Requête sur le catalogue public : fonctionne sans compte AniList (ex : utilisateur MyAnimeList seul).
 * Le token est joint s'il existe, pour des titres conformes aux préférences de l'utilisateur.
 * `cost` : champs de premier niveau du document (un alias = une requête pour la limite d'AniList, voir RequestBudget).
 */
export function anilistPublicQuery<T>(
  query: string,
  isData: (data: unknown) => data is T,
  variables: Record<string, unknown> = {},
  lane: RequestLane = 'interactive',
  cost = 1,
): Promise<T> {
  return request(query, isData, variables, 'optional', false, lane, undefined, cost);
}
