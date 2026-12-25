import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKGROUND_PER_MINUTE,
  backgroundQuota,
  IDLE_AFTER_MS,
  IDLE_RESERVE,
  idleBackgroundQuota,
  INTERACTIVE_GRACE_MS,
  INTERACTIVE_RESERVE,
  MAX_BACKGROUND_PER_MINUTE,
  MIN_RETRY_WAIT_MS,
  penaltyMs,
  PREPAID_SLOT_TTL_MS,
  readRateLimitHeaders,
  RequestBudget,
  retryDelayMs,
  sleep,
  type BudgetWait,
} from './rate-limit';

describe('retryDelayMs', () => {
  it('lit un délai en secondes, jamais moins de 5 s (« Retry-After: 0 » relancerait aussitôt)', () => {
    expect(retryDelayMs('8')).toBe(8000);
    expect(retryDelayMs('3')).toBe(5000);
    expect(retryDelayMs('0')).toBe(5000);
  });

  it('lit une date HTTP', () => {
    const now = Date.parse('2026-09-30T20:00:00Z');
    expect(retryDelayMs('Wed, 30 Sep 2026 20:00:10 GMT', now)).toBe(10_000);
  });

  it('respecte X-RateLimit-Reset (horodatage Unix) s’il impose une attente plus longue', () => {
    const now = Date.parse('2026-10-08T16:32:00Z');
    expect(retryDelayMs('0', now, String(now / 1000 + 12))).toBe(12_000);
    expect(retryDelayMs(null, now, String(now / 1000 - 30))).toBe(5000);
  });

  it('utilise un délai par défaut sans en-tête exploitable', () => {
    expect(retryDelayMs(null)).toBe(5000);
    expect(retryDelayMs('')).toBe(5000);
    expect(retryDelayMs('n’importe quoi')).toBe(5000);
  });

  it('abandonne si l’attente demandée est trop longue', () => {
    expect(retryDelayMs('60')).toBeNull();
  });
});

describe('penaltyMs : durée de la pénalité commune après un 429', () => {
  const now = Date.parse('2026-10-08T16:32:00Z');

  it('suit Retry-After au-delà de l’attente d’une nouvelle tentative (30 s : 30 s, pas 60 s)', () => {
    expect(penaltyMs('30', now)).toBe(30_000);
    expect(penaltyMs('8', now)).toBe(8_000);
  });

  it('jamais moins de 5 s, jamais plus d’une fenêtre AniList (horloge décalée : popup et synchro pas bloqués des minutes)', () => {
    expect(penaltyMs('0', now)).toBe(MIN_RETRY_WAIT_MS);
    expect(penaltyMs('90', now)).toBeLessThanOrEqual(65_000);
    expect(penaltyMs('90', now)).toBeGreaterThanOrEqual(60_000);
    expect(penaltyMs(null, now, String(now / 1000 + 600))).toBeLessThanOrEqual(65_000);
  });

  it('le plus long de Retry-After et X-RateLimit-Reset, comme retryDelayMs (« Retry-After: 0 » d’AniList), plafonné', () => {
    expect(penaltyMs('0', now, String(now / 1000 + 12))).toBe(12_000);
    expect(penaltyMs(null, now, String(now / 1000 + 40))).toBe(40_000);
    expect(penaltyMs('30', now, String(now / 1000 + 600))).toBe(65_000);
  });

  it('sans en-tête exploitable : 5 s, comme la nouvelle tentative de retryDelayMs', () => {
    expect(penaltyMs(null, now)).toBe(MIN_RETRY_WAIT_MS);
    expect(penaltyMs('n’importe quoi', now)).toBe(MIN_RETRY_WAIT_MS);
    expect(penaltyMs(null, now, String(now / 1000 - 30))).toBe(MIN_RETRY_WAIT_MS);
  });

  it('égale retryDelayMs quand celui-ci autorise une nouvelle tentative (attente du client inchangée)', () => {
    for (const [retryAfter, reset] of [['8', null], ['0', String(now / 1000 + 12)], [null, null], ['20', null]] as const) expect(penaltyMs(retryAfter, now, reset)).toBe(retryDelayMs(retryAfter, now, reset));
  });
});

