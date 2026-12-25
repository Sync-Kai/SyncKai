import { describe, expect, it } from 'vitest';
import type { EpisodeInfo } from '../../shared/episode.types';
import type { AniListMedia } from '../anilist/media';
import { candidateSteps, type CatalogAnswer, type CatalogRequest, type CollectedCandidates } from './candidates';

// Collecte des candidats (audit 1-§4.3) : étapes pures déroulées à la main, sans catalogue ni simulation de module. Chaque
// requête cédée par l'orchestrateur reçoit la réponse du test, comme le ferait le port Catalog.

function media(overrides: Partial<AniListMedia> & Pick<AniListMedia, 'id' | 'titles'>): AniListMedia {
  return {
    idMal: null,
    format: 'TV',
    episodes: 12,
    startDate: { year: 2019, month: 7, day: 7 },
    displayTitle: overrides.titles[0] ?? '',
    year: 2019,
    coverUrl: null,
    externalLinkUrls: [],
    relations: [],
    duration: 24,
    countryOfOrigin: 'JP',
    status: 'FINISHED',
    endDate: null,
    ...overrides,
  };
}

const crunchyroll = (overrides: Partial<EpisodeInfo> = {}): EpisodeInfo => ({
  platform: 'crunchyroll',
  episodeId: 'GEP1',
  seriesId: 'GSERIES',
  seriesSlug: 'foo',
  animeTitle: 'Foo',
  seasonNumber: 2,
  seasonTitle: null,
  seasonEpisodeNumber: 3,
  displayedEpisodeNumber: 3,
  episodeTitle: null,
  url: 'https://www.crunchyroll.com/watch/GEP1',
  ...overrides,
});

/** Déroule la collecte : requêtes cédées (relevées) et réponses du test, résultat final */
function walk(episode: EpisodeInfo, respond: (request: CatalogRequest) => CatalogAnswer): { requests: CatalogRequest[]; collected: CollectedCandidates } {
  const steps = candidateSteps(episode);
  const requests: CatalogRequest[] = [];
  let step = steps.next([]);
  while (!step.done) {
    requests.push(step.value);
    step = steps.next(respond(step.value));
  }
  return { requests, collected: step.value };
}

const S1 = media({
  id: 1,
  titles: ['Foo'],
  startDate: { year: 2018, month: 1, day: 1 },
  externalLinkUrls: ['https://www.crunchyroll.com/series/GSERIES/foo'],
  relations: [{ relationType: 'SEQUEL', id: 2, type: 'ANIME', format: 'TV' }],
});
const S2 = media({ id: 2, titles: ['Foo: The Sequel'], startDate: { year: 2020, month: 1, day: 1 }, relations: [{ relationType: 'PREQUEL', id: 1, type: 'ANIME', format: 'TV' }] });

