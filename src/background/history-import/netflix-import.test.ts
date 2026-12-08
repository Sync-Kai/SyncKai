import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale, t } from '../../i18n';
import type { AniListMedia } from '../anilist/media';
import { ApiError } from '../errors';
import { CATALOG } from '../sync/__corpus__/snapshots';

// Filtre « anime » de l'import Netflix : une recherche AniList par titre (réunies par paquets), verdict par titre.

type TitleMedia = Pick<AniListMedia, 'titles' | 'externalLinkUrls' | 'format' | 'episodes' | 'duration' | 'relations'>;
type Query = (query: string, isData: (data: unknown) => boolean, variables: Record<string, unknown>, lane?: string) => Promise<unknown>;

const fakes = vi.hoisted(() => ({
  connected: true,
  query: vi.fn<Query>(),
}));
// Vraie recherche (media.ts : requête, lecture de la réponse, caches) ; seule l'API AniList est simulée
vi.mock('../anilist/client', () => ({ anilistPublicQuery: fakes.query }));
vi.mock('../trackers', () => ({ getConnectedTrackers: async () => (fakes.connected ? [{ id: 'anilist' }] : []) }));

const { checkNetflixTitles, titleVerdict } = await import('./netflix-import');
const { clearCatalogCache, getAnimeByIds, searchAnime } = await import('../anilist/media');
setLocale('fr');

/** API AniList simulée : fiches brutes par titre cherché (un alias s{i} par titre d'une recherche groupée ; `search` seul sinon) */
function answer(byTitle: (title: string) => unknown[]): void {
  fakes.query.mockImplementation((_query, isData, variables) => {
    const page = (title: unknown): { media: unknown[] } => ({ media: typeof title === 'string' ? byTitle(title) : [] });
    const data = typeof variables.search === 'string' ? { Page: page(variables.search) } : Array.isArray(variables.ids) ? { Page: { media: [] } } : Object.fromEntries(Object.entries(variables).map(([alias, title]) => [alias, page(title)]));
    return isData(data) ? Promise.resolve(data) : Promise.reject(new Error('Réponse simulée refusée'));
  });
}

/** Fiche brute du corpus (instantanés AniList relevés), signaux remis en place comme les renvoie l'API */
function corpusMedia(id: number): Record<string, unknown>[] {
  const entry = CATALOG.media.get(id);
  if (!entry) return [];
  const { signals, ...fields } = entry;
  return [{ ...fields, duration: signals.duration, countryOfOrigin: signals.countryOfOrigin, status: signals.status, endDate: signals.endDate }];
}
const corpusSearch = (title: string): unknown[] => (CATALOG.searches.get(title) ?? []).flatMap(corpusMedia);

const media = (titles: string[], externalLinkUrls: string[], more: Partial<TitleMedia> = {}): TitleMedia => ({ titles, externalLinkUrls, format: 'TV', episodes: 12, duration: 24, relations: [], ...more });
const RANMA = media(['Ranma 1/2 (2024)', 'Ranma ½', 'らんま1/2'], ['https://www.netflix.com/title/81301833', 'https://www.crunchyroll.com/series/G1'], {
  relations: [{ relationType: 'SEQUEL', id: 2, type: 'ANIME', format: 'TV' }],
});
const RANMA_S3 = media(['Ranma 1/2 (2024) Season 3'], ['https://www.netflix.com/be-fr/title/81171925']);
const WEDNESDAY_DOUJIN = media(['Mercredi'], [], { format: 'OVA', episodes: 1, duration: null });
const UNRELATED = media(['Dark Gathering'], ['https://www.netflix.com/watch/81000001', 'https://example.com/title/1']);
// Recherche AniList du 2026-12-03 : clip au titre anglais exact, film au titre voisin (proposé par l'analyse)
const INTO_THE_NIGHT_MUSIC = media(['Yoru ni Kakeru', 'Into the Night', 'Racing into the Night'], [], { format: 'MUSIC', episodes: 1, duration: 5, relations: [{ relationType: 'OTHER', id: 188122, type: 'ANIME', format: 'MUSIC' }] });
const SNOWFLAKE_MOVIE = media(['Yoru ni Natta Yuki noHanashi', 'A Snowflake into the Night'], [], { format: 'MOVIE', episodes: 1, duration: 6 });
const HAPPINESS = media(['Happiness!', '¡FELICIDAD! '], [], { episodes: 12, duration: 25, relations: [{ relationType: 'SIDE_STORY', id: 1902, type: 'ANIME', format: 'OVA' }] });