describe('readRateLimitHeaders', () => {
  it('lit X-RateLimit-Limit / Remaining, ignore les valeurs illisibles', () => {
    const headers = new Headers({ 'X-RateLimit-Limit': '30', 'X-RateLimit-Remaining': '7' });
    expect(readRateLimitHeaders(headers)).toEqual({ limit: 30, remaining: 7 });
    expect(readRateLimitHeaders(new Headers({ 'X-RateLimit-Remaining': 'abc' }))).toEqual({ limit: null, remaining: null });
  });
});

describe('backgroundQuota (PERF-21) : quota de fond selon X-RateLimit-Limit', () => {
  it('limite normale (90/min) : 45 requêtes de fond par minute, le reste pour les écrans', () => {
    expect(backgroundQuota(90)).toBe(45);
    expect(MAX_BACKGROUND_PER_MINUTE).toBe(45);
  });

  it('mode dégradé (30/min, état actuel d’AniList) ou limite inconnue : exactement 20, comme avant', () => {
    expect(backgroundQuota(30)).toBe(BACKGROUND_PER_MINUTE);
    expect(BACKGROUND_PER_MINUTE).toBe(20);
    expect(backgroundQuota(null)).toBe(20);
    // 0 : en-tête absurde, traité comme illisible
    expect(backgroundQuota(0)).toBe(20);
  });

  it('valeurs intermédiaires ou inhabituelles : croissant avec la limite, plafonné à 45, jamais au-delà de limite − réserve', () => {
    expect(backgroundQuota(60)).toBe(35);
    expect(backgroundQuota(40)).toBe(25);
    expect(backgroundQuota(120)).toBe(45);
    expect(backgroundQuota(20)).toBe(10);
    expect(backgroundQuota(5)).toBe(1);
    let previous = 0;
    for (let limit = 1; limit <= 300; limit++) {
      const quota = backgroundQuota(limit);
      expect(quota).toBeGreaterThanOrEqual(previous);
      expect(quota).toBeLessThanOrEqual(Math.max(1, limit - INTERACTIVE_RESERVE));
      expect(quota).toBeLessThanOrEqual(MAX_BACKGROUND_PER_MINUTE);
      previous = quota;
    }
  });
});

describe('idleBackgroundQuota : quota de fond quand rien d’interactif ne se passe', () => {
  it('limite connue : limite − IDLE_RESERVE (30 → 24, 90 → 84), au moins 1 ; inconnue ou illisible : quota prudent (20)', () => {
    expect(IDLE_RESERVE).toBe(6);
    expect(idleBackgroundQuota(30)).toBe(24);
    expect(idleBackgroundQuota(90)).toBe(84);
    expect(idleBackgroundQuota(2)).toBe(1);
    expect(idleBackgroundQuota(null)).toBe(BACKGROUND_PER_MINUTE);
    expect(idleBackgroundQuota(0)).toBe(BACKGROUND_PER_MINUTE);
  });
});

const budget = (): RequestBudget => new RequestBudget({ now: () => Date.now(), sleep });

/** Démarre `count` requêtes de fond et renvoie le nombre parti après `ms` */
async function startedWithin(b: RequestBudget, count: number, ms: number): Promise<number> {
  let started = 0;
  for (let i = 0; i < count; i++) void b.acquire('background').then(() => started++);
  await vi.advanceTimersByTimeAsync(ms);
  return started;
}

/** Requête interactive terminée, puis délai de grâce passé : le budget n'est plus au repos pendant IDLE_AFTER_MS */
async function interactiveJustFinished(b: RequestBudget): Promise<void> {
  (await b.acquire('interactive'))();
  await vi.advanceTimersByTimeAsync(INTERACTIVE_GRACE_MS + 100);
}

