import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../i18n';
import type { EpisodeInfo } from '../../shared/episode.types';
import type { PendingReview } from '../../shared/review.types';
import type { MediaMapping, SyncOutcome } from '../../shared/sync.types';
import type { TrackerId } from '../../shared/tracker.types';
import type { AniListMedia } from '../anilist/media';
import { ApiError } from '../errors';
import type { CatalogMedia, TrackerEntry, TrackerService } from '../ports/tracker';
import type { SyncTarget } from './matching/model';
import type { EpisodeResolution } from './resolver';
import type { ListEntryState, WriteStatus } from './rules';
import { installFakeChrome } from '../../test/fake-chrome';

// Cartes « À vérifier » / « Corriger », demande de note et correspondances en cache (lot 5 de l'audit) :
// vrais syncEpisode / resolveReview / recordSyncOutcome sur des services en mémoire, stockage chrome simulé.

const PART1 = 1001;
const PART2 = 1002;
const MAL_PART1 = 2001;
const MAL_PART2 = 2002;

const fakes = vi.hoisted(() => ({
  trackers: [] as TrackerService[],
  /** Résolutions successives renvoyées par resolveEpisode (la dernière se répète) */
  resolutions: [] as EpisodeResolution[],
  resolveCalls: 0,
  getAnimeByIds: async (_ids: readonly number[]): Promise<AniListMedia[]> => Promise.reject(new Error('non configuré')),
}));

vi.mock('../trackers', () => ({
  getConnectedTrackers: async (only: readonly TrackerId[] | null = null): Promise<TrackerService[]> =>
    only ? fakes.trackers.filter((tracker) => only.includes(tracker.id)) : fakes.trackers,
}));
vi.mock('./resolver', () => ({
  resolveEpisode: async (): Promise<EpisodeResolution> => {
    const resolution = fakes.resolutions[Math.min(fakes.resolveCalls, fakes.resolutions.length - 1)];
    fakes.resolveCalls++;
    if (!resolution) throw new Error('résolution non configurée');
    return resolution;
  },
  findReviewCandidates: async () => [],
  toCandidateSummary: () => null,
}));
vi.mock('../anilist/media', () => ({
  getAnimeByIds: (ids: readonly number[]) => fakes.getAnimeByIds(ids),
  searchAnime: async () => [],
}));
vi.mock('../../browser/badge', () => ({ flashSyncBadge: async () => undefined, refreshReviewBadge: async () => undefined, showSyncingFace: async () => undefined }));

// Stockage, verrous et alarmes : fausse API chrome partagée (exclusions réelles, lues dans le stockage)
const fake = installFakeChrome();

/** Sessions AniList et MAL ouvertes (génération 0) : les écritures leur appartiennent */
const OPEN_SESSIONS = {
  anilistToken: { accessToken: 'anilist', expiresAt: Number.MAX_SAFE_INTEGER },
  malToken: { accessToken: 'mal', refreshToken: 'refresh', expiresAt: Number.MAX_SAFE_INTEGER },
};

const { resolveReview, shouldPromptRating, syncEpisode } = await import('./sync-service');
const { recordSyncOutcome, retryQueued } = await import('./queue');
const { queueItemId } = await import('../../shared/queue.types');
const { confirmReview, ignoreReview } = await import('./review-decision');
const { exclusionKey, mappingKey } = await import('../../platforms/series-identity');
const { getMediaMapping, saveChosen, saveMediaMappingsIfAbsent } = await import('../../browser/storage/mappings');
/** Correspondance semée telle quelle (stockage vide) */
const seedMapping = (key: string, mapping: MediaMapping): Promise<number> => saveMediaMappingsIfAbsent([{ key, mapping }]);
const { getPendingReviews, savePendingReview } = await import('../../browser/storage/reviews');
const { getSyncQueue } = await import('../../browser/storage/sync-queue-store');
const { getWeeklySyncCount } = await import('../../browser/storage/weekly-syncs');
const { excludeSeries } = await import('../../browser/storage/exclusions-store');
const { PLATFORM_LINKS_KEY } = await import('../../platforms/links');

setLocale('fr');

// ─── Services en mémoire ──────────────────────────────────────────────────

interface FakeTracker extends TrackerService {
  entries: Map<number, ListEntryState>;
  /** Nombre d'épisodes de chaque fiche sur ce service */
  totals: Map<number, number | null>;
  writes: { id: number; progress: number; status: WriteStatus; repeat?: number }[];
  /** Erreur levée à la prochaine écriture */
  failWith: ApiError | null;
}

function fakeTracker(id: TrackerId): FakeTracker {
  const tracker: FakeTracker = {
    id,
    entries: new Map(),
    totals: new Map(),
    writes: [],
    failWith: null,
    isConnected: async () => true,
    // Requêtes liées à une session (L2) : le service simulé ne change pas de compte
    forSession: () => tracker,
    resolveId: (media: CatalogMedia) => (id === 'anilist' ? media.mediaId : media.idMal),
    fullList: async () => [],
    getEntry: async (entryId: number): Promise<TrackerEntry> => {
      const entry = tracker.entries.get(entryId);
      return { title: `#${entryId}`, episodes: tracker.totals.get(entryId) ?? null, entry: entry ? { ...entry } : null, notes: null };
    },
    saveProgress: async (entryId, progress, status, repeat) => {
      if (tracker.failWith) throw tracker.failWith;
      tracker.writes.push({ id: entryId, progress, status, ...(repeat !== undefined ? { repeat } : {}) });
      const saved: ListEntryState = { ...tracker.entries.get(entryId), status, progress, ...(repeat !== undefined ? { repeat } : {}) };
      tracker.entries.set(entryId, saved);
      return saved;
    },
    saveStatus: () => Promise.reject(new Error('hors test')),
    saveScore: () => Promise.reject(new Error('hors test')),
    startRewatch: () => Promise.reject(new Error('hors test')),
    saveEntry: () => Promise.reject(new Error('hors test')),
    deleteEntry: () => Promise.reject(new Error('hors test')),
    saveNotes: () => Promise.reject(new Error('hors test')),
  };
  return tracker;
}

/** Fiches du catalogue AniList : identifiant → [idMal, nombre d'épisodes] */
let catalog: Map<number, [number | null, number | null]>;