beforeEach(() => {
  fakes.connected = true;
  fakes.query.mockReset();
  clearCatalogCache();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('verdict d’un titre de l’historique', () => {
  it('séries Netflix liées par les fiches trouvées (/title/{id}, pays toléré) ; pages de lecture et autres sites ignorés', () => {
    expect(titleVerdict('Ranma ½', [RANMA, RANMA_S3, UNRELATED])).toEqual({
      title: 'Ranma ½',
      showIds: ['81301833', '81171925'],
      seriesShowIds: ['81301833', '81171925'],
      titleMatch: true,
      titleEntries: [{ format: 'TV', episodes: 12, duration: 24, sequel: true }],
    });
  });

  it('même titre sans lien Netflix : gardé pour vérification ; ni lien ni titre : pas un anime', () => {
    expect(titleVerdict('Mercredi', [WEDNESDAY_DOUJIN])).toEqual({ title: 'Mercredi', showIds: [], seriesShowIds: [], titleMatch: true, titleEntries: [{ format: 'OVA', episodes: 1, duration: null, sequel: false }] });
    expect(titleVerdict('Dark', [UNRELATED])).toEqual({ title: 'Dark', showIds: [], seriesShowIds: [], titleMatch: false, titleEntries: [] });
    expect(titleVerdict('Breaking Bad', [])).toEqual({ title: 'Breaking Bad', showIds: [], seriesShowIds: [], titleMatch: false, titleEntries: [] });
  });

  it('seriesShowIds : liens des seules fiches hors film / spécial / clip (recherche d’une série du fichier)', () => {
    const film = media(['Ranma ½ Movie'], ['https://www.netflix.com/title/70000001'], { format: 'MOVIE', episodes: 1 });
    const special = media(['Ranma ½ Special'], ['https://www.netflix.com/title/70000002'], { format: 'SPECIAL', episodes: 1 });
    expect(titleVerdict('Ranma ½', [RANMA, film, special])).toMatchObject({ showIds: ['81301833', '70000001', '70000002'], seriesShowIds: ['81301833'] });
  });

  it('fiches au titre exact seulement, avec leur structure (comparée à la série Netflix lue)', () => {
    expect(titleVerdict('Into the Night', [INTO_THE_NIGHT_MUSIC, SNOWFLAKE_MOVIE]).titleEntries).toEqual([{ format: 'MUSIC', episodes: 1, duration: 5, sequel: false }]);
    expect(titleVerdict('Happiness', [HAPPINESS]).titleEntries).toEqual([{ format: 'TV', episodes: 12, duration: 25, sequel: false }]);
  });
});

// Réponses brutes de la requête allégée du filtre (seulement les champs qu'elle demande)
const RAW_RANMA = {
  id: 1,
  format: 'TV',
  episodes: 12,
  duration: 24,
  title: { romaji: 'Ranma 1/2 (2024)', english: 'Ranma ½', native: 'らんま1/2' },
  synonyms: [],
  externalLinks: [{ url: 'https://www.netflix.com/title/81301833' }, { url: 'https://www.crunchyroll.com/series/G1' }],
  relations: { edges: [{ relationType: 'SEQUEL', node: { id: 2, type: 'ANIME' } }] },
};
const RAW_DARK = { id: 3, format: 'TV', episodes: 13, duration: 24, title: { romaji: 'Dark Gathering', english: null, native: null }, synonyms: [], externalLinks: [{ url: 'https://www.netflix.com/watch/81000001' }], relations: { edges: [] } };

describe('NETFLIX_IMPORT_TITLES', () => {
  it('un verdict par titre, recherches réunies dans la file de fond', async () => {
    answer((title) => (title === 'Ranma ½' ? [RAW_RANMA] : title === 'Dark' ? [RAW_DARK] : []));
    expect(await checkNetflixTitles({ titles: ['Ranma ½', 'Dark'] })).toEqual({
      ok: true,
      data: [
        { title: 'Ranma ½', showIds: ['81301833'], seriesShowIds: ['81301833'], titleMatch: true, titleEntries: [{ format: 'TV', episodes: 12, duration: 24, sequel: true }] },
        { title: 'Dark', showIds: [], seriesShowIds: [], titleMatch: false, titleEntries: [] },
      ],
    });
    expect(fakes.query).toHaveBeenCalledTimes(1);
    expect(fakes.query.mock.calls[0]?.[3]).toBe('background');
  });

  it('réponse brute : relation SEQUEL lue (node.id demandé, sinon la relation est perdue) et lien Netflix → série', async () => {
    answer((title) => (title === 'Ranma ½' ? [RAW_RANMA] : []));
    const result = await checkNetflixTitles({ titles: ['Ranma ½'] });
    expect(result.ok && result.data[0]?.titleEntries[0]?.sequel).toBe(true);
    expect(result.ok && result.data[0]?.showIds).toEqual(['81301833']);
  });

  it('20 titres : UNE requête allégée (alias s0..s19 ; ni couverture, ni idMal, ni dates, ni signaux inutiles)', async () => {
    answer(() => []);
    const titles = Array.from({ length: 20 }, (_, i) => `Titre ${i}`);
    expect(await checkNetflixTitles({ titles })).toMatchObject({ ok: true });
    expect(fakes.query).toHaveBeenCalledTimes(1);
    const [query, , variables] = fakes.query.mock.calls[0] ?? [];
    expect(Object.keys(variables ?? {})).toEqual(titles.map((_, i) => `s${i}`));
    for (const field of ['coverImage', 'idMal', 'startDate', 'seasonYear', 'endDate', 'countryOfOrigin', 'status', 'userPreferred']) expect(query).not.toContain(field);
    expect(query).toContain('node { id type }');
  });

  it('résultats du filtre jamais rangés dans le cache du catalogue (fiches allégées : jamais servies au résolveur)', async () => {
    answer((title) => (title === 'Frieren' ? [{ ...RAW_RANMA, id: 154587, title: { romaji: 'Frieren', english: null, native: null } }] : []));
    await checkNetflixTitles({ titles: ['Frieren'] });
    fakes.query.mockClear();
    await getAnimeByIds([154587], 'background');
    expect(fakes.query).toHaveBeenCalledTimes(1);
    fakes.query.mockClear();
    await searchAnime('Frieren', 'background');
    expect(fakes.query).toHaveBeenCalledTimes(1);
  });

  it('même titre redemandé peu après (arrêt puis reprise de l’import) : aucune nouvelle requête', async () => {
    answer(() => []);
    await checkNetflixTitles({ titles: ['Frieren', 'Dark'] });
    await checkNetflixTitles({ titles: ['frieren', 'Dark'] });
    expect(fakes.query).toHaveBeenCalledTimes(1);
  });

  it('aucun compte connecté : refusé sans recherche ; erreur AniList : message de l’API', async () => {
    fakes.connected = false;
    expect(await checkNetflixTitles({ titles: ['Ranma ½'] })).toEqual({ ok: false, code: 'NOT_CONNECTED', message: t('crImport.error.notConnected') });
    expect(fakes.query).not.toHaveBeenCalled();
    fakes.connected = true;
    fakes.query.mockRejectedValue(new ApiError('RATE_LIMITED', 'Trop de requêtes'));
    expect(await checkNetflixTitles({ titles: ['Ranma ½'] })).toEqual({ ok: false, code: 'API_ERROR', message: 'Trop de requêtes' });
  });
});

describe('séries Netflix d’une recherche de série (import depuis le fichier) : fiches hors film / spécial / clip', () => {
  // Instantanés AniList du corpus (src/background/sync/__corpus__/anilist), recherches réelles
  const SERIES = ['Naruto Shippuden', 'One Piece', 'Hunter x Hunter', 'Berserk', 'Bubble', 'Mushoku Tensei: Jobless Reincarnation', 'Ranma1/2', "Okko's Inn"];
  const verdicts = async (): Promise<Map<string, { showIds: string[]; seriesShowIds?: string[] }>> => {
    answer(corpusSearch);
    const result = await checkNetflixTitles({ titles: SERIES });
    if (!result.ok) throw new Error(result.message);
    return new Map(result.data.map((verdict) => [verdict.title, verdict]));
  };

  it('franchises : films et spin-offs liés écartés (Naruto Shippuden 8 → 1, One Piece 6 → 2, Hunter x Hunter 3 → 1, Berserk 4 → 1)', async () => {
    const byTitle = await verdicts();
    expect(byTitle.get('Naruto Shippuden')?.seriesShowIds).toEqual(['80000603']);
    // THE ONE PIECE (remake annoncé, format encore inconnu) garde son lien
    expect(byTitle.get('One Piece')?.seriesShowIds).toEqual(['80107103', '81594317']);
    expect(byTitle.get('Hunter x Hunter')?.seriesShowIds).toEqual(['70300472']);
    expect(byTitle.get('Berserk')?.seriesShowIds).toEqual(['80146743']);
    expect(byTitle.get('Bubble')?.seriesShowIds).toEqual(['81345945']);
    // showIds inchangés (lecture de la page, film, titre entier)
    expect(byTitle.get('Naruto Shippuden')?.showIds).toHaveLength(8);
    expect(byTitle.get('One Piece')?.showIds).toHaveLength(6);
  });

  it('garde-fou : les séries Netflix vues du corpus restent lues', async () => {
    const byTitle = await verdicts();
    const kept = (title: string): string[] => {
      const verdict = byTitle.get(title);
      return verdict?.seriesShowIds ?? verdict?.showIds ?? [];
    };
    expect(kept('One Piece')).toContain('80107103');
    expect(kept('Hunter x Hunter')).toContain('70300472');
    expect(kept('Mushoku Tensei: Jobless Reincarnation')).toContain('80987039');
    expect(kept('Bubble')).toContain('81345945');
    expect(kept('Ranma1/2')).toEqual(expect.arrayContaining(['81301833', '81171925']));
    // Film (titre d'un seul segment dans le fichier) : tous les liens lus
    expect(byTitle.get("Okko's Inn")?.showIds).toContain('81037597');
  });
});
