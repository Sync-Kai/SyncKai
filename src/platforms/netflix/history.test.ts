import { describe, expect, it } from 'vitest';
import { movieShow, NETFLIX_ROWS, ONE_PIECE_E1170, onePieceShow, RANMA_S1E5, ranmaShow } from '../../shared/__fixtures__/netflix-history';
import { isCrHistoryResult } from '../crunchyroll/history';
import { toEpisodeInfo } from '../../shared/cr-import';
import { isNetflixShowMetadata, type NetflixShowMetadata } from './metadata';
import {
  groupNetflixRows,
  isNetflixPageState,
  isNetflixTitlesPayload,
  isNetflixWatched,
  keepsShow,
  MAX_NETFLIX_HISTORY_ROWS,
  needsMetadata,
  NETFLIX_CLICK_GAP_MS,
  NETFLIX_GROWTH_TIMEOUT_MS,
  NETFLIX_MAX_STALLS,
  NETFLIX_PAGE_ROWS,
  NETFLIX_READY_TIMEOUT_MS,
  netflixPageProblem,
  parseNetflixRow,
  readNetflixHistory,
  reduceNetflixShow,
  splitNetflixTitle,
  titleOnlyContradicted,
  type NetflixPageState,
  type NetflixTab,
  type NetflixTitleEntry,
} from './history';

