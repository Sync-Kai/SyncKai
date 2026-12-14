// Données de démo réalistes mais fictives (aucune donnée personnelle) ; fiches AniList réelles (demo-media.ts), dont les
// vraies jaquettes ne sont injectées que pour les captures du Store (covers.ts).

import manifest from '../../manifest.json';
import { tl, type Locale } from '../../src/i18n';
import type { ComparisonResult, DiffSide, ListDiff } from '../../src/shared/compare';
import type { PageMediaInfo, PageMediaView, PageSeason } from '../../src/shared/page-media.types';
import type { ListStatus } from '../../src/shared/sync.types';
import type { AiringCheckResult } from '../../src/shared/airing.types';
import type { ActivityDay, ActivityHistory } from '../../src/shared/activity-history';
import { dateKey } from '../../src/shared/agenda';
import type { ProfileStats } from '../../src/shared/profile-stats';
import type { AniListViewer } from '../../src/shared/anilist.types';
import type { EpisodeInfo, StreamingPlatform } from '../../src/shared/episode.types';
import type { FriendEntry, FriendsSummary } from '../../src/shared/friends';
import type { MalViewer } from '../../src/shared/mal.types';
import type { CandidateSummary, PendingReview, RecentSync } from '../../src/shared/review.types';
import type { SyncSettings } from '../../src/shared/settings';
import { isSequelStore, listSequels, setSequelStates, type ListedEntry, type SequelDisplay, type SequelRecord, type SequelSnapshot, type SequelStore } from '../../src/shared/sequels';
import { STORAGE_KEYS } from '../../src/protocol/storage-keys';
import type { MediaMapping } from '../../src/shared/sync.types';
import type { TrackerId } from '../../src/shared/tracker.types';
import { currentWeekStart } from '../../src/shared/weekly-syncs';
import type { RecoBatch, RecoItem, RecoResult } from '../../src/shared/recommendations';
import type { AiringStatus, WatchingEntry, WatchingList } from '../../src/shared/watching.types';
import { avatarUrl, bannerUrl, coverUrl, type CoverMotif } from './covers';
import { isDemoMediaId, type DemoMediaId } from './demo-media';
import type { ChromeMockOptions } from './mock-chrome';

/** Version affichée dans le pied du popup : toujours celle du manifest (relue à chaque génération) */
export const VERSION: string = manifest.version;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

interface SeriesSpec {
  id: DemoMediaId;
  malId: number;
  title: string;
  progress: number;
  total: number | null;
  status: AiringStatus;
  next: { episode: number; inMs: number } | null;
  updatedAgo: number;
  platform: StreamingPlatform;
  lastSyncAgo: number | null;
  /** Durée d'un épisode (minutes) */
  minutes: number;
  cover: { from: string; to: string; accent: string; motif: CoverMotif };
}

export const SERIES: readonly SeriesSpec[] = [
  { id: 185660, malId: 60543, title: 'Dandadan', progress: 7, total: 12, status: 'RELEASING', next: { episode: 8, inMs: 5 * DAY + 4 * HOUR }, updatedAgo: 3 * MIN, platform: 'crunchyroll', lastSyncAgo: 3 * MIN, minutes: 24, cover: { from: '#2A3590', to: '#7C5CFF', accent: '#5FE3FF', motif: 'bolt' } },
  { id: 176496, malId: 58567, title: 'Solo Leveling', progress: 2, total: 13, status: 'RELEASING', next: { episode: 4, inMs: 3 * DAY + 6 * HOUR }, updatedAgo: 1 * DAY, platform: 'crunchyroll', lastSyncAgo: 1 * DAY, minutes: 24, cover: { from: '#141A3D', to: '#3E5C8A', accent: '#B9A4FF', motif: 'peaks' } },
  { id: 154587, malId: 52991, title: 'Frieren', progress: 26, total: 28, status: 'FINISHED', next: null, updatedAgo: 2 * DAY, platform: 'crunchyroll', lastSyncAgo: 2 * DAY, minutes: 24, cover: { from: '#2F6E5E', to: '#7EE0C3', accent: '#FFF6D8', motif: 'sun' } },
  { id: 178754, malId: 59177, title: 'Kaiju No. 8', progress: 4, total: 11, status: 'RELEASING', next: { episode: 5, inMs: 18 * HOUR + 20 * MIN }, updatedAgo: 6 * DAY, platform: 'crunchyroll', lastSyncAgo: 6 * DAY, minutes: 24, cover: { from: '#8A5A2B', to: '#FF8FB8', accent: '#FFD37A', motif: 'rings' } },
  { id: 177937, malId: 59027, title: 'Spy x Family', progress: 6, total: 13, status: 'RELEASING', next: { episode: 7, inMs: 2 * DAY + 3 * HOUR }, updatedAgo: 5 * DAY, platform: 'crunchyroll', lastSyncAgo: null, minutes: 24, cover: { from: '#8A3B5C', to: '#FF8FB8', accent: '#FFE3EE', motif: 'moon' } },
  { id: 21, malId: 21, title: 'One Piece', progress: 1122, total: null, status: 'RELEASING', next: { episode: 1123, inMs: 4 * DAY + 2 * HOUR }, updatedAgo: 4 * DAY, platform: 'adn', lastSyncAgo: 4 * DAY, minutes: 24, cover: { from: '#2B6A73', to: '#46D6FF', accent: '#FFFFFF', motif: 'wave' } },
];

