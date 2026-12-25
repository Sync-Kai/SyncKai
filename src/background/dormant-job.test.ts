import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n';
import { DORMANT_JOB_ALARM, DORMANT_JOB_ITEMS_KEY, DORMANT_JOB_KEY, isDormantJob, startDormantJob, type DormantJob, type DormantJobItem } from '../shared/dormant-job';
import type { SessionEpochs } from '../shared/session-epochs';
import type { ServiceOutcome, SyncOutcome } from '../shared/sync.types';
import type { TrackerId } from '../shared/tracker.types';
import type { WatchingEntry } from '../shared/watching.types';
import { installFakeChrome } from '../test/fake-chrome';
import type { SetListStatusPayload } from '../protocol/messages';

// « Tout mettre en pause » en tâche du service worker (POP-05, option a) : vraie boucle (jobs/runner.ts) et vrai
// stockage simulé ; écritures (controls.ts › setListStatus) et sessions ouvertes simulées.

interface StatusCall {
  payload: SetListStatusPayload;
  options: { epochs?: SessionEpochs; maxProgress?: number } | undefined;
}

const sw: {
  calls: StatusCall[];
  sessions: Partial<Record<TrackerId, number>>;
  answer: ((call: StatusCall) => SyncOutcome) | null;
  after: ((count: number) => void) | null;
} = vi.hoisted(() => ({
  calls: [],
  sessions: { anilist: 0, mal: 0 },
  /** Réponse d'une écriture (défaut : écrite sur chaque service visé) */
  answer: null,
  /** Appelé après chaque écriture (déconnexion pendant le lot) */
  after: null,
}));

vi.mock('./controls', () => ({
  setListStatus: async (payload: SetListStatusPayload, options?: StatusCall['options']): Promise<SyncOutcome> => {
    const call = { payload, options };
    sw.calls.push(call);
    const services: TrackerId[] = payload.services ?? ['anilist', 'mal'];
    const updated: ServiceOutcome = { status: 'updated', progress: 7, completed: false };
    const outcome = sw.answer?.(call) ?? { status: 'synced', mediaTitle: 'x', results: services.map((service) => ({ service, outcome: updated })) };
    sw.after?.(sw.calls.length);
    return outcome;
  },
}));
vi.mock('../browser/storage/sessions', () => ({
  getOpenSessions: async (): Promise<Partial<Record<TrackerId, number>>> => ({ ...sw.sessions }),
}));

const fake = installFakeChrome();
const { dormantPace, resumeDormantJob, retryDormantJob: retryJob, startDormantBulk, undoDormantJob: undoJob } = await import('./dormant-job');
const { RETRY_DELAYS_MS } = await import('./jobs/runner');

/** « Annuler » / « Réessayer » du bilan stocké (le popup envoie son `startedAt`) */
const undoDormantJob = async (): Promise<Awaited<ReturnType<typeof undoJob>>> => undoJob({ startedAt: (await storedJob())?.startedAt ?? 0 });
const retryDormantJob = async (): Promise<Awaited<ReturnType<typeof retryJob>>> => retryJob({ startedAt: (await storedJob())?.startedAt ?? 0 });

const NOW = Date.UTC(2026, 10, 8, 12);

function entry(mediaId: number, title: string): WatchingEntry {
  return {
    mediaId,
    malId: mediaId + 1,
    title,
    coverUrl: null,
    progress: 7,
    totalEpisodes: 23,
    updatedAt: NOW - 60 * 86_400_000,
    nextEpisode: null,
    airingStatus: 'FINISHED',
    episodeMinutes: 24,
    listStatus: 'CURRENT',
    platforms: [],
    lastSync: null,
    siteUrl: `https://anilist.co/anime/${mediaId}`,
  };
}

const SERIES = [entry(101, 'A'), entry(102, 'B'), entry(103, 'C'), entry(104, 'D'), entry(105, 'E')];