describe('lignes de l’historique Netflix', () => {
  it('identifiant du lien /title/{id} et texte nettoyé ; ligne illisible ignorée', () => {
    expect(parseNetflixRow({ href: '/title/81301838', text: '  Ranma ½ :  Saison 1 : "Épisode 5" ' })).toEqual({ id: '81301838', text: 'Ranma ½ : Saison 1 : "Épisode 5"' });
    expect(parseNetflixRow({ href: 'https://www.netflix.com/title/81301838?trackId=1', text: 'X' })).toEqual({ id: '81301838', text: 'X' });
    // Lien absolu de la page /settings/viewed (2026-11-13)
    expect(parseNetflixRow({ href: 'https://www.netflix.com/title/80000001', text: 'X' })).toEqual({ id: '80000001', text: 'X' });
    expect(parseNetflixRow({ href: '/reportproblem/81301838', text: 'Signaler un problème' })).toBeNull();
    expect(parseNetflixRow({ href: '/title/81301838', text: '   ' })).toBeNull();
    expect(parseNetflixRow({ href: '/title/1234567890123', text: 'trop long' })).toBeNull();
    expect(parseNetflixRow(null)).toBeNull();
  });

  it('série, saison et épisode en français, anglais et allemand', () => {
    expect(splitNetflixTitle('Ranma ½ : Saison 1 : "Épisode 5"')).toEqual({ series: 'Ranma ½', season: 'Saison 1', episode: 'Épisode 5' });
    // Espace insécable avant les deux-points (typographie française)
    expect(splitNetflixTitle('One Piece : Elbaph Arc : « Épisode 1180 »')).toEqual({ series: 'One Piece', season: 'Elbaph Arc', episode: 'Épisode 1180' });
    expect(splitNetflixTitle('Demon Slayer: Kimetsu no Yaiba: Season 1: "Cruelty"')).toEqual({ series: 'Demon Slayer: Kimetsu no Yaiba', season: 'Season 1', episode: 'Cruelty' });
    expect(splitNetflixTitle('Ranma1/2: Staffel 1: „Folge 3“')).toEqual({ series: 'Ranma1/2', season: 'Staffel 1', episode: 'Folge 3' });
    expect(splitNetflixTitle('Mercredi : Mini-série : "Épisode 1"')).toEqual({ series: 'Mercredi', season: 'Mini-série', episode: 'Épisode 1' });
    // Deux-points dans le titre de l'épisode : seule la dernière partie entre guillemets est l'épisode
    expect(splitNetflixTitle('Re:ZERO: Season 3: "Theft: The Beginning"')).toEqual({ series: 'Re:ZERO', season: 'Season 3', episode: 'Theft: The Beginning' });
    // Série sans saison : le titre entier avant l'épisode
    expect(splitNetflixTitle('Cyberpunk Edgerunners : "Révolution"')).toEqual({ series: 'Cyberpunk Edgerunners', season: null, episode: 'Révolution' });
  });

  it('guillemets de toutes les langues de profil, ouvrants comme fermants', () => {
    const quoted: readonly (readonly [string, string])[] = [
      ['“', '”'], // anglais, espagnol d'Amérique latine, portugais du Brésil, chinois
      ['”', '”'], // suédois
      ['„', '“'], // allemand, tchèque
      ['„', '”'], // polonais, roumain
      ['«', '»'], // français, italien, espagnol, russe, ukrainien
      ['»', '«'], // allemand (variante)
      ['‹', '›'], // guillemets simples français
      ['›', '‹'],
      ['‚', '‘'], // guillemets simples allemands
      ['‘', '’'], // guillemets simples anglais
      ['「', '」'], // japonais, chinois traditionnel
      ['『', '』'],
      ['"', '"'],
    ];
    for (const [open, close] of quoted) {
      expect(splitNetflixTitle(`Ranma ½: Season 1: ${open}Episode 5${close}`)).toEqual({ series: 'Ranma ½', season: 'Season 1', episode: 'Episode 5' });
    }
    // Apostrophe typographique dans le titre de la série : pas un guillemet hors d'un début de segment
    expect(splitNetflixTitle('JoJo’s Bizarre Adventure: Season 5: “Golden Wind”')).toEqual({ series: 'JoJo’s Bizarre Adventure', season: 'Season 5', episode: 'Golden Wind' });
  });

  it('deux-points pleine chasse (chinois, japonais) avec ou sans espace', () => {
    expect(splitNetflixTitle('鬼灭之刃：第 1 季：“残酷”')).toEqual({ series: '鬼灭之刃', season: '第 1 季', episode: '残酷' });
    expect(splitNetflixTitle('ONE PIECE： シーズン1： 「第1話」')).toEqual({ series: 'ONE PIECE', season: 'シーズン1', episode: '第1話' });
    expect(splitNetflixTitle('サイバーパンク エッジランナーズ：「革命」')).toEqual({ series: 'サイバーパンク エッジランナーズ', season: null, episode: '革命' });
    // Sans guillemets : film, deux-points pleine chasse compris
    expect(splitNetflixTitle('ゴジラ-1.0：マイナスカラー')).toEqual({ series: 'ゴジラ-1.0：マイナスカラー', season: null, episode: null });
  });

  it('film : titre entier, deux-points compris', () => {
    expect(splitNetflixTitle('Le Voyage de Chihiro')).toEqual({ series: 'Le Voyage de Chihiro', season: null, episode: null });
    expect(splitNetflixTitle('Godzilla Minus One: Minus Color')).toEqual({ series: 'Godzilla Minus One: Minus Color', season: null, episode: null });
  });

  it('séries distinctes, la plus récente d’abord, 3 vidéos au plus chacune', () => {
    expect(groupNetflixRows(NETFLIX_ROWS)).toEqual([
      { title: 'Ranma ½', movieIds: [RANMA_S1E5, '81301837', '81301834'] },
      { title: 'One Piece', movieIds: ['82000024', '82000006'] },
      { title: 'Mercredi', movieIds: ['81231974', '81231975'] },
      { title: 'Le Voyage de Chihiro', movieIds: ['60023642'] },
    ]);
  });
});

// ─── Lecture pilotée (faux onglet) ────────────────────────────────────────

