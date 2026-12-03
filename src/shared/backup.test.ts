import { describe, expect, it } from 'vitest';
import { getLocale, setLocale } from '../i18n';
import {
  BACKUP_FORMAT,
  BACKUP_MAX_BYTES,
  BACKUP_STORAGE_KEYS,
  BACKUP_VERSION,
  backupFileName,
  bindBackupToSession,
  buildBackup,
  mergeBackup,
  parseBackup,
  sectionsFromStorage,
  summarizeBackup,
  type BackupData,
} from './backup';
import type { PendingRating } from './engagement.types';
import type { EpisodeInfo } from './episode.types';
import type { ExcludedSeries } from './exclusions';
import type { PendingReview, RecentSync } from './review.types';
import { DEFAULT_SETTINGS } from './settings';
import { MAX_RECENT_SYNCS } from '../browser/storage/reviews';
import type { MediaMapping } from './sync.types';

const NOW = new Date('2026-10-01T12:00:00.000Z');

const episode: EpisodeInfo = {
  platform: 'crunchyroll',
  episodeId: 'E1',
  seriesId: 'S1',
  seriesSlug: null,
  animeTitle: 'Frieren',
  seasonNumber: 1,
  seasonTitle: null,
  seasonEpisodeNumber: 3,
  displayedEpisodeNumber: 3,
  episodeTitle: null,
  url: 'https://www.crunchyroll.com/watch/E1',
};

const mapping = (mediaId: number): MediaMapping => ({ mediaId, numbering: 'displayed', offset: 0, episodes: 12 });
/** Clé au format de mappingKey */
const KEY = 'crunchyroll:GG5H5XQX4:s1';
const review = (key: string, createdAt: number): PendingReview => ({ key, episode, reason: 'r', suggestion: null, candidates: [], previous: null, createdAt });
const recent = (key: string, syncedAt: number): RecentSync => ({ key, episode, mediaId: 1, mediaTitle: 'T', progress: 3, syncedAt });
const exclusion = (id: string, mediaId: number | null = null): ExcludedSeries => ({ id, platformKey: id.startsWith('anilist:') ? null : id, mediaId, label: id, excludedAt: 1 });
const rating = (mediaId: number, completedAt: number): PendingRating => ({ id: `anilist:${mediaId}`, mediaId, malId: null, title: 'T', coverUrl: null, completedAt });

const emptyData = (): BackupData => ({
  settings: DEFAULT_SETTINGS,
  mediaMappings: {},
  pendingReviews: [],
  recentSyncs: [],
  excludedSeries: [],
  pendingRatings: [],
  rewatchDeclined: {},
  recoDismissed: [],
  activityHistory: {},
});

function fileText(data: unknown, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: NOW.toISOString(), appVersion: '1.7.0', data, ...overrides });
}

describe('BACKUP_STORAGE_KEYS', () => {
  it('ne contient que les 9 clés sauvegardables (jamais les tokens ni les caches)', () => {
    expect(Object.values(BACKUP_STORAGE_KEYS).sort()).toEqual(
      ['excludedSeries', 'mediaMappings', 'pendingRatings', 'pendingReviews', 'recentSyncs', 'reco:dismissed', 'rewatchDeclined', 'settings', 'stats:activityHistory'].sort(),
    );
  });

  it('sectionsFromStorage ignore les clés non sauvegardées', () => {
    const sealed = { v: 1, iv: 'secret', data: 'secret', expiresAt: 1 };
    const sections = sectionsFromStorage({ anilistToken: sealed, malToken: { accessToken: 'secret' }, watchingCache: {}, settings: { autoSync: false } });
    expect(JSON.stringify(sections)).not.toContain('secret');
    expect(sections.settings).toEqual({ autoSync: false });
  });
});

