import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DormantAfterDays } from '../../shared/settings';
import type { ServiceOutcome, SyncOutcome } from '../../shared/sync.types';
import type { TrackerId } from '../../shared/tracker.types';
import type { WatchingEntry, WatchingList } from '../../shared/watching.types';
import { setLocale } from '../../i18n';
import { STORAGE_KEYS } from '../../protocol/storage-keys';
import { DORMANT_JOB_ITEMS_KEY, DORMANT_JOB_KEY, startDormantJob, type DormantJob, type DormantJobItem, type DormantJobKind, type DormantWrite } from '../../shared/dormant-job';
import { installFakeChrome } from '../../test/fake-chrome';
import { createStore, LOGGED_OUT, type AccountState, type ExclusionsState, type Store } from '../../ui/state';
import type { DormantController } from './dormant';
import type { WatchingController } from './watching';

// Groupe « En sommeil » : vrai contrôleur « En cours » (liste, bandeau), faux service worker (réponses à la main) et
// marques « Garder » simulées (module de stockage remplacé).

interface PendingCall {
  type: string;
  payload: unknown;
  resolve: (value: unknown) => void;
  /** Envoi, sur l'horloge simulée (ms) */
  at: number;
  /** Réponse déjà donnée */
  answered: boolean;
}

const sw = vi.hoisted(() => ({ calls: [] as PendingCall[] }));
interface KeepFake {
  marks: Record<string, { keptAt: number }>;
  read: ReturnType<typeof vi.fn<(service: string) => Promise<Record<string, { keptAt: number }>>>>;
  write: ReturnType<typeof vi.fn<(service: string, key: string, now: number) => Promise<void>>>;
}
const keep: KeepFake = vi.hoisted(() => ({ marks: {}, read: vi.fn(), write: vi.fn() }));

vi.mock('../../protocol/messages', () => ({
  sendMessage: (type: string, payload: unknown) =>
    new Promise((resolve) => {
      const call: PendingCall = { type, payload, at: vi.getMockedSystemTime()?.getTime() ?? 0, answered: false, resolve: (value) => ((call.answered = true), resolve(value)) };
      sw.calls.push(call);
    }),
}));
vi.mock('../../browser/storage/dormant-keep', () => ({ readKeepMarks: keep.read, keepDormant: keep.write }));

const fake = installFakeChrome();
const { createWatchingController } = await import('./watching');
const { createDormantController } = await import('./dormant');

const NOW = Date.UTC(2026, 10, 8, 12);
const DAY = 86_400_000;

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const calls = (type: string): PendingCall[] => sw.calls.filter((c) => c.type === type);

function lastCall(type: string): PendingCall {
  const call = calls(type).at(-1);
  if (!call) throw new Error(`${type} non envoyé`);
  return call;
}

function entry(mediaId: number, title: string, inactiveDays: number, overrides: Partial<WatchingEntry> = {}): WatchingEntry {
  return {
    mediaId,
    malId: mediaId + 1,
    title,
    coverUrl: null,
    progress: 7,
    totalEpisodes: 23,
    updatedAt: NOW - inactiveDays * DAY,
    nextEpisode: null,
    airingStatus: 'FINISHED',
    episodeMinutes: 24,
    listStatus: 'CURRENT',
    platforms: [],
    lastSync: null,
    siteUrl: `https://anilist.co/anime/${mediaId}`,
    ...overrides,
  };
}

const FRIEREN = entry(154587, 'Frieren', 45);
const VINLAND = entry(101348, 'Vinland Saga', 120);
const DANDADAN = entry(171018, 'Dandadan', 2);
const BOCCHI = entry(130003, 'Bocchi the Rock!', 60);
const list = (entries: WatchingEntry[]): WatchingList => ({ service: 'anilist', entries, fetchedAt: NOW });

const updated = { status: 'updated', progress: 7, completed: false } as const;
const outcome = (title: string, results: { service: TrackerId; outcome: ServiceOutcome }[]): SyncOutcome => ({ status: 'synced', mediaTitle: title, results });

