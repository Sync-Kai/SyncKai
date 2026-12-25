import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AniListToken } from '../../shared/auth.types';
import { SessionChangedError } from '../../shared/session-epochs';

// Token AniList et fermeture de session simulés : aucun token par défaut (catalogue public)
const mocks = vi.hoisted(() => ({
  getValidToken: vi.fn<(session?: number) => Promise<AniListToken | null>>(async () => null),
  endSessionIfToken: vi.fn<(service: string, accessToken: string) => Promise<boolean>>(async () => true),
}));
vi.mock('../../browser/tokens/access', () => ({ getValidToken: mocks.getValidToken }));
vi.mock('../../browser/storage/session-end', () => ({ endSessionIfToken: mocks.endSessionIfToken }));

import { anilistPublicQuery, anilistQuery } from './client';
import { aniListBudget, MAX_RETRY_WAIT_MS } from '../rate-limit';
import { ApiError } from '../errors';
import { isFatalError, transientKind } from '../jobs/runner';
import { classifyOutcome } from '../sync/queue-policy';
import type { SyncOutcome } from '../../shared/sync.types';

const isAny = (data: unknown): data is { ok: boolean } => typeof data === 'object' && data !== null;
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('client AniList : 429 et budget partagé', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-10-08T16:32:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('« Retry-After: 0 » : nouvelle tentative après 5 s au moins, pas aussitôt', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(429, { errors: [{ message: 'Too Many Requests.' }] }, { 'Retry-After': '0', 'X-RateLimit-Remaining': '0' }))
      .mockResolvedValueOnce(json(200, { data: { ok: true } }, { 'X-RateLimit-Remaining': '25' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = anilistPublicQuery('query { ok }', isAny);
    await vi.advanceTimersByTimeAsync(4_900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('requête de fond pendant la pénalité : attend, puis part', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    aniListBudget.penalize(8_000);
    const result = anilistPublicQuery('query { ok }', isAny, {}, 'background');
    await vi.advanceTimersByTimeAsync(7_000);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toEqual({ ok: true });
  });
});

describe('client AniList : en-tête d’identification (règles AniList : « uniquely identifiable header per plugin »)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-06T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    mocks.getValidToken.mockReset();
  });

  it('requête publique (sans compte) et requête authentifiée : « X-Client: SyncKai (+https://synckai.app) »', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    mocks.getValidToken.mockResolvedValueOnce(null);
    await anilistPublicQuery('query { ok }', isAny);
    mocks.getValidToken.mockResolvedValueOnce({ accessToken: 'A', expiresAt: Number.MAX_SAFE_INTEGER });
    await anilistQuery('query { ok }', isAny);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) expect(new Headers(init?.headers).get('X-Client')).toBe('SyncKai (+https://synckai.app)');
  });

  it('aucun cookie d’anilist.co envoyé à l’API (credentials: omit) : le jeton suffit, les cookies publicitaires du site restent chez lui', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    mocks.getValidToken.mockResolvedValueOnce(null);
    await anilistPublicQuery('query { ok }', isAny);
    mocks.getValidToken.mockResolvedValueOnce({ accessToken: 'A', expiresAt: Number.MAX_SAFE_INTEGER });
    await anilistQuery('query { ok }', isAny);
    expect(fetchMock.mock.calls.map(([, init]) => init?.credentials)).toEqual(['omit', 'omit']);
  });
});