describe('buildBackup', () => {
  it('conserve le seuil des séries en sommeil (Jamais compris)', () => {
    expect(buildBackup({ settings: { dormantAfterDays: null } }, '2.5.0', NOW).data.settings?.dormantAfterDays).toBeNull();
    expect(buildBackup({ settings: { dormantAfterDays: 60 } }, '2.5.0', NOW).data.settings?.dormantAfterDays).toBe(60);
  });

  it('produit l’en-tête et normalise les sections', () => {
    const backup = buildBackup(
      {
        settings: { autoSync: false, completionPercentage: 200 },
        mediaMappings: { a: mapping(1), b: { mediaId: 'x' } },
        pendingReviews: [review('k1', 1), 'junk'],
        recentSyncs: [recent('k1', 1)],
        excludedSeries: [exclusion('adn:1'), { id: 3 }],
        pendingRatings: [rating(5, 1), { ...rating(6, 1), id: 'anilist:999' }],
        rewatchDeclined: { 'anilist:1': 10, 'anilist:2': 'x' },
      },
      '1.7.0',
      NOW,
    );
    expect(backup).toMatchObject({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: NOW.toISOString(), appVersion: '1.7.0' });
    expect(backup.data.settings).toEqual({ ...DEFAULT_SETTINGS, autoSync: false, completionPercentage: 98 });
    expect(Object.keys(backup.data.mediaMappings)).toEqual(['a']);
    expect(backup.data.pendingReviews).toHaveLength(1);
    expect(backup.data.excludedSeries).toHaveLength(1);
    expect(backup.data.pendingRatings.map((r) => r.mediaId)).toEqual([5]);
    expect(backup.data.rewatchDeclined).toEqual({ 'anilist:1': 10 });
  });

  it('stockage vide : réglages par défaut et sections vides', () => {
    expect(buildBackup({}, '1.7.0', NOW).data).toEqual(emptyData());
  });

  it('trie les dernières synchros et les borne au maximum', () => {
    const syncs = Array.from({ length: 8 }, (_, i) => recent(`k${i}`, i));
    const { data } = buildBackup({ recentSyncs: syncs }, '1', NOW);
    expect(data.recentSyncs).toHaveLength(MAX_RECENT_SYNCS);
    expect(data.recentSyncs[0]?.syncedAt).toBe(7);
  });
});