/** Sessions des comptes enregistrés (TOKENS, génération 0) */
const EPOCHS = { anilist: 0, mal: 0 };
/** Tâche telle que le service worker la crée (faux service worker : sa progression est posée à la main dans le stockage) */
const jobOf = (kind: DormantJobKind, entries: WatchingEntry[], services?: TrackerId[], at = NOW): { job: DormantJob; items: readonly DormantJobItem[] } =>
  startDormantJob(kind, entries.map((entry) => (services ? { entry, services } : { entry })), 'anilist', EPOCHS, at);
const writtenOn = (entries: WatchingEntry[], services: TrackerId[] = ['anilist']): DormantWrite[] => entries.map((entry) => ({ entry, services }));
async function storeJob(job: DormantJob, items?: readonly DormantJobItem[]): Promise<void> {
  await chrome.storage.local.set({ [DORMANT_JOB_KEY]: job, ...(items ? { [DORMANT_JOB_ITEMS_KEY]: items } : {}) });
  await settle();
}

let watching: WatchingController;
let ctl: DormantController;
let threshold: Store<DormantAfterDays | undefined>;
let preferred: Store<TrackerId | null>;
const onUndo = vi.fn<() => void>();

function shownTitles(): string[] {
  const shown = watching.store.get();
  return shown.status === 'ready' ? shown.list.entries.map((e) => e.title) : [];
}

const dormantTitles = (): string[] => ctl.store.get().entries.map((e) => e.title);

async function showList(entries: WatchingEntry[], services: TrackerId[] = ['anilist', 'mal']): Promise<void> {
  const loggedIn: AccountState<unknown> = { status: 'logged-in', viewer: null, error: null };
  for (const id of services) accounts[id].set(loggedIn);
  await settle();
  lastCall('GET_WATCHING').resolve({ ok: true, data: list(entries) });
  await settle();
}

let accounts: Record<TrackerId, Store<AccountState<unknown>>>;

/** Comptes enregistrés (sessions ouvertes, génération 0) : le jeu d'annulation gardé leur est lié */
const FAR = Date.UTC(2030, 0, 1);
const TOKENS = { [STORAGE_KEYS.anilistToken]: { accessToken: 'a', expiresAt: FAR }, [STORAGE_KEYS.malToken]: { accessToken: 'm', refreshToken: 'r', expiresAt: FAR } };

/** Popup rouvert : nouveaux contrôleurs sur le même stockage (l'ancienne page est morte avec son lot) */
function reopen(now = NOW): void {
  ctl.dispose();
  watching.dispose();
  sw.calls.length = 0;
  createControllers(now);
}

function createControllers(now = NOW): void {
  accounts = { anilist: createStore<AccountState<unknown>>({ status: 'loading' }), mal: createStore<AccountState<unknown>>({ status: 'loading' }) };
  accounts.mal.set(LOGGED_OUT);
  watching = createWatchingController({
    accounts: { store: (service) => accounts[service], markExpired: vi.fn() },
    preferredService: preferred,
    exclusions: createStore<ExclusionsState>({ status: 'ready', items: [] }),
    reloadExclusions: async () => undefined,
    onServiceShown: vi.fn(),
    onNoticeShown: vi.fn(),
  });
  ctl = createDormantController({ watching, threshold, accounts: { store: (service) => accounts[service] }, now: () => now });
  watching.start();
  ctl.start();
}

