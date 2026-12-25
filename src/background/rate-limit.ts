/** Attente maximale acceptée avant une nouvelle tentative (au-delà : échec immédiat, affiché à l'utilisateur) */
export const MAX_RETRY_WAIT_MS = 20_000;
/** Attente minimale après un 429 (AniList répond parfois `Retry-After: 0`, ce qui relancerait aussitôt la requête) */
export const MIN_RETRY_WAIT_MS = 5_000;

/** Plus longue pénalité après un 429 : une fenêtre AniList (1 min) et une marge ; une horloge locale décalée (date HTTP,
 * X-RateLimit-Reset) ne bloque jamais le popup, le panneau et la synchro en direct plusieurs minutes */
export const MAX_PENALTY_MS = 65_000;

/** Délai demandé par une réponse 429 (`Retry-After` en secondes ou date HTTP, `X-RateLimit-Reset` horodatage Unix en secondes : le plus long), au moins MIN_RETRY_WAIT_MS */
function requestedDelayMs(retryAfter: string | null, now: number, rateLimitReset: string | null): number {
  let delay = MIN_RETRY_WAIT_MS;
  if (retryAfter !== null && retryAfter.trim() !== '') {
    const seconds = Number(retryAfter);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(seconds)) delay = seconds * 1000;
    else if (Number.isFinite(date)) delay = date - now;
  }
  const reset = rateLimitReset !== null && rateLimitReset.trim() !== '' ? Number(rateLimitReset) : Number.NaN;
  if (Number.isFinite(reset) && reset > 0) delay = Math.max(delay, reset * 1000 - now);
  return Math.max(MIN_RETRY_WAIT_MS, delay);
}

/**
 * Délai à respecter avant une nouvelle tentative après une réponse 429, d'après l'en-tête `Retry-After` (secondes ou date HTTP) et
 * `X-RateLimit-Reset` (horodatage Unix en secondes) s'ils sont présents ; jamais moins de MIN_RETRY_WAIT_MS.
 * Retourne null si l'attente dépasse `MAX_RETRY_WAIT_MS` (pas de nouvelle tentative).
 */
export function retryDelayMs(retryAfter: string | null, now: number = Date.now(), rateLimitReset: string | null = null): number | null {
  const delay = requestedDelayMs(retryAfter, now, rateLimitReset);
  return delay <= MAX_RETRY_WAIT_MS ? delay : null;
}