function entry(spec: SeriesSpec, service: TrackerId, now: number): WatchingEntry {
  const url = spec.platform === 'adn' ? `https://animationdigitalnetwork.com/video/${spec.id}` : `https://www.crunchyroll.com/series/demo-${spec.id}`;
  return {
    mediaId: spec.id,
    malId: spec.malId,
    title: spec.title,
    coverUrl: coverUrl(spec.cover, spec.id),
    progress: spec.progress,
    totalEpisodes: spec.total,
    updatedAt: now - spec.updatedAgo,
    nextEpisode: spec.next ? { episode: spec.next.episode, airingAt: now + spec.next.inMs } : null,
    airingStatus: spec.status,
    episodeMinutes: spec.minutes,
    platforms: [{ platform: spec.platform, url }],
    lastSync: spec.lastSyncAgo !== null ? { platform: spec.platform, at: now - spec.lastSyncAgo, episodeUrl: url } : null,
    siteUrl: service === 'anilist' ? `https://anilist.co/anime/${spec.id}` : `https://myanimelist.net/anime/${spec.malId}`,
  };
}

/** Liste « En cours » de démo d'un service (exportée pour les tests de bout en bout) */
export function watchingList(service: TrackerId, now: number): WatchingList {
  return { service, entries: SERIES.map((s) => entry(s, service, now)), fetchedAt: now - 2 * MIN };
}

export function episode(title: string, season: number | null, number: number, platform: StreamingPlatform = 'crunchyroll'): EpisodeInfo {
  return {
    platform,
    episodeId: `DEMO${title.replace(/\W/g, '').toUpperCase()}${number}`,
    seriesId: `DEMO-${title.replace(/\W/g, '')}`,
    seriesSlug: title.toLowerCase().replace(/\W+/g, '-'),
    animeTitle: title,
    seasonNumber: season,
    seasonTitle: null,
    seasonEpisodeNumber: number,
    displayedEpisodeNumber: number,
    episodeTitle: null,
    url: platform === 'adn' ? 'https://animationdigitalnetwork.com/video/demo' : 'https://www.crunchyroll.com/watch/demo',
  };
}

const KAIJU_COVER = SERIES[3].cover;

function candidates(): CandidateSummary[] {
  return [
    { id: 178754, title: 'Kaiju No. 8 Season 2', format: 'TV', episodes: 11, year: 2025, coverUrl: coverUrl(KAIJU_COVER, 178754) },
    { id: 153288, title: 'Kaiju No. 8', format: 'TV', episodes: 12, year: 2024, coverUrl: coverUrl({ from: '#3E5C8A', to: '#B9A4FF', accent: '#FFD37A', motif: 'peaks' }, 153288) },
  ];
}

function review(locale: Locale, now: number): PendingReview {
  return {
    key: 'crunchyroll:DEMO-Kaiju8:S2',
    episode: episode('Kaiju No. 8', 2, 5),
    reason: tl(locale, 'match.undetermined'),
    suggestion: { mediaId: 178754, progress: 5 },
    candidates: candidates(),
    previous: null,
    createdAt: now - 4 * MIN,
  };
}

function recentSyncs(now: number): RecentSync[] {
  const sync = (key: string, ep: EpisodeInfo, mediaId: number, mediaTitle: string, progress: number, ago: number, malId?: number): RecentSync => ({
    key,
    episode: ep,
    mediaId,
    ...(malId !== undefined ? { malId } : {}),
    mediaTitle,
    progress,
    syncedAt: now - ago,
  });
  return [
    sync('cr:dandadan', episode('Dandadan', 2, 7), 185660, 'Dandadan Season 2', 7, 3 * MIN, 60543),
    sync('cr:solo', episode('Solo Leveling', 2, 2), 176496, 'Solo Leveling Season 2', 2, 1 * DAY, 58567),
    // Synchro antérieure à la mémorisation de la fiche MAL (lien du titre : repli sur AniList)
    sync('adn:op', episode('One Piece', null, 1122, 'adn'), 21, 'One Piece', 1122, 4 * DAY),
  ];
}

function mappings(): Record<string, MediaMapping> {
  return {
    'crunchyroll:DEMO-Dandadan:S2': { mediaId: 185660, numbering: 'season', offset: 0, episodes: 12, seriesLabel: 'Dandadan · S2', mediaTitle: 'Dandadan Season 2' },
    'adn:DEMO-OnePiece': { mediaId: 21, numbering: 'displayed', offset: 0, episodes: null, seriesLabel: 'One Piece', mediaTitle: 'One Piece' },
  };
}

// ─── Fiche de la page (« Sur cette page ») ────────────────────────────────
// Page série Crunchyroll d'une saison découpée en deux fiches AniList (saison 2 · partie 1/2).

const MUSHOKU_COVER = { from: '#3B2A6E', to: '#46D6FF', accent: '#FFE3A3', motif: 'sun' } as const;

export const PAGE_INFO: PageMediaInfo = {
  platform: 'crunchyroll',
  kind: 'series',
  seriesId: 'DEMOMUSHOKU',
  seriesSlug: 'mushoku-tensei-jobless-reincarnation',
  seriesTitle: 'Mushoku Tensei: Jobless Reincarnation',
  seasonNumber: 2,
  seasonTitle: null,
  seasonEpisodeCount: 25,
  episode: null,
};