beforeEach(() => {
  setLocale('fr');
  fake.reset(TOKENS);
  sw.calls.length = 0;
  keep.marks = {};
  keep.read.mockReset().mockImplementation(() => Promise.resolve({ ...keep.marks }));
  keep.write.mockReset().mockResolvedValue(undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  preferred = createStore<TrackerId | null>('anilist');
  onUndo.mockReset();
  threshold = createStore<DormantAfterDays | undefined>(30);
  createControllers();
});

afterEach(() => {
  ctl.dispose();
  watching.dispose();
  vi.useRealTimers();
});

describe('createDormantController : groupe', () => {
  it('dormant entries leave the main list, sorted by inactivity', async () => {
    await showList([FRIEREN, DANDADAN, VINLAND]);
    expect(dormantTitles()).toEqual(['Vinland Saga', 'Frieren']);
    expect(ctl.store.get().thresholdDays).toBe(30);
  });

  it('the Resume entry is never in the group', async () => {
    // Toutes en sommeil : la dernière synchronisée reste dans la carte « Reprendre »
    const resumed = { ...VINLAND, lastSync: { platform: 'crunchyroll' as const, at: NOW - 40 * DAY, episodeUrl: 'https://www.crunchyroll.com/watch/X' } };
    await showList([FRIEREN, resumed]);
    expect(dormantTitles()).toEqual(['Frieren']);
  });

  it('seuil « Jamais » ou réglages pas encore lus : aucun groupe', async () => {
    threshold.set(undefined);
    await showList([FRIEREN, VINLAND]);
    expect(dormantTitles()).toEqual([]);
    threshold.set(null);
    expect(dormantTitles()).toEqual([]);
    threshold.set(60);
    expect(dormantTitles()).toEqual(['Vinland Saga']);
  });

  it('marques « Garder » du service affiché lues avant d’afficher le groupe', async () => {
    keep.marks = { [String(FRIEREN.mediaId)]: { keptAt: NOW - DAY } };
    await showList([FRIEREN, VINLAND]);
    expect(keep.read).toHaveBeenCalledWith('anilist');
    expect(dormantTitles()).toEqual(['Vinland Saga']);
  });

  it('keep hides the entry and stores the mark', async () => {
    await showList([FRIEREN, VINLAND]);
    await ctl.keepDormant(FRIEREN);
    expect(keep.write).toHaveBeenCalledWith('anilist', String(FRIEREN.mediaId), NOW);
    expect(dormantTitles()).toEqual(['Vinland Saga']);
    // Toujours dans « Mes séries » (liste principale)
    expect(shownTitles()).toContain('Frieren');
  });
});

describe('createDormantController : pause, abandon, annuler', () => {
  it('pause sends SET_LIST_STATUS { status: PAUSED, onlyFrom: CURRENT }, then the banner offers « Annuler »', async () => {
    await showList([FRIEREN, VINLAND, DANDADAN]);
    void ctl.pauseDormant(FRIEREN);
    expect(ctl.store.get().busy.has(`${FRIEREN.mediaId}:${FRIEREN.malId}`)).toBe(true);
    expect(lastCall('SET_LIST_STATUS').payload).toEqual({ mediaId: FRIEREN.mediaId, malId: FRIEREN.malId, status: 'PAUSED', onlyFrom: 'CURRENT', coverUrl: null });
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    expect(shownTitles()).toEqual(['Vinland Saga', 'Dandadan']);
    expect(dormantTitles()).toEqual(['Vinland Saga']);
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'success', text: 'Frieren mise en pause' });
    expect(notice?.undo).not.toBeNull();
    expect(notice?.retry).toBeNull();
  });

  it('undo sends { status: CURRENT, onlyFrom: PAUSED, services: [written] } and brings the series back', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(
      outcome('Frieren', [
        { service: 'anilist', outcome: updated },
        { service: 'mal', outcome: { status: 'skipped', reason: 'Absente de ta liste', code: 'not-in-list' } },
      ]),
    );
    await settle();
    watching.notice.get()?.undo?.();
    expect(lastCall('SET_LIST_STATUS').payload).toEqual({ mediaId: FRIEREN.mediaId, malId: FRIEREN.malId, status: 'CURRENT', onlyFrom: 'PAUSED', services: ['anilist'], coverUrl: null });
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    // De retour dans la liste, active pour un seuil entier (sa fiche vient d'être modifiée)
    expect(shownTitles()).toContain('Frieren');
    expect(dormantTitles()).toEqual(['Vinland Saga']);
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'success', text: 'Frieren remise en cours' });
    expect(watching.notice.get()?.undo).toBeNull();
  });

  it('R8 : « absente de ta liste » et « déjà à jour » comptent comme inchangés, jamais un avertissement', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(
      outcome('Frieren', [
        { service: 'anilist', outcome: updated },
        { service: 'mal', outcome: { status: 'up-to-date', progress: 7 } },
      ]),
    );
    await settle();
    expect(watching.notice.get()?.feedback.tone).toBe('success');

    // Rien d'écrit nulle part (statut déjà changé ailleurs, absente) : information, sans « Annuler » ni « Réessayer »
    void ctl.pauseDormant(VINLAND);
    lastCall('SET_LIST_STATUS').resolve(
      outcome('Vinland Saga', [
        { service: 'anilist', outcome: { status: 'up-to-date', progress: 7 } },
        { service: 'mal', outcome: { status: 'skipped', reason: 'Absente de ta liste', code: 'not-in-list' } },
      ]),
    );
    await settle();
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'info', text: 'Rien n’a été modifié' });
    expect(notice?.undo).toBeNull();
    expect(notice?.retry).toBeNull();
    // La série n'est plus « en cours » sur le service affiché : elle quitte la liste
    expect(shownTitles()).toEqual([]);
  });

  it('échec partiel : avertissement, « Réessayer » sur le seul service en échec, « Annuler » sur celui écrit', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(
      outcome('Frieren', [
        { service: 'anilist', outcome: updated },
        { service: 'mal', outcome: { status: 'error', message: 'HTTP 500' } },
      ]),
    );
    await settle();
    const notice = watching.notice.get();
    expect(notice?.feedback.tone).toBe('warning');
    expect(notice?.feedback.text).toBe('Frieren mise en pause · échec MyAnimeList');
    notice?.retry?.();
    expect(lastCall('SET_LIST_STATUS').payload).toEqual({ mediaId: FRIEREN.mediaId, malId: FRIEREN.malId, status: 'PAUSED', onlyFrom: 'CURRENT', services: ['mal'], coverUrl: null });
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'mal', outcome: updated }]));
    await settle();
    // « Annuler » rétablit les deux écritures
    watching.notice.get()?.undo?.();
    expect(lastCall('SET_LIST_STATUS').payload).toMatchObject({ status: 'CURRENT', onlyFrom: 'PAUSED', services: ['anilist', 'mal'] });
  });

  it('échec complet : erreur, la série reste, pas d’« Annuler »', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.dropDormant(FRIEREN);
    expect(lastCall('SET_LIST_STATUS').payload).toMatchObject({ status: 'DROPPED', onlyFrom: 'CURRENT' });
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: { status: 'error', message: 'Hors ligne' } }]));
    await settle();
    const notice = watching.notice.get();
    expect(notice?.feedback.tone).toBe('error');
    expect(notice?.undo).toBeNull();
    expect(notice?.retry).not.toBeNull();
    expect(dormantTitles()).toEqual(['Vinland Saga', 'Frieren']);
  });

  it('abandon : « … abandonnée », annuler renvoie onlyFrom DROPPED', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.dropDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    expect(watching.notice.get()?.feedback.text).toBe('Frieren abandonnée');
    void ctl.undoDormant();
    expect(lastCall('SET_LIST_STATUS').payload).toMatchObject({ status: 'CURRENT', onlyFrom: 'DROPPED', services: ['anilist'] });
  });

  it('« Tout mettre en pause » : un seul message au service worker, « n / N » et bilan lus dans la tâche, « Annuler » lance la tâche inverse', async () => {
    await showList([FRIEREN, VINLAND, DANDADAN]);
    void ctl.pauseAllDormant();
    await settle();
    expect(lastCall('START_DORMANT_JOB').payload).toEqual({ service: 'anilist', entries: [VINLAND, FRIEREN] });
    expect(calls('SET_LIST_STATUS')).toHaveLength(0);
    expect(ctl.store.get()).toMatchObject({ bulk: true, progress: { done: 0, total: 2 } });
    const { job, items } = jobOf('PAUSED', [VINLAND, FRIEREN]);
    lastCall('START_DORMANT_JOB').resolve({ ok: true, data: job });
    await storeJob(job, items);
    await storeJob({ ...job, cursor: 1, done: 1, updated: 1, written: writtenOn([VINLAND]) });
    expect(ctl.store.get()).toMatchObject({ bulk: true, progress: { done: 1, total: 2 } });
    await storeJob({ ...job, status: 'done', cursor: 2, done: 2, updated: 2, written: writtenOn([VINLAND, FRIEREN]) });
    expect(ctl.store.get()).toMatchObject({ bulk: false, progress: null });
    expect(shownTitles()).toEqual(['Dandadan']);
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'success', text: '2 séries mises en pause' });

    watching.notice.get()?.undo?.();
    await settle();
    expect(calls('UNDO_DORMANT_JOB')).toHaveLength(1);
    expect(calls('SET_LIST_STATUS')).toHaveLength(0);
    const undo = jobOf('CURRENT', [VINLAND, FRIEREN], ['anilist'], NOW + 1_000);
    lastCall('UNDO_DORMANT_JOB').resolve({ ok: true, data: undo.job });
    await storeJob(undo.job, undo.items);
    await storeJob({ ...undo.job, cursor: 1, done: 1, updated: 1, written: writtenOn([VINLAND]) });
    // Bandeau gardé, progression sur « Annuler » ; le groupe attend (sans « n / N » sur la pause groupée)
    expect(watching.notice.get()).toMatchObject({ feedback: { text: '2 séries mises en pause' }, progress: { button: 'undo', done: 1, total: 2 } });
    expect(ctl.store.get()).toMatchObject({ bulk: true, progress: null });
    // Un second « Annuler » pendant la tâche n'envoie rien
    watching.notice.get()?.undo?.();
    await settle();
    expect(calls('UNDO_DORMANT_JOB')).toHaveLength(1);
    await storeJob({ ...undo.job, status: 'done', cursor: 2, done: 2, updated: 2, written: writtenOn([VINLAND, FRIEREN]) });
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'success', text: '2 séries remises en cours' });
    expect(watching.notice.get()?.undo).toBeNull();
    expect(shownTitles()).toEqual(expect.arrayContaining(['Vinland Saga', 'Frieren']));
  });

  it('« Tout mettre en pause » : une série en échec complet est comptée ; « Réessayer » envoie RETRY_DORMANT_JOB', async () => {
    await showList([FRIEREN, VINLAND, BOCCHI, DANDADAN]);
    void ctl.pauseAllDormant();
    await settle();
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI, FRIEREN]);
    lastCall('START_DORMANT_JOB').resolve({ ok: true, data: job });
    await storeJob(job, items);
    await storeJob({ ...job, status: 'done', cursor: 3, done: 3, updated: 2, toRetry: [{ entry: BOCCHI }], messages: ['Bocchi the Rock! · Hors ligne'], written: writtenOn([VINLAND, FRIEREN]) });
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'warning', text: '2 séries mises en pause · 1 en échec' });
    expect(notice?.feedback.detail).toContain('Bocchi the Rock! · Hors ligne');
    expect(notice?.undo).not.toBeNull();
    notice?.retry?.();
    await settle();
    expect(calls('RETRY_DORMANT_JOB')).toHaveLength(1);
    expect(watching.notice.get()?.progress).toEqual({ button: 'retry', done: 0, total: 1 });
  });

  it('« Tout mettre en pause » arrêté (limite de débit persistante) : la suite comptée en échec, « Réessayer » proposé', async () => {
    await showList([FRIEREN, VINLAND, BOCCHI, DANDADAN]);
    void ctl.pauseAllDormant();
    await settle();
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI, FRIEREN]);
    lastCall('START_DORMANT_JOB').resolve({ ok: true, data: job });
    await storeJob(job, items);
    await storeJob({ ...job, status: 'stopped', cursor: 2, done: 2, updated: 1, toRetry: [{ entry: BOCCHI, services: ['anilist'] }], message: 'Trop de requêtes', messages: ['Bocchi the Rock! · Trop de requêtes'], written: writtenOn([VINLAND]) });
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'warning', text: 'Vinland Saga mise en pause · 2 en échec' });
    expect(notice?.retry).not.toBeNull();
    expect(ctl.store.get().bulk).toBe(false);
  });

  it('« Tout mettre en pause » : compte changé pendant le lot, ni « Annuler » ni « Réessayer »', async () => {
    await showList([FRIEREN, VINLAND, BOCCHI, DANDADAN]);
    void ctl.pauseAllDormant();
    await settle();
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI, FRIEREN]);
    lastCall('START_DORMANT_JOB').resolve({ ok: true, data: job });
    await storeJob(job, items);
    await storeJob({ ...job, status: 'stopped', cursor: 1, done: 1, updated: 1, sessionChanged: true, message: 'x', written: writtenOn([VINLAND]) });
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'warning', text: 'Vinland Saga mise en pause · 2 en échec' });
    expect(notice?.undo).toBeNull();
    expect(notice?.retry).toBeNull();
    expect(ctl.store.get().bulk).toBe(false);
  });

  it('pause seule finie pendant le lot : le groupe reste occupé jusqu’à la fin de la tâche', async () => {
    await showList([FRIEREN, VINLAND, BOCCHI, DANDADAN]);
    void ctl.pauseDormant(FRIEREN);
    const single = lastCall('SET_LIST_STATUS');
    void ctl.pauseAllDormant();
    await settle();
    // Frieren en cours d'écriture : hors du lot
    expect(lastCall('START_DORMANT_JOB').payload).toEqual({ service: 'anilist', entries: [VINLAND, BOCCHI] });
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI]);
    lastCall('START_DORMANT_JOB').resolve({ ok: true, data: job });
    await storeJob(job, items);
    single.resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    expect(ctl.store.get().bulk).toBe(true);
  });

  it('lot refusé par le service worker (un lot tourne déjà) : bandeau d’échec, le groupe libéré', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseAllDormant();
    await settle();
    lastCall('START_DORMANT_JOB').resolve({ ok: false, code: 'BUSY', message: 'Occupé' });
    await settle();
    expect(ctl.store.get()).toMatchObject({ bulk: false, progress: null });
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'error' });
  });

  it('« Annuler » disparaît avec le bandeau', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    vi.advanceTimersByTime(60_000);
    expect(watching.notice.get()).toBeNull();
    const before = calls('SET_LIST_STATUS').length;
    await ctl.undoDormant();
    expect(calls('SET_LIST_STATUS')).toHaveLength(before);
  });

  it('« Annuler » renvoie les séries remises en cours (focus de l’hôte) ; l’hôte peut porter le clic du bandeau', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    const restored = ctl.undoDormant();
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await expect(restored).resolves.toEqual([`${FRIEREN.mediaId}:${FRIEREN.malId}`]);

    // Hôte fourni : le « Annuler » du bandeau passe par lui (focus après l'écriture), jamais directement par le contrôleur
    ctl.dispose();
    ctl = createDormantController({ watching, threshold, accounts: { store: (service) => accounts[service] }, now: () => NOW, onUndo });
    ctl.start();
    await settle();
    void ctl.pauseDormant(VINLAND);
    lastCall('SET_LIST_STATUS').resolve(outcome('Vinland Saga', [{ service: 'anilist', outcome: updated }]));
    await settle();
    const before = calls('SET_LIST_STATUS').length;
    watching.notice.get()?.undo?.();
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(calls('SET_LIST_STATUS')).toHaveLength(before);
  });

  it('déconnexion puis reconnexion d’un compte dans le délai : « Annuler » retiré, rien n’est écrit sur le nouveau compte', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }, { service: 'mal', outcome: updated }]));
    await settle();
    expect(watching.notice.get()?.undo).not.toBeNull();
    // MyAnimeList (pas le service affiché) : déconnecté puis reconnecté, peut-être à un autre compte
    accounts.mal.set(LOGGED_OUT);
    accounts.mal.set({ status: 'logged-in', viewer: null, error: null });
    await settle();
    const notice = watching.notice.get();
    expect(notice?.feedback.text).toBe('Frieren mise en pause');
    expect(notice?.undo).toBeNull();
    const before = calls('SET_LIST_STATUS').length;
    await expect(ctl.undoDormant()).resolves.toEqual([]);
    expect(calls('SET_LIST_STATUS')).toHaveLength(before);
  });

  it('service affiché changé : « Annuler » retiré', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }]));
    await settle();
    preferred.set('mal');
    await settle();
    expect(watching.notice.get()?.undo ?? null).toBeNull();
    const before = calls('SET_LIST_STATUS').length;
    await ctl.undoDormant();
    expect(calls('SET_LIST_STATUS')).toHaveLength(before);
  });
});