describe('parseBackup', () => {
  it('relit une sauvegarde exportée à l’identique, correspondances marquées « à revérifier »', () => {
    const backup = buildBackup({ mediaMappings: { [KEY]: mapping(1) }, recentSyncs: [recent('k', 1)] }, '1.7.0', NOW);
    const result = parseBackup(JSON.stringify(backup));
    const expected = { ...backup, data: { ...backup.data, mediaMappings: { [KEY]: { ...mapping(1), unverified: true } } } };
    expect(result).toEqual({ ok: true, data: { backup: expected, invalidCount: 0, missing: [] } });
  });

  it('origine des correspondances (`learned`, `chosen`) acceptée puis retirée : importées d’origine inconnue', () => {
    const backup = buildBackup({ mediaMappings: { [KEY]: { ...mapping(1), learned: true }, 'crunchyroll:GRMG8ZQZR:s3': { ...mapping(2), chosen: true } } }, '2.4.0', NOW);
    const result = parseBackup(JSON.stringify(backup));
    expect(result.ok && result.data.backup.data.mediaMappings).toEqual({ [KEY]: { ...mapping(1), unverified: true }, 'crunchyroll:GRMG8ZQZR:s3': { ...mapping(2), unverified: true } });
    expect(result.ok && result.data.invalidCount).toBe(0);
  });

  it('rejette les correspondances suspectes : mediaId non entier ou négatif, décalage absurde, clé hors format (BAK-02)', () => {
    const result = parseBackup(
      fileText({
        mediaMappings: {
          [KEY]: mapping(1),
          'crunchyroll:GRMG8ZQZR:s1': { ...mapping(2), mediaId: 1.5 },
          'crunchyroll:GRMG8ZQZR:s2': { ...mapping(3), mediaId: -3 },
          'crunchyroll:GRMG8ZQZR:s0': { mediaId: 21, numbering: 'displayed', offset: -500, episodes: null },
          'crunchyroll:GRMG8ZQZR:s3': { ...mapping(4), offset: 2.5 },
          'crunchyroll:GRMG8ZQZR:s4': { ...mapping(5), episodes: 0 },
          'hidive:X:s1': mapping(6),
          'crunchyroll:GRMG8ZQZR': mapping(7),
          a: mapping(8),
        },
      }),
    );
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.data.backup.data.mediaMappings)).toEqual([KEY]);
    expect(result.data.invalidCount).toBe(8);
  });

  it('accepte les décalages réels (numérotation absolue, seconde partie numérotée depuis 1)', () => {
    const result = parseBackup(fileText({ mediaMappings: { 'crunchyroll:GRMG8ZQZR:s24': { ...mapping(21), offset: 1155 }, 'adn:1311:s2': { ...mapping(3), offset: -12 } } }));
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.data.backup.data.mediaMappings)).toHaveLength(2);
  });

  it('rejette un JSON invalide', () => {
    expect(parseBackup('{oops')).toMatchObject({ ok: false, code: 'INVALID_JSON' });
  });

  it('rejette un fichier trop volumineux', () => {
    expect(parseBackup(' '.repeat(BACKUP_MAX_BYTES + 1))).toMatchObject({ ok: false, code: 'TOO_LARGE' });
  });

  it('rejette un format inconnu', () => {
    expect(parseBackup('[]')).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(parseBackup('null')).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(parseBackup(fileText({}, { format: 'autre' }))).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
  });

  it('rejette une version non prise en charge', () => {
    expect(parseBackup(fileText({}, { version: 2 }))).toMatchObject({ ok: false, code: 'UNSUPPORTED_VERSION' });
    expect(parseBackup(fileText({}, { version: '1' }))).toMatchObject({ ok: false, code: 'UNSUPPORTED_VERSION' });
  });

  it('rejette un en-tête incomplet', () => {
    expect(parseBackup(fileText({}, { exportedAt: 'hier' }))).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(parseBackup(fileText({}, { appVersion: 3 }))).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(parseBackup(fileText([]))).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
    expect(parseBackup(fileText('x'))).toMatchObject({ ok: false, code: 'INVALID_FORMAT' });
  });

  it('ignore et compte les éléments invalides', () => {
    const result = parseBackup(
      fileText({
        settings: 'nope',
        mediaMappings: { [KEY]: mapping(1), 'adn:1:s1': null },
        pendingReviews: [review('k', 1), { key: 'k2' }],
        recentSyncs: 'nope',
        excludedSeries: [exclusion('adn:1'), exclusion('adn:1')],
        pendingRatings: [rating(1, 1), { ...rating(2, 1), coverUrl: 4 }],
        rewatchDeclined: { 'anilist:1': 5, 'anilist:2': null },
      }),
    );
    if (!result.ok) throw new Error(result.message);
    // settings + mapping b + review k2 + recentSyncs + rating 2 + decline 2 (doublon d'exclusion : ignoré sans être compté)
    expect(result.data.invalidCount).toBe(6);
    expect(result.data.backup.data.settings).toBeNull();
    expect(summarizeBackup(result.data.backup)).toEqual({
      settings: false,
      mediaMappings: 1,
      pendingReviews: 1,
      recentSyncs: 0,
      excludedSeries: 1,
      pendingRatings: 1,
      rewatchDeclined: 1,
    });
  });

  it('une carte de correction importée devient une vérification simple (previous → null, épisode mis de côté retiré)', () => {
    const correction: PendingReview = { ...review('k', 1), previous: { mediaId: 1, title: 'T', progress: 3 } };
    const withDeferred: PendingReview = { ...correction, deferred: { episode, epochs: { anilist: 2 } } };
    const result = parseBackup(fileText({ pendingReviews: [withDeferred] }));
    if (!result.ok) throw new Error(result.message);
    expect(result.data.invalidCount).toBe(0);
    expect(result.data.backup.data.pendingReviews).toEqual([{ ...correction, previous: null }]);
  });

  it('affiche hors de la liste des hôtes d’images : rejetée (null, affiche de remplacement), élément conservé (SEC-02)', () => {
    const tracker = 'http://tracker.example/p?id=victime';
    const lookalike = 'https://s4.anilist.co.tracker.example/x.jpg';
    const safe = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/x.jpg';
    const candidate = { id: 1, title: 'T', format: null, episodes: null, year: null, coverUrl: lookalike };
    const result = parseBackup(
      fileText({
        pendingRatings: [{ ...rating(1, 2), coverUrl: tracker }, { ...rating(2, 1), coverUrl: safe }],
        pendingReviews: [{ ...review('k', 1), candidates: [candidate, { ...candidate, id: 2, coverUrl: safe }] }],
      }),
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.data.invalidCount).toBe(0);
    expect(result.data.backup.data.pendingRatings.map((r) => r.coverUrl)).toEqual([null, safe]);
    expect(result.data.backup.data.pendingReviews[0]?.candidates.map((c) => c.coverUrl)).toEqual([null, safe]);
    expect(JSON.stringify(result.data.backup)).not.toContain('tracker.example');
  });

  it('sections absentes : vides, sans erreur', () => {
    const result = parseBackup(fileText({}));
    // Sections absentes listées (réglages à part, `settings: null`) : l'import garde les données actuelles (STO-02)
    const missing = ['mediaMappings', 'pendingReviews', 'recentSyncs', 'excludedSeries', 'pendingRatings', 'rewatchDeclined', 'recoDismissed', 'activityHistory'];
    expect(result).toEqual({ ok: true, data: { backup: expect.objectContaining({ data: { ...emptyData(), settings: null } }), invalidCount: 0, missing } });
  });

  it('traite une clé "__proto__" comme une donnée (refusée comme clé de correspondance)', () => {
    const result = parseBackup(
      fileText({
        mediaMappings: JSON.parse('{"__proto__": {"mediaId": 1, "numbering": "season", "offset": 0, "episodes": null}}'),
        rewatchDeclined: JSON.parse('{"__proto__": 5}'),
      }),
    );
    if (!result.ok) throw new Error(result.message);
    expect(Object.hasOwn(result.data.backup.data.mediaMappings, '__proto__')).toBe(false);
    expect(Object.getPrototypeOf(result.data.backup.data.mediaMappings)).toBe(Object.prototype);
    expect(Object.hasOwn(result.data.backup.data.rewatchDeclined, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(result.data.backup.data.rewatchDeclined)).toBe(Object.prototype);
  });

  it('normalise les réglages importés', () => {
    const result = parseBackup(fileText({ settings: { autoSync: false, notificationLevel: 'bogus' } }));
    if (!result.ok) throw new Error(result.message);
    expect(result.data.backup.data.settings).toEqual({ ...DEFAULT_SETTINGS, autoSync: false });
  });

  it('dernières synchros : fiche MyAnimeList facultative (entrées antérieures sans le champ acceptées), type invalide rejeté', () => {
    const result = parseBackup(fileText({ recentSyncs: [recent('old', 1), { ...recent('mal', 2), malId: 52991 }, { ...recent('none', 3), malId: null }, { ...recent('bad', 4), malId: 'x' }] }));
    if (!result.ok) throw new Error(result.message);
    const syncs = result.data.backup.data.recentSyncs;
    expect(syncs.map((s) => s.key).sort()).toEqual(['mal', 'none', 'old']);
    expect(syncs.find((s) => s.key === 'mal')?.malId).toBe(52991);
    expect(syncs.find((s) => s.key === 'none')?.malId).toBeNull();
    expect(syncs.find((s) => s.key === 'old')).not.toHaveProperty('malId');
  });

  it('fiche ouverte par défaut : MyAnimeList conservée, valeur inconnue ou absente (sauvegarde antérieure) → AniList', () => {
    const kept = parseBackup(fileText({ settings: { entryService: 'mal' } }));
    if (!kept.ok) throw new Error(kept.message);
    expect(kept.data.backup.data.settings?.entryService).toBe('mal');
    const invalid = parseBackup(fileText({ settings: { entryService: 'kitsu' } }));
    if (!invalid.ok) throw new Error(invalid.message);
    expect(invalid.data.backup.data.settings?.entryService).toBe('anilist');
    const legacy = parseBackup(fileText({ settings: { autoSync: false } }));
    if (!legacy.ok) throw new Error(legacy.message);
    expect(legacy.data.backup.data.settings?.entryService).toBe('anilist');
  });

  it('sauvegarde 2.4.x, alertes de sortie coupées, sans sequelAlerts : alertes de suite coupées (TERMS-02)', () => {
    const quiet = parseBackup(fileText({ settings: { airingAlerts: false } }, { appVersion: '2.4.1' }));
    if (!quiet.ok) throw new Error(quiet.message);
    expect(quiet.data.backup.data.settings).toMatchObject({ airingAlerts: false, sequelAlerts: false });
    // Alertes de sortie actives, ou choix explicite enregistré : inchangé
    const loud = parseBackup(fileText({ settings: { airingAlerts: true } }, { appVersion: '2.4.1' }));
    if (!loud.ok) throw new Error(loud.message);
    expect(loud.data.backup.data.settings?.sequelAlerts).toBe(true);
    const chosen = parseBackup(fileText({ settings: { airingAlerts: false, sequelAlerts: true } }));
    if (!chosen.ok) throw new Error(chosen.message);
    expect(chosen.data.backup.data.settings?.sequelAlerts).toBe(true);
  });

  it('export : le réglage part avec les autres', () => {
    expect(buildBackup({ settings: { ...DEFAULT_SETTINGS, entryService: 'mal' } }, '2.2.0', NOW).data.settings?.entryService).toBe('mal');
  });
});