export function pageView(): PageMediaView {
  const season = (id: DemoMediaId, title: string, year: number, episodes: number, s: number, part: number): PageSeason => ({
    id,
    title,
    format: 'TV',
    episodes,
    year,
    coverUrl: coverUrl(MUSHOKU_COVER, id),
    slot: { season: s, part, parts: 2 },
  });
  return {
    media: {
      mediaId: 146065,
      idMal: 51179,
      title: 'Mushoku Tensei: Jobless Reincarnation Season 2',
      coverUrl: coverUrl(MUSHOKU_COVER, 146065),
      episodes: 13,
      format: 'TV',
      year: 2023,
      airingStatus: 'FINISHED',
      nextEpisode: null,
      siteUrl: 'https://anilist.co/anime/146065',
    },
    lists: [
      { service: 'anilist', state: 'in-list', status: 'CURRENT', progress: 7, score: 8, notes: null, siteUrl: 'https://anilist.co/anime/146065' },
      { service: 'mal', state: 'in-list', status: 'CURRENT', progress: 7, score: 8, notes: null, siteUrl: 'https://myanimelist.net/anime/51179' },
    ],
    confidence: 'certain',
    source: 'page',
    episodeProgress: null,
    seasons: [
      season(108465, 'Mushoku Tensei: Jobless Reincarnation', 2021, 11, 1, 1),
      season(127720, 'Mushoku Tensei: Jobless Reincarnation Part 2', 2021, 12, 1, 2),
      season(146065, 'Mushoku Tensei: Jobless Reincarnation Season 2', 2023, 13, 2, 1),
      season(166873, 'Mushoku Tensei: Jobless Reincarnation Season 2 Part 2', 2024, 12, 2, 2),
    ],
  };
}

/**
 * Amis AniList de la fiche (`friends=on` des pages de test) : 7 amis dont 6 notés (moyenne 8,6), progression sur
 * `episodes` épisodes ; avatars en data: (pas de réseau), sauf le dernier (repli sur l'initiale). Pseudos inventés et
 * marqués « _demo » : les captures vont sur les stores, jamais le pseudo d'un vrai compte AniList
 */
export function friendsDemo(episodes: number): FriendsSummary {
  const friend = (id: number, name: string, status: ListStatus, progress: number, score: number | null, colors: [string, string] | null): FriendEntry => ({
    id,
    name,
    avatar: colors && avatarUrl(name.charAt(0).toUpperCase(), ...colors),
    status,
    progress: Math.min(progress, episodes),
    score,
  });
  return {
    total: 7,
    averageScore: 8.6,
    scoredCount: 6,
    friends: [
      friend(3000001, 'Mizu_demo', 'CURRENT', 8, 9.5, ['#FF8FB8', '#FFD37A']),
      friend(3000002, 'tanuki_demo', 'CURRENT', 5, 9, ['#7EE0C3', '#3DB4F2']),
      friend(3000003, 'Haru_demo', 'COMPLETED', episodes, 8.6, ['#B9A4FF', '#FF8FB8']),
      friend(3000004, 'Lune_demo', 'COMPLETED', episodes, 8.5, ['#FFD37A', '#7EE0C3']),
      friend(3000005, 'Okami_demo', 'PAUSED', 4, 8, ['#5A7FD6', '#B9A4FF']),
      friend(3000006, 'Ren_demo', 'DROPPED', 2, 8, ['#FF8A8A', '#FFD37A']),
      friend(3000007, 'Sora_demo', 'PLANNING', 0, null, null),
    ],
  };
}

/**
 * Réponse de GET_ANILIST_FRIENDS des pages de test (`friends`) : `on` = friendsDemo ; `error` = première demande en
 * échec, les suivantes `on` ; `hang` = jamais de réponse ; sinon aucun ami (`none`)
 */
export function demoFriendsHandler(mode: string | null, episodes: number): (payload: unknown) => unknown {
  let calls = 0;
  return () => {
    calls++;
    if (mode === 'hang') return new Promise<never>(() => {});
    if (mode === 'error' && calls === 1) return { status: 'error', message: 'AniList injoignable (e2e)' };
    return mode === 'on' || mode === 'error' ? { status: 'ok', summary: friendsDemo(episodes) } : { status: 'none' };
  };
}

// ─── Écarts AniList ↔ MAL ─────────────────────────────────────────────────