function media(id: number): AniListMedia {
  const known = catalog.get(id);
  if (!known) throw new Error(`fiche ${id} absente du catalogue de test`);
  return {
    id,
    idMal: known[0],
    displayTitle: `Fiche ${id}`,
    episodes: known[1],
    titles: [],
    format: 'TV',
    startDate: null,
    year: null,
    coverUrl: null,
    externalLinkUrls: [],
    relations: [],
  };
}

const episode = (n: number): EpisodeInfo => ({
  platform: 'crunchyroll',
  episodeId: `EP${n}`,
  seriesId: 'GSERIES',
  seriesSlug: 'serie',
  animeTitle: 'Série',
  seasonNumber: 2,
  seasonTitle: null,
  seasonEpisodeNumber: n,
  displayedEpisodeNumber: n,
  episodeTitle: null,
  url: `https://www.crunchyroll.com/watch/EP${n}`,
});
const KEY = mappingKey(episode(1));

function resolved(mediaId: number, progress: number, extra: Partial<SyncTarget> = {}): EpisodeResolution {
  return {
    result: { ok: true, target: { mediaId, numbering: 'season', offset: 0, episodes: catalog.get(mediaId)?.[1] ?? null, progress, confidence: 'high', reason: 'test', ...extra } },
    candidates: [],
    seasons: [],
    seasonGroups: [],
  };
}

const review = (overrides: Partial<PendingReview> = {}): PendingReview => ({
  key: KEY,
  episode: episode(12),
  reason: 'À vérifier',
  suggestion: { mediaId: PART1, progress: 12 },
  candidates: [],
  previous: null,
  createdAt: 1,
  ...overrides,
});

let anilist: FakeTracker;
let mal: FakeTracker;

/** Les deux services connectés, la fiche PART1 dans la liste de chacun */
function connect(entry: ListEntryState | null, malEntry: ListEntryState | null = entry): void {
  anilist = fakeTracker('anilist');
  mal = fakeTracker('mal');
  for (const [id, [malId, total]] of catalog) {
    anilist.totals.set(id, total);
    if (malId !== null) mal.totals.set(malId, total);
  }
  if (entry) anilist.entries.set(PART1, entry);
  if (malEntry) mal.entries.set(MAL_PART1, malEntry);
  fakes.trackers = [anilist, mal];
}

function resultOf(outcome: SyncOutcome, service: TrackerId): unknown {
  return outcome.status === 'synced' ? outcome.results.find((r) => r.service === service)?.outcome : undefined;
}

beforeEach(() => {
  fake.reset(OPEN_SESSIONS);
  catalog = new Map<number, [number | null, number | null]>([
    [PART1, [MAL_PART1, 12]],
    [PART2, [MAL_PART2, 12]],
  ]);
  fakes.resolutions = [];
  fakes.resolveCalls = 0;
  // Comme AniList : une fiche supprimée est absente de la réponse (le 404 est reconstitué par getCatalogMedia)
  fakes.getAnimeByIds = async (ids) => ids.filter((id) => catalog.has(id)).map(media);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('resolveReview : échec passager d’un service (SYNC-03)', () => {
  it('choix validé : correspondance marquée choisie par l’utilisateur (jamais remise en cause par les signaux)', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    await savePendingReview(review());
    await resolveReview({ key: KEY, mediaId: PART1, progress: 12 });
    expect(await getMediaMapping(KEY)).toMatchObject({ mediaId: PART1, chosen: true });
    expect(await getMediaMapping(KEY)).not.toHaveProperty('learned');
  });

  it('MAL en 504 : AniList écrit, MAL mis en file via recordSyncOutcome, carte retirée', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    mal.failWith = new ApiError('API_ERROR', 'MyAnimeList : erreur 504', { httpStatus: 504 });
    await savePendingReview(review());

    const { outcome, episode: toQueue, epochs } = await resolveReview({ key: KEY, mediaId: PART1, progress: 12 });
    expect(resultOf(outcome, 'mal')).toMatchObject({ status: 'error', code: 'API_ERROR', httpStatus: 504 });
    expect(anilist.entries.get(PART1)).toMatchObject({ status: 'COMPLETED', progress: 12 });
    expect(toQueue).toEqual(episode(12));

    // Composition du handler RESOLVE_REVIEW (background.ts)
    const recorded = await recordSyncOutcome(episode(12), null, outcome, epochs);
    expect(recorded).toMatchObject({ status: 'synced', queued: true });
    expect(await getSyncQueue()).toMatchObject([{ status: 'pending', services: ['mal'], episode: episode(12) }]);
    expect(await getPendingReviews()).toEqual([]);
  });

  it('MAL en 404 : erreur définitive, rien en file', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    mal.failWith = new ApiError('API_ERROR', 'Fiche introuvable sur MyAnimeList.', { httpStatus: 404 });
    await savePendingReview(review());

    const { outcome, episode: toQueue } = await resolveReview({ key: KEY, mediaId: PART1, progress: 12 });
    expect(toQueue).not.toBeNull();
    const recorded = await recordSyncOutcome(episode(12), null, outcome, { anilist: 0, mal: 0 });
    expect(recorded).not.toHaveProperty('queued');
    expect(await getSyncQueue()).toEqual([]);
  });
});

describe('« Synchro… » de la barre d’état', () => {
  it('signal posé dans storage.session pendant les écritures des services, retiré après', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    await savePendingReview(review());
    const seen: unknown[] = [];
    const save = anilist.saveProgress;
    anilist.saveProgress = async (...args) => {
      seen.push(fake.session.peek('syncActivity'));
      return save(...args);
    };
    await resolveReview({ key: KEY, mediaId: PART1, progress: 12 });
    expect(seen).toEqual([{ startedAt: expect.any(Number) }]);
    expect(fake.session.peek('syncActivity')).toBeUndefined();
  });
});