describe('createDormantController : « Garder » en échec', () => {
  it('« Garder » en échec pendant un changement de service affiché : pas d’erreur, bandeau d’échec', async () => {
    await showList([FRIEREN, VINLAND]);
    let fail: (error: Error) => void = () => undefined;
    keep.write.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const kept = ctl.keepDormant(FRIEREN);
    // Liste MAL affichée : marques remises à null, leur relecture jamais finie
    keep.read.mockImplementation(() => new Promise(() => undefined));
    preferred.set('mal');
    await settle();
    lastCall('GET_WATCHING').resolve({ ok: true, data: { ...list([FRIEREN, VINLAND]), service: 'mal' } });
    await settle();
    fail(new Error('storage'));
    await expect(kept).resolves.toBeUndefined();
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'error' });
  });
});

describe('createDormantController : « Réessayer » d’une pause seule', () => {
  it('« Réessayer » (d’une pause, puis d’un « Annuler ») : le bandeau reste, la progression sur « Réessayer », « Annuler » inactif', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }, { service: 'mal', outcome: { status: 'error', message: 'HTTP 500' } }]));
    await settle();
    watching.notice.get()?.retry?.();
    expect(watching.notice.get()).toMatchObject({ feedback: { text: 'Frieren mise en pause · échec MyAnimeList' }, progress: { button: 'retry', done: 0, total: 1 } });
    // « Annuler » pendant l'essai : rien n'est envoyé
    const sent = calls('SET_LIST_STATUS').length;
    watching.notice.get()?.undo?.();
    expect(calls('SET_LIST_STATUS')).toHaveLength(sent);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'mal', outcome: updated }]));
    await settle();
    expect(watching.notice.get()?.progress).toBeUndefined();
    // « Annuler » en échec sur MyAnimeList, puis son « Réessayer »
    watching.notice.get()?.undo?.();
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }, { service: 'mal', outcome: { status: 'error', message: 'HTTP 500' } }]));
    await settle();
    watching.notice.get()?.retry?.();
    expect(watching.notice.get()?.progress).toEqual({ button: 'retry', done: 0, total: 1 });
  });
});