/** Pénalité commune après une réponse 429 : le délai demandé (égal à retryDelayMs quand il permet une nouvelle tentative), plafonné à MAX_PENALTY_MS */
export function penaltyMs(retryAfter: string | null, now: number = Date.now(), rateLimitReset: string | null = null): number {
  return Math.min(MAX_PENALTY_MS, requestedDelayMs(retryAfter, now, rateLimitReset));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Budget de requêtes partagé (AniList) ─────────────────────────────────

/**
 * Origine d'une requête :
 * - interactive : popup, panneau latéral, synchro en direct (prioritaire, jamais retenue hors pénalité 429) ;
 * - background  : tâches de fond (analyse de l'import Crunchyroll, application, comparaison des listes et alignement,
 *                 vérification horaire des sorties), limitées pour laisser de la marge aux requêtes interactives
 *                 (quota selon X-RateLimit-Limit, voir backgroundQuota ; au repos, idleBackgroundQuota).
 */
export type RequestLane = 'interactive' | 'background';

/**
 * Requêtes de fond au plus par minute glissante tant que la limite d'AniList est inconnue ou réduite (mode dégradé,
 * `X-RateLimit-Limit: 30`) ; au-delà, voir backgroundQuota
 */
export const BACKGROUND_PER_MINUTE = 20;
/** Plafond du quota de fond, quelle que soit la limite annoncée (AniList : 90/min en temps normal) */
export const MAX_BACKGROUND_PER_MINUTE = 45;
/** Limite du mode dégradé d'AniList : en dessous ou à ce niveau, aucune marge supplémentaire pour les tâches de fond */
const DEGRADED_LIMIT = 30;
/** Requêtes restantes annoncées par AniList (`X-RateLimit-Remaining`) réservées aux requêtes interactives */
export const INTERACTIVE_RESERVE = 10;
/** Place réservée par une tâche (waitReadSlot, waitWriteSlot) et pas encore utilisée par sa requête : oubliée après ce délai */
export const PREPAID_SLOT_TTL_MS = 10_000;

/**
 * Quota de fond par minute selon la limite annoncée par AniList (PERF-21, pur, testé) : limite moins la réserve interactive
 * et une marge (la moitié de ce qui dépasse la limite du mode dégradé), plafonné à 45. 90 → 45, 60 → 35, 30 → 20 ; limite
 * inconnue ou illisible → 20. Jamais plus que limite − réserve (au moins 1 : une tâche n'est jamais bloquée pour de bon).
 */
export function backgroundQuota(limit: number | null): number {
  if (limit === null || !Number.isFinite(limit) || limit < 1) return BACKGROUND_PER_MINUTE;
  const margin = Math.max(0, Math.ceil((limit - DEGRADED_LIMIT) / 2));
  return Math.max(1, Math.min(MAX_BACKGROUND_PER_MINUTE, limit - INTERACTIVE_RESERVE - margin));
}

/**
 * Au repos (aucune requête interactive en cours ni terminée depuis IDLE_AFTER_MS) : restantes gardées pour ce qui survient
 * dans la minute déjà entamée (synchro d'un épisode : 3 requêtes ; panneau qui s'ouvre : 4). 2 ne suffisait pas : 429, puis
 * une minute de blocage (TRK-01)
 */
export const IDLE_RESERVE = 6;
/** Délai sans requête interactive après lequel le budget est au repos (le fond peut prendre la réserve interactive) */
export const IDLE_AFTER_MS = 60_000;

/**
 * Quota de fond par minute au repos (pur, testé) : limite − IDLE_RESERVE (30 → 24, 90 → 84), au moins 1 ; limite inconnue
 * ou illisible (après un 429) → quota prudent, comme backgroundQuota. L'import Netflix (lots de 4) passe de 20 à 24 unités
 * par minute en mode dégradé.
 */
export function idleBackgroundQuota(limit: number | null): number {
  if (limit === null || !Number.isFinite(limit) || limit < 1) return backgroundQuota(limit);
  return Math.max(1, limit - IDLE_RESERVE);
}
/** Pause des tâches de fond après une requête interactive (le popup en enchaîne plusieurs) */
export const INTERACTIVE_GRACE_MS = 1_500;
const WINDOW_MS = 60_000;
/** Plus longue attente d'une tâche de fond avant de réévaluer le budget */
const MAX_POLL_MS = 5_000;

export interface RateLimitHeaders {
  limit: number | null;
  remaining: number | null;
}

/** En-têtes X-RateLimit-* d'une réponse (null si absents ou illisibles) */
export function readRateLimitHeaders(headers: Pick<Headers, 'get'>): RateLimitHeaders {
  const int = (name: string): number | null => {
    const raw = headers.get(name);
    const value = raw !== null && raw.trim() !== '' ? Number(raw) : Number.NaN;
    return Number.isInteger(value) && value >= 0 ? value : null;
  };
  return { limit: int('X-RateLimit-Limit'), remaining: int('X-RateLimit-Remaining') };
}

/** Attente au-delà de laquelle une tâche de fond l'affiche (« En attente du quota AniList ») */
export const WAIT_NOTICE_MS = 2_000;
const WAIT_REFRESH_MS = 10_000;

/**
 * Attente d'une requête de fond, pour l'affichage :
 * - reason : 'rate-limit' (pénalité 429 en cours) ou 'budget' (quota de fond, réserve, priorité interactive) ;
 * - until  : reprise estimée (ms), null si inconnue (requête interactive en cours : sa durée n'est pas connue).
 */
export interface BudgetWait {
  reason: 'rate-limit' | 'budget';
  until: number | null;
}

/** Écouteur des attentes de fond : une attente qui commence (ou dont l'estimation change), puis null quand la requête part */
export type BudgetWaitListener = (wait: BudgetWait | null) => void;

export interface BudgetClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

/**
 * Budget de requêtes d'une API, partagé par tout le service worker. Les requêtes interactives passent
 * toujours (sauf pénalité 429 en cours) ; les requêtes de fond attendent : pénalité, requête interactive en
 * cours ou toute récente, quota de fond de la minute épuisé (backgroundQuota de la dernière limite lue), ou réserve
 * interactive annoncée par l'API atteinte. Au repos (aucune requête interactive en cours ni depuis IDLE_AFTER_MS) et limite
 * connue : quota idleBackgroundQuota et réserve IDLE_RESERVE ; la première requête interactive rétablit le quota normal. Une tâche peut réserver sa place avant de verrouiller une fiche
 * (reserveBackground) : sa requête la consomme ensuite sans attendre.
 *
 * Coût d'une requête : AniList compte chaque champ de premier niveau (alias) d'un document GraphQL comme une requête
 * (mesuré le 2026-12-08 en mode dégradé, limite 30 : 1 recherche → 29 restantes, 20 alias → 9, 20 alias aussitôt après → 429).
 * Une requête de coût c compte c unités dans la minute et dans le décompte des restantes ; elle part quand c unités tiennent
 * dans le quota de fond et que les restantes moins c laissent la réserve interactive. Coût plafonné au quota pour ces deux
 * règles : une requête plus coûteuse que le quota part dès que la minute est vide (jamais bloquée pour de bon).
 */
export class RequestBudget {
  private backgroundStarts: number[] = [];
  private interactiveInFlight = 0;
  private lastInteractiveAt = Number.NEGATIVE_INFINITY;
  private cooldownUntil = 0;
  /** Dernier `X-RateLimit-Remaining` connu, décompté à chaque requête, valable jusqu'à `until` */
  private remaining: { value: number; until: number } | null = null;
  /** Dernière `X-RateLimit-Limit` lue (null : inconnue, quota prudent), voir backgroundQuota */
  private limit: number | null = null;
  /** Places de fond réservées par une tâche avant sa requête (horodatage de la réservation), voir reserveBackground */
  private prepaid: number[] = [];
  private readonly waitListeners = new Set<BudgetWaitListener>();

  private readonly clock: BudgetClock;

  constructor(clock: BudgetClock = { now: () => Date.now(), sleep }) {
    this.clock = clock;
  }

  /** Attente avant qu'une requête de fond de coût `cost` puisse partir (0 : tout de suite) */
  backgroundWait(now: number = this.clock.now(), cost = 1): number {
    this.backgroundStarts = this.backgroundStarts.filter((at) => at > now - WINDOW_MS);
    const waits = [this.cooldownUntil - now];
    if (this.interactiveInFlight > 0) waits.push(INTERACTIVE_GRACE_MS);
    else waits.push(this.lastInteractiveAt + INTERACTIVE_GRACE_MS - now);
    // Quota dépassé (limite abaissée entre-temps : 45 départs puis 20 autorisés ; fin du repos : 24 puis 20) : attente jusqu'à ce qu'assez de départs sortent de la minute
    const idle = this.idle(now);
    const quota = this.backgroundPerMinute(now);
    const reserve = idle ? IDLE_RESERVE : INTERACTIVE_RESERVE;
    const units = Math.min(Math.max(1, cost), quota);
    const starts = this.backgroundStarts;
    if (starts.length + units > quota) waits.push(starts[starts.length - quota + units - 1] + WINDOW_MS - now);
    if (this.remaining && now < this.remaining.until && this.remaining.value - units < reserve) waits.push(this.remaining.until - now);
    return Math.max(0, ...waits);
  }

  /** Quota de fond de la minute, d'après la dernière limite annoncée par AniList (PERF-21) et le repos (idleBackgroundQuota) */
  backgroundPerMinute(now: number = this.clock.now()): number {
    return this.idle(now) ? idleBackgroundQuota(this.limit) : backgroundQuota(this.limit);
  }

  /** Au repos : limite connue, aucune requête interactive en cours ni terminée depuis IDLE_AFTER_MS */
  private idle(now: number): boolean {
    return this.limit !== null && this.interactiveInFlight === 0 && now - this.lastInteractiveAt >= IDLE_AFTER_MS;
  }

  /** Attente estimée d'une requête de fond de coût `cost` (null : elle peut partir tout de suite) */
  backgroundWaitEstimate(now: number = this.clock.now(), cost = 1): BudgetWait | null {
    const wait = this.backgroundWait(now, cost);
    if (wait <= 0) return null;
    const cooldown = this.cooldownUntil - now;
    if (cooldown >= wait) return { reason: 'rate-limit', until: this.cooldownUntil };
    return { reason: 'budget', until: this.interactiveInFlight > 0 ? null : now + wait };
  }

  /** Abonne un écouteur des attentes de fond (boucle d'une tâche) ; renvoie le désabonnement */
  onBackgroundWait(listener: BudgetWaitListener): () => void {
    this.waitListeners.add(listener);
    return () => this.waitListeners.delete(listener);
  }

  /** Pénalité en cours (ms restantes), 0 sinon */
  cooldownLeft(now: number = this.clock.now()): number {
    return Math.max(0, this.cooldownUntil - now);
  }

  /**
   * Réserve une place. Interactive : immédiat (la pénalité est gérée par l'appelant, voir cooldownLeft) ;
   * renvoie la fonction à appeler une fois la réponse reçue. Fond : attend que le budget le permette.
   * `cost` : champs de premier niveau (alias) du document GraphQL, 1 pour une requête ordinaire.
   */
  async acquire(lane: RequestLane, cost = 1): Promise<() => void> {
    if (lane === 'interactive') {
      this.interactiveInFlight++;
      this.consume(cost);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.interactiveInFlight--;
        this.lastInteractiveAt = this.clock.now();
      };
    }
    // Place déjà réservée par la tâche (et comptée, coût 1) : la requête part aussitôt, hors pénalité 429
    if (cost <= 1 && this.takePrepaid(this.clock.now())) return () => undefined;
    await this.waitBackgroundTurn(cost);
    return () => undefined;
  }

  /**
   * Tâche de fond (import, alignement) : attend une place de fond et la réserve AVANT de prendre le verrou de la fiche ;
   * la requête qui suit (file 'background') la consomme sans attendre (B9). Une place inutilisée (écriture finalement
   * inutile) est oubliée après PREPAID_SLOT_TTL_MS ; elle reste comptée dans la minute.
   */
  async reserveBackground(): Promise<void> {
    await this.waitBackgroundTurn();
    this.prepaid.push(this.clock.now());
  }

  private takePrepaid(now: number): boolean {
    this.prepaid = this.prepaid.filter((at) => now - at < PREPAID_SLOT_TTL_MS);
    if (this.prepaid.length === 0 || this.cooldownUntil > now) return false;
    this.prepaid.shift();
    return true;
  }

  /** Attend que le budget permette une requête de fond, puis la compte (minute glissante, X-RateLimit-Remaining) */
  private async waitBackgroundTurn(cost = 1): Promise<void> {
    // Attente longue signalée aux tâches (pause visible), estimation mise à jour si elle change, fin signalée au départ
    let notified: BudgetWait | null = null;
    const waitingSince = this.clock.now();
    let notifiedAt = 0;
    for (;;) {
      const now = this.clock.now();
      const estimate = this.backgroundWaitEstimate(now, cost);
      if (estimate === null) break;
      const wait = this.backgroundWait(now, cost);
      const changed = notified === null || notified.reason !== estimate.reason || (notified.until === null) !== (estimate.until === null) || Math.abs((notified.until ?? 0) - (estimate.until ?? 0)) > 1_000;
      // Renvoyée toutes les 10 s même inchangée : signe de vie de la tâche qui attend
      if ((notified !== null || wait > WAIT_NOTICE_MS || now - waitingSince >= WAIT_NOTICE_MS) && (changed || now - notifiedAt >= WAIT_REFRESH_MS)) {
        notified = estimate;
        notifiedAt = now;
        this.emit(estimate);
      }
      await this.clock.sleep(Math.min(wait, MAX_POLL_MS));
    }
    if (notified !== null) this.emit(null);
    const startedAt = this.clock.now();
    for (let i = 0; i < Math.max(1, cost); i++) this.backgroundStarts.push(startedAt);
    this.consume(cost);
  }

  /**
   * En-têtes X-RateLimit-* reçus : la réserve interactive se recale sur le décompte de l'API, le quota de fond sur la
   * limite (elle peut changer d'une réponse à l'autre : mode dégradé) ; une réponse sans limite lisible garde la dernière
   */
  observe({ limit, remaining }: RateLimitHeaders): void {
    if (limit !== null) this.limit = limit;
    if (remaining === null) return;
    this.remaining = { value: remaining, until: this.clock.now() + WINDOW_MS };
  }

  /** Réponse 429 : plus aucune requête (de fond ou interactive) avant `delayMs`, puis quota de fond prudent jusqu'à la prochaine limite lue */
  penalize(delayMs: number): void {
    this.cooldownUntil = Math.max(this.cooldownUntil, this.clock.now() + delayMs);
    this.remaining = { value: 0, until: this.cooldownUntil };
    this.limit = null;
  }

  private emit(wait: BudgetWait | null): void {
    for (const listener of this.waitListeners) listener(wait);
  }

  private consume(cost = 1): void {
    if (this.remaining) this.remaining.value = Math.max(0, this.remaining.value - Math.max(1, cost));
  }
}

/** Budget AniList commun (popup, panneau, synchro, tâches de fond) */
export const aniListBudget = new RequestBudget();