describe('« Synchro cette semaine » du menu du compte', () => {
  it('un épisode par service réellement écrit (déjà à jour : non compté)', async () => {
    connect({ status: 'CURRENT', progress: 5 }, { status: 'CURRENT', progress: 6 });
    fakes.resolutions = [resolved(PART1, 6)];
    await syncEpisode(episode(6));
    expect(await getWeeklySyncCount('anilist')).toBe(1);
    expect(await getWeeklySyncCount('mal')).toBe(0);
    fakes.resolutions = [resolved(PART1, 7)];
    await syncEpisode(episode(7));
    expect(await getWeeklySyncCount('anilist')).toBe(2);
    expect(await getWeeklySyncCount('mal')).toBe(1);
  });

  it('carte « À vérifier » validée : comptée ; correction (« Corriger ») : non comptée (l’épisode l’a déjà été)', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    await savePendingReview(review());
    await resolveReview({ key: KEY, mediaId: PART1, progress: 12 });
    expect(await getWeeklySyncCount('anilist')).toBe(1);
    await savePendingReview(review({ episode: episode(12), suggestion: { mediaId: PART1, progress: 11 }, previous: { mediaId: PART1, title: 'Fiche 1001', progress: 12 } }));
    await resolveReview({ key: KEY, mediaId: PART1, progress: 11 });
    expect(anilist.entries.get(PART1)?.progress).toBe(11);
    expect(await getWeeklySyncCount('anilist')).toBe(1);
  });

  it('session changée pendant les écritures : rien n’est compté pour elle', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const save = anilist.saveProgress;
    anilist.saveProgress = async (...args) => {
      const saved = await save(...args);
      fake.local.data.set('sessionEpoch', { anilist: 1, mal: 0 });
      return saved;
    };
    fakes.resolutions = [resolved(PART1, 6)];
    await syncEpisode(episode(6));
    expect(fake.local.peek('accountMenu:weeklySyncs')).toEqual({ mal: expect.objectContaining({ count: 1, epoch: 0 }) });
  });
});

describe('historique d’activité (écran Stats)', () => {
  const HISTORY_KEY = 'stats:activityHistory';
  const today = (): string => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };

  beforeEach(async () => {
    // Profils en cache (identifiants fictifs) : le compte de chaque part
    await fake.local.set({ anilistViewer: { id: 7, name: 'A', siteUrl: 'https://anilist.co/user/7', avatarUrl: null }, malViewer: { id: 9, name: 'M', pictureUrl: null } });
    fakes.getAnimeByIds = async (ids) => ids.filter((id) => catalog.has(id)).map((id) => ({ ...media(id), duration: 24 }));
  });

  it('synchro réussie : épisode et durée de la fiche dans l’historique ; correction : rien', async () => {
    connect({ status: 'CURRENT', progress: 5 }, { status: 'CURRENT', progress: 6 });
    fakes.resolutions = [resolved(PART1, 6)];
    await syncEpisode(episode(6));
    // MAL déjà à jour : non compté
    expect(fake.local.peek(HISTORY_KEY)).toEqual({ anilist: { accountId: 7, days: { [today()]: [1, 24] } } });

    await savePendingReview(review({ episode: episode(6), suggestion: { mediaId: PART1, progress: 5 }, previous: { mediaId: PART1, title: 'Fiche 1001', progress: 6 } }));
    await resolveReview({ key: KEY, mediaId: PART1, progress: 5 });
    expect(anilist.entries.get(PART1)?.progress).toBe(5);
    expect(fake.local.peek(HISTORY_KEY)).toEqual({ anilist: { accountId: 7, days: { [today()]: [1, 24] } } });
  });

  it('échec de l’historique : synchro réussie quand même', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const set = fake.local.set;
    vi.spyOn(fake.local, 'set').mockImplementation(async (items) => {
      if (HISTORY_KEY in items) throw new Error('quota dépassé');
      return set(items);
    });
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(outcome).toMatchObject({ status: 'synced' });
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'updated' });
    expect(fake.local.peek(HISTORY_KEY)).toBeUndefined();
    expect(await getWeeklySyncCount('anilist')).toBe(1);
  });
});

describe('correction (« Corriger ») : jamais sur une valeur périmée (BAK-01)', () => {
  const correction = review({ episode: episode(5), suggestion: { mediaId: PART1, progress: 5 }, previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 } });

  it('progression actuelle = valeur écrite par la synchro : correction appliquée, même vers le bas', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await savePendingReview(correction);
    const { outcome, episode: toQueue } = await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'updated', progress: 3, completed: false });
    expect(anilist.entries.get(PART1)?.progress).toBe(3);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(3);
    // Correction : pas de relance automatique (règles normales), la carte suffit
    expect(toQueue).toBeNull();
    expect(await getPendingReviews()).toEqual([]);
  });

  it('progression changée depuis (7) : refusée avec un message, aucune écriture vers le bas', async () => {
    connect({ status: 'CURRENT', progress: 7 });
    await savePendingReview(correction);
    const { outcome } = await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'skipped', reason: expect.stringContaining('épisode 7') });
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
  });

  it('série terminée depuis : reste terminée', async () => {
    connect({ status: 'COMPLETED', progress: 12 });
    await savePendingReview(correction);
    await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(anilist.entries.get(PART1)).toEqual({ status: 'COMPLETED', progress: 12 });
  });

  it('un service en erreur : la carte de correction reste pour un nouvel essai', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    mal.failWith = new ApiError('NETWORK', 'Connexion impossible.');
    await savePendingReview(correction);
    await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(await getPendingReviews()).toHaveLength(1);

    // Nouvel essai : AniList déjà corrigé (à jour), MAL enfin corrigé
    mal.failWith = null;
    const { outcome } = await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'up-to-date', progress: 3 });
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(3);
    expect(await getPendingReviews()).toEqual([]);
  });
});

describe('synchro suivante pendant une carte « Corriger » (SYNC-07)', () => {
  it('la carte reste, rien n’est écrit sur la fiche contestée, l’épisode est mis de côté sur la carte', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const card = review({ episode: episode(5), previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 } });
    await savePendingReview(card);
    fakes.resolutions = [resolved(PART1, 6, { fromCache: true })];

    const outcome = await syncEpisode(episode(6));
    expect(outcome).toEqual({ status: 'needs-review', reason: expect.stringContaining('appliqué après ta décision') });
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    expect(await getPendingReviews()).toEqual([{ ...card, deferred: { episode: episode(6), epochs: { anilist: 0, mal: 0 } } }]);
  });

  it('une vérification incertaine ne remplace pas la carte de correction (épisode mis de côté)', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const card = review({ episode: episode(5), previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 } });
    await savePendingReview(card);
    fakes.resolutions = [{ ...resolved(PART2, 6), result: { ok: false, reason: 'Aucune fiche' } }];
    await syncEpisode(episode(6));
    expect(await getPendingReviews()).toEqual([{ ...card, deferred: { episode: episode(6), epochs: { anilist: 0, mal: 0 } } }]);
  });

  it('une vérification simple reste caduque après une synchro réussie', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await savePendingReview(review({ episode: episode(5) }));
    fakes.resolutions = [resolved(PART1, 6)];
    expect(await syncEpisode(episode(6))).toMatchObject({ status: 'synced' });
    expect(anilist.entries.get(PART1)?.progress).toBe(6);
    expect(await getPendingReviews()).toEqual([]);
  });
});