function comparison(now: number): ComparisonResult {
  const side = (status: ListStatus, progress: number, score: number | null = null): DiffSide => ({ status, progress, score, repeat: 0 });
  const diff = (mediaId: DemoMediaId, malId: number, title: string, cover: Parameters<typeof coverUrl>[0], anilist: DiffSide | null, mal: DiffSide | null, fields: ListDiff['fields']): ListDiff => ({
    key: `mal:${malId}`,
    mediaId,
    malId,
    title,
    coverUrl: coverUrl(cover, mediaId),
    anilist,
    mal,
    fields,
  });
  // Triés par titre, comme compareLists() : les quatre premiers montrent chaque type d'écart
  const items: ListDiff[] = [
    diff(137822, 49596, 'Blue Lock', { from: '#1B3A8A', to: '#46D6FF', accent: '#FFFFFF', motif: 'bolt' }, side('COMPLETED', 24), side('CURRENT', 22), ['progress', 'status']),
    diff(127230, 44511, 'Chainsaw Man', { from: '#6E1F2E', to: '#FF8F6B', accent: '#FFD37A', motif: 'rings' }, side('COMPLETED', 12, 9), side('COMPLETED', 12, 8), ['score']),
    diff(153518, 52701, 'Delicious in Dungeon', { from: '#5A4A1E', to: '#FFD37A', accent: '#FFF6D8', motif: 'sun' }, side('CURRENT', 9), null, ['presence']),
    diff(154587, 52991, 'Frieren', SERIES[2].cover, side('CURRENT', 26, 9.5), side('CURRENT', 24, 9), ['progress']),
    diff(150672, 52034, 'Oshi no Ko', { from: '#8A3B5C', to: '#FF8FB8', accent: '#FFE3EE', motif: 'moon' }, side('PAUSED', 6), side('CURRENT', 6), ['status']),
    diff(176496, 58567, 'Solo Leveling', SERIES[1].cover, side('CURRENT', 2), side('CURRENT', 1), ['progress']),
    diff(136430, 49387, 'Vinland Saga Season 2', { from: '#2F4E6E', to: '#B9A4FF', accent: '#FFFFFF', motif: 'wave' }, side('CURRENT', 18), side('CURRENT', 16), ['progress']),
  ];
  return {
    analyzedAt: now - 2 * MIN,
    scoreFormat: 'POINT_10_DECIMAL',
    counts: { compared: 412, identical: 412 - items.length, different: items.length, onlyAniList: 1, onlyMal: 0, notComparable: 0 },
    items,
    errors: {},
  };
}

/**
 * Compte AniList dans un autre état pour le menu du compte (e2e, captures) : `expired` = token échu (profil encore en
 * cache, « Reconnecter »), `loading` = profil jamais lu et GET_VIEWER sans réponse (squelettes), `no-stats` =
 * statistiques illisibles (tuiles masquées)
 */
export type AccountDemo = 'expired' | 'loading' | 'no-stats';

export function isAccountDemo(value: string | null): value is AccountDemo {
  return value === 'expired' || value === 'loading' || value === 'no-stats';
}

/** Stockage et gestionnaires à superposer à ceux de demoChrome ; `drop` : clés à retirer du stockage de démo */
export function accountDemo(mode: AccountDemo | null, base: ChromeMockOptions): { storage: Record<string, unknown>; handlers: ChromeMockOptions['handlers']; drop: string[] } {
  const viewer = base.storage[STORAGE_KEYS.anilistViewer];
  switch (mode) {
    case 'expired':
      return { storage: { [STORAGE_KEYS.anilistToken]: { accessToken: 'demo', expiresAt: 1 } }, handlers: {}, drop: [] };
    case 'loading':
      return { storage: {}, handlers: { GET_VIEWER: () => new Promise<never>(() => {}) }, drop: [STORAGE_KEYS.anilistViewer] };
    case 'no-stats': {
      const unreadable = typeof viewer === 'object' && viewer !== null ? { ...viewer, stats: null } : viewer;
      return { storage: { [STORAGE_KEYS.anilistViewer]: unreadable }, handlers: { GET_VIEWER: () => ({ ok: true, data: unreadable }) }, drop: [] };
    }
    case null:
      return { storage: {}, handlers: {}, drop: [] };
  }
}

/**
 * Écran rendu par popup-frame :
 * - watching : « En cours » (carte « Reprendre ») ; menu : idem, menu « ⋯ » d'une ligne ouvert ;
 * - page : « En cours » avec la carte « Sur cette page » (onglet actif sur Crunchyroll) ;
 * - activity : carte « À vérifier » ; compare : « Écarts AniList ↔ MAL » analysés ; settings : Réglages ;
 * - foryou : « Pour toi » ; stats : « Stats » (statistiques des profils et historique d'activité de démo).
 */
export type Scenario = 'watching' | 'menu' | 'page' | 'activity' | 'compare' | 'settings' | 'foryou' | 'stats';

/** Suites annoncées de démo (sans jaquette) : jour précis, mois seul, date inconnue, en cours de diffusion ; la plus récente est « nouvelle ». Plus une série de la liste à venir (« Annoncées ») */
export function sequelsDemo(now: number): SequelStore {
  const base = { idMal: null, format: 'TV' as const, coverUrl: null, season: null, seasonYear: null };
  const snap = (s: Partial<SequelSnapshot> & Pick<SequelSnapshot, 'id' | 'title' | 'status' | 'sourceId' | 'sourceTitle'>): SequelSnapshot => ({
    ...base, siteUrl: `https://anilist.co/anime/${s.id}`, year: null, month: null, day: null, ...s,
  });
  const records: SequelRecord[] = [
    { snapshot: snap({ id: 900001, title: 'Frieren: Beyond Journey\'s End Season 2', status: 'NOT_YET_RELEASED', year: 2026, month: 1, day: 16, sourceId: 154587, sourceTitle: 'Frieren' }), state: 'new', firstSeenAt: now - 1 * HOUR },
    { snapshot: snap({ id: 900002, title: 'Kaiju No. 8 Season 3', status: 'NOT_YET_RELEASED', year: 2026, month: 7, sourceId: 178754, sourceTitle: 'Kaiju No. 8' }), state: 'seen', firstSeenAt: now - 1 * DAY },
    { snapshot: snap({ id: 900003, title: 'Solo Leveling Season 3', status: 'NOT_YET_RELEASED', sourceId: 176496, sourceTitle: 'Solo Leveling' }), state: 'seen', firstSeenAt: now - 2 * DAY },
    { snapshot: snap({ id: 900004, title: 'Dandadan Season 3', status: 'RELEASING', year: 2026, month: 10, day: 3, sourceId: 185660, sourceTitle: 'Dandadan' }), state: 'seen', firstSeenAt: now - 3 * DAY },
  ];
  const { sourceId: _sourceId, sourceTitle: _sourceTitle, ...listed } = snap({ id: 900005, title: 'Oshi no Ko Season 3', status: 'NOT_YET_RELEASED', year: 2026, month: 4, sourceId: 0, sourceTitle: '' });
  return { records, known: records.map((r) => r.snapshot.id), seeded: ['anilist'], lastCheck: now - 12 * MIN, listed: [{ ...listed, listStatus: 'PLANNING' }] };
}