describe('createDormantController : liste relue avant d’écrire (POP-03)', () => {
  it('liste en cache en cours de revalidation : « Pause » n’envoie rien, puis la liste relue décide (série reprise ailleurs)', async () => {
    await showList([FRIEREN, VINLAND, BOCCHI]);
    // Liste affichée en attendant la relecture du service worker (réouverture du popup, « Actualiser »)
    void watching.reload();
    await settle();
    void ctl.pauseDormant(FRIEREN);
    void ctl.pauseAllDormant();
    await settle();
    expect(calls('SET_LIST_STATUS')).toHaveLength(0);
    expect(calls('START_DORMANT_JOB')).toHaveLength(0);
    // Frieren reprise sur un autre appareil : plus en sommeil dans la liste relue
    const fresh = [{ ...FRIEREN, updatedAt: NOW - DAY }, VINLAND, BOCCHI];
    lastCall('GET_WATCHING').resolve({ ok: true, data: list(fresh) });
    await settle();
    expect(calls('SET_LIST_STATUS')).toHaveLength(0);
    expect(lastCall('START_DORMANT_JOB').payload).toEqual({ service: 'anilist', entries: [VINLAND, BOCCHI] });
  });

  it('relecture en échec (liste en cache gardée avec une alerte) : « Pause » n’envoie rien, bandeau d’échec', async () => {
    await showList([FRIEREN, VINLAND]);
    void watching.reload();
    await settle();
    lastCall('GET_WATCHING').resolve({ ok: false, code: 'NETWORK', message: 'Hors ligne' });
    await settle();
    expect(dormantTitles()).toEqual(['Vinland Saga', 'Frieren']);
    await ctl.pauseDormant(FRIEREN);
    expect(calls('SET_LIST_STATUS')).toHaveLength(0);
    expect(watching.notice.get()?.feedback).toMatchObject({ tone: 'error', text: 'Échec de la mise à jour' });
  });
});

