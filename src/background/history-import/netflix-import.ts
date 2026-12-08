import { t } from '../../i18n';
import { createLogger } from '../../browser/logger';
import type { NetflixTitlesPayload, NetflixTitlesResult, NetflixTitleVerdict } from '../../platforms/netflix/history';
import { normalizeTitle } from '../../shared/title';
import { ApiError } from '../errors';
import { searchNetflixFilter, type NetflixFilterMedia } from '../anilist/media';
import { netflixShowIdInLink } from '../sync/matching/policies/netflix';
import { getConnectedTrackers } from '../trackers';

// Import de l'historique Netflix : filtre « anime » des titres de l'historique, AVANT toute requête à Netflix. Une
// recherche AniList par titre (requête allégée, NETFLIX_TITLES_PER_REQUEST titres par requête GraphQL, file de fond,
// cache à part : searchNetflixFilter) ; un titre n'est
// gardé que si une fiche trouvée renvoie vers une série Netflix (/title/{id}) ou porte exactement ce titre. Les titres
// eux-mêmes ne sont jamais journalisés (historique de l'utilisateur).

const log = createLogger('netflix-import');

/** Formats AniList jamais lus comme la série d'une recherche de série (import depuis le fichier) */
const NOT_SERIES_FORMATS: readonly string[] = ['MOVIE', 'SPECIAL', 'MUSIC'];

/** Verdict d'un titre d'après les fiches trouvées par sa recherche (pur, testé) */
export function titleVerdict(title: string, media: readonly NetflixFilterMedia[]): NetflixTitleVerdict {
  const linked = (entries: readonly NetflixFilterMedia[]): string[] => [...new Set(entries.flatMap((m) => m.externalLinkUrls.flatMap((url) => netflixShowIdInLink(url) ?? [])))];
  const showIds = linked(media);
  // Recherche d'une série (fichier) : les films, spéciaux et clips de la franchise ne sont pas la série vue (Naruto Shippuden : 8 liens → 1)
  const seriesShowIds = linked(media.filter((m) => m.format === null || !NOT_SERIES_FORMATS.includes(m.format)));
  const key = normalizeTitle(title);
  const exact = key.length > 0 ? media.filter((m) => m.titles.some((candidate) => normalizeTitle(candidate) === key)) : [];
  // Structure des fiches au titre exact : comparée à la série lue si AniList ne la lie pas (titleOnlyContradicted)
  const titleEntries = exact.map((m) => ({
    format: m.format,
    episodes: m.episodes,
    duration: m.duration ?? null,
    sequel: m.relations.some((relation) => relation.relationType === 'SEQUEL' && relation.type === 'ANIME'),
  }));
  return { title, showIds, seriesShowIds, titleMatch: exact.length > 0, titleEntries };
}

/** NETFLIX_IMPORT_TITLES : verdict de chaque titre (une requête AniList allégée de fond au plus, rien d'écrit) */
export async function checkNetflixTitles({ titles }: NetflixTitlesPayload): Promise<NetflixTitlesResult> {
  try {
    if ((await getConnectedTrackers()).length === 0) return { ok: false, code: 'NOT_CONNECTED', message: t('crImport.error.notConnected') };
    const results = await searchNetflixFilter(titles);
    const verdicts = titles.map((title) => titleVerdict(title, results.get(title) ?? []));
    log.info(`Filtre Netflix : ${verdicts.filter((v) => v.showIds.length > 0 || v.titleMatch).length} / ${titles.length} titres gardés`);
    return { ok: true, data: verdicts };
  } catch (error: unknown) {
    if (!(error instanceof ApiError)) log.error('Erreur inattendue (filtre de l’import Netflix) :', error);
    return { ok: false, code: 'API_ERROR', message: error instanceof ApiError ? error.message : t('crImport.error.unexpected') };
  }
}