/** Onglet simulé : `pages` lignes de plus par clic, `total` lignes au plus ; bouton présent tant qu'il en reste */
function fakeTab(
  options: { initial?: number; perClick?: number; total?: number; path?: string; stuck?: boolean; list?: boolean; unknownLabel?: boolean; hidden?: (clicks: number) => boolean; onClick?: () => void } = {},
) {
  const perClick = options.perClick ?? 20;
  const total = options.total ?? 70;
  let rows = options.initial ?? 20;
  let clicks = 0;
  const tab: NetflixTab = {
    state: () =>
      Promise.resolve({ path: options.path ?? '/viewingactivity', rows, more: !options.unknownLabel && rows < total, gate: false, list: options.list ?? true, hidden: options.hidden?.(clicks) ?? false } satisfies NetflixPageState),
    clickMore: () => {
      options.onClick?.();
      clicks++;
      if (!options.stuck) rows = Math.min(total, rows + perClick);
      return Promise.resolve(true);
    },
    rows: () => Promise.resolve(Array.from({ length: rows }, (_, i) => ({ href: `/title/${81000000 + i}`, text: `Série ${i} : Saison 1 : "Épisode 1"` }))),
  };
  return { tab, clicks: () => clicks };
}

function clock() {
  let elapsed = 0;
  return { sleep: (ms: number) => ((elapsed += ms), Promise.resolve()), elapsed: () => elapsed };
}