describe('mergeBackup', () => {
  const current: BackupData = {
    ...emptyData(),
    settings: { ...DEFAULT_SETTINGS, autoSync: false },
    mediaMappings: { a: mapping(1), b: mapping(2) },
    pendingReviews: [review('r1', 5)],
    recentSyncs: [recent('s1', 10), recent('s2', 1)],
    excludedSeries: [exclusion('adn:1')],
    pendingRatings: [rating(1, 5)],
    rewatchDeclined: { 'anilist:1': 100, 'anilist:2': 50 },
  };
  const incoming: BackupData = {
    ...emptyData(),
    settings: { ...DEFAULT_SETTINGS, completionPercentage: 75 },
    mediaMappings: { a: mapping(99), c: mapping(3) },
    pendingReviews: [review('r1', 9), review('r2', 7)],
    recentSyncs: [recent('s1', 99), recent('s3', 5), recent('s4', 4), recent('s5', 3), recent('s6', 2)],
    excludedSeries: [{ ...exclusion('adn:1'), label: 'autre' }, exclusion('anilist:7', 7)],
    pendingRatings: [rating(1, 99), rating(2, 1)],
    rewatchDeclined: { 'anilist:1': 10, 'anilist:2': 80, 'anilist:3': 1 },
  };

  it('replace : les données importées remplacent tout', () => {
    expect(mergeBackup(current, incoming, 'replace', true)).toEqual(incoming);
  });

  it('replace sans les réglages : conserve les réglages actuels', () => {
    expect(mergeBackup(current, incoming, 'replace', false)).toEqual({ ...incoming, settings: current.settings });
  });

  it('merge : l’existant l’emporte en cas de conflit', () => {
    const merged = mergeBackup(current, incoming, 'merge');
    expect(merged.settings).toEqual(current.settings);
    expect(merged.mediaMappings).toEqual({ a: mapping(1), b: mapping(2), c: mapping(3) });
    expect(merged.pendingReviews.map((r) => [r.key, r.createdAt])).toEqual([
      ['r2', 7],
      ['r1', 5],
    ]);
    expect(merged.excludedSeries).toEqual([exclusion('adn:1'), { ...exclusion('anilist:7', 7) }]);
    expect(merged.pendingRatings.map((r) => [r.id, r.completedAt])).toEqual([
      ['anilist:1', 5],
      ['anilist:2', 1],
    ]);
    expect(merged.rewatchDeclined).toEqual({ 'anilist:1': 100, 'anilist:2': 80, 'anilist:3': 1 });
  });

  it('merge : dernières synchros triées et bornées', () => {
    const merged = mergeBackup(current, incoming, 'merge');
    expect(merged.recentSyncs.map((s) => [s.key, s.syncedAt])).toEqual([
      ['s1', 10],
      ['s3', 5],
      ['s4', 4],
      ['s5', 3],
      ['s6', 2],
    ]);
  });

  it('merge avec les réglages : reprend les réglages importés', () => {
    expect(mergeBackup(current, incoming, 'merge', true).settings).toEqual(incoming.settings);
  });

  it('réglages absents du fichier : conserve les actuels même si demandés', () => {
    expect(mergeBackup(current, { ...incoming, settings: null }, 'replace', true).settings).toEqual(current.settings);
  });

  it('merge : une exclusion qui partage la fiche AniList complète l’existante', () => {
    const cur: BackupData = { ...emptyData(), excludedSeries: [{ id: 'anilist:7', platformKey: null, mediaId: 7, label: 'X', excludedAt: 1 }] };
    const inc: BackupData = { ...emptyData(), excludedSeries: [{ id: 'adn:9', platformKey: 'adn:9', mediaId: 7, label: 'X', excludedAt: 2 }] };
    expect(mergeBackup(cur, inc, 'merge').excludedSeries).toEqual([{ id: 'anilist:7', platformKey: 'adn:9', mediaId: 7, label: 'X', excludedAt: 1 }]);
  });

  it('IMP-01 : merge garde une correction en attente (et son épisode mis de côté) face à 20 cartes plus récentes', () => {
    const correction: PendingReview = { ...review('fix', 1), previous: { mediaId: 1, title: 'T', progress: 3 }, epochs: { anilist: 2 }, deferred: { episode, epochs: { anilist: 2 } } };
    const cur: BackupData = { ...emptyData(), pendingReviews: [correction, review('old', 0)] };
    const inc: BackupData = { ...emptyData(), pendingReviews: Array.from({ length: 20 }, (_, i) => review(`new${i}`, 100 + i)) };
    const merged = mergeBackup(cur, inc, 'merge').pendingReviews;
    expect(merged).toHaveLength(20);
    expect(merged).toContainEqual(correction);
    // Places restantes : les vérifications simples les plus récentes, actuelles ou importées
    expect(merged.filter((r) => r.previous === null).map((r) => r.createdAt)).toEqual(Array.from({ length: 19 }, (_, i) => 119 - i));
  });
});