describe('demande de note en fin de série (SYNC-04)', () => {
  const finale = async (): Promise<SyncOutcome> => {
    fakes.resolutions = [resolved(PART1, 12)];
    return syncEpisode(episode(12));
  };

  it('série non notée : note proposée', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    expect(await finale()).toMatchObject({ status: 'synced', prompts: { rate: { mediaId: PART1 } } });
  });

  it('série déjà notée sur un service : aucune demande', async () => {
    connect({ status: 'CURRENT', progress: 11 }, { status: 'CURRENT', progress: 11, score: 9 });
    const outcome = await finale();
    expect(anilist.entries.get(PART1)?.status).toBe('COMPLETED');
    expect(outcome).not.toHaveProperty('prompts');
  });

  it('fin de revisionnage : terminée (revisionnage + 1) sans demande de note', async () => {
    connect({ status: 'REPEATING', progress: 11, repeat: 1 });
    const outcome = await finale();
    expect(anilist.entries.get(PART1)).toMatchObject({ status: 'COMPLETED', progress: 12, repeat: 2 });
    expect(outcome).not.toHaveProperty('prompts');
  });

  it('fiche MAL découpée plus court terminée seule : pas de note (fiche AniList en cours)', () => {
    const malDone = { result: { service: 'mal' as const, outcome: { status: 'updated' as const, progress: 12, completed: true } }, alreadyCompleted: false, scored: false, wasRepeating: false };
    expect(shouldPromptRating({ episodes: 24 }, 12, [malDone])).toBe(false);
    expect(shouldPromptRating({ episodes: 12 }, 12, [malDone])).toBe(true);
  });
});

describe('correspondance en cache revalidée avec le catalogue (SYNC-05, SYNC-06)', () => {
  const cachedMapping: MediaMapping = { mediaId: PART1, numbering: 'season', offset: 0, episodes: null, seriesLabel: 'Série S2', mediaTitle: 'Fiche 1001' };

  it('episodes:null puis « Part 2 » publiée : correspondance oubliée et épisode écrit sur la Part 2', async () => {
    connect({ status: 'COMPLETED', progress: 12 });
    anilist.entries.set(PART2, { status: 'CURRENT', progress: 0 });
    await seedMapping(KEY, cachedMapping);
    // Cache (fiche Part 1, épisode 13), puis nouvelle résolution : Part 2, épisode 1
    fakes.resolutions = [resolved(PART1, 13, { ...cachedMapping, fromCache: true }), resolved(PART2, 1)];

    const outcome = await syncEpisode(episode(13));
    expect(fakes.resolveCalls).toBe(2);
    expect(await getMediaMapping(KEY)).toBeNull();
    expect(outcome).toMatchObject({ status: 'synced', mediaTitle: 'Fiche 1002' });
    expect(anilist.writes).toEqual([{ id: PART2, progress: 1, status: 'CURRENT' }]);
  });

  it('episodes:null et épisode dans la fiche : total complété dans la correspondance', async () => {
    connect({ status: 'CURRENT', progress: 4 });
    await seedMapping(KEY, cachedMapping);
    fakes.resolutions = [resolved(PART1, 5, { ...cachedMapping, fromCache: true })];

    await syncEpisode(episode(5));
    expect(fakes.resolveCalls).toBe(1);
    expect(await getMediaMapping(KEY)).toEqual({ ...cachedMapping, episodes: 12 });
    expect(anilist.entries.get(PART1)?.progress).toBe(5);
  });

  it('total complété : origine de la correspondance (choisie) conservée', async () => {
    connect({ status: 'CURRENT', progress: 4 });
    await saveChosen(KEY, cachedMapping);
    fakes.resolutions = [resolved(PART1, 5, { ...cachedMapping, chosen: true, fromCache: true })];

    await syncEpisode(episode(5));
    expect(await getMediaMapping(KEY)).toEqual({ ...cachedMapping, episodes: 12, chosen: true });
  });

  it('choix enregistré pendant la requête au catalogue : jamais remplacé par le total complété (écriture conditionnelle)', async () => {
    connect({ status: 'CURRENT', progress: 4 });
    await seedMapping(KEY, cachedMapping);
    const choice: MediaMapping = { mediaId: PART2, numbering: 'season', offset: 0, episodes: 12, chosen: true };
    const fetchCatalog = fakes.getAnimeByIds;
    fakes.getAnimeByIds = async (ids: readonly number[]): Promise<AniListMedia[]> => {
      // L'utilisateur choisit une autre saison dans le sélecteur pendant la requête
      await saveChosen(KEY, choice);
      return fetchCatalog(ids);
    };
    fakes.resolutions = [resolved(PART1, 5, { ...cachedMapping, fromCache: true })];

    await syncEpisode(episode(5));
    expect(await getMediaMapping(KEY)).toEqual(choice);
  });

  it('choix de l’utilisateur et « Part 2 » publiée : correspondance gardée (total corrigé), épisode résolu à nouveau', async () => {
    connect({ status: 'COMPLETED', progress: 12 });
    anilist.entries.set(PART2, { status: 'CURRENT', progress: 0 });
    await saveChosen(KEY, cachedMapping);
    fakes.resolutions = [resolved(PART1, 13, { ...cachedMapping, chosen: true, fromCache: true }), resolved(PART2, 1)];

    const outcome = await syncEpisode(episode(13));
    expect(fakes.resolveCalls).toBe(2);
    expect(await getMediaMapping(KEY)).toEqual({ ...cachedMapping, episodes: 12, chosen: true });
    expect(outcome).toMatchObject({ status: 'synced', mediaTitle: 'Fiche 1002' });
  });

  it('fiche en cache supprimée sur AniList (404) : correspondance oubliée puis nouvelle résolution', async () => {
    connect({ status: 'CURRENT', progress: 4 });
    anilist.entries.set(PART2, { status: 'CURRENT', progress: 4 });
    catalog.delete(PART1);
    await seedMapping(KEY, { ...cachedMapping, episodes: 12 });
    fakes.resolutions = [resolved(PART1, 5, { ...cachedMapping, episodes: 12, fromCache: true }), resolved(PART2, 5)];

    const outcome = await syncEpisode(episode(5));
    expect(await getMediaMapping(KEY)).toBeNull();
    expect(outcome).toMatchObject({ status: 'synced', mediaTitle: 'Fiche 1002' });
  });

  it('fiche introuvable hors cache (404) : erreur définitive, statut HTTP transmis', async () => {
    connect({ status: 'CURRENT', progress: 4 });
    catalog.delete(PART1);
    fakes.resolutions = [resolved(PART1, 5)];
    const outcome = await syncEpisode(episode(5));
    expect(outcome).toMatchObject({ status: 'error', code: 'API_ERROR', httpStatus: 404 });
    expect(await recordSyncOutcome(episode(5), null, outcome, { anilist: 0, mal: 0 })).not.toHaveProperty('queued');
    expect(await getSyncQueue()).toEqual([]);
  });
});