describe('candidateSteps (pipeline sur un CandidateSet)', () => {
  it('suite absente de la recherche : demandée par identifiant, rattachée par relation', () => {
    const { requests, collected } = walk(crunchyroll(), (request) => (request.kind === 'search' ? [[S1]] : [[S2]]));
    expect(requests).toEqual([{ kind: 'search', queries: ['Foo'] }, { kind: 'ids', ids: [2] }]);
    expect(collected.candidates.map((c) => [c.id, c.link])).toEqual([[1, 'id'], [2, 'relation']]);
  });

  it('suite liée seulement à une autre plateforme : jamais une saison par relation (MONSTERS)', () => {
    const netflixOnly = { ...S2, externalLinkUrls: ['https://www.netflix.com/title/81000001'] };
    const { collected } = walk(crunchyroll(), (request) => (request.kind === 'search' ? [[S1, netflixOnly]] : [[]]));
    expect(collected.candidates.map((c) => [c.id, c.link])).toEqual([[1, 'id'], [2, null]]);
  });

  describe('préquelle liée seulement à d’autres plateformes, au titre de la série (Tokyo Revengers saison 1)', () => {
    const second = media({
      id: 2,
      titles: ['Foo: Winter', 'Foo Season 2'],
      startDate: { year: 2020, month: 1, day: 1 },
      externalLinkUrls: ['https://www.disneyplus.com/series/foo/4HFbN55sAh0i', 'https://www.crunchyroll.com/series/GSERIES/foo'],
      relations: [{ relationType: 'PREQUEL', id: 1, type: 'ANIME', format: 'TV' }],
    });
    const first = (titles: string[]): AniListMedia => ({ ...S1, titles, externalLinkUrls: ['https://www.netflix.com/title/81000001'] });
    const linksOn = (platform: 'disney' | 'crunchyroll', titles: string[]): (readonly [number, string | null])[] => {
      const episode = platform === 'disney' ? crunchyroll({ platform, seriesId: null, seriesSlug: null, url: 'https://www.disneyplus.com/play/x' }) : crunchyroll();
      return walk(episode, (request) => (request.kind === 'search' ? [[first(titles), second]] : [[]])).collected.candidates.map((c) => [c.id, c.link]);
    };

    it('Disney+ (liens rattachés par le titre) : saison de la série', () => {
      expect(linksOn('disney', ['Foo'])).toEqual([[1, 'relation'], [2, 'platform']]);
    });

    it('Disney+, autre titre que celui de la série : jamais une saison', () => {
      expect(linksOn('disney', ['Bar'])).toEqual([[1, null], [2, 'platform']]);
    });

    it('Crunchyroll (liens par identifiant de série) : règle inchangée', () => {
      expect(linksOn('crunchyroll', ['Foo'])).toEqual([[1, null], [2, 'id']]);
    });
  });

  it('numérotation absolue couverte par une fiche liée en cours de diffusion : aucune requête de plus (One Piece)', () => {
    const onePiece = { ...S1, episodes: null, status: 'RELEASING' };
    const { requests } = walk(crunchyroll({ seasonEpisodeNumber: 25, displayedEpisodeNumber: 1180 }), () => [[onePiece]]);
    expect(requests).toEqual([{ kind: 'search', queries: ['Foo'] }]);
  });

  it('tours de récupération bornés : au plus deux tours ordinaires', () => {
    // Chaîne sans fin : chaque fiche demandée annonce une suite absente
    const chained = (id: number): AniListMedia => media({ id, titles: [`Foo ${id}`], startDate: { year: 2018 + id, month: 1, day: 1 }, relations: [{ relationType: 'SEQUEL', id: id + 1, type: 'ANIME', format: 'TV' }] });
    const { requests } = walk(crunchyroll(), (request) => (request.kind === 'search' ? [[{ ...S1, relations: [{ relationType: 'SEQUEL', id: 2, type: 'ANIME', format: 'TV' }] }]] : [request.ids.map(chained)]));
    expect(requests.filter((r) => r.kind === 'ids')).toEqual([{ kind: 'ids', ids: [2] }, { kind: 'ids', ids: [3] }]);
  });
});