// Coût d'une requête (mesuré le 2026-12-08, mode dégradé X-RateLimit-Limit 30) : AniList compte chaque champ de premier
// niveau aliasé comme une requête (1 recherche → Remaining 29 ; 20 alias → 9 ; 20 alias aussitôt après → 429)
async function costStarted(b: RequestBudget, cost: number, ms: number): Promise<boolean> {
  let started = false;
  void b.acquire('background', cost).then(() => (started = true));
  await vi.advanceTimersByTimeAsync(ms);
  return started;
}

/** Lance `count` requêtes de fond de coût `cost` et renvoie le nombre parti après `ms` */
async function costStartedWithin(b: RequestBudget, count: number, cost: number, ms: number): Promise<number> {
  let started = 0;
  for (let i = 0; i < count; i++) void b.acquire('background', cost).then(() => started++);
  await vi.advanceTimersByTimeAsync(ms);
  return started;
}

// TRK-01 : une synchro d'épisode envoie 3 requêtes AniList, l'ouverture du panneau 4 ; la réserve au repos doit les couvrir
describe('import en cours (fond au repos) puis requêtes interactives : jamais de 429', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-25T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it.each([30, 90])('limite %i : lots de 4 pendant 3 min, puis 5 requêtes interactives, à tout moment de la minute', async (limit) => {
    for (let offset = 0; offset < 60_000; offset += 5_000) {
      const b = budget();
      // AniList simulé : fenêtre fixe d'une minute, chaque recherche groupée compte une unité
      let [windowStart, used, refused] = [Date.now(), 0, 0];
      const answer = (cost: number): void => {
        if (Date.now() - windowStart >= 60_000) [windowStart, used] = [Date.now(), 0];
        used += cost;
        if (used > limit) refused++;
        b.observe({ limit, remaining: Math.max(0, limit - used) });
      };
      let running = true;
      const importing = async (): Promise<void> => {
        while (running) {
          const release = await b.acquire('background', 4);
          if (running) answer(4);
          release();
        }
      };
      void importing();
      await vi.advanceTimersByTimeAsync(180_000 + offset);
      for (let i = 0; i < 5; i++) {
        const release = await b.acquire('interactive');
        answer(1);
        release();
      }
      running = false;
      await vi.advanceTimersByTimeAsync(120_000);
      expect({ offset, refused }).toEqual({ offset, refused: 0 });
    }
  });
});