/**
 * « Annoncées » des captures du Store : vraies suites à venir des séries de la démo et deux séries à venir de la liste,
 * fiches AniList réelles vérifiées sur l'API publique le 2026-11-12 (titre anglais, sinon romaji ; id MAL, format,
 * statut, date telle qu'AniList la donne) avec leurs vraies jaquettes. Seuls les états (nouvelle, vue, dans la liste) sont
 * ceux du compte fictif. Les tests de bout en bout gardent sequelsDemo (ids 900001 à 900005).
 */
export function announcedDemo(now: number): SequelStore {
  type Real = Pick<SequelSnapshot, 'id' | 'idMal' | 'title' | 'format' | 'year' | 'month' | 'season' | 'seasonYear'>;
  const display = (real: Real): SequelDisplay => ({
    ...real,
    status: 'NOT_YET_RELEASED',
    coverUrl: isDemoMediaId(real.id) ? coverUrl({ from: '#3E5C8A', to: '#B9A4FF', accent: '#FFD37A', motif: 'peaks' }, real.id) : null,
    siteUrl: `https://anilist.co/anime/${real.id}`,
    day: null,
  });
  const sequel = (real: Real, sourceId: number, sourceTitle: string, state: SequelRecord['state']): SequelRecord => ({ snapshot: { ...display(real), sourceId, sourceTitle }, state, firstSeenAt: now - (state === 'new' ? HOUR : 3 * DAY) });
  const records: SequelRecord[] = [
    sequel({ id: 209939, idMal: 63816, title: 'Sousou no Frieren 3rd Season', format: 'TV', year: 2027, month: 10, season: 'FALL', seasonYear: 2027 }, 182255, 'Frieren: Beyond Journey’s End Season 2', 'new'),
    sequel({ id: 198966, idMal: 62516, title: 'Dandadan 3rd Season', format: 'TV', year: 2027, month: null, season: null, seasonYear: null }, 185660, 'DAN DA DAN Season 2', 'seen'),
    sequel({ id: 219714, idMal: 65350, title: 'SPY×FAMILY Season 4', format: 'TV', year: 2027, month: null, season: null, seasonYear: null }, 177937, 'SPY x FAMILY Season 3', 'seen'),
    sequel({ id: 213846, idMal: 64546, title: 'Solo Leveling: Beyond the System', format: 'MOVIE', year: null, month: null, season: null, seasonYear: null }, 176496, 'Solo Leveling Season 2 -Arise from the Shadow-', 'seen'),
  ];
  const listed: ListedEntry[] = [
    { ...display({ id: 178031, idMal: 59068, title: 'Delicious in Dungeon Season 2', format: 'ONA', year: 2027, month: 10, season: 'FALL', seasonYear: 2027 }), listStatus: 'PLANNING' },
    { ...display({ id: 217434, idMal: 65077, title: 'Mushoku Tensei III: Isekai Ittara Honki Dasu Part 2', format: 'TV', year: 2027, month: null, season: null, seasonYear: null }), listStatus: 'PLANNING' },
  ];
  return { records, known: records.map((r) => r.snapshot.id), seeded: ['anilist'], lastCheck: now - 12 * MIN, listed };
}

/** UPDATE_SEQUELS simulé : même effet sur le stockage que le service worker (état changé, `removed` supprime la ligne, `listed` la passe dans la liste) */
async function updateSequelsDemo(payload: unknown): Promise<boolean> {
  if (typeof payload !== 'object' || payload === null || !('ids' in payload) || !('state' in payload) || !Array.isArray(payload.ids)) return false;
  const state = payload.state;
  if (state !== 'seen' && state !== 'dismissed' && state !== 'removed' && state !== 'listed') return false;
  const ids = payload.ids.filter((id): id is number => typeof id === 'number');
  const stored: unknown = (await chrome.storage.local.get(STORAGE_KEYS.sequelsState))[STORAGE_KEYS.sequelsState];
  const next = (store: SequelStore): SequelStore => (state === 'listed' ? listSequels(store, ids.map((id) => ({ id, listStatus: 'PLANNING' }))) : setSequelStates(store, ids, state));
  if (isSequelStore(stored)) await chrome.storage.local.set({ [STORAGE_KEYS.sequelsState]: next(stored) });
  return true;
}

