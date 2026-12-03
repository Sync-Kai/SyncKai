import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../i18n';
import { STORAGE_KEYS } from '../../protocol/storage-keys';
import type { AniListListEntry, MalListEntry } from '../../shared/compare';
import { isSequelStore, listedEntries, listSequels, SEQUEL_CHECK_INTERVAL_MS, type ReleaseInfo, type SequelStore } from '../../shared/sequels';
import { ApiError } from '../errors';
import { installFakeChrome } from '../../test/fake-chrome';

// Vérification quotidienne des suites : vrai stockage (fausse API chrome), listes, relations et notifications simulées.

const fakes = vi.hoisted(() => ({
  /** Séries sources → suites (id de la source → arêtes SEQUEL) */
  sequels: new Map<number, { id: number; idMal: number | null }[]>(),
  relationCalls: 0,
  /** Numéro (1 = premier) de la requête de relations qui échoue */
  failRelationsAt: 0,
  anilist: [] as unknown[],
  mal: [] as unknown[],
  /** idMal → fiche AniList (requête idMal_in) */
  catalog: new Map<number, number>(),
  /** Appelé au premier appel de relations : permet de changer le stockage entre la lecture des sessions et l'écriture */
  onRelations: null as null | (() => Promise<void>),
  create: vi.fn<(id: string, options: { buttons?: { title: string }[]; title: string; message: string }) => Promise<string>>(),
  permission: vi.fn<() => Promise<'granted' | 'denied'>>(),
}));

vi.mock('../anilist/client', () => ({
  anilistPublicQuery: async (query: string, _guard: unknown, variables: { ids: number[] }) => {
    if (query.includes('idMal_in')) return { Page: { media: variables.ids.flatMap((idMal) => (fakes.catalog.has(idMal) ? [{ id: fakes.catalog.get(idMal), idMal }] : [])) } };
    fakes.relationCalls++;
    if (fakes.relationCalls === fakes.failRelationsAt) throw new ApiError('RATE_LIMITED', 'Limite');
    await fakes.onRelations?.();
    return {
      Page: {
        media: variables.ids.map((id) => ({
          id,
          title: { userPreferred: `Série ${id}` },
          relations: {
            edges: (fakes.sequels.get(id) ?? []).map((node) => ({
              relationType: 'SEQUEL',
              node: { ...node, type: 'ANIME', format: 'TV', status: 'NOT_YET_RELEASED', title: { userPreferred: `Suite ${node.id}` }, coverImage: null, siteUrl: `https://anilist.co/anime/${node.id}`, startDate: { year: 2027, month: 1, day: 10 }, season: null, seasonYear: null },
            })),
          },
        })),
      },
    };
  },
}));
vi.mock('../anilist/full-list', () => ({ fetchAniListFullList: async () => fakes.anilist }));
vi.mock('../mal/full-list', () => ({ fetchMalFullList: async () => fakes.mal }));

const fake = installFakeChrome({ extra: { notifications: { create: fakes.create, getPermissionLevel: fakes.permission } } });
const { checkSequels } = await import('./check');

setLocale('fr');

const HOUR_MS = 3_600_000;
const NOW = Date.UTC(2026, 10, 9, 12);
const SEED = { [STORAGE_KEYS.anilistToken]: { accessToken: 'a', expiresAt: Number.MAX_SAFE_INTEGER }, settings: { sequelAlerts: true, sequelNotifications: true } };

const ani = (mediaId: number): AniListListEntry => ({ mediaId, malId: null, title: `Série ${mediaId}`, coverUrl: null, status: 'COMPLETED', progress: 12, score: null, repeat: 0, release: null });
const RELEASE: ReleaseInfo = { format: 'TV', status: 'NOT_YET_RELEASED', siteUrl: 'https://anilist.co/anime/10', year: 2027, month: 1, day: 10, season: null, seasonYear: null };
/** Suite 10 dans la liste AniList, À regarder */
const planned = (): AniListListEntry => ({ ...ani(10), title: 'Suite 10', status: 'PLANNING', progress: 0, release: RELEASE });
const store = (): SequelStore => {
  const value: unknown = fake.local.peek(STORAGE_KEYS.sequelsState);
  if (!isSequelStore(value)) throw new Error('store absent');
  return value;
};
const sequelIds = (): number[] => store().records.map((record) => record.snapshot.id);