describe('lecture de l’historique (« Voir plus » jusqu’à la fin)', () => {
  it('clique tant que le bouton existe, au plus un clic par seconde, puis lit toutes les lignes', async () => {
    const { tab, clicks } = fakeTab();
    const time = clock();
    const progress: number[] = [];
    const result = await readNetflixHistory(tab, { sleep: time.sleep, stopped: () => false }, (rows) => progress.push(rows));
    expect(result).toMatchObject({ ok: true, read: { clicks: 3, partial: false } });
    expect(result?.ok && result.read.rows).toHaveLength(70);
    expect(clicks()).toBe(3);
    expect(progress).toEqual([20, 40, 60, 70]);
    expect(time.elapsed()).toBeGreaterThanOrEqual(3 * NETFLIX_CLICK_GAP_MS);
  });

  it('nouvelles lignes dès le premier relevé : 500 ms entre deux clics (Netflix répond en ≈ 140 ms, relevé du 2026-12-08)', async () => {
    const time = clock();
    const at: number[] = [];
    const { tab } = fakeTab({ perClick: 6, onClick: () => at.push(time.elapsed()) });
    await readNetflixHistory(tab, { sleep: time.sleep, stopped: () => false }, () => undefined);
    expect(at.length).toBeGreaterThan(2);
    const first = at[0] ?? 0;
    expect(at.slice(0, 3)).toEqual([first, first + 500, first + 1_000]);
  });

  it('6 lignes par clic sur /settings/viewed : 6 000 lignes (≈ 1 000 clics) lues en entier, sans limite de clics', async () => {
    const { tab, clicks } = fakeTab({ initial: 6, perClick: 6, total: MAX_NETFLIX_HISTORY_ROWS });
    const result = await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, () => undefined);
    expect(result).toMatchObject({ ok: true, read: { partial: false, moreUnrecognized: false } });
    expect(result?.ok && result.read.rows).toHaveLength(MAX_NETFLIX_HISTORY_ROWS);
    expect(clicks()).toBe(999);
  });

  it('onglet Netflix en arrière-plan pendant les clics : signalé par la progression, puis effacé une fois visible', async () => {
    const { tab } = fakeTab({ perClick: 10, hidden: (clicks) => clicks === 2 || clicks === 3 });
    const hidden: boolean[] = [];
    await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, (_rows, _clicks, isHidden) => hidden.push(isHidden));
    expect(hidden).toEqual([false, false, true, true, false, false]);
  });

  it('bouton sans effet : NETFLIX_MAX_STALLS clics puis arrêt, historique déclaré partiel', async () => {
    const { tab, clicks } = fakeTab({ stuck: true });
    const time = clock();
    const result = await readNetflixHistory(tab, { sleep: time.sleep, stopped: () => false }, () => undefined);
    expect(result).toMatchObject({ ok: true, read: { clicks: NETFLIX_MAX_STALLS, partial: true } });
    expect(clicks()).toBe(NETFLIX_MAX_STALLS);
    expect(time.elapsed()).toBeGreaterThanOrEqual(NETFLIX_MAX_STALLS * NETFLIX_GROWTH_TIMEOUT_MS);
  });

  it('limite de lignes atteinte : arrêt, partiel', async () => {
    const { tab } = fakeTab({ initial: MAX_NETFLIX_HISTORY_ROWS, total: MAX_NETFLIX_HISTORY_ROWS + 100 });
    const result = await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, () => undefined);
    expect(result).toMatchObject({ ok: true, read: { clicks: 0, partial: true } });
    expect(result?.ok && result.read.rows).toHaveLength(MAX_NETFLIX_HISTORY_ROWS);
  });

  it('profil dans une langue au « Voir plus » inconnu : première page pleine sans bouton reconnu → partiel, signalé', async () => {
    const { tab, clicks } = fakeTab({ unknownLabel: true });
    const result = await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, () => undefined);
    expect(result).toMatchObject({ ok: true, read: { clicks: 0, partial: true, moreUnrecognized: true } });
    expect(result?.ok && result.read.rows).toHaveLength(NETFLIX_PAGE_ROWS);
    expect(clicks()).toBe(0);
  });

  it('historique plus court qu’une page (aucun bouton) : complet, rien de signalé', async () => {
    const result = await readNetflixHistory(fakeTab({ initial: 12, total: 12 }).tab, { sleep: clock().sleep, stopped: () => false }, () => undefined);
    expect(result).toMatchObject({ ok: true, read: { clicks: 0, partial: false, moreUnrecognized: false } });
  });

  it('« Arrêter » : null, aucun clic de plus', async () => {
    const { tab, clicks } = fakeTab();
    let stop = false;
    const result = await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => stop }, (rows) => (stop = rows >= 40));
    expect(result).toBeNull();
    expect(clicks()).toBe(1);
  });

  it('page de connexion, choix du profil, autre page : code d’échec, aucun clic', async () => {
    for (const [path, code] of [
      ['/login', 'logged-out'],
      ['/be-fr/login', 'logged-out'],
      ['/browse', 'wrong-page'],
    ] as const) {
      const { tab, clicks } = fakeTab({ path });
      expect(await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, () => undefined)).toEqual({ ok: false, code });
      expect(clicks()).toBe(0);
    }
    expect(netflixPageProblem({ path: '/viewingactivity', rows: 0, more: false, gate: true, list: false , hidden: false })).toBe('logged-out');
    expect(netflixPageProblem({ path: '/be-fr/viewingactivity', rows: 3, more: false, gate: false, list: true , hidden: false })).toBeNull();
    // Nouvelle page de l'historique (/viewingactivity y redirige, relevé le 2026-11-13) ; l'ancienne reste acceptée
    for (const path of ['/settings/viewed', '/settings/viewed/', '/fr/settings/viewed']) {
      expect(netflixPageProblem({ path, rows: 6, more: true, gate: false, list: true , hidden: false }), path).toBeNull();
    }
    expect(netflixPageProblem({ path: '/viewingactivity', rows: 6, more: true, gate: false, list: true , hidden: false })).toBeNull();
    expect(netflixPageProblem({ path: '/settings/profile', rows: 0, more: false, gate: false, list: false , hidden: false })).toBe('wrong-page');
  });

  it('aucune ligne après NETFLIX_READY_TIMEOUT_MS : historique vide (liste présente) ou page modifiée', async () => {
    const empty = await readNetflixHistory(fakeTab({ initial: 0, total: 0 }).tab, { sleep: clock().sleep, stopped: () => false }, () => undefined);
    expect(empty).toEqual({ ok: true, read: { rows: [], clicks: 0, partial: false, moreUnrecognized: false } });
    const time = clock();
    const changed = await readNetflixHistory(fakeTab({ initial: 0, total: 0, list: false }).tab, { sleep: time.sleep, stopped: () => false }, () => undefined);
    expect(changed).toEqual({ ok: false, code: 'unavailable' });
    expect(time.elapsed()).toBeGreaterThanOrEqual(NETFLIX_READY_TIMEOUT_MS);
  });

  it('réponse inattendue de l’onglet : page modifiée', async () => {
    const tab: NetflixTab = { state: () => Promise.resolve({ path: 42 }), clickMore: () => Promise.resolve(false), rows: () => Promise.resolve([]) };
    expect(await readNetflixHistory(tab, { sleep: clock().sleep, stopped: () => false }, () => undefined)).toEqual({ ok: false, code: 'unavailable' });
    expect(isNetflixPageState({ path: '/viewingactivity', rows: -1, more: true, gate: false, list: true, hidden: false })).toBe(false);
    // Visibilité de l'onglet revalidée comme le reste (onglet ouvert avant la mise à jour : jamais, executeScript injecte la version courante)
    expect(isNetflixPageState({ path: '/settings/viewed', rows: 6, more: true, gate: false, list: true })).toBe(false);
    expect(isNetflixPageState({ path: '/settings/viewed', rows: 6, more: true, gate: false, list: true, hidden: 'yes' })).toBe(false);
    expect(isNetflixPageState({ path: '/settings/viewed', rows: 6, more: true, gate: false, list: true, hidden: true })).toBe(true);
  });
});

