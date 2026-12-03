import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale, t } from '../../i18n';
import type { AniListMedia } from '../anilist/media';
import { ApiError } from '../errors';

// Filtre « anime » de l'import Netflix : une recherche AniList par titre (réunies par paquets), verdict par titre.

type TitleMedia = Pick<AniListMedia, 'titles' | 'externalLinkUrls' | 'format' | 'episodes' | 'duration' | 'relations'>;

const fakes = vi.hoisted(() => ({
  connected: true,
  search: vi.fn<(titles: readonly string[], lane?: string) => Promise<Map<string, TitleMedia[]>>>(),
}));
vi.mock('../anilist/media', () => ({ searchAnimeBatch: fakes.search }));
vi.mock('../trackers', () => ({ getConnectedTrackers: async () => (fakes.connected ? [{ id: 'anilist' }] : []) }));

const { checkNetflixTitles, titleVerdict } = await import('./netflix-import');
setLocale('fr');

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
  fakes.search.mockReset();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('verdict d’un titre de l’historique', () => {
  it('séries Netflix liées par les fiches trouvées (/title/{id}, pays toléré) ; pages de lecture et autres sites ignorés', () => {
    expect(titleVerdict('Ranma ½', [RANMA, RANMA_S3, UNRELATED])).toEqual({
      title: 'Ranma ½',
      showIds: ['81301833', '81171925'],
      titleMatch: true,
      titleEntries: [{ format: 'TV', episodes: 12, duration: 24, sequel: true }],
    });
  });

  it('même titre sans lien Netflix : gardé pour vérification ; ni lien ni titre : pas un anime', () => {
    expect(titleVerdict('Mercredi', [WEDNESDAY_DOUJIN])).toEqual({ title: 'Mercredi', showIds: [], titleMatch: true, titleEntries: [{ format: 'OVA', episodes: 1, duration: null, sequel: false }] });
    expect(titleVerdict('Dark', [UNRELATED])).toEqual({ title: 'Dark', showIds: [], titleMatch: false, titleEntries: [] });
    expect(titleVerdict('Breaking Bad', [])).toEqual({ title: 'Breaking Bad', showIds: [], titleMatch: false, titleEntries: [] });
  });

  it('fiches au titre exact seulement, avec leur structure (comparée à la série Netflix lue)', () => {
    expect(titleVerdict('Into the Night', [INTO_THE_NIGHT_MUSIC, SNOWFLAKE_MOVIE]).titleEntries).toEqual([{ format: 'MUSIC', episodes: 1, duration: 5, sequel: false }]);
    expect(titleVerdict('Happiness', [HAPPINESS]).titleEntries).toEqual([{ format: 'TV', episodes: 12, duration: 25, sequel: false }]);
  });
});

describe('NETFLIX_IMPORT_TITLES', () => {
  it('un verdict par titre, recherches réunies dans la file de fond', async () => {
    fakes.search.mockResolvedValue(new Map([['Ranma ½', [RANMA]], ['Dark', [UNRELATED]]]));
    expect(await checkNetflixTitles({ titles: ['Ranma ½', 'Dark'] })).toEqual({
      ok: true,
      data: [
        { title: 'Ranma ½', showIds: ['81301833'], titleMatch: true, titleEntries: [{ format: 'TV', episodes: 12, duration: 24, sequel: true }] },
        { title: 'Dark', showIds: [], titleMatch: false, titleEntries: [] },
      ],
    });
    expect(fakes.search).toHaveBeenCalledWith(['Ranma ½', 'Dark'], 'background');
  });

  it('aucun compte connecté : refusé sans recherche ; erreur AniList : message de l’API', async () => {
    fakes.connected = false;
    expect(await checkNetflixTitles({ titles: ['Ranma ½'] })).toEqual({ ok: false, code: 'NOT_CONNECTED', message: t('crImport.error.notConnected') });
    expect(fakes.search).not.toHaveBeenCalled();
    fakes.connected = true;
    fakes.search.mockRejectedValue(new ApiError('RATE_LIMITED', 'Trop de requêtes'));
    expect(await checkNetflixTitles({ titles: ['Ranma ½'] })).toEqual({ ok: false, code: 'API_ERROR', message: 'Trop de requêtes' });
  });
});