/** Première passe (amorçage) avec la série 1 sans suite, puis une suite par id de `sequelOf1` annoncée 25 h plus tard */
async function seed(): Promise<void> {
  fakes.anilist = [ani(1)];
  await checkSequels(NOW);
  expect(fakes.create).not.toHaveBeenCalled();
}

beforeEach(() => {
  fake.reset(SEED);
  fakes.sequels.clear();
  fakes.relationCalls = 0;
  fakes.failRelationsAt = 0;
  fakes.onRelations = null;
  fakes.anilist = [ani(1)];
  fakes.mal = [];
  fakes.catalog.clear();
  fakes.create.mockReset();
  fakes.create.mockImplementation(async (id) => id);
  fakes.permission.mockReset();
  fakes.permission.mockResolvedValue('granted');
});

describe('checkSequels', () => {
  it('première passe : suites enregistrées comme nouvelles, aucune notification, lastCheck posé', async () => {
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const result = await checkSequels(NOW);
    expect(fakes.create).not.toHaveBeenCalled();
    expect(sequelIds()).toEqual([10]);
    expect(store()).toMatchObject({ lastCheck: NOW, seeded: ['anilist'] });
    expect(result).toEqual({ checkedAt: NOW, found: 1, notified: 0, skipped: null, error: null });
    expect(fake.local.peek(STORAGE_KEYS.sequelsLastResult)).toEqual(result);
  });

  it('enregistre les séries de la liste à venir lues pendant la passe', async () => {
    fakes.anilist = [ani(1), planned()];
    await checkSequels(NOW);
    expect(listedEntries(store())).toEqual([{ id: 10, idMal: null, title: 'Suite 10', coverUrl: null, ...RELEASE, listStatus: 'PLANNING' }]);
  });

  it('suite ajoutée (listed), puis retirée de la liste : la passe suivante la remontre comme suite vue, sans notification', async () => {
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    await seed();
    fakes.create.mockClear();
    expect(sequelIds()).toEqual([10]);
    // « + À regarder » : la suite passe dans listed et rejoint la liste AniList
    await chrome.storage.local.set({ [STORAGE_KEYS.sequelsState]: listSequels(store(), [{ id: 10, listStatus: 'PLANNING' }]) });
    fakes.anilist = [ani(1), planned()];
    await checkSequels(NOW + 25 * HOUR_MS);
    expect(sequelIds()).toEqual([]);
    expect(listedEntries(store()).map((entry) => entry.id)).toEqual([10]);
    // Retirée de la liste AniList : de nouveau candidate
    fakes.anilist = [ani(1)];
    expect(await checkSequels(NOW + 50 * HOUR_MS)).toMatchObject({ found: 0, notified: 0 });
    expect(store().records).toEqual([expect.objectContaining({ state: 'seen', firstSeenAt: 0, snapshot: expect.objectContaining({ id: 10 }) })]);
    expect(listedEntries(store())).toEqual([]);
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it('25 h plus tard : une suite → une notification avec boutons ; trois → une notification groupée', async () => {
    await seed();
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const later = NOW + 25 * HOUR_MS;
    expect(await checkSequels(later)).toMatchObject({ found: 1, notified: 1, skipped: null });
    expect(fakes.create).toHaveBeenCalledTimes(1);
    const [id, options] = fakes.create.mock.calls[0] ?? [];
    expect(id).toBe('synckai-sequel:10');
    expect(options?.title).toBe('Suite annoncée : Suite 10');
    expect(options?.message).toContain('Série 1');
    expect(options?.buttons?.map((button) => button.title)).toEqual(['+ À regarder', 'Ouvrir la fiche']);

    fakes.create.mockClear();
    fakes.sequels.set(1, [{ id: 10, idMal: null }, { id: 11, idMal: null }, { id: 12, idMal: null }, { id: 13, idMal: null }]);
    const result = await checkSequels(later + 25 * HOUR_MS);
    expect(result).toMatchObject({ found: 3, notified: 3 });
    expect(fakes.create).toHaveBeenCalledTimes(1);
    expect(fakes.create.mock.calls[0]?.[0]).toBe(`synckai-sequel:group:${later + 25 * HOUR_MS}`);
    expect(fakes.create.mock.calls[0]?.[1].title).toBe('3 suites annoncées');
  });

  it('MAL seul, suite sans idMal : la notification n’a aucun bouton (le clic ouvre la fiche)', async () => {
    fake.reset({ ...SEED, [STORAGE_KEYS.anilistToken]: undefined, [STORAGE_KEYS.malToken]: { accessToken: 'm', refreshToken: 'r', expiresAt: Number.MAX_SAFE_INTEGER } });
    fakes.anilist = [];
    fakes.catalog.set(500, 900);
    fakes.mal = [{ malId: 500, mediaId: null, title: 'Titre MAL', coverUrl: null, status: 'COMPLETED', progress: 12, score: null, repeat: 0 } satisfies MalListEntry];
    await checkSequels(NOW);
    fakes.sequels.set(900, [{ id: 10, idMal: null }]);
    expect(await checkSequels(NOW + 25 * HOUR_MS)).toMatchObject({ notified: 1 });
    expect(fakes.create.mock.calls[0]?.[1]).not.toHaveProperty('buttons');
    // Avec un idMal, « + À regarder » reste offert
    fakes.create.mockClear();
    fakes.sequels.set(900, [{ id: 10, idMal: null }, { id: 11, idMal: 111 }]);
    await checkSequels(NOW + 50 * HOUR_MS);
    expect(fakes.create.mock.calls[0]?.[1].buttons?.map((button) => button.title)).toEqual(['+ À regarder', 'Ouvrir la fiche']);
  });

  it('moins de 24 h après lastCheck : not-due sans requête ; force la relance', async () => {
    await seed();
    fakes.relationCalls = 0;
    const result = await checkSequels(NOW + SEQUEL_CHECK_INTERVAL_MS - 1);
    expect(result).toMatchObject({ skipped: 'not-due', error: null });
    expect(fakes.relationCalls).toBe(0);
    await checkSequels(NOW + HOUR_MS, true);
    expect(fakes.relationCalls).toBe(1);
    expect(store().lastCheck).toBe(NOW + HOUR_MS);
  });

  it('not-due n’est jamais enregistré : le dernier résumé réel (suites trouvées, erreur) reste affiché', async () => {
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const first = await checkSequels(NOW);
    expect(first.found).toBe(1);
    const skipped = await checkSequels(NOW + HOUR_MS);
    expect(skipped.skipped).toBe('not-due');
    expect(fake.local.peek(STORAGE_KEYS.sequelsLastResult)).toEqual(first);
  });

  it('deux appels simultanés partagent une seule passe (une même promesse)', async () => {
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const a = checkSequels(NOW, true);
    const b = checkSequels(NOW, true);
    expect(b).toBe(a);
    await a;
    expect(fakes.relationCalls).toBe(1);
  });

  it('passe forcée moins de 60 s après la précédente : dernier résultat enregistré, aucune requête', async () => {
    const first = await checkSequels(NOW, true);
    fakes.relationCalls = 0;
    expect(await checkSequels(NOW + 59_000, true)).toEqual(first);
    expect(fakes.relationCalls).toBe(0);
    await checkSequels(NOW + 61_000, true);
    expect(fakes.relationCalls).toBe(1);
  });

  it('passe forcée 10 s après une erreur ou un blocage enregistrés : vraie passe, pas de résultat réutilisé', async () => {
    await seed();
    for (const stored of [
      { checkedAt: NOW, found: 0, notified: 0, skipped: null, error: 'RATE_LIMITED' },
      { checkedAt: NOW, found: 1, notified: 0, skipped: 'blocked', error: null },
    ]) {
      await chrome.storage.local.set({ [STORAGE_KEYS.sequelsLastResult]: stored });
      fakes.relationCalls = 0;
      await checkSequels(NOW + 10_000, true);
      expect(fakes.relationCalls).toBe(1);
    }
  });

  it('sequelAlerts coupé : disabled sans requête', async () => {
    fake.reset({ ...SEED, settings: { sequelAlerts: false } });
    expect(await checkSequels(NOW)).toMatchObject({ skipped: 'disabled' });
    expect(fakes.relationCalls).toBe(0);
    expect(fake.local.peek(STORAGE_KEYS.sequelsState)).toBeUndefined();
  });

  it('sans service connecté : not-connected', async () => {
    fake.reset({ settings: SEED.settings });
    expect(await checkSequels(NOW)).toMatchObject({ skipped: 'not-connected' });
  });

  it('sequelNotifications coupé : enregistrées comme nouvelles, aucune notification', async () => {
    await seed();
    await chrome.storage.local.set({ settings: { sequelAlerts: true, sequelNotifications: false } });
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const result = await checkSequels(NOW + 25 * HOUR_MS);
    expect(fakes.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ found: 1, notified: 0, skipped: null });
    expect(store().records[0]?.state).toBe('new');
  });

  it('une requête de relations échoue (RATE_LIMITED) : stockage et lastCheck intacts, rien de notifié, erreur remontée', async () => {
    await seed();
    const before = store();
    fakes.anilist = Array.from({ length: 120 }, (_, i) => ani(i + 1));
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    fakes.relationCalls = 0;
    fakes.failRelationsAt = 2;
    const result = await checkSequels(NOW + 25 * HOUR_MS);
    expect(store()).toEqual(before);
    expect(fakes.create).not.toHaveBeenCalled();
    expect(result.error).toBe('Limite');
    expect(result.skipped).toBeNull();
    expect(fake.local.peek(STORAGE_KEYS.sequelsLastResult)).toEqual(result);
  });

  it('passe en échec : l’alarme horaire attend 6 h avant de relire les listes ; « Vérifier maintenant » passe outre', async () => {
    await seed();
    const failedAt = NOW + 25 * HOUR_MS;
    fakes.relationCalls = 0;
    fakes.failRelationsAt = 1;
    expect(await checkSequels(failedAt)).toMatchObject({ error: 'Limite' });
    expect(fakes.relationCalls).toBe(1);
    // Alarme horaire 1 h puis 5 h plus tard : aucune requête, le résumé d'échec reste affiché
    expect(await checkSequels(failedAt + HOUR_MS)).toMatchObject({ skipped: 'not-due', error: null });
    expect(await checkSequels(failedAt + 6 * HOUR_MS - 1)).toMatchObject({ skipped: 'not-due' });
    expect(fakes.relationCalls).toBe(1);
    expect(fake.local.peek(STORAGE_KEYS.sequelsLastResult)).toMatchObject({ checkedAt: failedAt, error: 'Limite' });
    // 6 h après l'échec : nouvelle passe
    fakes.failRelationsAt = 0;
    await checkSequels(failedAt + 6 * HOUR_MS);
    expect(fakes.relationCalls).toBe(2);
  });

  it('passe forcée pendant l’attente après un échec : relancée aussitôt', async () => {
    await seed();
    const failedAt = NOW + 25 * HOUR_MS;
    fakes.relationCalls = 0;
    fakes.failRelationsAt = 1;
    await checkSequels(failedAt);
    await checkSequels(failedAt + HOUR_MS, true);
    expect(fakes.relationCalls).toBe(2);
  });

  it('déconnexion entre la lecture des sessions et l’écriture : rien d’écrit, rien de notifié', async () => {
    await seed();
    const before = store();
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    fakes.onRelations = async () => {
      await chrome.storage.local.set({ [STORAGE_KEYS.sessionEpoch]: { anilist: 1 } });
    };
    const result = await checkSequels(NOW + 25 * HOUR_MS);
    expect(store()).toEqual(before);
    expect(fakes.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ notified: 0, skipped: 'not-connected' });
  });

  it('notifications bloquées : enregistrées comme nouvelles, skipped blocked, jamais notifiées ensuite', async () => {
    await seed();
    fakes.permission.mockResolvedValue('denied');
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const result = await checkSequels(NOW + 25 * HOUR_MS);
    expect(fakes.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ found: 1, notified: 0, skipped: 'blocked' });
    expect(sequelIds()).toEqual([10]);

    fakes.permission.mockResolvedValue('granted');
    expect(await checkSequels(NOW + 50 * HOUR_MS)).toMatchObject({ found: 0, notified: 0 });
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it('création de notification refusée : l’enregistrement reste, l’erreur est remontée', async () => {
    await seed();
    fakes.create.mockRejectedValue(new Error('refusée'));
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    const result = await checkSequels(NOW + 25 * HOUR_MS);
    expect(result).toMatchObject({ notified: 0, error: 'refusée' });
    expect(sequelIds()).toEqual([10]);
  });

  it('déconnexion pendant les requêtes : ni le store ni le résumé ne sont recréés', async () => {
    fakes.sequels.set(1, [{ id: 10, idMal: null }]);
    fakes.onRelations = async () => {
      await chrome.storage.local.set({ [STORAGE_KEYS.sessionEpoch]: { anilist: 1 } });
    };
    await checkSequels(NOW);
    expect(fake.local.peek(STORAGE_KEYS.sequelsState)).toBeUndefined();
    expect(fake.local.peek(STORAGE_KEYS.sequelsLastResult)).toBeUndefined();
  });

  it('série source MAL seule : sourceTitle vient d’AniList, pas du titre MAL', async () => {
    fake.reset({ ...SEED, [STORAGE_KEYS.malToken]: { accessToken: 'm', refreshToken: 'r', expiresAt: Number.MAX_SAFE_INTEGER } });
    fakes.anilist = [];
    fakes.catalog.set(500, 900);
    fakes.mal = [{ malId: 500, mediaId: null, title: 'Titre MAL', coverUrl: null, status: 'COMPLETED', progress: 12, score: null, repeat: 0 } satisfies MalListEntry];
    fakes.sequels.set(900, [{ id: 10, idMal: null }]);
    await checkSequels(NOW);
    expect(store().records[0]?.snapshot).toMatchObject({ sourceId: 900, sourceTitle: 'Série 900' });
  });

  describe('alarme unique des suites reprogrammée après chaque passe (PERF-04)', () => {
    const SEQUELS = 'synckai:sequels';
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('alertes de sortie coupées, passe réussie (alarme ou forcée) : alarme à lastCheck + 24 h, aucune alarme horaire', async () => {
      fake.reset({ ...SEED, settings: { ...SEED.settings, airingAlerts: false } });
      await checkSequels(NOW);
      expect(await chrome.alarms.getAll()).toEqual([expect.objectContaining({ name: SEQUELS, scheduledTime: NOW + 24 * HOUR_MS })]);
      vi.setSystemTime(NOW + 2 * HOUR_MS);
      await checkSequels(NOW + 2 * HOUR_MS, true);
      expect((await chrome.alarms.get(SEQUELS))?.scheduledTime).toBe(NOW + 26 * HOUR_MS);
    });

    it('passe en échec : alarme à checkedAt + 6 h', async () => {
      fakes.failRelationsAt = 1;
      expect(await checkSequels(NOW)).toMatchObject({ error: 'Limite' });
      expect((await chrome.alarms.get(SEQUELS))?.scheduledTime).toBe(NOW + 6 * HOUR_MS);
    });
  });

  it.each([false, true])('lecture du stockage en échec avant la passe (force %s) : résultat d’erreur, jamais de rejet, battement arrêté', async (force) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const ping = vi.mocked(chrome.runtime.getPlatformInfo);
      ping.mockClear();
      vi.spyOn(fake.local, 'get').mockRejectedValueOnce(new Error('storage indisponible'));
      const result = await checkSequels(NOW, force);
      expect(result).toMatchObject({ checkedAt: NOW, found: 0, notified: 0, skipped: null, error: expect.any(String) as unknown });
      const after = ping.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ping).toHaveBeenCalledTimes(after);
    } finally {
      vi.useRealTimers();
    }
  });

  it('garde le worker éveillé : getPlatformInfo au départ puis toutes les 20 s pendant une attente de 70 s', async () => {
    vi.useFakeTimers();
    try {
      const ping = vi.mocked(chrome.runtime.getPlatformInfo);
      ping.mockClear();
      // Attente budgétaire simulée dans la requête de relations
      fakes.onRelations = () => new Promise<void>((resolve) => setTimeout(resolve, 70_000));
      const pending = checkSequels(NOW);
      await vi.advanceTimersByTimeAsync(0);
      expect(ping).toHaveBeenCalledTimes(1);
      const stamps: number[] = [Date.now()];
      for (let elapsed = 0; elapsed < 70_000; elapsed += 5_000) {
        const before = ping.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5_000);
        if (ping.mock.calls.length > before) stamps.push(Date.now());
      }
      await pending;
      expect(stamps.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < stamps.length; i++) expect((stamps[i] ?? 0) - (stamps[i - 1] ?? 0)).toBeLessThanOrEqual(25_000);
      // Battement arrêté avec la passe
      const after = ping.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ping).toHaveBeenCalledTimes(after);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passe qui lève (stockage illisible) : le battement s’arrête quand même', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(fake.local, 'get').mockRejectedValueOnce(new Error('stockage illisible'));
    try {
      const ping = vi.mocked(chrome.runtime.getPlatformInfo);
      ping.mockClear();
      // Rejet ou résumé d'erreur : seul l'arrêt du battement compte ici
      await checkSequels(NOW).catch(() => undefined);
      expect(get).toHaveBeenCalled();
      expect(ping).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(ping).toHaveBeenCalledTimes(1);
    } finally {
      get.mockRestore();
      vi.useRealTimers();
    }
  });
});
