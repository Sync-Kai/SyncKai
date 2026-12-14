import { describe, expect, it } from 'vitest';
import {
  airedEpisodes,
  choosePlatformLink,
  formatRelativeTime,
  groupWatchingByStatus,
  isWatchingFresh,
  listBadge,
  nextEpisodeBadge,
  pickHeroEntry,
  releaseChip,
  sortWatching,
  withWrittenProgress,
  sortWatchingBy,
  WATCHING_MAX_AGE_MS,
  WATCHING_REVALIDATE_MS,
} from './watching';
import { isWatchingList, isWatchingSort, WATCHING_SORTS, type WatchingEntry } from './watching.types';
import { setLocale } from '../i18n';

// Textes attendus en français
setLocale('fr');

const NOW = Date.UTC(2026, 9, 1, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function entry(overrides: Partial<WatchingEntry> = {}): WatchingEntry {
  return {
    mediaId: 1,
    malId: 10,
    title: 'Anime',
    coverUrl: null,
    progress: 0,
    totalEpisodes: null,
    updatedAt: null,
    nextEpisode: null,
    airingStatus: null,
    platforms: [],
    lastSync: null,
    siteUrl: 'https://anilist.co/anime/1',
    ...overrides,
  };
}

describe('airedEpisodes', () => {
  it('déduit les épisodes sortis du prochain épisode annoncé', () => {
    expect(airedEpisodes(entry({ nextEpisode: { episode: 5, airingAt: NOW + DAY }, totalEpisodes: 12 }))).toBe(4);
  });

  it('prend le total pour une série terminée ou annulée', () => {
    expect(airedEpisodes(entry({ airingStatus: 'FINISHED', totalEpisodes: 12 }))).toBe(12);
    expect(airedEpisodes(entry({ airingStatus: 'CANCELLED', totalEpisodes: 3 }))).toBe(3);
  });

  it('retourne null sans information exploitable', () => {
    expect(airedEpisodes(entry({ airingStatus: 'FINISHED', totalEpisodes: null }))).toBeNull();
    expect(airedEpisodes(entry({ airingStatus: 'RELEASING', totalEpisodes: 24 }))).toBeNull();
    expect(airedEpisodes(entry())).toBeNull();
  });
});

describe('releaseChip', () => {
  it('FINISHED et statut inconnu : pas de pastille', () => {
    expect(releaseChip(entry({ airingStatus: 'FINISHED' }))).toBeNull();
    expect(releaseChip(entry({ airingStatus: null }))).toBeNull();
  });

  it('RELEASING, NOT_YET_RELEASED, HIATUS, CANCELLED : eux-mêmes', () => {
    for (const status of ['RELEASING', 'NOT_YET_RELEASED', 'HIATUS', 'CANCELLED'] as const) expect(releaseChip(entry({ airingStatus: status }))).toBe(status);
  });
});

describe('listBadge (ligne 2 de « Mes séries »)', () => {
  it('une série annulée n’affiche plus « Série terminée »', () => {
    expect(nextEpisodeBadge(entry({ airingStatus: 'CANCELLED', totalEpisodes: 3, progress: 3 }), NOW).kind).toBe('finished');
    expect(listBadge(entry({ airingStatus: 'CANCELLED', totalEpisodes: 3, progress: 3 }), NOW)).toBeNull();
  });

  it('en pause sans date : la pastille, pas « Date inconnue »', () => {
    expect(listBadge(entry({ airingStatus: 'HIATUS', totalEpisodes: 12, progress: 4 }), NOW)).toBeNull();
  });

  it('terminée : « Série terminée » reste, sans pastille ; avec des épisodes à voir, « Ép. 27 disponible » reste', () => {
    expect(listBadge(entry({ airingStatus: 'FINISHED', totalEpisodes: 28, progress: 28 }), NOW)).toEqual({ kind: 'finished', label: 'Série terminée' });
    expect(listBadge(entry({ airingStatus: 'FINISHED', totalEpisodes: 28, progress: 26 }), NOW)).toEqual({ kind: 'available', label: 'Ép. 27 disponible' });
  });

  it('prochaine sortie datée ou « bientôt » : conservées malgré la pastille', () => {
    expect(listBadge(entry({ airingStatus: 'HIATUS', progress: 4, nextEpisode: { episode: 5, airingAt: NOW + DAY } }), NOW)?.kind).toBe('upcoming');
  });

  it('diffusion en cours ou statut inconnu : « Date inconnue » conservée', () => {
    expect(listBadge(entry({ airingStatus: null }), NOW)).toEqual({ kind: 'unknown', label: 'Date inconnue' });
    expect(listBadge(entry({ airingStatus: 'RELEASING' }), NOW)?.kind).toBe('upcoming');
  });
});

describe('nextEpisodeBadge', () => {
  it('signale un épisode sorti non vu', () => {
    const e = entry({ progress: 2, nextEpisode: { episode: 5, airingAt: NOW + DAY } });
    expect(nextEpisodeBadge(e, NOW)).toEqual({ kind: 'available', label: 'Ép. 3 disponible' });
  });

  it('signale le prochain épisode d’une série terminée pas finie', () => {
    const e = entry({ progress: 10, airingStatus: 'FINISHED', totalEpisodes: 12 });
    expect(nextEpisodeBadge(e, NOW)).toEqual({ kind: 'available', label: 'Ép. 11 disponible' });
  });

  it('considère comme sorti un épisode annoncé dont l’heure est passée', () => {
    const e = entry({ progress: 4, nextEpisode: { episode: 5, airingAt: NOW - MIN } });
    expect(nextEpisodeBadge(e, NOW)).toEqual({ kind: 'available', label: 'Ép. 5 disponible' });
    expect(nextEpisodeBadge(entry({ progress: 4, nextEpisode: { episode: 5, airingAt: NOW } }), NOW).kind).toBe('available');
  });

  it('affiche un compte à rebours en minutes, heures puis jours', () => {
    const at = (ms: number): string => nextEpisodeBadge(entry({ progress: 4, nextEpisode: { episode: 5, airingAt: NOW + ms } }), NOW).label;
    expect(at(12 * MIN + 30_000)).toBe('Ép. 5 dans 12 min');
    expect(at(10_000)).toBe('Ép. 5 dans 1 min');
    expect(at(HOUR)).toBe('Ép. 5 dans 1 h');
    expect(at(18 * HOUR + 59 * MIN)).toBe('Ép. 5 dans 18 h');
    expect(at(DAY)).toBe('Ép. 5 dans 1 j');
    expect(at(2 * DAY + 23 * HOUR)).toBe('Ép. 5 dans 2 j');
    expect(nextEpisodeBadge(entry({ progress: 4, nextEpisode: { episode: 5, airingAt: NOW + HOUR } }), NOW).kind).toBe('upcoming');
  });

  it('indique une série terminée entièrement vue', () => {
    expect(nextEpisodeBadge(entry({ progress: 12, airingStatus: 'FINISHED', totalEpisodes: 12 }), NOW)).toEqual({
      kind: 'finished',
      label: 'Série terminée',
    });
    expect(nextEpisodeBadge(entry({ airingStatus: 'CANCELLED' }), NOW).kind).toBe('finished');
  });

  it('annonce "Prochain épisode bientôt" pour une série en diffusion sans date à venir', () => {
    const soon = { kind: 'upcoming', label: 'Prochain épisode bientôt' };
    expect(nextEpisodeBadge(entry({ airingStatus: 'RELEASING', progress: 3 }), NOW)).toEqual(soon);
    // Épisode annoncé passé (cache) mais déjà vu
    expect(nextEpisodeBadge(entry({ progress: 5, nextEpisode: { episode: 5, airingAt: NOW - HOUR } }), NOW)).toEqual(soon);
    expect(nextEpisodeBadge(entry({ airingStatus: 'RELEASING', progress: 5, nextEpisode: { episode: 5, airingAt: NOW - HOUR } }), NOW)).toEqual(soon);
  });

  it('retombe sur "Date inconnue" sans information', () => {
    expect(nextEpisodeBadge(entry({ progress: 3 }), NOW)).toEqual({ kind: 'unknown', label: 'Date inconnue' });
    expect(nextEpisodeBadge(entry({ airingStatus: 'HIATUS' }), NOW).kind).toBe('unknown');
    expect(nextEpisodeBadge(entry({ airingStatus: 'HIATUS', progress: 5, nextEpisode: { episode: 5, airingAt: NOW - HOUR } }), NOW).kind).toBe('unknown');
    expect(nextEpisodeBadge(entry({ airingStatus: 'NOT_YET_RELEASED' }), NOW).kind).toBe('unknown');
  });

  it('privilégie "Série terminée" à un épisode annoncé passé', () => {
    const e = entry({ progress: 12, airingStatus: 'FINISHED', totalEpisodes: 12, nextEpisode: { episode: 12, airingAt: NOW - DAY } });
    expect(nextEpisodeBadge(e, NOW).kind).toBe('finished');
  });
});

describe('sortWatching', () => {
  const available1 = entry({ title: 'dispo ancien', progress: 1, airingStatus: 'FINISHED', totalEpisodes: 12, updatedAt: NOW - 2 * DAY });
  const available2 = entry({ title: 'dispo récent', progress: 1, nextEpisode: { episode: 4, airingAt: NOW + DAY }, updatedAt: NOW - HOUR });
  const upcomingFar = entry({ title: 'bientôt loin', progress: 3, nextEpisode: { episode: 4, airingAt: NOW + 3 * DAY } });
  const upcomingNear = entry({ title: 'bientôt proche', progress: 3, nextEpisode: { episode: 4, airingAt: NOW + HOUR } });
  const unknownOld = entry({ title: 'inconnu ancien', updatedAt: NOW - 5 * DAY });
  const unknownNew = entry({ title: 'inconnu récent', updatedAt: NOW - DAY });
  const unknownNull = entry({ title: 'inconnu sans date', updatedAt: null });
  const finishedOld = entry({ title: 'fini ancien', progress: 12, airingStatus: 'FINISHED', totalEpisodes: 12, updatedAt: NOW - 9 * DAY });
  const finishedNew = entry({ title: 'fini récent', progress: 12, airingStatus: 'FINISHED', totalEpisodes: 12, updatedAt: NOW - 3 * DAY });

  it('ordonne disponibles → prochaines sorties → sans date → terminées', () => {
    const input = [finishedOld, unknownNull, upcomingFar, unknownOld, available1, finishedNew, upcomingNear, unknownNew, available2];
    expect(sortWatching(input, NOW).map((e) => e.title)).toEqual([
      'dispo récent',
      'dispo ancien',
      'bientôt proche',
      'bientôt loin',
      'inconnu récent',
      'inconnu ancien',
      'inconnu sans date',
      'fini récent',
      'fini ancien',
    ]);
  });

  it('place "bientôt" après les sorties datées et avant les dates inconnues', () => {
    const soonOld = entry({ title: 'bientôt ancien', progress: 3, airingStatus: 'RELEASING', updatedAt: NOW - 4 * DAY });
    const soonPast = entry({ title: 'bientôt passé', progress: 4, nextEpisode: { episode: 4, airingAt: NOW - HOUR }, updatedAt: NOW - HOUR });
    const input = [unknownNew, soonOld, upcomingFar, soonPast, upcomingNear];
    expect(sortWatching(input, NOW).map((e) => e.title)).toEqual([
      'bientôt proche',
      'bientôt loin',
      'bientôt passé',
      'bientôt ancien',
      'inconnu récent',
    ]);
  });

  it('retourne un nouveau tableau sans modifier l’entrée', () => {
    const input = [unknownOld, available1];
    const sorted = sortWatching(input, NOW);
    expect(sorted).not.toBe(input);
    expect(input.map((e) => e.title)).toEqual(['inconnu ancien', 'dispo ancien']);
  });

  it('est stable à égalité', () => {
    const a = entry({ title: 'a', updatedAt: null });
    const b = entry({ title: 'b', updatedAt: null });
    const c = entry({ title: 'c', updatedAt: null });
    expect(sortWatching([b, a, c], NOW).map((e) => e.title)).toEqual(['b', 'a', 'c']);
    expect(sortWatching([], NOW)).toEqual([]);
  });
});

describe('sortWatchingBy', () => {
  const titles = (list: WatchingEntry[]): string[] => list.map((e) => e.title);

  it('"next-episode" reprend exactement sortWatching', () => {
    const input = [
      entry({ title: 'fini', progress: 12, airingStatus: 'FINISHED', totalEpisodes: 12 }),
      entry({ title: 'proche', progress: 3, nextEpisode: { episode: 4, airingAt: NOW + HOUR } }),
      entry({ title: 'dispo', progress: 1, airingStatus: 'FINISHED', totalEpisodes: 12 }),
    ];
    expect(titles(sortWatchingBy(input, 'next-episode', NOW))).toEqual(titles(sortWatching(input, NOW)));
    expect(titles(sortWatchingBy(input, 'next-episode', NOW))).toEqual(['dispo', 'proche', 'fini']);
  });

  it('"recent" : mise à jour la plus récente en tête, dates inconnues en dernier (stable)', () => {
    const input = [
      entry({ title: 'sans date 1', updatedAt: null }),
      entry({ title: 'ancien', updatedAt: NOW - 3 * DAY }),
      entry({ title: 'sans date 2', updatedAt: null }),
      entry({ title: 'récent', updatedAt: NOW - HOUR }),
      entry({ title: 'moyen', updatedAt: NOW - DAY }),
    ];
    expect(titles(sortWatchingBy(input, 'recent', NOW))).toEqual(['récent', 'moyen', 'ancien', 'sans date 1', 'sans date 2']);
  });

  it('"title" : ordre alphabétique français, insensible à la casse et aux accents', () => {
    const input = [entry({ title: 'zoo' }), entry({ title: 'Éclair' }), entry({ title: 'banane' }), entry({ title: 'Avion' }), entry({ title: 'ecole' })];
    expect(titles(sortWatchingBy(input, 'title', NOW))).toEqual(['Avion', 'banane', 'Éclair', 'ecole', 'zoo']);
  });

  it('"title" est stable pour des titres équivalents', () => {
    const a = entry({ title: 'Été', mediaId: 1 });
    const b = entry({ title: 'ete', mediaId: 2 });
    expect(sortWatchingBy([b, a], 'title', NOW)).toEqual([b, a]);
    expect(sortWatchingBy([a, b], 'title', NOW)).toEqual([a, b]);
  });

  it('"remaining" : moins d’épisodes restants en tête, total inconnu en dernier, puis par titre', () => {
    const input = [
      entry({ title: 'inconnu B', progress: 1, totalEpisodes: null }),
      entry({ title: 'reste 10', progress: 2, totalEpisodes: 12, airingStatus: 'FINISHED' }),
      entry({ title: 'inconnu A', progress: 5, totalEpisodes: null }),
      entry({ title: 'reste 1 b', progress: 23, totalEpisodes: 24, airingStatus: 'FINISHED' }),
      entry({ title: 'reste 1 a', progress: 11, totalEpisodes: 12, airingStatus: 'FINISHED' }),
      entry({ title: 'total zéro', progress: 0, totalEpisodes: 0, airingStatus: 'FINISHED' }),
      entry({ title: 'reste 0', progress: 13, totalEpisodes: 12, airingStatus: 'FINISHED' }),
    ];
    expect(titles(sortWatchingBy(input, 'remaining', NOW))).toEqual([
      'reste 0',
      'reste 1 a',
      'reste 1 b',
      'reste 10',
      'inconnu A',
      'inconnu B',
      'total zéro',
    ]);
  });

  it('"remaining" ne compte que les épisodes sortis (en diffusion : 3 sortis / 12, progression 1 → 2)', () => {
    const input = [
      entry({ title: 'terminée', progress: 8, totalEpisodes: 12, airingStatus: 'FINISHED' }),
      entry({ title: 'en diffusion', progress: 1, totalEpisodes: 12, airingStatus: 'RELEASING', nextEpisode: { episode: 4, airingAt: NOW + DAY } }),
    ];
    // en diffusion : 3 sortis − 1 = 2 à rattraper, devant la terminée (4), alors que total − progression donnerait 11
    expect(titles(sortWatchingBy(input, 'remaining', NOW))).toEqual(['en diffusion', 'terminée']);
  });

  it('"remaining" : sorti inconnu (en diffusion sans prochain épisode) passe après une série terminée, même avec un total connu', () => {
    const input = [
      entry({ title: 'a inconnu', progress: 10, totalEpisodes: 12, airingStatus: 'RELEASING', nextEpisode: null }),
      entry({ title: 'z terminée', progress: 7, totalEpisodes: 12, airingStatus: 'FINISHED' }),
    ];
    // ancienne règle (total − progression) : 2 restants, donc en tête ; sorti inconnu : en dernier, après les 5 restants de la terminée
    expect(titles(sortWatchingBy(input, 'remaining', NOW))).toEqual(['z terminée', 'a inconnu']);
  });

  it('"time" : durée à rattraper la plus courte en tête (50 min < 6 h < inconnu), à égalité par titre ; à jour et inconnu forment un même groupe trié par titre', () => {
    const base = { airingStatus: 'FINISHED' as const, totalEpisodes: 12 };
    const input = [
      entry({ title: 'aa inconnu B', ...base, progress: 0, episodeMinutes: null }),
      entry({ title: '6 h', ...base, progress: 6, episodeMinutes: 60 }),
      entry({ title: 'égal B', ...base, progress: 10, episodeMinutes: 25 }),
      entry({ title: '50 min', ...base, progress: 10, episodeMinutes: 25 }),
      entry({ title: 'zz à jour', ...base, progress: 12, episodeMinutes: 24 }),
      entry({ title: 'aa inconnu A', ...base, progress: 0, episodeMinutes: null }),
    ];
    expect(titles(sortWatchingBy(input, 'time', NOW))).toEqual(['50 min', 'égal B', '6 h', 'aa inconnu A', 'aa inconnu B', 'zz à jour']);
  });

  it('retourne un nouveau tableau sans modifier l’entrée, pour chaque mode', () => {
    const input = [entry({ title: 'b', updatedAt: NOW - DAY, totalEpisodes: 3 }), entry({ title: 'a', updatedAt: NOW, totalEpisodes: 1 })];
    for (const sort of WATCHING_SORTS) {
      const sorted = sortWatchingBy(input, sort, NOW);
      expect(sorted).not.toBe(input);
      expect(sorted).toHaveLength(2);
      expect(titles(input)).toEqual(['b', 'a']);
    }
    expect(sortWatchingBy([], 'title', NOW)).toEqual([]);
  });
});

describe('isWatchingSort', () => {
  it('accepte les modes connus et rejette le reste', () => {
    for (const sort of WATCHING_SORTS) expect(isWatchingSort(sort)).toBe(true);
    expect(isWatchingSort('time')).toBe(true);
    expect(isWatchingSort('status')).toBe(true);
    expect(isWatchingSort('alpha')).toBe(false);
    expect(isWatchingSort(undefined)).toBe(false);
    expect(isWatchingSort(1)).toBe(false);
  });
});

describe('groupWatchingByStatus', () => {
  const view = (groups: ReturnType<typeof groupWatchingByStatus>): [string, string[]][] => groups.map((g) => [g.id, g.entries.map((e) => e.title)]);

  it('groups in order with HIATUS and CANCELLED together in stopped', () => {
    const input = [
      entry({ title: 'inconnue', airingStatus: null }),
      entry({ title: 'annulée', airingStatus: 'CANCELLED' }),
      entry({ title: 'finie', airingStatus: 'FINISHED' }),
      entry({ title: 'en pause', airingStatus: 'HIATUS' }),
      entry({ title: 'à venir', airingStatus: 'NOT_YET_RELEASED' }),
      entry({ title: 'en diffusion', airingStatus: 'RELEASING' }),
    ];
    expect(view(groupWatchingByStatus(input, NOW))).toEqual([
      ['airing', ['en diffusion']],
      ['upcoming', ['à venir']],
      ['finished', ['finie']],
      // Ordre « prochain épisode » : « Date inconnue » (en pause) avant « Série terminée » (annulée)
      ['stopped', ['en pause', 'annulée']],
      ['unknown', ['inconnue']],
    ]);
  });

  it('inside a group, next-episode order', () => {
    const input = [
      entry({ title: 'lointaine', airingStatus: 'RELEASING', progress: 3, nextEpisode: { episode: 4, airingAt: NOW + 3 * DAY } }),
      entry({ title: 'proche', airingStatus: 'RELEASING', progress: 3, nextEpisode: { episode: 4, airingAt: NOW + HOUR } }),
      entry({ title: 'dispo', airingStatus: 'RELEASING', progress: 2, nextEpisode: { episode: 4, airingAt: NOW + DAY } }),
      entry({ title: 'pause à jour', airingStatus: 'HIATUS', progress: 5, totalEpisodes: 12 }),
      entry({ title: 'annulée dispo', airingStatus: 'CANCELLED', progress: 1, totalEpisodes: 3 }),
    ];
    expect(view(groupWatchingByStatus(input, NOW))).toEqual([
      ['airing', ['dispo', 'proche', 'lointaine']],
      ['stopped', ['annulée dispo', 'pause à jour']],
    ]);
    // Chaque groupe garde exactement l'ordre de sortWatching
    for (const group of groupWatchingByStatus(input, NOW)) expect(group.entries).toEqual(sortWatching(group.entries, NOW));
  });

  it('empty groups omitted', () => {
    expect(groupWatchingByStatus([], NOW)).toEqual([]);
    expect(view(groupWatchingByStatus([entry({ title: 'finie', airingStatus: 'FINISHED' })], NOW))).toEqual([['finished', ['finie']]]);
  });

  it('"status" : sortWatchingBy aplatit les groupes dans leur ordre, sans modifier l’entrée', () => {
    const input = [
      entry({ title: 'finie', airingStatus: 'FINISHED' }),
      entry({ title: 'inconnue', airingStatus: null }),
      entry({ title: 'en diffusion', airingStatus: 'RELEASING' }),
    ];
    expect(sortWatchingBy(input, 'status', NOW).map((e) => e.title)).toEqual(['en diffusion', 'finie', 'inconnue']);
    expect(input.map((e) => e.title)).toEqual(['finie', 'inconnue', 'en diffusion']);
  });
});

describe('choosePlatformLink', () => {
  const crunchyroll = { platform: 'crunchyroll', url: 'https://www.crunchyroll.com/series/X' } as const;
  const adn = { platform: 'adn', url: 'https://animationdigitalnetwork.com/video/1' } as const;

  it('préfère la plateforme choisie', () => {
    expect(choosePlatformLink(entry({ platforms: [crunchyroll, adn] }), 'adn')).toEqual(adn);
  });

  it('prend la première plateforme sinon', () => {
    expect(choosePlatformLink(entry({ platforms: [crunchyroll] }), 'adn')).toEqual(crunchyroll);
  });

  it('retourne null sans plateforme', () => {
    expect(choosePlatformLink(entry(), 'crunchyroll')).toBeNull();
  });
});

describe('pickHeroEntry', () => {
  const sync = (at: number): WatchingEntry['lastSync'] => ({ platform: 'crunchyroll', at, episodeUrl: 'https://www.crunchyroll.com/watch/E' });

  it('choisit la dernière synchro SyncKai', () => {
    const old = entry({ title: 'old', lastSync: sync(NOW - DAY) });
    const recent = entry({ title: 'recent', lastSync: sync(NOW - HOUR) });
    expect(pickHeroEntry([old, entry(), recent])?.title).toBe('recent');
  });

  it('retourne null sans synchro', () => {
    expect(pickHeroEntry([entry(), entry()])).toBeNull();
    expect(pickHeroEntry([])).toBeNull();
  });
});

describe('formatRelativeTime', () => {
  it.each([
    [0, 'à l’instant'],
    [59_000, 'à l’instant'],
    [-5 * MIN, 'à l’instant'],
    [MIN, 'il y a 1 min'],
    [20 * MIN, 'il y a 20 min'],
    [59 * MIN + 59_000, 'il y a 59 min'],
    [HOUR, 'il y a 1 h'],
    [2 * HOUR + 30 * MIN, 'il y a 2 h'],
    [23 * HOUR + 59 * MIN, 'il y a 23 h'],
    [DAY, 'hier'],
    [47 * HOUR, 'hier'],
    [2 * DAY, 'il y a 2 jours'],
    [3 * DAY + 5 * HOUR, 'il y a 3 jours'],
  ])('%i ms → %s', (elapsed, expected) => {
    expect(formatRelativeTime(NOW - elapsed, NOW)).toBe(expected);
  });
});

describe('isWatchingList', () => {
  it('accepte une liste valide et rejette les données corrompues', () => {
    expect(isWatchingList({ service: 'anilist', fetchedAt: NOW, entries: [entry()] })).toBe(true);
    expect(isWatchingList({ service: 'kitsu', fetchedAt: NOW, entries: [] })).toBe(false);
    expect(isWatchingList({ service: 'mal', fetchedAt: NOW, entries: [{ title: 'x' }] })).toBe(false);
    expect(isWatchingList(null)).toBe(false);
  });

  it('accepte des entrées sans episodeMinutes / listStatus (cache 2.4.x) et valide les valeurs présentes', () => {
    const list = (e: Record<string, unknown>): unknown => ({ service: 'anilist', fetchedAt: NOW, entries: [{ ...entry(), ...e }] });
    expect(isWatchingList({ service: 'anilist', fetchedAt: NOW, entries: [entry()] })).toBe(true);
    expect(isWatchingList(list({ episodeMinutes: 24, listStatus: 'REPEATING' }))).toBe(true);
    expect(isWatchingList(list({ episodeMinutes: null, listStatus: null }))).toBe(true);
    expect(isWatchingList(list({ episodeMinutes: '24' }))).toBe(false);
    expect(isWatchingList(list({ listStatus: 'PAUSED' }))).toBe(false);
  });

  // SEC-04 : les URL du cache deviennent des liens, un script de contenu peut écrire dans le stockage
  describe('URL relues du stockage (SEC-04)', () => {
    const listWith = (overrides: Partial<WatchingEntry>): unknown => ({ service: 'anilist', fetchedAt: NOW, entries: [entry(overrides)] });

    it('accepte les liens légitimes : plateformes, amazon.<tld> pour Prime Video, épisode de la dernière synchro, fiche MAL', () => {
      const platforms = [
        { platform: 'crunchyroll', url: 'https://www.crunchyroll.com/series/GRMG8ZQZR/one-piece' },
        { platform: 'adn', url: 'https://animationdigitalnetwork.com/video/1311-tougen-anki' },
        { platform: 'netflix', url: 'https://www.netflix.com/title/80107103' },
        { platform: 'disney', url: 'https://www.disneyplus.com/series/undead-unluck/4hmBWOLvAqm2' },
        { platform: 'prime', url: 'https://www.primevideo.com/detail/0GMSR5LDQCKJ3B0DQAYCSQIR2W' },
        { platform: 'prime', url: 'https://www.amazon.co.jp/gp/video/detail/B0ABCDEFGH' },
      ] as const;
      expect(isWatchingList(listWith({ platforms: [...platforms] }))).toBe(true);
      expect(isWatchingList(listWith({ lastSync: { platform: 'netflix', at: NOW, episodeUrl: 'https://www.netflix.com/watch/82000040' } }))).toBe(true);
      expect(isWatchingList(listWith({ siteUrl: 'https://myanimelist.net/anime/52991' }))).toBe(true);
    });

    it('refuse une URL de plateforme d’un autre hôte, non https, javascript: ou qui ressemble à l’hôte', () => {
      const bad = [
        'https://evil.example/phish',
        'http://www.crunchyroll.com/series/X',
        'javascript:alert(1)',
        'https://crunchyroll.com.evil.example/x',
        'https://evilcrunchyroll.com/x',
        'https://www.netflix.com@evil.example/x',
        'data:text/html,<script>1</script>',
        '',
      ];
      for (const url of bad) expect(isWatchingList(listWith({ platforms: [{ platform: 'crunchyroll', url }] })), url).toBe(false);
    });

    it('refuse une plateforme inconnue ou qui ne correspond pas à l’hôte du lien', () => {
      expect(isWatchingList(listWith({ platforms: [{ platform: 'crunchyroll', url: 'https://www.netflix.com/title/1' }] }))).toBe(false);
      expect(isWatchingList(listWith({ platforms: [{ platform: 'hulu' as 'netflix', url: 'https://www.hulu.com/x' }] }))).toBe(false);
      expect(isWatchingList(listWith({ platforms: [{ platform: 'crunchyroll', url: 5 as unknown as string }] }))).toBe(false);
      expect(isWatchingList(listWith({ platforms: [null as unknown as { platform: 'netflix'; url: string }] }))).toBe(false);
      // amazon.<tld> n'est accepté que pour Prime Video, et avec un identifiant de vidéo
      expect(isWatchingList(listWith({ platforms: [{ platform: 'netflix', url: 'https://www.amazon.co.jp/gp/video/detail/B0ABCDEFGH' }] }))).toBe(false);
      expect(isWatchingList(listWith({ platforms: [{ platform: 'prime', url: 'https://www.amazon.com/gp/help/customer/display.html' }] }))).toBe(false);
    });

    it('refuse un épisode de la dernière synchro ou une fiche hors de la plateforme / du service annoncé', () => {
      expect(isWatchingList(listWith({ lastSync: { platform: 'netflix', at: NOW, episodeUrl: 'https://evil.example/watch/1' } }))).toBe(false);
      expect(isWatchingList(listWith({ lastSync: { platform: 'netflix', at: NOW, episodeUrl: 'https://www.crunchyroll.com/watch/1' } }))).toBe(false);
      expect(isWatchingList(listWith({ siteUrl: 'https://evil.example/anime/1' }))).toBe(false);
      expect(isWatchingList(listWith({ siteUrl: 'https://anilist.co.evil.example/anime/1' }))).toBe(false);
      expect(isWatchingList(listWith({ siteUrl: 'http://anilist.co/anime/1' }))).toBe(false);
      expect(isWatchingList(listWith({ siteUrl: 'javascript:alert(1)' }))).toBe(false);
    });

    it('une seule entrée altérée suffit : la liste entière est refusée (lecture sur le service)', () => {
      const entries = [entry({ mediaId: 1 }), entry({ mediaId: 2, platforms: [{ platform: 'adn', url: 'https://evil.example/' }] })];
      expect(isWatchingList({ service: 'anilist', fetchedAt: NOW, entries })).toBe(false);
    });
  });
});

describe('isWatchingFresh (PERF-04, ALRT-01)', () => {
  const list = (fetchedAt: number): { fetchedAt: number } => ({ fetchedAt });

  it('GET_WATCHING sans force : liste de moins de 90 s servie sans requête', () => {
    expect(WATCHING_REVALIDATE_MS).toBe(90_000);
    expect(isWatchingFresh(list(NOW - 89_000), NOW, WATCHING_REVALIDATE_MS)).toBe(true);
    expect(isWatchingFresh(list(NOW - 90_000), NOW, WATCHING_REVALIDATE_MS)).toBe(false);
    expect(isWatchingFresh(null, NOW, WATCHING_REVALIDATE_MS)).toBe(false);
  });

  it('synchro postérieure à la lecture de la liste : à relire', () => {
    expect(isWatchingFresh(list(NOW - 30_000), NOW, WATCHING_REVALIDATE_MS, NOW - 10_000)).toBe(false);
    expect(isWatchingFresh(list(NOW - 30_000), NOW, WATCHING_REVALIDATE_MS, NOW - 60_000)).toBe(true);
  });

  it('alertes : relue au-delà de 12 h ; liste datée du futur (horloge) : relue', () => {
    expect(isWatchingFresh(list(NOW - WATCHING_MAX_AGE_MS + 1), NOW, WATCHING_MAX_AGE_MS)).toBe(true);
    expect(isWatchingFresh(list(NOW - WATCHING_MAX_AGE_MS), NOW, WATCHING_MAX_AGE_MS)).toBe(false);
    expect(isWatchingFresh(list(NOW + 3_600_000), NOW, WATCHING_MAX_AGE_MS)).toBe(false);
  });
});

describe('withWrittenProgress', () => {
  const saint = entry({ mediaId: 187402, malId: 61000, progress: 12, updatedAt: 1 });
  const other = entry({ mediaId: 1, malId: 2, progress: 3 });

  it('« −1 » (cas réel : épisode décompté) : progression mise à jour, la série redevient à rattraper', () => {
    const next = withWrittenProgress([saint, other], { mediaId: 187402, malId: null }, 11, false, 50);
    expect(next?.[0]).toMatchObject({ mediaId: 187402, progress: 11, updatedAt: 50 });
    expect(next?.[1]).toBe(other);
  });

  it('synchro sur MyAnimeList : série retrouvée par son id MAL', () => {
    expect(withWrittenProgress([saint], { mediaId: null, malId: 61000 }, 13, false, 50)?.[0].progress).toBe(13);
  });

  it('série terminée : retirée de « En cours » ; série absente ou progression inchangée : null (rien à écrire)', () => {
    expect(withWrittenProgress([saint, other], { mediaId: 187402, malId: null }, 12, true, 50)).toEqual([other]);
    expect(withWrittenProgress([other], { mediaId: 187402, malId: null }, 11, false, 50)).toBeNull();
    expect(withWrittenProgress([saint], { mediaId: 187402, malId: null }, 12, false, 50)).toBeNull();
  });
});