describe('film introuvable sous son titre localisé : titre raccourci (Prime Video, La Forteresse infinie I, 2026-12-07)', () => {
  const TITLE = 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie I';
  const film = (signals: EpisodeInfo['signals'], animeTitle = TITLE): EpisodeInfo => ({
    platform: 'prime',
    episodeId: 'amzn1.dv.gti.film',
    seriesId: null,
    seriesSlug: null,
    animeTitle,
    seasonNumber: null,
    seasonTitle: null,
    seasonEpisodeNumber: 1,
    displayedEpisodeNumber: 1,
    episodeTitle: null,
    url: 'https://www.primevideo.com/detail/0PRIMEFILM',
    primeAnime: 'anime',
    ...(signals ? { signals } : {}),
  });
  const movie = (id: number, overrides: Partial<AniListMedia> = {}): AniListMedia =>
    media({ id, titles: [`Movie ${id}`], format: 'MOVIE', episodes: 1, startDate: { year: 2025, month: 7, day: 18 }, year: 2025, duration: 155, ...overrides });
  const FILM_SIGNALS = { seasonYear: 2025, format: 'movie' } as const;
  /** Réponses par texte de recherche (absent : aucune fiche) */
  const searches = (answers: Record<string, AniListMedia[]>) => (request: CatalogRequest): CatalogAnswer =>
    request.kind === 'search' ? request.queries.map((query) => answers[query] ?? []) : [[]];
  const searched = (requests: CatalogRequest[]): string[] => requests.flatMap((r) => (r.kind === 'search' ? r.queries : []));

  it('premier titre raccourci qui répond : seul film de la même année retenu (178788)', () => {
    const { requests, collected } = walk(film(FILM_SIGNALS), searches({ 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie': [movie(178788)] }));
    expect(searched(requests)).toEqual([TITLE, 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie']);
    expect(collected.candidates.map((c) => c.id)).toEqual([178788]);
  });

  it('trois recherches raccourcies au plus, puis rien', () => {
    const { requests, collected } = walk(film(FILM_SIGNALS), searches({ 'Demon Slayer: Kimetsu no Yaiba': [movie(178788)] }));
    expect(searched(requests)).toEqual([TITLE, 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie', 'Demon Slayer: Kimetsu no Yaiba La Forteresse', 'Demon Slayer: Kimetsu no Yaiba La']);
    expect(collected.candidates).toEqual([]);
  });

  it('jamais moins de deux mots', () => {
    const { requests } = walk(film(FILM_SIGNALS, 'Kaiju Film Zero'), searches({}));
    expect(searched(requests)).toEqual(['Kaiju Film Zero', 'Kaiju Film']);
  });

  it('deux films 2025 de durée voisine : aucune fiche (à vérifier par l’utilisateur)', () => {
    const { collected } = walk(film(FILM_SIGNALS), searches({ 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie': [movie(1), movie(2, { duration: 150 })] }));
    expect(collected.candidates).toEqual([]);
  });

  it('seulement des fiches TV : aucune fiche', () => {
    const tv = media({ id: 101922, titles: ['Demon Slayer: Kimetsu no Yaiba'], startDate: { year: 2025, month: 1, day: 1 }, year: 2025 });
    const { requests, collected } = walk(film(FILM_SIGNALS), searches({ 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie': [tv] }));
    expect(searched(requests)).toHaveLength(2);
    expect(collected.candidates).toEqual([]);
  });

  it('film d’une autre année, ou durée connue des deux côtés à plus de 10 % : aucune fiche', () => {
    const shortened = 'Demon Slayer: Kimetsu no Yaiba La Forteresse infinie';
    expect(walk(film(FILM_SIGNALS), searches({ [shortened]: [movie(1, { year: 2024, startDate: { year: 2024, month: 1, day: 1 } })] })).collected.candidates).toEqual([]);
    expect(walk(film({ ...FILM_SIGNALS, episodeMinutes: 120 }), searches({ [shortened]: [movie(1)] })).collected.candidates).toEqual([]);
    expect(walk(film({ ...FILM_SIGNALS, episodeMinutes: 154.7 }), searches({ [shortened]: [movie(1)] })).collected.candidates.map((c) => c.id)).toEqual([1]);
  });

  it('titre de série sans résultat : aucune recherche raccourcie (comportement inchangé)', () => {
    const { requests } = walk(film({ seasonYear: 2025, format: 'series' }), searches({}));
    expect(searched(requests)).toEqual([TITLE]);
    expect(searched(walk(film(undefined), searches({})).requests)).toEqual([TITLE]);
  });

  it('film trouvé dès la première recherche : aucune requête de plus', () => {
    const { requests } = walk(film(FILM_SIGNALS), searches({ [TITLE]: [movie(178788)] }));
    expect(requests).toEqual([{ kind: 'search', queries: [TITLE] }]);
  });
});