// ─── Suggestions « Découvrir » ───────────────────────────────────────────

interface RecoSpec {
  id: DemoMediaId;
  title: string;
  format: string;
  year: number;
  episodes: number;
  score: number;
  genres: string[];
  tags: string[];
  cover: { from: string; to: string; accent: string; motif: CoverMotif };
  /** Plateforme de la carte (liens de streaming AniList) ; Crunchyroll par défaut */
  platform?: StreamingPlatform;
  /** Série de la démo à l'origine de la suggestion (absent : démarrage à froid, tops de la saison) */
  seed?: { title: string; score: number; matched: string[] };
}

/** Recommandations AniList réelles des séries de la démo (fiches publiques) ; ids des fiches AniList (vraies jaquettes : demo-media.ts) ; format, année, épisodes, note et genres vérifiés sur l'API le 2026-11-12 */
const RECO_SPECS: readonly RecoSpec[] = [
  { id: 108465, title: 'Mushoku Tensei: Jobless Reincarnation', format: 'TV', year: 2021, episodes: 11, score: 81, genres: ['Adventure', 'Drama', 'Ecchi', 'Fantasy'], tags: ['Isekai'], cover: { from: '#2F6E5E', to: '#7EE0C3', accent: '#FFF6D8', motif: 'peaks' }, seed: { title: 'Frieren', score: 9, matched: ['Adventure', 'Fantasy'] } },
  { id: 97986, title: 'Made in Abyss', format: 'TV', year: 2017, episodes: 13, score: 84, genres: ['Adventure', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Sci-Fi'], tags: ['Exploration'], cover: { from: '#5A4A1E', to: '#FFD37A', accent: '#FFFFFF', motif: 'sun' }, platform: 'prime', seed: { title: 'Frieren', score: 9, matched: ['Adventure', 'Fantasy'] } },
  { id: 101348, title: 'Vinland Saga', format: 'TV', year: 2019, episodes: 24, score: 87, genres: ['Action', 'Adventure', 'Drama'], tags: ['Historical'], cover: { from: '#24506E', to: '#9FD8F0', accent: '#FFF6D8', motif: 'wave' }, seed: { title: 'Solo Leveling', score: 8, matched: ['Action', 'Adventure'] } },
  { id: 113415, title: 'Jujutsu Kaisen', format: 'TV', year: 2020, episodes: 24, score: 84, genres: ['Action', 'Drama', 'Supernatural'], tags: ['Shounen'], cover: { from: '#3A2A6E', to: '#B9A4FF', accent: '#FFFFFF', motif: 'bolt' }, seed: { title: 'Dandadan', score: 9, matched: ['Action', 'Supernatural'] } },
  { id: 21507, title: 'Mob Psycho 100', format: 'TV', year: 2016, episodes: 12, score: 84, genres: ['Action', 'Comedy', 'Drama', 'Psychological', 'Slice of Life', 'Supernatural'], tags: ['Super Power'], cover: { from: '#6E2A4A', to: '#FF8FB8', accent: '#FFF6D8', motif: 'rings' }, seed: { title: 'Dandadan', score: 9, matched: ['Comedy', 'Supernatural'] } },
  { id: 21827, title: 'Violet Evergarden', format: 'TV', year: 2018, episodes: 13, score: 85, genres: ['Drama', 'Fantasy', 'Slice of Life'], tags: ['Iyashikei'], cover: { from: '#24506E', to: '#FF8FB8', accent: '#FFF6D8', motif: 'moon' }, platform: 'netflix', seed: { title: 'Frieren', score: 9, matched: ['Drama', 'Fantasy'] } },
  { id: 21355, title: 'Re:ZERO -Starting Life in Another World-', format: 'TV', year: 2016, episodes: 25, score: 81, genres: ['Action', 'Adventure', 'Drama', 'Fantasy', 'Psychological', 'Romance', 'Thriller'], tags: ['Time Loop'], cover: { from: '#3A2A6E', to: '#5FE3FF', accent: '#FFFFFF', motif: 'rings' }, seed: { title: 'Solo Leveling', score: 8, matched: ['Fantasy'] } },
  { id: 11061, title: 'Hunter x Hunter (2011)', format: 'TV', year: 2011, episodes: 148, score: 89, genres: ['Action', 'Adventure', 'Fantasy'], tags: ['Shounen'], cover: { from: '#2F6E5E', to: '#FFD37A', accent: '#FFFFFF', motif: 'sun' }, seed: { title: 'Kaiju No. 8', score: 8, matched: ['Action', 'Adventure'] } },
];

/** Démarrage à froid : tops de la saison (sans raison) */
const COLD_SPECS: readonly RecoSpec[] = RECO_SPECS.slice(2).map((spec) => ({ ...spec, seed: undefined }));

function recoItem(spec: RecoSpec, rank: number): RecoItem {
  const reason = spec.seed ? { seedId: SERIES[0].id, seedTitle: spec.seed.title, seedScore: spec.seed.score, rated: true, matched: spec.seed.matched } : null;
  return {
    card: {
      id: spec.id,
      idMal: spec.id,
      title: spec.title,
      format: spec.format,
      year: spec.year,
      episodes: spec.episodes,
      averageScore: spec.score,
      genres: spec.genres,
      tags: spec.tags,
      coverUrl: coverUrl(spec.cover, spec.id),
      coverLarge: coverUrl(spec.cover, spec.id),
      color: null,
      bannerUrl: bannerUrl(spec.cover, spec.id),
      siteUrl: `https://anilist.co/anime/${spec.id}`,
      platforms: [spec.platform === undefined ? { platform: 'crunchyroll', url: `https://www.crunchyroll.com/series/DEMO${spec.id}` } : { platform: spec.platform, url: `https://www.${spec.platform === 'prime' ? 'primevideo' : spec.platform}.com/DEMO${spec.id}` }],
    },
    score: 10 - rank,
    reason,
  };
}

/** Lot de suggestions de la démo (8 fiches ; `cold` : 6 tops de saison, sans raison) */
export function recoBatch(cold: boolean, now: number): RecoBatch {
  const specs = cold ? COLD_SPECS : RECO_SPECS;
  return { items: specs.map(recoItem), computedAt: now, seedCount: cold ? 0 : 5, cold };
}

/** Messages des suggestions (`cold` : démarrage à froid) ; le lot est identique à chaque demande, les écarts et ajouts sont acceptés sans effet */
export function recoHandlers(cold: boolean, now: number): Record<string, (payload: unknown) => unknown> {
  return {
    GET_RECOMMENDATIONS: (): RecoResult => ({ ok: true, batch: recoBatch(cold, now), malOnly: false }),
    UPDATE_RECOMMENDATION: () => true,
    RESTORE_RECOMMENDATIONS: () => true,
  };
}

// ─── « Stats » : statistiques des profils et historique d'activité ────────────

/** Profil AniList de démo, cohérent avec les totaux du menu du compte (142 animes, dont les 6 séries « En cours ») */
const ANILIST_PROFILE: ProfileStats = {
  scoreFormat: 'POINT_10',
  meanScore100: 78,
  statuses: [
    { status: 'CURRENT', count: 6 },
    { status: 'COMPLETED', count: 98 },
    { status: 'PAUSED', count: 5 },
    { status: 'DROPPED', count: 4 },
    { status: 'PLANNING', count: 29 },
  ],
  formats: [
    { format: 'TV', count: 109 },
    { format: 'MOVIE', count: 17 },
    { format: 'ONA', count: 8 },
    { format: 'OVA', count: 5 },
    { format: 'SPECIAL', count: 3 },
  ],
  genres: [
    { genre: 'Action', count: 78, meanScore100: 77 },
    { genre: 'Fantasy', count: 61, meanScore100: 81 },
    { genre: 'Adventure', count: 49, meanScore100: 80 },
    { genre: 'Comedy', count: 44, meanScore100: 74 },
    { genre: 'Drama', count: 39, meanScore100: 82 },
    { genre: 'Supernatural', count: 27, meanScore100: 76 },
  ],
  scores: [1, 2, 4, 9, 21, 33, 24, 11].map((count, i) => ({ score: i + 3, count })),
  studios: [
    { name: 'MAPPA', count: 11 },
    { name: 'Madhouse', count: 9 },
    { name: 'Bones', count: 8 },
    { name: 'Wit Studio', count: 7 },
    { name: 'Science SARU', count: 5 },
  ],
  decades: [
    { decade: 2000, count: 9 },
    { decade: 2010, count: 58 },
    { decade: 2020, count: 75 },
  ],
  rewatched: null,
};

/** MyAnimeList : statuts, moyenne et revisionnages seulement (139 animes) */
const MAL_PROFILE: ProfileStats = {
  ...ANILIST_PROFILE,
  meanScore100: 79,
  statuses: [
    { status: 'CURRENT', count: 6 },
    { status: 'COMPLETED', count: 96 },
    { status: 'PAUSED', count: 5 },
    { status: 'DROPPED', count: 4 },
    { status: 'PLANNING', count: 28 },
  ],
  formats: [],
  genres: [],
  scores: [],
  studios: [],
  decades: [],
  rewatched: 6,
};

/** Épisodes synchronisés des 30 derniers jours (le plus ancien d'abord), 24 min chacun, et quelques mois plus anciens */
const ACTIVITY_30D = [2, 0, 1, 3, 0, 2, 4, 1, 0, 2, 3, 0, 1, 5, 2, 0, 1, 3, 2, 0, 4, 2, 1, 0, 3, 2, 0, 1, 3, 2];

function activityDemo(now: number, anilistId: number, malId: number): ActivityHistory {
  const today = new Date(now);
  const days: Record<string, ActivityDay> = {};
  ACTIVITY_30D.forEach((episodes, i) => {
    if (episodes > 0) days[dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29 + i))] = [episodes, episodes * 24];
  });
  [14, 22, 9, 17].forEach((episodes, i) => {
    days[dateKey(new Date(today.getFullYear(), today.getMonth() - 2 - i, 12))] = [episodes, episodes * 24];
  });
  return { anilist: { accountId: anilistId, days }, mal: { accountId: malId, days } };
}