describe('bindBackupToSession (DATA-01)', () => {
  it('notes et synchros importées rattachées aux sessions ouvertes, celles du fichier ignorées ; vérifications sans session', () => {
    const epochs = { anilist: 4, mal: 1 };
    const data: BackupData = {
      ...emptyData(),
      pendingReviews: [{ ...review('k1', 1), epochs: { anilist: 9 }, deferred: { episode, epochs: { anilist: 9 } } }],
      recentSyncs: [recent('k1', 1), { ...recent('k2', 2), epochs: { anilist: 9 } }],
      pendingRatings: [rating(1, 1)],
    };
    const bound = bindBackupToSession(data, epochs);
    expect(bound.pendingReviews).toEqual([review('k1', 1)]);
    expect(bound.recentSyncs).toEqual([{ ...recent('k1', 1), epochs }, { ...recent('k2', 2), epochs }]);
    expect(bound.pendingRatings).toEqual([{ ...rating(1, 1), epochs }]);
  });

  it('import avant toute connexion : notes et synchros laissées sans session (valent pour les comptes connectés ensuite)', () => {
    const data: BackupData = {
      ...emptyData(),
      recentSyncs: [{ ...recent('k1', 1), epochs: { anilist: 9 } }],
      pendingRatings: [{ ...rating(1, 1), epochs: { mal: 3 } }],
    };
    const bound = bindBackupToSession(data, {});
    expect(bound.recentSyncs).toEqual([recent('k1', 1)]);
    expect(bound.pendingRatings).toEqual([rating(1, 1)]);
    expect(bound.pendingRatings[0]).not.toHaveProperty('epochs');
  });
});