// ─── Points de lecture → saisons ──────────────────────────────────────────

describe('épisode vu d’après le dernier point de lecture', () => {
  it('position ≥ plus petite marque de fin connue (fin de visionnage, générique)', () => {
    expect(isNetflixWatched({ bookmark: { offset: 1308, watchedToEndOffset: 1269 }, runtime: 1462, creditsOffset: 1302 }, 85)).toBe(true);
    expect(isNetflixWatched({ bookmark: { offset: 1262, watchedToEndOffset: 1283 }, runtime: 1462, creditsOffset: 1293 }, 85)).toBe(false);
    // Générique seul
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: null }, runtime: 1462, creditsOffset: 1293 }, 85)).toBe(true);
  });

  it('sans marque : seuil de fin réglé (pourcentage de la durée) ; jamais vu, commencé, à 0 : non', () => {
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: null }, runtime: 1462, creditsOffset: null }, 85)).toBe(true);
    expect(isNetflixWatched({ bookmark: { offset: 1200, watchedToEndOffset: null }, runtime: 1462, creditsOffset: null }, 85)).toBe(false);
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: null }, runtime: null, creditsOffset: null }, 85)).toBe(false);
    expect(isNetflixWatched({ bookmark: null, runtime: 1462, creditsOffset: 1302 }, 85)).toBe(false);
    expect(isNetflixWatched({ bookmark: { offset: 0, watchedToEndOffset: 1269 }, runtime: 1462, creditsOffset: 1302 }, 85)).toBe(false);
    expect(isNetflixWatched({ runtime: 1462, creditsOffset: 1302 }, 85)).toBe(false);
  });

  it('déclencheur « pourcentage » (réglage) : seuil de la durée seulement, comme la synchro en direct', () => {
    // 1262 / 1462 = 86 % : vu à 85 % bien qu'avant les marques de fin
    expect(isNetflixWatched({ bookmark: { offset: 1262, watchedToEndOffset: 1283 }, runtime: 1462, creditsOffset: 1293 }, 85, 'percentage')).toBe(true);
    // 1300 / 1462 = 89 % : non vu à 90 % bien qu'après le générique
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: null }, runtime: 1462, creditsOffset: 1293 }, 90, 'percentage')).toBe(false);
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: null }, runtime: 1462, creditsOffset: 1293 }, 90, 'credits')).toBe(true);
    // Durée inconnue : les marques de fin servent de repli
    expect(isNetflixWatched({ bookmark: { offset: 1300, watchedToEndOffset: 1269 }, runtime: null, creditsOffset: null }, 85, 'percentage')).toBe(true);
    expect(isNetflixWatched({ bookmark: null, runtime: 1462, creditsOffset: null }, 85, 'percentage')).toBe(false);
  });
});