describe('createDormantController : popup fermé pendant le lot (POP-05, tâche du service worker)', () => {
  it('rouvert pendant le lot : « n / N » lu dans la tâche, le groupe attend ; bilan affiché à la fin', async () => {
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI, FRIEREN]);
    await storeJob({ ...job, cursor: 2, done: 2, updated: 2, written: writtenOn([VINLAND, BOCCHI]) }, items);
    reopen();
    await showList([FRIEREN, VINLAND, BOCCHI, DANDADAN]);
    expect(ctl.store.get()).toMatchObject({ bulk: true, progress: { done: 2, total: 3 } });
    expect(calls('START_DORMANT_JOB')).toHaveLength(0);
    await storeJob({ ...job, status: 'done', cursor: 3, done: 3, updated: 3, written: writtenOn([VINLAND, BOCCHI, FRIEREN]) });
    expect(ctl.store.get()).toMatchObject({ bulk: false, progress: null });
    expect(watching.notice.get()?.feedback.text).toBe('3 séries mises en pause');
    expect(shownTitles()).toEqual(['Dandadan']);
  });

  it('rouvert peu après la fin : « Annuler » encore proposé, il envoie UNDO_DORMANT_JOB', async () => {
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI], undefined, NOW - 60_000);
    await storeJob({ ...job, status: 'done', cursor: 2, done: 2, updated: 2, updatedAt: NOW - 30_000, written: writtenOn([VINLAND, BOCCHI]) }, items);
    reopen();
    await showList([FRIEREN, DANDADAN]);
    const notice = watching.notice.get();
    expect(notice?.feedback).toMatchObject({ tone: 'success', text: '2 séries mises en pause' });
    notice?.undo?.();
    await settle();
    expect(calls('UNDO_DORMANT_JOB')).toHaveLength(1);
  });

  it('rouvert trop tard, après un changement de compte, ou sur l’autre liste : rien n’est proposé', async () => {
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI], undefined, NOW - 10 * 60_000);
    const done: DormantJob = { ...job, status: 'done', cursor: 2, done: 2, updated: 2, updatedAt: NOW - 5 * 60_000, written: writtenOn([VINLAND, BOCCHI]) };
    await storeJob(done, items);
    reopen();
    await showList([FRIEREN, DANDADAN]);
    expect(watching.notice.get()).toBeNull();

    await storeJob({ ...done, updatedAt: NOW }, items);
    // Déconnexion puis reconnexion (génération de session incrémentée)
    await chrome.storage.local.set({ [STORAGE_KEYS.sessionEpoch]: { anilist: 1 } });
    reopen();
    await showList([FRIEREN, DANDADAN]);
    expect(watching.notice.get()).toBeNull();

    await chrome.storage.local.remove(STORAGE_KEYS.sessionEpoch);
    await storeJob({ ...done, updatedAt: NOW, service: 'mal' }, items);
    reopen();
    await showList([FRIEREN, DANDADAN]);
    expect(watching.notice.get()).toBeNull();
  });

  it('bandeau du bilan disparu (délai écoulé) : bilan retiré du stockage, plus rien à proposer à la réouverture', async () => {
    const { job, items } = jobOf('PAUSED', [VINLAND, BOCCHI]);
    await storeJob({ ...job, status: 'done', cursor: 2, done: 2, updated: 2, written: writtenOn([VINLAND, BOCCHI]) }, items);
    reopen();
    await showList([FRIEREN, DANDADAN]);
    expect(watching.notice.get()?.undo).not.toBeNull();
    vi.advanceTimersByTime(60_000);
    await settle();
    expect((await chrome.storage.local.get(DORMANT_JOB_KEY))[DORMANT_JOB_KEY]).toBeUndefined();
    reopen();
    await showList([FRIEREN, DANDADAN]);
    expect(watching.notice.get()).toBeNull();
  });
});

describe('createDormantController : « Réessayer » en cours', () => {
  it('« Réessayer » en cours : l’« Annuler » de l’essai précédent n’envoie rien (guard)', async () => {
    await showList([FRIEREN, VINLAND]);
    void ctl.pauseDormant(FRIEREN);
    lastCall('SET_LIST_STATUS').resolve(outcome('Frieren', [{ service: 'anilist', outcome: updated }, { service: 'mal', outcome: { status: 'error', message: 'HTTP 500' } }]));
    await settle();
    watching.notice.get()?.retry?.();
    const sent = calls('SET_LIST_STATUS').length;
    await expect(Promise.race([ctl.undoDormant(), settle().then(() => 'pending')])).resolves.toEqual([]);
    expect(calls('SET_LIST_STATUS')).toHaveLength(sent);
  });

});