describe('client AniList : token refusé et erreurs GraphQL (TEST-03)', () => {
  const token = (accessToken: string): AniListToken => ({ accessToken, expiresAt: Number.MAX_SAFE_INTEGER });
  const authorization = (init: RequestInit | undefined): string | null => new Headers(init?.headers).get('Authorization');

  beforeEach(() => {
    vi.useFakeTimers();
    // Bien après les pénalités des tests précédents (budget partagé par le module)
    vi.setSystemTime(Date.parse('2026-10-09T12:00:00Z'));
    // Token A jusqu'à la fermeture de la session (comme clearAniListSessionIfToken)
    let current: AniListToken | null = token('A');
    mocks.getValidToken.mockImplementation(async () => current);
    mocks.endSessionIfToken.mockImplementation(async () => {
      current = null;
      return true;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    mocks.getValidToken.mockReset();
    mocks.endSessionIfToken.mockReset();
  });

  it('écriture liée à une session (L2) : token lu pour cette session ; session fermée ou remplacée → rien n’est envoyé', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(anilistQuery('mutation { ok }', isAny, {}, 'interactive', 4)).resolves.toEqual({ ok: true });
    expect(mocks.getValidToken).toHaveBeenLastCalledWith(4);
    mocks.getValidToken.mockRejectedValueOnce(new SessionChangedError('anilist'));
    await expect(anilistQuery('mutation { ok }', isAny, {}, 'interactive', 4)).rejects.toBeInstanceOf(SessionChangedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('« Invalid token » en mode public : session fermée, requête rejouée sans Authorization', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(400, { errors: [{ message: 'Invalid token', status: 400 }] }))
      .mockResolvedValueOnce(json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistPublicQuery('query { ok }', isAny)).resolves.toEqual({ ok: true });
    expect(mocks.endSessionIfToken).toHaveBeenCalledWith('anilist', 'A');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authorization(fetchMock.mock.calls[0]?.[1])).toBe('Bearer A');
    expect(authorization(fetchMock.mock.calls[1]?.[1])).toBeNull();
  });

  it('« Invalid token » en mode required : TOKEN_INVALID, aucun rejeu', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(400, { errors: [{ message: 'Invalid token', status: 400 }] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistQuery('query { ok }', isAny)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
    expect(mocks.endSessionIfToken).toHaveBeenCalledWith('anilist', 'A');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('403 (API suspendue, documenté par AniList) : passager comme une coupure réseau, épisode mis en file, tâches en pause ; 404 reste définitif', async () => {
    const answer = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', answer);
    const failure = async (status: number, message: string): Promise<ApiError> => {
      answer.mockResolvedValueOnce(json(status, { data: null, errors: [{ message, status }] }));
      return anilistPublicQuery('query { ok }', isAny).then(
        () => { throw new Error('réponse acceptée'); },
        (error: unknown) => { if (error instanceof ApiError) return error; throw error; },
      );
    };
    const outcome = (error: ApiError): SyncOutcome => ({ status: 'error', message: error.message, code: error.code, httpStatus: error.httpStatus ?? undefined });
    const down = await failure(403, 'The AniList API has been temporarily disabled due to severe stability issues');
    expect(classifyOutcome(outcome(down), null).kind).toBe('retry');
    expect([transientKind(down), isFatalError(down)]).toEqual(['network', true]);
    const missing = await failure(404, 'Not Found.');
    expect(classifyOutcome(outcome(missing), null).kind).toBe('final');
    expect(transientKind(missing)).toBeNull();
  });

  it('200 avec errors : API_ERROR, session intacte', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(json(200, { data: null, errors: [{ message: 'Not Found.', status: 404 }] })));

    await expect(anilistQuery('query { ok }', isAny)).rejects.toMatchObject({ code: 'API_ERROR', httpStatus: 200 });
    expect(mocks.endSessionIfToken).not.toHaveBeenCalled();
  });

  it('délai dépassé pendant la lecture du corps : NETWORK avec timedOut, pas « réponse invalide » (AUTH-09)', async () => {
    const response = json(200, { data: { ok: true } });
    response.json = (): Promise<never> => Promise.reject(new DOMException('signal timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(response));

    await expect(anilistQuery('query { ok }', isAny)).rejects.toMatchObject({ code: 'NETWORK', timedOut: true });
  });

  it('pénalité plus longue que l’attente maximale : RATE_LIMITED aussitôt, sans requête', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    aniListBudget.penalize(MAX_RETRY_WAIT_MS + 10_000);

    await expect(anilistQuery('query { ok }', isAny)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MAX_RETRY_WAIT_MS + 10_000);
  });

  // TRK-02 : le jeton lu avant l'attente d'une pénalité 429 ne doit pas partir si la session a été fermée pendant l'attente
  it.each(['interactive', 'background'] as const)('écriture liée à une session, file %s : session fermée 1 s après le début d’une pénalité de 15 s → SessionChangedError, rien n’est envoyé', async (lane) => {
    // Après la pénalité du test précédent (budget partagé par le module)
    vi.setSystemTime(Date.parse(lane === 'interactive' ? '2026-10-10T12:00:00Z' : '2026-10-11T12:00:00Z'));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    let closed = false;
    mocks.getValidToken.mockImplementation(async (session) => {
      if (closed && session !== undefined) throw new SessionChangedError('anilist');
      return closed ? null : token('A');
    });
    aniListBudget.penalize(15_000);

    const result = anilistQuery('mutation { ok }', isAny, {}, lane, 4);
    const settled = expect(result).rejects.toBeInstanceOf(SessionChangedError);
    await vi.advanceTimersByTimeAsync(1_000);
    closed = true;
    await vi.advanceTimersByTimeAsync(20_000);
    await settled;
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('client AniList : pénalité d’un 429 au-delà de 20 s', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Délai demandé suivi (30 s, pas les 60 s par défaut d'avant) ; pas de nouvelle tentative au-delà de 20 s
  it.each(['interactive', 'background'] as const)('« Retry-After: 30 » (%s) : pénalité de 30 s, RATE_LIMITED sans nouvelle tentative', async (lane) => {
    vi.useFakeTimers();
    // Bien après les pénalités des tests précédents (budget partagé par le module)
    vi.setSystemTime(Date.parse(lane === 'interactive' ? '2026-10-12T12:00:00Z' : '2026-10-13T12:00:00Z'));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(429, { errors: [{ message: 'Too Many Requests.' }] }, { 'Retry-After': '30' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(anilistPublicQuery('query { ok }', isAny, {}, lane)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(aniListBudget.cooldownLeft()).toBe(30_000);
  });
});

describe('client AniList : coût d’une requête à alias (chaque champ de premier niveau compté par AniList)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-08T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Dernier bloc du fichier : la pénalité du 429 reste dans le budget partagé du module
  it('coût transmis au budget partagé (1 par défaut), y compris pour la nouvelle tentative après un 429', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(200, { data: { ok: true } }))
      .mockResolvedValueOnce(json(429, { errors: [{ message: 'Too Many Requests.' }] }, { 'Retry-After': '0' }))
      .mockResolvedValueOnce(json(200, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);
    const acquire = vi.spyOn(aniListBudget, 'acquire');
    await anilistPublicQuery('query { ok }', isAny);
    const batch = anilistPublicQuery('query { a: ok b: ok }', isAny, {}, 'background', 20);
    await vi.advanceTimersByTimeAsync(70_000);
    await expect(batch).resolves.toEqual({ ok: true });
    expect(acquire.mock.calls).toEqual([['interactive', 1], ['background', 20], ['background', 20]]);
  });
});