describe('série Netflix → une ligne par saison vue', () => {
  it('Ranma ½ (relevé réel) : S1 progression 5 (E6 non terminé), S2 jamais vue absente', () => {
    const seasons = reduceNetflixShow(ranmaShow(), 85);
    expect(seasons).toEqual([
      {
        seriesId: '81301833',
        seriesTitle: 'Ranma1/2',
        seriesSlug: null,
        seasonId: '81301833-s1',
        seasonNumber: 1,
        seasonTitle: null,
        episodeId: RANMA_S1E5,
        episodeTitle: 'Épisode 5',
        episodeNumber: 5,
        seasonEpisodeNumber: 5,
        watchedCount: 4,
        lastPlayedAt: null,
        platformSeasons: [12, 12],
        // Mêmes signaux que la lecture (relevé sans année de saison : aucune)
        signals: { seasonEpisodeCount: 12, episodeMinutes: 24.4, format: 'series' },
      },
    ]);
    // Déclencheur « pourcentage » : E6 (1262 s sur 1462, 86 %) compte comme vu à 85 %
    expect(reduceNetflixShow(ranmaShow(), 85, 'percentage')).toMatchObject([{ seasonNumber: 1, episodeNumber: 6, seasonEpisodeNumber: 6, watchedCount: 5 }]);
    expect(isCrHistoryResult({ seasons, stats: { items: 8, pages: 1, partial: false, ignored: 2 } })).toBe(true);
    expect(isCrHistoryResult({ seasons, stats: { items: 20, pages: 1, partial: true, moreUnrecognized: true } })).toBe(true);
    expect(isCrHistoryResult({ seasons, stats: { items: 20, pages: 1, partial: true, moreUnrecognized: 'yes' } })).toBe(false);
    // Même clé de correspondance et mêmes numéros que la page de lecture : netflix:{showId}:s{seq}
    const [s1] = seasons;
    if (!s1) throw new Error('saison absente');
    expect(toEpisodeInfo(s1, 'netflix')).toMatchObject({ platform: 'netflix', seriesId: '81301833', seasonNumber: 1, url: `https://www.netflix.com/watch/${RANMA_S1E5}`, platformSeasons: [12, 12] });
  });

  it('One Piece, arc Elbaph : lancé (5 s) et partiel (963 / 1417) jamais importés', () => {
    expect(reduceNetflixShow(onePieceShow(), 85)).toEqual([]);
  });

  it('One Piece, arc Elbaph : numérotation absolue (E1170 = 15e épisode de l’arc), comme en lecture', () => {
    expect(reduceNetflixShow(onePieceShow(true), 85)).toEqual([
      expect.objectContaining({ seasonId: '80107103-s40', seasonNumber: 40, seasonTitle: 'Elbaph Arc', episodeId: ONE_PIECE_E1170, episodeNumber: 1170, seasonEpisodeNumber: 15, watchedCount: 1, platformSeasons: [61, 25] }),
    ]);
  });

  it('film vu : épisode 1 sans saison ; film commencé : rien', () => {
    expect(reduceNetflixShow(movieShow(7300), 85)).toEqual([
      { seriesId: '60023642', seriesTitle: 'Spirited Away', seriesSlug: null, seasonId: '60023642-s0', seasonNumber: null, seasonTitle: null, episodeId: '60023642', episodeTitle: null, episodeNumber: 1, seasonEpisodeNumber: 1, watchedCount: 1, lastPlayedAt: null, signals: { format: 'movie', episodeMinutes: 124.8 } },
    ]);
    expect(reduceNetflixShow(movieShow(600), 85)).toEqual([]);
  });

  it('forme réduite avec points de lecture acceptée par la page d’import', () => {
    expect(isNetflixShowMetadata(ranmaShow())).toBe(true);
    expect(isNetflixShowMetadata(movieShow(10))).toBe(true);
    expect(isNetflixShowMetadata({ ...movieShow(10), bookmark: { offset: -1, watchedToEndOffset: null } })).toBe(false);
    expect(isNetflixShowMetadata({ ...movieShow(10), bookmark: { offset: 10, watchedToEndOffset: 'x' } })).toBe(false);
  });
});