describe('épisode mis de côté pendant une carte « Corriger », appliqué après la décision (SYNC-07)', () => {
  const correction = review({
    episode: episode(5),
    suggestion: { mediaId: PART1, progress: 5 },
    previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 },
    epochs: { anilist: 0, mal: 0 },
  });

  /** Carte de correction ouverte, puis épisode `n` vu pendant l'attente (mis de côté) */
  async function deferWhileCorrecting(n: number): Promise<void> {
    await savePendingReview(correction);
    fakes.resolutions = [resolved(PART1, n, { fromCache: true })];
    expect(await syncEpisode(episode(n))).toMatchObject({ status: 'needs-review' });
  }

  it('épisode le plus avancé gardé : un épisode antérieur revu ne le remplace pas', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(7);
    fakes.resolutions = [resolved(PART1, 6, { fromCache: true })];
    await syncEpisode(episode(6));
    expect((await getPendingReviews())[0]?.deferred?.episode).toEqual(episode(7));
    fakes.resolutions = [resolved(PART1, 8, { fromCache: true })];
    await syncEpisode(episode(8));
    expect((await getPendingReviews())[0]?.deferred?.episode).toEqual(episode(8));
    expect(anilist.writes).toEqual([]);
  });

  it('correction validée : correction écrite, puis épisode mis de côté synchronisé', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);

    const outcome = await confirmReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'updated', progress: 3, completed: false });
    expect(anilist.writes.map((w) => w.progress)).toEqual([3, 6]);
    expect(mal.writes.map((w) => w.progress)).toEqual([3, 6]);
    expect(anilist.entries.get(PART1)?.progress).toBe(6);
    expect(await getPendingReviews()).toEqual([]);
    expect(await getSyncQueue()).toEqual([]);
  });

  it('correction validée plus loin que l’épisode mis de côté : aucun recul', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);

    await confirmReview({ key: KEY, mediaId: PART1, progress: 8 });
    expect(anilist.writes.map((w) => w.progress)).toEqual([8]);
    expect(anilist.entries.get(PART1)?.progress).toBe(8);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(8);
  });

  it('correction ignorée : carte retirée, épisode mis de côté synchronisé avec les règles normales', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);

    expect(await ignoreReview(KEY)).toEqual({ ok: true, data: null });
    expect(await getPendingReviews()).toEqual([]);
    expect(anilist.entries.get(PART1)?.progress).toBe(6);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(6);
  });

  it('épisode mis de côté antérieur à la progression actuelle : aucun recul', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(4);

    await ignoreReview(KEY);
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    expect(anilist.entries.get(PART1)?.progress).toBe(5);
  });

  it('échec passager au rejeu : épisode confié à la file de relance', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);
    mal.failWith = new ApiError('API_ERROR', 'MyAnimeList : erreur 504', { httpStatus: 504 });

    await ignoreReview(KEY);
    expect(anilist.entries.get(PART1)?.progress).toBe(6);
    expect(await getSyncQueue()).toMatchObject([{ status: 'pending', services: ['mal'], episode: episode(6) }]);
  });

  it('correction en échec sur un service : la carte reste avec son épisode, rien n’est rejoué', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);
    mal.failWith = new ApiError('NETWORK', 'Connexion impossible.');

    await confirmReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(anilist.writes.map((w) => w.progress)).toEqual([3]);
    expect((await getPendingReviews())[0]?.deferred?.episode).toEqual(episode(6));
  });

  it('compte changé depuis (sessions fermées) : épisode mis de côté non rejoué', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);
    fake.local.data.set('sessionEpoch', { anilist: 1, mal: 1 });

    await ignoreReview(KEY);
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    expect(await getSyncQueue()).toEqual([]);
  });

  it('compte AniList changé, MAL inchangé : épisode rejoué sur MAL seulement', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await deferWhileCorrecting(6);
    fake.local.data.set('sessionEpoch', { anilist: 1, mal: 0 });

    await ignoreReview(KEY);
    expect(anilist.writes).toEqual([]);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(6);
  });
});