describe('backupFileName (BAK-05)', () => {
  it('date locale AAAA-MM-JJ, nom dans la langue de l’interface', () => {
    const initial = getLocale();
    try {
      const date = new Date(2026, 0, 5, 23, 59);
      setLocale('fr');
      expect(backupFileName(date)).toBe('synckai-sauvegarde-2026-01-05.json');
      setLocale('en');
      expect(backupFileName(date)).toBe('synckai-backup-2026-01-05.json');
      setLocale('de');
      expect(backupFileName(date)).toBe('synckai-sicherung-2026-01-05.json');
    } finally {
      setLocale(initial);
    }
  });
});

describe('sauvegarde › recoDismissed (suggestions écartées)', () => {
  const parse = (data: Record<string, unknown>): BackupData => {
    const result = parseBackup(fileText(data));
    if (!result.ok) throw new Error(result.message);
    return result.data.backup.data;
  };

  it('aller-retour : la liste du stockage est exportée puis relue', () => {
    expect(BACKUP_STORAGE_KEYS.recoDismissed).toBe('reco:dismissed');
    const backup = buildBackup({ recoDismissed: [3, 1, 2] }, '2.7.0', NOW);
    expect(backup.data.recoDismissed).toEqual([3, 1, 2]);
    expect(parse(backup.data as unknown as Record<string, unknown>).recoDismissed).toEqual([3, 1, 2]);
    expect(sectionsFromStorage({ 'reco:dismissed': [5] }).recoDismissed).toEqual([5]);
  });

  it('une sauvegarde sans la section se restaure (liste vide)', () => {
    expect(parse({ settings: DEFAULT_SETTINGS }).recoDismissed).toEqual([]);
  });

  it('entrées invalides retirées et comptées, doublons ignorés, 500 au plus', () => {
    const result = parseBackup(fileText({ recoDismissed: [1, 1, 0, -2, 1.5, '7', null, 2] }));
    if (!result.ok) throw new Error(result.message);
    expect(result.data.backup.data.recoDismissed).toEqual([1, 2]);
    expect(result.data.invalidCount).toBe(5);
    const many = parse({ recoDismissed: Array.from({ length: 600 }, (_, i) => i + 1) }).recoDismissed;
    expect(many).toHaveLength(500);
    expect(many.at(-1)).toBe(600);
    expect(parseBackup(fileText({ recoDismissed: 'nope' })).ok && true).toBe(true);
  });

  it('remplacement : la liste importée remplace ; fusion : union', () => {
    const current = { ...emptyData(), recoDismissed: [1, 2] };
    const incoming = { ...emptyData(), recoDismissed: [2, 3] };
    expect(mergeBackup(current, incoming, 'replace').recoDismissed).toEqual([2, 3]);
    expect(mergeBackup(current, incoming, 'merge').recoDismissed).toEqual([1, 2, 3]);
  });
});