describe('filtre « anime » (verdicts du service worker)', () => {
  it('métadonnées demandées seulement pour un titre lié à Netflix ou au même titre', () => {
    expect(needsMetadata({ showIds: ['81301833'], titleMatch: false })).toBe(true);
    expect(needsMetadata({ showIds: [], titleMatch: true })).toBe(true);
    expect(needsMetadata({ showIds: [], titleMatch: false })).toBe(false);
  });

  it('série lue gardée si AniList la lie, ou au même titre (vérification seulement)', () => {
    expect(keepsShow({ showIds: ['81301833', '81171925'], titleMatch: false }, { showId: '81301833' })).toBe(true);
    expect(keepsShow({ showIds: ['80107103'], titleMatch: false }, { showId: '81231974' })).toBe(false);
    expect(keepsShow({ showIds: [], titleMatch: true }, { showId: '81231974' })).toBe(true);
  });

  it('paquets de 10 titres au plus (2 lots par minute dans le quota de fond de 20 : une requête isolée ne coûte plus une minute)', () => {
    expect(isNetflixTitlesPayload({ titles: ['Ranma ½'] })).toBe(true);
    expect(isNetflixTitlesPayload({ titles: Array.from({ length: 10 }, (_, i) => `x${i}`) })).toBe(true);
    expect(isNetflixTitlesPayload({ titles: Array.from({ length: 11 }, (_, i) => `x${i}`) })).toBe(false);
    expect(isNetflixTitlesPayload({ titles: ['x'.repeat(301)] })).toBe(false);
  });
});

/** Série Netflix : saisons [épisodes, dernier épisode vu (seq)] de `minutes` minutes, épisodes vus jusqu'au bout */
function seriesShow(showId: number, minutes: number, seasons: readonly (readonly [count: number, watched: number])[]): NetflixShowMetadata {
  const runtime = minutes * 60;
  return {
    showId: String(showId),
    type: 'show',
    title: 'Série',
    runtime: null,
    creditsOffset: null,
    seasons: seasons.map(([count, watched], s) => ({
      seq: s + 1,
      title: `Saison ${s + 1}`,
      episodes: Array.from({ length: count }, (_, i) => ({
        id: String(showId + (s + 1) * 100 + i + 1),
        seq: i + 1,
        title: null,
        runtime,
        creditsOffset: runtime - 60,
        bookmark: i + 1 <= watched ? { offset: runtime, watchedToEndOffset: null } : null,
      })),
    })),
  };
}