describe('écritures liées au compte (DATA-01)', () => {
  it('correction ouverte sous le compte AniList A, compte B connecté depuis : seul MAL est corrigé', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await savePendingReview(review({ episode: episode(5), previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 }, epochs: { anilist: 0, mal: 0 } }));
    fake.local.data.set('sessionEpoch', { anilist: 1, mal: 0 });

    const { outcome } = await resolveReview({ key: KEY, mediaId: PART1, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'skipped', reason: expect.stringContaining('rien n’est écrit') });
    expect(anilist.writes).toEqual([]);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(3);
  });

  it('synchro d’un épisode de la session A relancée sous la session B : rien n’est écrit', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fake.local.data.set('sessionEpoch', { anilist: 1, mal: 1 });
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6), null, { anilist: 0, mal: 0 });
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'skipped' });
    expect(resultOf(outcome, 'mal')).toMatchObject({ status: 'skipped' });
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    // Aucune synchro récente enregistrée : rien n'a été écrit
    expect(fake.local.peek('recentSyncs')).toBeUndefined();
  });

  it('synchro récente : fiche MyAnimeList du catalogue mémorisée (lien du titre dans « Dernières synchros »)', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [resolved(PART1, 6)];
    await syncEpisode(episode(6));
    expect(fake.local.peek('recentSyncs')).toMatchObject([{ mediaId: PART1, malId: MAL_PART1, progress: 6 }]);
  });

  it('déconnexion puis autre compte pendant la lecture : la décision n’est pas écrite', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const read = anilist.getEntry;
    anilist.getEntry = async (id) => {
      const entry = await read(id);
      fake.local.data.set('sessionEpoch', { anilist: 1, mal: 0 });
      return entry;
    };
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'skipped' });
    expect(anilist.writes).toEqual([]);
    expect(mal.entries.get(MAL_PART1)?.progress).toBe(6);
    // Synchro récente liée aux sessions du début de la synchro
    expect(fake.local.peek('recentSyncs')).toMatchObject([{ progress: 6, epochs: { anilist: 0, mal: 0 } }]);
  });

  it('déconnexion des deux comptes pendant les écritures : synchro récente jamais recréée (audit L3)', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    const save = anilist.saveProgress;
    anilist.saveProgress = async (...args) => {
      const saved = await save(...args);
      // Déconnexion des deux comptes (purge des sessions fermées déjà faite) juste après l'écriture
      fake.local.data.set('sessionEpoch', { anilist: 1, mal: 1 });
      return saved;
    };
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'updated' });
    expect(fake.local.peek('recentSyncs')).toBeUndefined();
  });
});

// ─── Garde « saut direct vers le dernier épisode » (SEC-01, décision 1) ───

describe('saut direct vers le dernier épisode depuis loin : « À vérifier » au lieu d’écrire (SEC-01, décision 1)', () => {
  /** Saison de 24 épisodes */
  beforeEach(() => {
    catalog.set(PART1, [MAL_PART1, 24]);
  });

  it('épisode 24 depuis l’épisode 2 (22 d’écart) : rien n’est écrit, carte avec la fiche et la progression proposées', async () => {
    connect({ status: 'CURRENT', progress: 2 });
    fakes.resolutions = [resolved(PART1, 24)];
    const outcome = await syncEpisode(episode(24));
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    expect(outcome).toMatchObject({ status: 'needs-review' });
    expect(await getPendingReviews()).toMatchObject([{ key: KEY, suggestion: { mediaId: PART1, progress: 24 }, previous: null }]);
    expect(fake.local.peek('recentSyncs')).toBeUndefined();
  });

  it('série absente de la liste, épisode 24 vu seul : « À vérifier » ; écart de 12 (12 → 24) : écrit', async () => {
    connect(null);
    fakes.resolutions = [resolved(PART1, 24)];
    expect(await syncEpisode(episode(24))).toMatchObject({ status: 'needs-review' });
    expect(anilist.writes).toEqual([]);

    connect({ status: 'CURRENT', progress: 12 });
    fakes.resolutions = [resolved(PART1, 24)];
    fakes.resolveCalls = 0;
    await syncEpisode(episode(24));
    expect(anilist.writes).toEqual([{ id: PART1, progress: 24, status: 'COMPLETED' }]);
  });

  it('un seul service loin derrière : l’autre est écrit, la carte reste pour celui-là ; validée, elle écrit', async () => {
    connect({ status: 'CURRENT', progress: 2 }, { status: 'CURRENT', progress: 23 });
    fakes.resolutions = [resolved(PART1, 24)];
    const outcome = await syncEpisode(episode(24));
    expect(mal.writes).toEqual([{ id: MAL_PART1, progress: 24, status: 'COMPLETED' }]);
    expect(anilist.writes).toEqual([]);
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'skipped' });
    expect(await getPendingReviews()).toMatchObject([{ key: KEY, suggestion: { mediaId: PART1, progress: 24 } }]);

    // Carte validée par l'utilisateur : jamais retenue par la garde
    const { outcome: confirmed } = await resolveReview({ key: KEY, mediaId: PART1, progress: 24 });
    expect(resultOf(confirmed, 'anilist')).toMatchObject({ status: 'updated', progress: 24 });
    expect(await getPendingReviews()).toEqual([]);
  });

  it('enchaînement autoplay jusqu’au dernier épisode (épisodes consécutifs) : tout est écrit, jamais de carte', async () => {
    connect({ status: 'CURRENT', progress: 0 });
    for (let n = 1; n <= 24; n++) {
      fakes.resolutions = [resolved(PART1, n)];
      fakes.resolveCalls = 0;
      await syncEpisode(episode(n));
    }
    expect(anilist.writes.map((w) => w.progress)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(anilist.entries.get(PART1)).toMatchObject({ status: 'COMPLETED', progress: 24 });
    expect(await getPendingReviews()).toEqual([]);
  });

  it('carte validée puis MAL en 504 : la relance de la file écrit MAL 24 sans nouvelle carte (SYNC-03)', async () => {
    // AniList à 23, MAL sans la série : E24 écrit AniList, MAL retenu par la garde (saut depuis 0), carte créée
    connect({ status: 'CURRENT', progress: 23 }, null);
    fakes.resolutions = [resolved(PART1, 24)];
    await syncEpisode(episode(24));
    expect(mal.writes).toEqual([]);
    expect(await getPendingReviews()).toMatchObject([{ key: KEY }]);

    mal.failWith = new ApiError('API_ERROR', 'MyAnimeList : erreur 504', { httpStatus: 504 });
    expect(await confirmReview({ key: KEY, mediaId: PART1, progress: 24 })).toMatchObject({ status: 'synced', queued: true });
    expect(await getPendingReviews()).toEqual([]);

    mal.failWith = null;
    await retryQueued(queueItemId(episode(24)));
    expect(mal.writes).toEqual([{ id: MAL_PART1, progress: 24, status: 'COMPLETED' }]);
    expect(await getPendingReviews()).toEqual([]);
    expect(await getSyncQueue()).toEqual([]);
  });
});