async function storedJob(): Promise<DormantJob | null> {
  const value: unknown = (await chrome.storage.local.get(DORMANT_JOB_KEY))[DORMANT_JOB_KEY];
  return isDormantJob(value) ? value : null;
}

/** Fin du lot (boucle en arrière-plan) */
async function finished(): Promise<DormantJob> {
  return vi.waitFor(async () => {
    const job = await storedJob();
    if (job === null || job.status === 'running') throw new Error('lot en cours');
    return job;
  });
}

/** Écritures envoyées : identifiant AniList, statut, services visés */
const writes = (): { mediaId: number | null; status: string; services: TrackerId[] | undefined }[] => sw.calls.map(({ payload }) => ({ mediaId: payload.mediaId, status: payload.status, services: payload.services }));

beforeEach(() => {
  setLocale('fr');
  fake.reset();
  sw.calls.length = 0;
  sw.sessions = { anilist: 0, mal: 0 };
  sw.answer = null;
  sw.after = null;
  dormantPace.ms = 0;
});

/** Deux listes qui retiennent leur statut et respectent `onlyFrom` (comme controls.ts) ; `malDown` : MyAnimeList injoignable */
function statefulLists(malDown: () => boolean): Record<TrackerId, string> {
  const lists: Record<TrackerId, string> = { anilist: 'CURRENT', mal: 'CURRENT' };
  sw.answer = ({ payload }) => ({
    status: 'synced',
    mediaTitle: 'A',
    results: (payload.services ?? []).map((service) => {
      if (service === 'mal' && malDown()) return { service, outcome: { status: 'error', message: 'MAL injoignable', code: 'NETWORK' } };
      if (payload.onlyFrom !== undefined && lists[service] !== payload.onlyFrom) return { service, outcome: { status: 'up-to-date', progress: 7 } };
      lists[service] = payload.status;
      return { service, outcome: { status: 'updated', progress: 7, completed: false } };
    }),
  });
  return lists;
}

describe('SYNC-01 : le service affiché est écrit, l’autre échoue un moment', () => {
  const delays = RETRY_DELAYS_MS.network;
  beforeEach(() => {
    RETRY_DELAYS_MS.network = [0, 0];
  });
  afterEach(() => {
    RETRY_DELAYS_MS.network = delays;
  });

  it('MyAnimeList injoignable une fois : la nouvelle tentative l’écrit, sans redemander AniList ; série comptée écrite', async () => {
    let failures = 1;
    const lists = statefulLists(() => failures-- > 0);
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 1) });
    const job = await finished();
    expect(lists).toEqual({ anilist: 'PAUSED', mal: 'PAUSED' });
    expect(writes().map((w) => w.services)).toEqual([['anilist'], ['mal'], ['mal']]);
    expect(job).toMatchObject({ status: 'done', updated: 1, skipped: 0, failed: 0, toRetry: [], left: ['101:102'] });
    expect(job.written.map((w) => w.services)).toEqual([['anilist', 'mal']]);
  });

  it('MyAnimeList injoignable jusqu’au bout : échec signalé, « Réessayer » ne vise que lui et l’écrit', async () => {
    let down = true;
    const lists = statefulLists(() => down);
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 1) });
    const job = await finished();
    expect(job).toMatchObject({ toRetry: [{ entry: { title: 'A' }, services: ['mal'] }], messages: [expect.stringContaining('MAL injoignable') as unknown] });
    down = false;
    await retryDormantJob();
    const retried = await finished();
    expect(lists).toEqual({ anilist: 'PAUSED', mal: 'PAUSED' });
    expect(retried).toMatchObject({ status: 'done', toRetry: [] });
    expect(retried.written.map((w) => w.services)).toEqual([['anilist', 'mal']]);
  });

  it('service worker arrêté entre les deux écritures : la première est déjà enregistrée, la reprise n’écrit que l’autre service', async () => {
    let atMalWrite: Promise<DormantJob | null> | null = null;
    statefulLists(() => {
      atMalWrite ??= storedJob();
      return false;
    });
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 1) });
    await finished();
    const interrupted = await (atMalWrite as Promise<DormantJob | null> | null);
    expect(interrupted?.written.map((w) => w.services)).toEqual([['anilist']]);

    sw.calls.length = 0;
    const lists = statefulLists(() => false);
    lists.anilist = 'PAUSED';
    await chrome.storage.local.set({ [DORMANT_JOB_KEY]: { ...interrupted, updatedAt: Date.now() - 90_000 }, [DORMANT_JOB_ITEMS_KEY]: startDormantJob('PAUSED', [{ entry: entry(101, 'A') }], 'anilist', { anilist: 0, mal: 0 }, Date.now()).items });
    await resumeDormantJob();
    const job = await finished();
    expect(writes().map((w) => w.services)).toEqual([['mal']]);
    expect(lists.mal).toBe('PAUSED');
    expect(job).toMatchObject({ status: 'done', updated: 1, skipped: 0 });
  });
});