describe('titre seul contredit par la série Netflix : pas un anime (relevé du 2026-11-13, décision du 2026-12-03)', () => {
  // Fiches AniList au titre exact (recherche AniList du 2026-12-03) ; aucune n'est liée à la série Netflix
  const ALICE_OVA: NetflixTitleEntry = { format: 'OVA', episodes: 3, duration: 23, sequel: false };
  const INTO_THE_NIGHT_MUSIC: NetflixTitleEntry = { format: 'MUSIC', episodes: 1, duration: 5, sequel: false };
  const SNOWFLAKE_MOVIE: NetflixTitleEntry = { format: 'MOVIE', episodes: 1, duration: 6, sequel: false };
  const HAPPINESS_TV: NetflixTitleEntry = { format: 'TV', episodes: 12, duration: 25, sequel: false };
  const GTO_TV: NetflixTitleEntry = { format: 'TV', episodes: 43, duration: 25, sequel: false };
  const titleOnly = (titleEntries: NetflixTitleEntry[]) => ({ showIds: [], titleEntries });
  const verdictFor = (show: NetflixShowMetadata, titleEntries: NetflixTitleEntry[]) => titleOnlyContradicted(titleOnly(titleEntries), show, reduceNetflixShow(show, 85));

  it('Alice in Borderland (3 saisons, S1 E8, S2 E16, S3 E22) contre l’OVA de 3 épisodes : ignorée', () => {
    const alice = seriesShow(81035908, 50, [[8, 8], [8, 8], [6, 6]]);
    expect(reduceNetflixShow(alice, 85).map((s) => [s.episodeNumber, s.seasonEpisodeNumber])).toEqual([[8, 8], [16, 8], [22, 6]]);
    expect(verdictFor(alice, [ALICE_OVA])).toBe(true);
    // Numéro d'épisode seul (durée égale) : contredit aussi
    expect(verdictFor(seriesShow(81035908, 24, [[8, 8]]), [ALICE_OVA])).toBe(true);
  });

  it('Into the Night (S1 E6, S2 E12) contre un clip et un film : ignorée', () => {
    const night = seriesShow(80990668, 40, [[6, 6], [6, 6]]);
    expect(verdictFor(night, [INTO_THE_NIGHT_MUSIC])).toBe(true);
    expect(verdictFor(night, [SNOWFLAKE_MOVIE])).toBe(true);
    // Format seul : série de plusieurs épisodes vus contre un film d'un épisode (durée inconnue)
    expect(verdictFor(seriesShow(80990668, 40, [[6, 2]]), [{ ...SNOWFLAKE_MOVIE, duration: null }])).toBe(true);
  });

  it('Happiness (mini-série, S1 E3, ~60 min) contre « Happiness! » (TV, 12 ép., 25 min) : ignorée', () => {
    expect(verdictFor(seriesShow(81512355, 60, [[12, 3]]), [HAPPINESS_TV])).toBe(true);
    // Écart de durée modéré (40 min contre 25 : 1,6×) : jamais une contradiction
    expect(verdictFor(seriesShow(81512355, 40, [[12, 3]]), [HAPPINESS_TV])).toBe(false);
  });

  it('GTO (S1 E43, 24 min) contre « GTO » (TV, 43 ép.) : reste à vérifier', () => {
    expect(verdictFor(seriesShow(70204989, 24, [[43, 43]]), [GTO_TV])).toBe(false);
  });

  it('une fiche au même titre non contredite suffit à garder la série', () => {
    expect(verdictFor(seriesShow(81512355, 60, [[12, 3]]), [HAPPINESS_TV, { format: 'TV', episodes: 12, duration: null, sequel: false }])).toBe(false);
    expect(verdictFor(seriesShow(81512355, 60, [[12, 3]]), [])).toBe(false);
  });

  it('série liée sur AniList : jamais écartée ici', () => {
    const alice = seriesShow(81035908, 50, [[8, 8]]);
    expect(titleOnlyContradicted({ showIds: ['81035908'], titleEntries: [ALICE_OVA] }, alice, reduceNetflixShow(alice, 85))).toBe(false);
  });

  it('numérotation continue : One Piece (E1170, fiche en cours) et saison Netflix réunissant deux fiches (suite) gardées', () => {
    const onePiece = onePieceShow(true);
    expect(titleOnlyContradicted(titleOnly([{ format: 'TV', episodes: null, duration: 24, sequel: false }]), onePiece, reduceNetflixShow(onePiece, 85))).toBe(false);
    // Mushoku Tensei sans lien : S1 Netflix de 23 épisodes (E20 vu) contre la 1re partie (11 ép.), suivie de « Part 2 »
    expect(verdictFor(seriesShow(80987039, 24, [[23, 20]]), [{ format: 'TV', episodes: 11, duration: 24, sequel: true }])).toBe(false);
    // Récapitulatif compté par la plateforme : 2 épisodes de plus tolérés
    expect(verdictFor(seriesShow(80987040, 24, [[14, 14]]), [{ format: 'TV', episodes: 12, duration: 24, sequel: false }])).toBe(false);
  });

  it('film Netflix contre une série AniList de plusieurs épisodes : ignoré ; contre un film de même durée : gardé', () => {
    const movie = movieShow(7300);
    const seasons = reduceNetflixShow(movie, 85);
    expect(titleOnlyContradicted(titleOnly([{ format: 'TV', episodes: 12, duration: null, sequel: false }]), movie, seasons)).toBe(true);
    expect(titleOnlyContradicted(titleOnly([{ format: 'MOVIE', episodes: 1, duration: 125, sequel: false }]), movie, seasons)).toBe(false);
  });
});