describe('sauvegarde › activityHistory (historique d’activité, écran Stats)', () => {
  const parse = (data: Record<string, unknown>): { data: BackupData; invalid: number } => {
    const result = parseBackup(fileText(data));
    if (!result.ok) throw new Error(result.message);
    return { data: result.data.backup.data, invalid: result.data.invalidCount };
  };
  // Identifiants de compte fictifs
  const history = { anilist: { accountId: 7, days: { '2026-10-14': [2, 48], '2026-10-15': [1, 24] } } } as const;

  it('activityHistory : aller-retour, section absente = vide, invalides comptés, fusion par compte', () => {
    expect(BACKUP_STORAGE_KEYS.activityHistory).toBe('stats:activityHistory');
    const backup = buildBackup(sectionsFromStorage({ 'stats:activityHistory': history }), '2.5.0', NOW);
    expect(backup.data.activityHistory).toEqual(history);
    expect(parse(backup.data as unknown as Record<string, unknown>)).toEqual({ data: expect.objectContaining({ activityHistory: history }), invalid: 0 });
    // Sauvegarde d'une version précédente : section absente, historique vide
    expect(parse({ settings: DEFAULT_SETTINGS }).data.activityHistory).toEqual({});
    // Part et jour illisibles : ignorés et comptés
    const invalid = parse({ activityHistory: { anilist: { accountId: 7, days: { '2026-10-15': [1, 24], 'demain': [1, 1] } }, mal: { accountId: 'x', days: {} } } });
    expect(invalid).toEqual({ data: expect.objectContaining({ activityHistory: { anilist: { accountId: 7, days: { '2026-10-15': [1, 24] } } } }), invalid: 2 });
    // Fusion : même compte, maximum par jour ; autre compte, l'existant l'emporte ; remplacement : l'entrant
    const current: BackupData = { ...emptyData(), activityHistory: { anilist: { accountId: 7, days: { '2026-10-15': [3, 10] } }, mal: { accountId: 9, days: { '2026-10-15': [1, 24] } } } };
    const incoming: BackupData = { ...emptyData(), activityHistory: { ...history, mal: { accountId: 4, days: { '2026-10-15': [5, 120] } } } };
    expect(mergeBackup(current, incoming, 'merge').activityHistory).toEqual({
      anilist: { accountId: 7, days: { '2026-10-14': [2, 48], '2026-10-15': [3, 24] } },
      mal: { accountId: 9, days: { '2026-10-15': [1, 24] } },
    });
    expect(mergeBackup(current, incoming, 'replace').activityHistory).toEqual(incoming.activityHistory);
    // Aucune session liée : l'historique porte le compte, pas la génération
    expect(bindBackupToSession(incoming, { anilist: 3 }).activityHistory).toEqual(incoming.activityHistory);
    // Absent de l'aperçu
    expect(summarizeBackup(backup)).not.toHaveProperty('activityHistory');
  });
});