describe('RequestBudget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-10-08T16:29:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('tâches de fond : au plus BACKGROUND_PER_MINUTE requêtes par minute glissante', async () => {
    const b = budget();
    let started = 0;
    const run = async (): Promise<void> => {
      for (let i = 0; i < BACKGROUND_PER_MINUTE + 5; i++) {
        await b.acquire('background');
        started++;
      }
    };
    void run();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toBe(BACKGROUND_PER_MINUTE);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toBe(BACKGROUND_PER_MINUTE + 5);
  });

  it('requêtes interactives prioritaires : jamais retenues, la tâche de fond attend leur fin (+ délai de grâce)', async () => {
    const b = budget();
    for (let i = 0; i < BACKGROUND_PER_MINUTE * 2; i++) (await b.acquire('interactive'))();
    const release = await b.acquire('interactive');
    expect(await startedWithin(b, 1, 10_000)).toBe(0);
    release();
    let started = false;
    void b.acquire('background').then(() => (started = true));
    await vi.advanceTimersByTimeAsync(INTERACTIVE_GRACE_MS - 100);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(started).toBe(true);
  });

  it('réserve interactive annoncée par AniList (X-RateLimit-Remaining) : la tâche de fond attend la minute suivante', async () => {
    const b = budget();
    // Pas au repos (requête interactive récente) : réserve de 10
    await interactiveJustFinished(b);
    b.observe({ limit: 30, remaining: INTERACTIVE_RESERVE + 1 });
    expect(await startedWithin(b, 3, 100)).toBe(1);
    expect(b.backgroundWait()).toBeGreaterThan(50_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(b.backgroundWait()).toBe(0);
  });

  it('estimation de l’attente : quota (fin de la minute), pénalité 429, priorité interactive (reprise inconnue)', async () => {
    const b = budget();
    expect(b.backgroundWaitEstimate()).toBeNull();
    for (let i = 0; i < BACKGROUND_PER_MINUTE; i++) await b.acquire('background');
    expect(b.backgroundWaitEstimate()).toEqual({ reason: 'budget', until: Date.now() + 60_000 });
    b.penalize(90_000);
    expect(b.backgroundWaitEstimate()).toEqual({ reason: 'rate-limit', until: Date.now() + 90_000 });
    const fresh = budget();
    const release = await fresh.acquire('interactive');
    expect(fresh.backgroundWaitEstimate()).toEqual({ reason: 'budget', until: null });
    release();
  });

  it('attente de plus de 2 s signalée aux tâches (estimation), puis fin signalée quand la requête part', async () => {
    const b = budget();
    const events: (BudgetWait | null)[] = [];
    const unsubscribe = b.onBackgroundWait((w) => events.push(w));
    for (let i = 0; i < BACKGROUND_PER_MINUTE; i++) await b.acquire('background');
    expect(events).toEqual([]);
    const start = Date.now();
    let started = false;
    void b.acquire('background').then(() => (started = true));
    await vi.advanceTimersByTimeAsync(100);
    expect(events).toEqual([{ reason: 'budget', until: start + 60_000 }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toBe(true);
    expect(events.at(-1)).toBeNull();
    // Attente courte (délai de grâce après une requête interactive) : rien d’affiché
    events.length = 0;
    (await b.acquire('interactive'))();
    void b.acquire('background');
    await vi.advanceTimersByTimeAsync(INTERACTIVE_GRACE_MS + 100);
    expect(events).toEqual([]);
    unsubscribe();
  });

  it('PERF-21 : le quota de fond suit la limite annoncée, recalculé à chaque nouvelle limite (90 → 45, puis 30 → 20)', async () => {
    const b = budget();
    // Pas au repos (requête interactive récente) : quota normal
    await interactiveJustFinished(b);
    expect(b.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    b.observe({ limit: 90, remaining: null });
    expect(b.backgroundPerMinute()).toBe(45);
    let started = 0;
    for (let i = 0; i < 50; i++) void b.acquire('background').then(() => started++);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toBe(45);
    // AniList passe en mode dégradé : les 45 départs de la minute dépassent déjà le nouveau quota
    b.observe({ limit: 30, remaining: null });
    expect(b.backgroundPerMinute()).toBe(20);
    expect(b.backgroundWait()).toBeGreaterThan(50_000);
    for (let i = 0; i < 30; i++) void b.acquire('background').then(() => started++);
    // Minute suivante : 20 départs au plus (nouvelle requête interactive juste avant : toujours pas au repos)
    await vi.advanceTimersByTimeAsync(55_000);
    (await b.acquire('interactive'))();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(started).toBe(45 + 20);
  });

  it('PERF-21 : réponse sans limite lisible → dernière limite gardée ; 429 → retour au quota prudent (20)', async () => {
    const b = budget();
    b.observe({ limit: 90, remaining: 80 });
    b.observe({ limit: null, remaining: 79 });
    // Au repos (aucune requête interactive) : limite − IDLE_RESERVE
    expect(b.backgroundPerMinute()).toBe(84);
    b.penalize(5_000);
    expect(b.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
  });

  it('B9 : place de fond réservée par une tâche (avant le verrou de la fiche) → sa requête part aussitôt, comptée une seule fois', async () => {
    const b = budget();
    for (let i = 0; i < BACKGROUND_PER_MINUTE; i++) await b.reserveBackground();
    // Quota de la minute atteint par les réservations : les requêtes réservées partent quand même, sans attente
    expect(await startedWithin(b, BACKGROUND_PER_MINUTE, 100)).toBe(BACKGROUND_PER_MINUTE);
    // Réservations épuisées : la suivante attend la minute suivante, comme toute requête de fond
    expect(await startedWithin(b, 1, 100)).toBe(0);
  });

  it('B9 : requête de fond (même réservée) sans délai de grâce interactif : la tâche suivante n’est pas retardée', async () => {
    const b = budget();
    await b.reserveBackground();
    (await b.acquire('background'))();
    expect(b.backgroundWait()).toBe(0);
    // Une requête interactive, elle, retient les tâches de fond le temps du délai de grâce
    (await b.acquire('interactive'))();
    expect(b.backgroundWait()).toBe(INTERACTIVE_GRACE_MS);
  });

  it('B9 : place réservée inutilisée (écriture finalement inutile) : oubliée après PREPAID_SLOT_TTL_MS ; jamais utilisée pendant une pénalité 429', async () => {
    const b = budget();
    for (let i = 0; i < BACKGROUND_PER_MINUTE; i++) await b.reserveBackground();
    await vi.advanceTimersByTimeAsync(PREPAID_SLOT_TTL_MS + 1);
    expect(await startedWithin(b, 1, 100)).toBe(0);
    const c = budget();
    await c.reserveBackground();
    c.penalize(5_000);
    expect(await startedWithin(c, 1, 4_900)).toBe(0);
  });

  it('coût : 25 restantes annoncées, requête de fond de coût 20 → attend la fin de la fenêtre (25 − 20 < réserve)', async () => {
    const b = budget();
    await interactiveJustFinished(b);
    b.observe({ limit: 30, remaining: 25 });
    expect(b.backgroundWait(Date.now(), 20)).toBeGreaterThan(50_000);
    let started = false;
    void b.acquire('background', 20).then(() => (started = true));
    await vi.advanceTimersByTimeAsync(100);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toBe(true);
  });

  it('coût : 30 restantes, une requête de coût 20 part aussitôt, la suivante attend (10 − 20 < réserve)', async () => {
    const b = budget();
    // Limite 90 (quota 45) : seule la réserve annoncée retient la seconde
    b.observe({ limit: 90, remaining: 30 });
    expect(await costStarted(b, 20, 100)).toBe(true);
    expect(await costStarted(b, 20, 100)).toBe(false);
  });

  it('coût : une requête interactive de coût 20 décompte 20 restantes (tâche de fond retenue par la réserve)', async () => {
    const b = budget();
    b.observe({ limit: 90, remaining: 30 });
    (await b.acquire('interactive', 20))();
    await vi.advanceTimersByTimeAsync(INTERACTIVE_GRACE_MS + 100);
    expect(b.backgroundWait()).toBeGreaterThan(50_000);
  });

  it('coût : 20 unités de fond dans la minute (une requête de coût 20) → une requête de coût 1 attend la minute suivante', async () => {
    const b = budget();
    expect(await costStarted(b, BACKGROUND_PER_MINUTE, 100)).toBe(true);
    expect(await startedWithin(b, 1, 100)).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(b.backgroundWait()).toBe(0);
  });

  it('coût : place réservée (coût 1) jamais prise par une requête de coût 20, qui attend son tour', async () => {
    const b = budget();
    await b.reserveBackground();
    expect(await costStarted(b, BACKGROUND_PER_MINUTE, 100)).toBe(false);
  });

  it('coût supérieur au quota : jamais bloqué pour de bon, part dès que la minute est vide', async () => {
    const b = budget();
    expect(await costStarted(b, 50, 100)).toBe(true);
    const c = budget();
    c.observe({ limit: 30, remaining: 30 });
    expect(await costStarted(c, 50, 100)).toBe(true);
    const d = budget();
    expect(await startedWithin(d, 1, 100)).toBe(1);
    let started = false;
    void d.acquire('background', 50).then(() => (started = true));
    await vi.advanceTimersByTimeAsync(100);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toBe(true);
  });

  it('429 : pénalité commune (requêtes de fond suspendues), remaining remis à zéro', async () => {
    const b = budget();
    b.penalize(5_000);
    expect(b.cooldownLeft()).toBe(5_000);
    expect(await startedWithin(b, 1, 4_900)).toBe(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(b.cooldownLeft()).toBe(0);
  });
});

// Au repos (aucune requête interactive en cours ni terminée depuis IDLE_AFTER_MS) : le fond prend la réserve interactive,
// sauf IDLE_RESERVE (import Netflix : 208 titres ≈ 7,5 min au lieu de ≈ 10,5 en mode dégradé, limite 30)
describe('RequestBudget au repos', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-10-08T16:29:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('au repos, limite 30 : 6 requêtes de coût 4 dans la minute (24 unités), la 7e attend que la fenêtre se libère', async () => {
    expect(IDLE_AFTER_MS).toBe(60_000);
    const b = budget();
    b.observe({ limit: 30, remaining: null });
    expect(b.backgroundPerMinute()).toBe(24);
    let started = 0;
    for (let i = 0; i < 7; i++) void b.acquire('background', 4).then(() => started++);
    await vi.advanceTimersByTimeAsync(100);
    expect(started).toBe(6);
    await vi.advanceTimersByTimeAsync(55_000);
    expect(started).toBe(6);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(started).toBe(7);
  });

  it('au repos, 10 restantes annoncées : une requête de coût 4 part (10 − 4 ≥ 6) ; pas au repos : elle attend (réserve 10)', async () => {
    const idle = budget();
    idle.observe({ limit: 30, remaining: 10 });
    expect(await costStarted(idle, 4, 100)).toBe(true);
    const busy = budget();
    await interactiveJustFinished(busy);
    busy.observe({ limit: 30, remaining: 10 });
    expect(await costStarted(busy, 4, 100)).toBe(false);
  });

  it('requête interactive terminée il y a 10 s : quota normal (5 requêtes de coût 4) ; 60 s après elle, de nouveau au repos (24)', async () => {
    const b = budget();
    b.observe({ limit: 30, remaining: null });
    (await b.acquire('interactive'))();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(b.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    let started = 0;
    for (let i = 0; i < 8; i++) void b.acquire('background', 4).then(() => started++);
    await vi.advanceTimersByTimeAsync(100);
    expect(started).toBe(5);
    // 65 s après la requête interactive (les 20 unités encore dans la minute) : au repos, 1 de plus (24), la 7e attend
    await vi.advanceTimersByTimeAsync(54_900);
    expect(b.backgroundPerMinute()).toBe(24);
    expect(started).toBe(6);
  });

  it('requête interactive en cours : pas au repos (quota normal)', async () => {
    const b = budget();
    b.observe({ limit: 30, remaining: null });
    const release = await b.acquire('interactive');
    await vi.advanceTimersByTimeAsync(IDLE_AFTER_MS + 1_000);
    expect(b.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    release();
    expect(b.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    await vi.advanceTimersByTimeAsync(IDLE_AFTER_MS);
    expect(b.backgroundPerMinute()).toBe(24);
  });

  it('limite inconnue (aucune lue, ou après un 429) : quota prudent 20 et réserve 10, même au repos', async () => {
    const unknown = budget();
    expect(unknown.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    expect(await costStartedWithin(unknown, 8, 4, 100)).toBe(5);
    const reserve = budget();
    reserve.observe({ limit: null, remaining: 12 });
    expect(await costStarted(reserve, 4, 100)).toBe(false);
    const penalized = budget();
    penalized.observe({ limit: 30, remaining: null });
    penalized.penalize(5_000);
    expect(penalized.backgroundPerMinute()).toBe(BACKGROUND_PER_MINUTE);
    expect(await costStartedWithin(penalized, 8, 4, 5_100)).toBe(5);
  });

  it('au repos, limite 90 : 84 unités par minute (21 requêtes de coût 4)', async () => {
    const b = budget();
    b.observe({ limit: 90, remaining: null });
    expect(b.backgroundPerMinute()).toBe(84);
    expect(await costStartedWithin(b, 22, 4, 100)).toBe(21);
  });
});