export function demoChrome(locale: Locale, scenario: Scenario, now: number = Date.now()): ChromeMockOptions {
  // Statistiques du menu du compte (maquette MenuCompte : 142 animes, 3 210 épisodes, 54 jours)
  // « Stats » : statistiques détaillées des profils, lus il y a 10 min (aucune relecture à l'ouverture)
  const stats = scenario === 'stats';
  const anilistViewer: AniListViewer = { id: 1000001, name: 'Kai_fan', siteUrl: 'https://anilist.co/user/Kai_fan', avatarUrl: avatarUrl('K', '#FF8FB8', '#B9A4FF'), stats: { animeCount: 142, episodes: 3210, days: 54.3 }, ...(stats ? { profile: ANILIST_PROFILE } : {}) };
  const malViewer: MalViewer = { id: 2000002, name: 'Kai_fan', pictureUrl: avatarUrl('K', '#7EE0C3', '#5FE3FF'), stats: { animeCount: 139, episodes: 3164, days: 53.1 }, ...(stats ? { profile: MAL_PROFILE } : {}) };
  // « Synchro cette semaine » : 9 épisodes vers chaque service (sessions de démo, génération 0)
  const weekStart = currentWeekStart(now);
  const settings: SyncSettings = {
    autoSync: true,
    completionTrigger: 'credits',
    completionPercentage: 85,
    notificationLevel: 'detailed',
    preferredPlayer: 'crunchyroll',
    entryService: 'anilist',
    ratingPrompt: true,
    catchUpBadge: true,
    airingAlerts: true,
    airingDelayHours: 0,
    language: locale,
    platformOffsets: { crunchyroll: 60, adn: 60, netflix: 60, disney: 60, prime: 60 },
    seriesOffsets: {},
    panelDefaultTab: 'last',
    panelLiveProgress: true,
    dormantAfterDays: 30,
    sequelAlerts: true,
    sequelNotifications: true,
  };
  const airing: AiringCheckResult = { checkedAt: now - 12 * MIN, notified: 1, skipped: null, error: null };
  // « Stats » : séries à jour (rien à rattraper), l'activité, les totaux et les statuts tiennent sans défilement
  const caughtUp = (list: WatchingList): WatchingList => (stats ? { ...list, entries: list.entries.map((e) => ({ ...e, progress: e.nextEpisode ? e.nextEpisode.episode - 1 : (e.totalEpisodes ?? e.progress) })) } : list);
  const lists = { anilist: caughtUp(watchingList('anilist', now)), mal: caughtUp(watchingList('mal', now)) };
  const far = now + 30 * DAY;

  return {
    locale,
    version: VERSION,
    storage: {
      settings,
      anilistToken: { accessToken: 'demo', expiresAt: far },
      anilistViewer,
      malToken: { accessToken: 'demo', refreshToken: 'demo', expiresAt: far },
      malViewer,
      watchingCache: lists,
      popupPrefs: { source: 'anilist', sort: 'next-episode' },
      // La carte « À vérifier » n'apparaît que sur l'écran Activité (badge cohérent avec la capture)
      pendingReviews: scenario === 'activity' ? [review(locale, now)] : [],
      recentSyncs: recentSyncs(now),
      [STORAGE_KEYS.weeklySyncs]: { anilist: { weekStart, count: 9, epoch: 0 }, mal: { weekStart, count: 9, epoch: 0 } },
      mediaMappings: mappings(),
      excludedSeries: [],
      syncQueue: [],
      pendingRatings: [],
      airingLastResult: airing,
      [STORAGE_KEYS.sequelsState]: sequelsDemo(now),
      ...(scenario === 'compare' ? { [STORAGE_KEYS.compareLast]: comparison(now) } : {}),
      ...(stats ? { [STORAGE_KEYS.anilistViewerAt]: now - 10 * MIN, [STORAGE_KEYS.malViewerAt]: now - 10 * MIN, [STORAGE_KEYS.activityHistory]: activityDemo(now, anilistViewer.id, malViewer.id) } : {}),
    },
    // Content script de l'onglet actif : page série Crunchyroll (scénario « page » seulement)
    tabMessage: (message) =>
      scenario === 'page' && typeof message === 'object' && message !== null && 'type' in message && message.type === 'GET_PAGE_MEDIA' ? PAGE_INFO : undefined,
    handlers: {
      GET_VIEWER: () => ({ ok: true, data: anilistViewer }),
      GET_MAL_VIEWER: () => ({ ok: true, data: malViewer }),
      GET_WATCHING: (payload) => {
        const service: TrackerId = typeof payload === 'object' && payload !== null && 'service' in payload && payload.service === 'mal' ? 'mal' : 'anilist';
        return { ok: true, data: lists[service] };
      },
      CHECK_AIRING: () => airing,
      UPDATE_SEQUELS: updateSequelsDemo,
      // Revérification des suites affichées : aucune n'est dans une liste dans la démo
      CHECK_SHOWN_SEQUELS: () => null,
      SEARCH_ANIME: () => ({ ok: true, data: candidates() }),
      RESOLVE_PAGE_MEDIA: () => ({ ok: true, data: pageView() }),
      COMPARE_LISTS: () => ({ ok: true, data: comparison(now) }),
      // Amis AniList : aucun par défaut (bloc masqué) ; `friends=on|error|hang` des pages de test
      GET_ANILIST_FRIENDS: () => ({ status: 'none' }),
      // Suggestions « Découvrir » ; `reco=cold` des pages de test : démarrage à froid
      ...recoHandlers(false, now),
    },
  };
}