describe('« Tout mettre en pause » : tâche du service worker', () => {
  it('une série par écriture, d’abord le service affiché (garde de progression), puis les autres services ; bilan et jeu d’annulation dans la tâche', async () => {
    const started = await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 2) });
    expect(started).toMatchObject({ ok: true, data: { kind: 'PAUSED', total: 2, service: 'anilist' } });
    const job = await finished();
    expect(sw.calls.map(({ payload, options }) => ({ mediaId: payload.mediaId, status: payload.status, onlyFrom: payload.onlyFrom, services: payload.services, maxProgress: options?.maxProgress }))).toEqual([
      { mediaId: 101, status: 'PAUSED', onlyFrom: 'CURRENT', services: ['anilist'], maxProgress: 7 },
      { mediaId: 101, status: 'PAUSED', onlyFrom: 'CURRENT', services: ['mal'], maxProgress: undefined },
      { mediaId: 102, status: 'PAUSED', onlyFrom: 'CURRENT', services: ['anilist'], maxProgress: 7 },
      { mediaId: 102, status: 'PAUSED', onlyFrom: 'CURRENT', services: ['mal'], maxProgress: undefined },
    ]);
    // Écritures liées aux sessions du lancement
    expect(sw.calls.every(({ options }) => options?.epochs?.anilist === 0 && options.epochs.mal === 0)).toBe(true);
    expect(job).toMatchObject({ status: 'done', done: 2, updated: 2, failed: 0, left: ['101:102', '102:103'] });
    expect(job.written.map((w) => [w.entry.title, w.services])).toEqual([
      ['A', ['anilist', 'mal']],
      ['B', ['anilist', 'mal']],
    ]);
    expect(await chrome.alarms.get(DORMANT_JOB_ALARM)).toBeUndefined();
  });

  it('interrompu après 2 séries sur 5 (service worker arrêté), repris : les 3 restantes sont écrites, aucune deux fois', async () => {
    const items: DormantJobItem[] = SERIES.map((e) => ({ entry: e }));
    const { job, items: list } = startDormantJob('PAUSED', items, 'anilist', { anilist: 0, mal: 0 }, Date.now() - 120_000);
    // Deux séries écrites, curseur sur la 3e, plus de signe de vie : la boucle est morte avec le service worker
    const interrupted: DormantJob = { ...job, cursor: 2, done: 2, updated: 2, written: items.slice(0, 2).map((i) => ({ entry: i.entry, services: ['anilist', 'mal'] })), updatedAt: Date.now() - 90_000 };
    await chrome.storage.local.set({ [DORMANT_JOB_KEY]: interrupted, [DORMANT_JOB_ITEMS_KEY]: list });
    await chrome.alarms.create(DORMANT_JOB_ALARM, { periodInMinutes: 0.5 });
    await resumeDormantJob();
    const done = await finished();
    expect([...new Set(writes().map((w) => w.mediaId))]).toEqual([103, 104, 105]);
    expect(done).toMatchObject({ status: 'done', total: 5, done: 5, updated: 5 });
    expect(done.written.map((w) => w.entry.title)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('compte changé pendant le lot : rien de plus n’est écrit, ni « Annuler » ni « Réessayer »', async () => {
    // Déconnexion puis reconnexion d'AniList après les deux écritures de la 2e série
    sw.after = (count) => {
      if (count === 4) sw.sessions = { anilist: 1, mal: 0 };
    };
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 4) });
    const job = await finished();
    expect([...new Set(writes().map((w) => w.mediaId))]).toEqual([101, 102]);
    expect(job).toMatchObject({ status: 'stopped', sessionChanged: true, cursor: 2 });
    expect((await undoDormantJob()).ok).toBe(false);
    expect((await retryDormantJob()).ok).toBe(false);
    expect(sw.calls).toHaveLength(4);
  });

  it('série reprise ailleurs (plus en sommeil sur la liste relue) : ignorée, jamais mise en pause sur l’autre service', async () => {
    // B : progression relue au-delà de celle affichée (épisode vu ailleurs) → service affiché inchangé
    sw.answer = ({ payload, options }) =>
      payload.mediaId === 102 && options?.maxProgress !== undefined
        ? { status: 'synced', mediaTitle: 'B', results: [{ service: 'anilist', outcome: { status: 'up-to-date', progress: 8 } }] }
        : { status: 'synced', mediaTitle: 'x', results: (payload.services ?? []).map((service) => ({ service, outcome: { status: 'updated', progress: 7, completed: false } })) };
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 3) });
    const job = await finished();
    expect(writes().filter((w) => w.mediaId === 102)).toEqual([{ mediaId: 102, status: 'PAUSED', services: ['anilist'] }]);
    expect(job).toMatchObject({ status: 'done', updated: 2, skipped: 1 });
    expect(job.written.map((w) => w.entry.title)).toEqual(['A', 'C']);
    // Reprise ailleurs : toujours en cours sur la liste affichée
    expect(job.left).toEqual(['101:102', '103:104']);
  });

  it('« Annuler » : nouvelle tâche qui remet en cours les seules séries (et services) que le lot a écrits', async () => {
    // B déjà en pause ailleurs (rien écrit) ; C écrite sur AniList seulement
    sw.answer = ({ payload }) => {
      const services = payload.services ?? [];
      if (payload.mediaId === 102) return { status: 'synced', mediaTitle: 'B', results: services.map((service) => ({ service, outcome: { status: 'up-to-date', progress: 7 } })) };
      if (payload.mediaId === 103 && services.includes('mal')) return { status: 'synced', mediaTitle: 'C', results: [{ service: 'mal', outcome: { status: 'skipped', reason: 'absente', code: 'not-in-list' } }] };
      return { status: 'synced', mediaTitle: 'x', results: services.map((service) => ({ service, outcome: { status: 'updated', progress: 7, completed: false } })) };
    };
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 3) });
    await finished();
    sw.calls.length = 0;
    sw.answer = null;
    const undo = await undoDormantJob();
    expect(undo).toMatchObject({ ok: true, data: { kind: 'CURRENT', total: 2 } });
    const job = await finished();
    expect(sw.calls.map(({ payload }) => ({ mediaId: payload.mediaId, status: payload.status, onlyFrom: payload.onlyFrom, services: payload.services }))).toEqual([
      { mediaId: 101, status: 'CURRENT', onlyFrom: 'PAUSED', services: ['anilist', 'mal'] },
      { mediaId: 103, status: 'CURRENT', onlyFrom: 'PAUSED', services: ['anilist'] },
    ]);
    expect(job).toMatchObject({ kind: 'CURRENT', status: 'done', updated: 2 });
    // L'« Annuler » ne s'annule pas
    expect((await undoDormantJob()).ok).toBe(false);
  });

  it('« Réessayer » : les séries en échec seulement, sur leurs services en échec ; « Annuler » ensuite couvre les deux essais', async () => {
    let failing = true;
    sw.answer = ({ payload }) => {
      const services = payload.services ?? [];
      if (failing && payload.mediaId === 102 && services.includes('mal')) return { status: 'synced', mediaTitle: 'B', results: [{ service: 'mal', outcome: { status: 'error', message: 'MAL en panne', code: 'API_ERROR' } }] };
      return { status: 'synced', mediaTitle: 'x', results: services.map((service) => ({ service, outcome: { status: 'updated', progress: 7, completed: false } })) };
    };
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 2) });
    const first = await finished();
    expect(first).toMatchObject({ toRetry: [{ entry: { title: 'B' }, services: ['mal'] }], messages: [expect.stringMatching(/^B · MyAnimeList\s:\sMAL en panne$/) as unknown] });
    failing = false;
    sw.calls.length = 0;
    await retryDormantJob();
    const retried = await finished();
    expect(writes()).toEqual([{ mediaId: 102, status: 'PAUSED', services: ['mal'] }]);
    expect(retried.written.map((w) => [w.entry.title, w.services])).toEqual([
      ['A', ['anilist', 'mal']],
      ['B', ['anilist', 'mal']],
    ]);
  });

  it('« Abandonner » (une série) : tâche d’une série sans attente, DROPPED depuis CURRENT ; son « Annuler » exige DROPPED', async () => {
    dormantPace.ms = 60_000;
    await startDormantBulk({ service: 'anilist', status: 'DROPPED', entries: [SERIES[0] ?? entry(1, 'x')] });
    const job = await finished();
    expect(sw.calls.map(({ payload }) => [payload.status, payload.onlyFrom, payload.services])).toEqual([
      ['DROPPED', 'CURRENT', ['anilist']],
      ['DROPPED', 'CURRENT', ['mal']],
    ]);
    expect(job).toMatchObject({ kind: 'DROPPED', status: 'done', left: ['101:102'] });
    sw.calls.length = 0;
    await undoDormantJob();
    await finished();
    expect(sw.calls.map(({ payload }) => [payload.status, payload.onlyFrom, payload.services])).toEqual([['CURRENT', 'DROPPED', ['anilist', 'mal']]]);
  });

  it('déjà en pause ailleurs (relue hors « en cours », progression inchangée) : sortie de la liste affichée, rien d’écrit', async () => {
    sw.answer = ({ payload }) => ({ status: 'synced', mediaTitle: 'A', results: (payload.services ?? []).map((service) => ({ service, outcome: { status: 'up-to-date', progress: 7 } })) });
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 1) });
    const job = await finished();
    expect(job).toMatchObject({ written: [], left: ['101:102'], skipped: 1 });
  });

  it('« Annuler » / « Réessayer » d’un bilan remplacé par un lot plus récent : refusés', async () => {
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 1) });
    const first = await finished();
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(1, 2) });
    await finished();
    sw.calls.length = 0;
    expect(await undoJob({ startedAt: first.startedAt - 1 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await retryJob({ startedAt: first.startedAt - 1 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(sw.calls).toHaveLength(0);
  });

  it('rythme du lot (PERF-02) : une attente entre deux séries, la première aussitôt', async () => {
    dormantPace.ms = 80;
    const starts: number[] = [];
    sw.after = (count) => {
      if (count % 2 === 1) starts.push(Date.now());
    };
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 3) });
    await finished();
    expect(starts).toHaveLength(3);
    for (let i = 1; i < starts.length; i++) expect((starts[i] ?? 0) - (starts[i - 1] ?? 0)).toBeGreaterThanOrEqual(75);
  });

  it('un seul lot à la fois : BUSY pendant qu’un lot tourne', async () => {
    dormantPace.ms = 60_000;
    await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(0, 2) });
    expect(await startDormantBulk({ service: 'anilist', status: 'PAUSED', entries: SERIES.slice(2, 4) })).toMatchObject({ ok: false, code: 'BUSY' });
  });
});