describe('carte sans numéro ou à numéro décimal (SYNC-01)', () => {
  it('film ADN sans numéro (repli du lecteur) validé avec 1 : synchronisé, aucune correspondance déduite', async () => {
    catalog.set(PART1, [MAL_PART1, 1]);
    connect(null);
    const film: EpisodeInfo = {
      platform: 'adn',
      episodeId: '27001',
      seriesId: '1311',
      seriesSlug: 'film',
      animeTitle: 'Film',
      seasonNumber: null,
      seasonTitle: null,
      seasonEpisodeNumber: null,
      displayedEpisodeNumber: null,
      episodeTitle: null,
      url: 'https://animationdigitalnetwork.com/video/1311-film/27001-film',
    };
    const filmKey = mappingKey(film);
    await savePendingReview(review({ key: filmKey, episode: film, suggestion: { mediaId: PART1, progress: 1 } }));

    const { outcome } = await resolveReview({ key: filmKey, mediaId: PART1, progress: 1 });
    expect(outcome).toMatchObject({ status: 'synced' });
    expect(anilist.entries.get(PART1)).toMatchObject({ status: 'COMPLETED', progress: 1 });
    expect(await getMediaMapping(filmKey)).toBeNull();
  });

  it('épisode décimal (Slime S2 E48.5) validé sur une saison déjà choisie : l’ancien choix reste lisible', async () => {
    connect(null);
    const chosen: MediaMapping = { mediaId: PART2, numbering: 'displayed', offset: 36, episodes: 12 };
    await saveChosen(KEY, chosen);
    await savePendingReview(review({ episode: episode(48.5), suggestion: { mediaId: PART1, progress: 1 } }));

    const { outcome } = await resolveReview({ key: KEY, mediaId: PART1, progress: 1 });
    expect(outcome).toMatchObject({ status: 'synced' });
    expect(await getMediaMapping(KEY)).toMatchObject({ ...chosen, chosen: true });
  });
});

describe('demande de vérification imposée (limite de débit de EPISODE_COMPLETED, SEC-01)', () => {
  it('correspondance sûre : carte « À vérifier » avec la fiche proposée, rien n’est écrit', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6), null, undefined, { review: 'Trop d’épisodes' });
    expect(outcome).toEqual({ status: 'needs-review', reason: 'Trop d’épisodes' });
    expect(anilist.writes).toEqual([]);
    expect(await getPendingReviews()).toMatchObject([{ key: KEY, reason: 'Trop d’épisodes', suggestion: { mediaId: PART1, progress: 6 } }]);
  });
});

// ─── Table de décision (TEST-01, ARCH-09) ─────────────────────────────────

const unresolved = (reason: string, ignored = false): EpisodeResolution => ({
  result: { ok: false, reason, ...(ignored ? { ignored: true as const } : {}) },
  candidates: [],
  seasons: [],
  seasonGroups: [],
});

describe('syncEpisode : ordre des décisions avant écriture (TEST-01)', () => {
  it('aucun service connecté : not-connected, sans résolution', async () => {
    fakes.trackers = [];
    fakes.resolutions = [resolved(PART1, 6)];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'not-connected' });
    expect(fakes.resolveCalls).toBe(0);
  });

  it('série exclue côté plateforme : excluded avant toute résolution', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await excludeSeries({ platformKey: exclusionKey(episode(6)), mediaId: null, label: 'Série' });
    fakes.resolutions = [resolved(PART1, 6)];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'excluded', mediaTitle: 'Série' });
    expect(fakes.resolveCalls).toBe(0);
    expect(anilist.writes).toEqual([]);
  });

  it('série ignorée (plateforme généraliste) : ni carte, ni écriture, ni mise en file', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [unresolved('Aucune fiche liée', true)];
    const outcome = await syncEpisode(episode(6));
    expect(outcome).toEqual({ status: 'ignored' });
    expect(await getPendingReviews()).toEqual([]);
    expect(anilist.writes).toEqual([]);
    expect(await recordSyncOutcome(episode(6), null, outcome, { anilist: 0, mal: 0 })).toEqual(outcome);
    expect(await getSyncQueue()).toEqual([]);
  });

  it('faible confiance : carte « À vérifier » avec la fiche suggérée, rien n’est écrit', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [resolved(PART1, 6, { confidence: 'low', reason: 'Titre approchant' })];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'needs-review', reason: 'Titre approchant' });
    expect(await getPendingReviews()).toMatchObject([{ key: KEY, episode: episode(6), suggestion: { mediaId: PART1, progress: 6 }, previous: null }]);
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
  });

  it('aucune correspondance : carte sans suggestion', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [unresolved('Aucune fiche')];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'needs-review', reason: 'Aucune fiche' });
    expect(await getPendingReviews()).toMatchObject([{ key: KEY, suggestion: null, previous: null }]);
  });

  it('faible confiance sur une fiche exclue : excluded, aucune carte', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await excludeSeries({ platformKey: null, mediaId: PART1, label: 'Fiche 1001' });
    fakes.resolutions = [resolved(PART1, 6, { confidence: 'low' })];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'excluded', mediaTitle: 'Série' });
    expect(await getPendingReviews()).toEqual([]);
  });

  it('fiche cible exclue (confiance haute) : excluded avec le titre de la fiche, rien n’est écrit', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    await excludeSeries({ platformKey: null, mediaId: PART1, label: 'Fiche 1001' });
    fakes.resolutions = [resolved(PART1, 6)];
    expect(await syncEpisode(episode(6))).toEqual({ status: 'excluded', mediaTitle: 'Fiche 1001' });
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
  });
});

describe('écriture par service (TEST-01)', () => {
  it('entrée créée par la synchro : la série quitte le lot de suggestions', async () => {
    const card = (id: number, idMal: number) => ({ card: { id, idMal, title: `T${id}`, format: null, year: null, episodes: null, averageScore: null, genres: [], tags: [], coverUrl: null, coverLarge: null, color: null, bannerUrl: null, siteUrl: `https://anilist.co/anime/${id}`, platforms: [] }, score: 1, reason: null });
    fake.local.seed({ ...OPEN_SESSIONS, 'reco:batch': { items: [card(PART1, MAL_PART1), card(9999, 9998)], computedAt: 1, seedCount: 3, cold: false } });
    connect(null);
    fakes.resolutions = [resolved(PART1, 1)];
    await syncEpisode(episode(1));
    expect(anilist.writes).toHaveLength(1);
    expect((fake.local.peek('reco:batch') as { items: { card: { id: number } }[] }).items.map((i) => i.card.id)).toEqual([9999]);
  });

  it('fiche sans équivalent MAL (idMal null) : MAL ignoré, AniList écrit', async () => {
    catalog.set(PART1, [null, 12]);
    connect({ status: 'CURRENT', progress: 5 });
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'updated', progress: 6, completed: false });
    expect(resultOf(outcome, 'mal')).toEqual({ status: 'skipped', reason: 'Pas de fiche équivalente' });
    expect(mal.writes).toEqual([]);
  });

  it('garde « au-delà de la fiche » : MAL découpé en 10 épisodes, épisode 12 non écrit sur MAL, AniList terminé', async () => {
    connect({ status: 'CURRENT', progress: 11 }, { status: 'CURRENT', progress: 9 });
    mal.totals.set(MAL_PART1, 10);
    fakes.resolutions = [resolved(PART1, 12)];
    const outcome = await syncEpisode(episode(12));
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'updated', progress: 12, completed: true });
    expect(resultOf(outcome, 'mal')).toEqual({ status: 'skipped', reason: 'Épisode 12 au-delà des 10 épisodes de la fiche' });
    expect(mal.writes).toEqual([]);
    expect(mal.entries.get(MAL_PART1)).toEqual({ status: 'CURRENT', progress: 9 });
  });

  it('garde « au-delà de la fiche » : fiche MAL d’un seul épisode, texte au singulier', async () => {
    connect({ status: 'CURRENT', progress: 1 }, { status: 'CURRENT', progress: 0 });
    mal.totals.set(MAL_PART1, 1);
    fakes.resolutions = [resolved(PART1, 2)];
    const outcome = await syncEpisode(episode(2));
    expect(resultOf(outcome, 'mal')).toEqual({ status: 'skipped', reason: 'Épisode 2 au-delà de l’unique épisode de la fiche' });
    expect(mal.writes).toEqual([]);
  });

  it('total inconnu sur le service : celui du catalogue décide de la fin (terminé à 12)', async () => {
    connect({ status: 'CURRENT', progress: 11 });
    mal.totals.set(MAL_PART1, null);
    fakes.resolutions = [resolved(PART1, 12)];
    await syncEpisode(episode(12));
    expect(mal.writes).toEqual([{ id: MAL_PART1, progress: 12, status: 'COMPLETED' }]);
  });

  it('déjà à jour partout : ni synchro récente ni lien de série appris', async () => {
    connect({ status: 'CURRENT', progress: 6 });
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'up-to-date', progress: 6 });
    expect(resultOf(outcome, 'mal')).toEqual({ status: 'up-to-date', progress: 6 });
    expect(fake.local.peek('recentSyncs')).toBeUndefined();
    expect(fake.local.peek(PLATFORM_LINKS_KEY)).toBeUndefined();
  });

  it('au moins une écriture : synchro récente et page de la série mémorisées', async () => {
    connect({ status: 'CURRENT', progress: 5 }, { status: 'CURRENT', progress: 6 });
    fakes.resolutions = [resolved(PART1, 6)];
    await syncEpisode(episode(6));
    expect(fake.local.peek('recentSyncs')).toMatchObject([{ key: KEY, mediaId: PART1, progress: 6 }]);
    expect(JSON.stringify(fake.local.peek(PLATFORM_LINKS_KEY))).toContain('https://www.crunchyroll.com/series/GSERIES/serie');
  });

  it('les deux services en erreur : la carte « À vérifier » existante reste, rien en synchro récente', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    anilist.failWith = new ApiError('NETWORK', 'Connexion impossible.');
    mal.failWith = new ApiError('API_ERROR', 'MyAnimeList : erreur 503', { httpStatus: 503 });
    await savePendingReview(review({ episode: episode(5) }));
    fakes.resolutions = [resolved(PART1, 6)];
    const outcome = await syncEpisode(episode(6));
    expect(resultOf(outcome, 'anilist')).toMatchObject({ status: 'error', code: 'NETWORK' });
    expect(resultOf(outcome, 'mal')).toMatchObject({ status: 'error', httpStatus: 503 });
    expect(await getPendingReviews()).toHaveLength(1);
    expect(fake.local.peek('recentSyncs')).toBeUndefined();
  });

  it('fiche déjà terminée : épisode revu → revisionnage proposé ; dernier épisode seul → rien', async () => {
    connect({ status: 'COMPLETED', progress: 12 });
    fakes.resolutions = [resolved(PART1, 5)];
    const outcome = await syncEpisode(episode(5));
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'skipped', reason: 'Déjà marqué comme terminé' });
    expect(outcome).toMatchObject({ prompts: { rewatch: { mediaId: PART1, malId: MAL_PART1, progress: 5 } } });

    fakes.resolveCalls = 0;
    fakes.resolutions = [resolved(PART1, 12)];
    expect(await syncEpisode(episode(12))).not.toHaveProperty('prompts');
  });
});

describe('resolveReview : correction vers une autre fiche (TEST-01)', () => {
  it('fiche différente de celle corrigée : règles normales, aucun recul de progression', async () => {
    connect({ status: 'CURRENT', progress: 5 });
    anilist.entries.set(PART2, { status: 'CURRENT', progress: 7 });
    mal.entries.set(MAL_PART2, { status: 'CURRENT', progress: 7 });
    await savePendingReview(review({ episode: episode(5), previous: { mediaId: PART1, title: 'Fiche 1001', progress: 5 } }));

    const { outcome } = await resolveReview({ key: KEY, mediaId: PART2, progress: 3 });
    expect(resultOf(outcome, 'anilist')).toEqual({ status: 'up-to-date', progress: 7 });
    expect(resultOf(outcome, 'mal')).toEqual({ status: 'up-to-date', progress: 7 });
    expect(anilist.writes).toEqual([]);
    expect(mal.writes).toEqual([]);
    expect(await getMediaMapping(KEY)).toMatchObject({ mediaId: PART2 });
  });
});
