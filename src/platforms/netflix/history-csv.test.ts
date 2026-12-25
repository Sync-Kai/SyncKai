import { describe, expect, it } from 'vitest';
import { MAX_NETFLIX_HISTORY_ROWS, type NetflixTitleVerdict } from './history';
import { groupNetflixCsvTitles, netflixCsvFullSearches, netflixCsvSearches, netflixCsvShows, parseNetflixCsv, splitNetflixCsvTitle } from './history-csv';

// Fichier « Tout télécharger » de la page d'historique Netflix (NetflixViewingHistory.csv, format relevé le 2026-12-08 sur
// des profils français, anglais et japonais) : en-tête « Title,Date », un visionnage par ligne, le plus récent d'abord,
// champs entre guillemets, date M/D/YY. Lignes INVENTÉES dans ce format (jamais le fichier d'un utilisateur).
const FR = [
  'Title,Date',
  '"Frieren: La fin de l\'aventure","12/3/26"',
  '"Frieren: Le héros est mort","12/2/26"',
  '"Alice in Borderland: Saison 1: Épisode 1","11/30/26"',
  '"Le Voyage de Chihiro","11/29/26"',
  '"Demon Slayer: Infinity Castle","11/28/26"',
  '',
].join('\n');

const EN = [
  'Title,Date',
  '"Frieren: Beyond Journey\'s End: The Journey\'s End","12/3/26"',
  '"Re:ZERO -Starting Life in Another World-: Season 3: Episode 5","12/1/26"',
  '"Alice in Borderland: Limited Series: Episode 2","11/30/26"',
  '"Mobile Suit Gundam: The Witch from Mercury: Season 1: Episode 2","11/29/26"',
  '"Hello, ""World"": Part 2: Episode 1","11/28/26"',
].join('\r\n');

const JA = ['Title,Date', '"今際の国のアリス: シーズン1: エピソード１","12/3/26"', '"ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン: 第1話","12/2/26"', '"千と千尋の神隠し","12/1/26"', ''].join('\n');

describe('fichier d’historique Netflix (CSV)', () => {
  it('lit le titre de chaque ligne, le plus récent d’abord (FR, LF)', () => {
    expect(parseNetflixCsv(FR)).toEqual({
      ok: true,
      titles: ['Frieren: La fin de l\'aventure', 'Frieren: Le héros est mort', 'Alice in Borderland: Saison 1: Épisode 1', 'Le Voyage de Chihiro', 'Demon Slayer: Infinity Castle'],
      partial: false,
    });
  });

  it('guillemets doublés et virgule entre guillemets ; fins de ligne CRLF (EN)', () => {
    const read = parseNetflixCsv(EN);
    expect(read.ok && read.titles).toEqual([
      'Frieren: Beyond Journey\'s End: The Journey\'s End',
      'Re:ZERO -Starting Life in Another World-: Season 3: Episode 5',
      'Alice in Borderland: Limited Series: Episode 2',
      'Mobile Suit Gundam: The Witch from Mercury: Season 1: Episode 2',
      'Hello, "World": Part 2: Episode 1',
    ]);
  });

  it('BOM ignoré ; profil japonais', () => {
    const read = parseNetflixCsv(`﻿${JA}`);
    expect(read.ok && read.titles).toEqual(['今際の国のアリス: シーズン1: エピソード１', 'ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン: 第1話', '千と千尋の神隠し']);
  });

  it('en-tête seul : historique vide', () => {
    expect(parseNetflixCsv('Title,Date\n')).toEqual({ ok: true, titles: [], partial: false });
  });

  it('autre fichier (en-tête différent, vide, binaire) : refusé', () => {
    expect(parseNetflixCsv('Name,Date\n"A","1/1/26"\n').ok).toBe(false);
    expect(parseNetflixCsv('Title,Date,Profile\n"A","1/1/26","x"\n').ok).toBe(false);
    expect(parseNetflixCsv('').ok).toBe(false);
    expect(parseNetflixCsv('\u0000PK\u0003\u0004').ok).toBe(false);
  });

  it('au plus MAX_NETFLIX_HISTORY_ROWS lignes (les plus récentes) : au-delà, historique partiel', () => {
    const rows = Array.from({ length: MAX_NETFLIX_HISTORY_ROWS + 2 }, (_, i) => `"Série ${i}: Saison 1: Épisode 1","1/1/26"`);
    const read = parseNetflixCsv(['Title,Date', ...rows].join('\n'));
    expect(read.ok && read.titles.length).toBe(MAX_NETFLIX_HISTORY_ROWS);
    expect(read.ok && read.titles[0]).toBe('Série 0: Saison 1: Épisode 1');
    expect(read.ok && read.partial).toBe(true);
  });
});

describe('titre d’une ligne du fichier (sans guillemets autour de l’épisode)', () => {
  it('1 segment : film ou titre seul', () => {
    expect(splitNetflixCsvTitle('Le Voyage de Chihiro')).toEqual({ series: 'Le Voyage de Chihiro', season: null, episode: null });
    // « : » sans espace : jamais coupé
    expect(splitNetflixCsvTitle('Re:ZERO')).toEqual({ series: 'Re:ZERO', season: null, episode: null });
  });

  it('2 segments : série et épisode', () => {
    expect(splitNetflixCsvTitle('Frieren: La fin de l\'aventure')).toEqual({ series: 'Frieren', season: null, episode: 'La fin de l\'aventure' });
  });

  it('3 segments : série, saison, épisode (FR, EN, JA avec chiffres pleine chasse)', () => {
    expect(splitNetflixCsvTitle('Alice in Borderland: Saison 1: Épisode 1')).toEqual({ series: 'Alice in Borderland', season: 'Saison 1', episode: 'Épisode 1' });
    expect(splitNetflixCsvTitle('Re:ZERO -Starting Life in Another World-: Season 3: Episode 5')).toEqual({ series: 'Re:ZERO -Starting Life in Another World-', season: 'Season 3', episode: 'Episode 5' });
    expect(splitNetflixCsvTitle('今際の国のアリス: シーズン1: エピソード１')).toEqual({ series: '今際の国のアリス', season: 'シーズン1', episode: 'エピソード１' });
    // Série dont le nom contient « : », sans saison : coupée comme par la lecture de la page (accepté)
    expect(splitNetflixCsvTitle('Frieren: Beyond Journey\'s End: The Journey\'s End')).toEqual({ series: 'Frieren', season: 'Beyond Journey\'s End', episode: 'The Journey\'s End' });
  });

  it('4 segments : le nom de la série garde son « : »', () => {
    expect(splitNetflixCsvTitle('Mobile Suit Gundam: The Witch from Mercury: Season 1: Episode 2')).toEqual({ series: 'Mobile Suit Gundam: The Witch from Mercury', season: 'Season 1', episode: 'Episode 2' });
  });

  it('deux-points pleine chasse « ： » dans un titre japonais : jamais coupé', () => {
    expect(splitNetflixCsvTitle('ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン: 第1話')).toEqual({ series: 'ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン', season: null, episode: '第1話' });
    expect(splitNetflixCsvTitle('ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン')).toEqual({ series: 'ソードアート・オンライン オルタナティブ：ガンゲイル・オンライン', season: null, episode: null });
  });
});

const verdict = (title: string, patch: Partial<NetflixTitleVerdict> = {}): NetflixTitleVerdict => ({ title, showIds: [], titleMatch: false, titleEntries: [], ...patch });

describe('séries du fichier et recherches AniList', () => {
  it('lignes → séries (titre normalisé), dans l’ordre du dernier visionnage', () => {
    const groups = groupNetflixCsvTitles(['Frieren: La fin de l\'aventure', 'Alice in Borderland: Saison 1: Épisode 2', 'FRIEREN: Le héros est mort', 'Alice in Borderland: Saison 1: Épisode 1', '今際の国のアリス: シーズン1: エピソード１', '今際の国のアリス: シーズン1: エピソード２']);
    expect(groups).toEqual([
      { title: 'Frieren', full: [], series: true },
      { title: 'Alice in Borderland', full: [], series: true },
      { title: '今際の国のアリス', full: [], series: true },
    ]);
  });

  it('seul titre à 2 segments de sa série (film au titre avec « : » ?) : titre entier gardé à part, 1er tour = séries seulement', () => {
    const groups = groupNetflixCsvTitles(['Demon Slayer: Infinity Castle', 'Frieren: La fin de l\'aventure', 'Frieren: Le héros est mort', 'Le Voyage de Chihiro']);
    expect(groups).toEqual([
      { title: 'Demon Slayer', full: ['Demon Slayer: Infinity Castle'], series: true },
      { title: 'Frieren', full: [], series: true },
      // Film (un seul segment) : tous les liens de sa recherche seront lus
      { title: 'Le Voyage de Chihiro', full: [], series: false },
    ]);
    // Une recherche par titre distinct, sans les titres entiers (2e tour)
    expect(netflixCsvSearches([...groups, { title: 'demon slayer', full: [], series: true }])).toEqual(['Demon Slayer', 'Frieren', 'Le Voyage de Chihiro']);
    expect(netflixCsvSearches(groupNetflixCsvTitles(['Demon Slayer: Infinity Castle', 'Frieren: A', 'Frieren: B']))).toEqual(['Demon Slayer', 'Frieren']);
  });

  it('film au titre avec « : » revu, ou vu avec sa série : titre entier gardé, ses liens lus en plus de ceux de la série', () => {
    const film = 'Demon Slayer: Infinity Castle';
    for (const titles of [[film, film], [film, 'Demon Slayer: Tanjiro Kamado, Unwavering Resolve Arc: Cruelty']]) {
      const groups = groupNetflixCsvTitles(titles);
      expect(groups).toEqual([{ title: 'Demon Slayer', full: [film], series: true }]);
      const series = verdict('Demon Slayer', { showIds: ['80000001', '80000002'], seriesShowIds: ['80000001'] });
      expect(netflixCsvFullSearches(groups, [series])).toEqual([film]);
      expect(netflixCsvShows(groups, [series, verdict(film, { showIds: ['80000002'], seriesShowIds: [] })])).toEqual({ showIds: ['80000001', '80000002'], unlinked: 0, ignored: 0 });
    }
  });

  it('série vue avec ses saisons : au plus 3 titres à 2 segments gardés, les plus récents, chacun une fois', () => {
    const [group] = groupNetflixCsvTitles(['Berserk: Film D', 'Berserk: Film C', 'BERSERK: film d', 'Berserk: Saison 1: Épisode 1', 'Berserk: Film B', 'Berserk: Film A']);
    expect(group).toEqual({ title: 'Berserk', full: ['Berserk: Film D', 'Berserk: Film C', 'Berserk: Film B'], series: true });
  });

  // Chaque recherche coûte une requête AniList de la limite par minute (relevé du 2026-12-08) : titre entier au 2e tour seulement si la série est liée
  it('2e tour : titre entier cherché seulement si la recherche de sa série a trouvé un lien Netflix ou le titre', () => {
    const groups = groupNetflixCsvTitles(['Demon Slayer: Infinity Castle', 'Frieren: A', 'Frieren: B']);
    expect(netflixCsvFullSearches(groups, [verdict('Demon Slayer', { showIds: ['80000001'] }), verdict('Frieren')])).toEqual(['Demon Slayer: Infinity Castle']);
    expect(netflixCsvFullSearches(groups, [verdict('Demon Slayer', { titleMatch: true }), verdict('Frieren')])).toEqual(['Demon Slayer: Infinity Castle']);
    expect(netflixCsvFullSearches(groups, [verdict('Demon Slayer'), verdict('Frieren', { showIds: ['80000003'] })])).toEqual([]);
  });

  it('2e tour : titre entier déjà cherché au 1er tour (série d’un autre groupe) jamais renvoyé, son verdict réutilisé', () => {
    const groups = groupNetflixCsvTitles(['Attack on Titan: Final Season', 'Attack on Titan: Final Season: Saison 1: Épisode 1']);
    const round1 = netflixCsvSearches(groups);
    expect(round1).toEqual(['Attack on Titan', 'Attack on Titan: Final Season']);
    const verdicts = [verdict('Attack on Titan', { titleMatch: true }), verdict('Attack on Titan: Final Season', { showIds: ['x', 'y'], seriesShowIds: ['x'] })];
    expect(netflixCsvFullSearches(groups, verdicts)).toEqual([]);
    // Titre entier : tous les liens du verdict du 1er tour ; série de l'autre groupe : liens hors film
    expect(netflixCsvShows(groups, verdicts)).toEqual({ showIds: ['x', 'y'], unlinked: 0, ignored: 0 });
  });

  it('identifiants Netflix des fiches AniList trouvées (1er + 2e tour) ; titre seul compté (jamais demandé à Netflix) ; le reste ignoré', () => {
    const groups = groupNetflixCsvTitles(['Demon Slayer: Infinity Castle', 'Frieren: A', 'Frieren: B', 'Alice in Borderland: Saison 1: Épisode 1', 'Mercredi: Saison 1: Épisode 1', 'Ranma ½: Saison 1: Épisode 1']);
    // Verdicts du filtre (un par titre cherché)
    const round1 = [
      verdict('Demon Slayer', { showIds: ['80000001'], titleMatch: true }),
      verdict('Frieren', { showIds: ['80000003'] }),
      verdict('Alice in Borderland', { titleMatch: true }),
      verdict('Mercredi'),
      verdict('Ranma ½', { showIds: ['80000003'] }),
    ];
    expect(round1.map((v) => v.title)).toEqual(netflixCsvSearches(groups));
    expect(netflixCsvFullSearches(groups, round1)).toEqual(['Demon Slayer: Infinity Castle']);
    const round2 = [verdict('Demon Slayer: Infinity Castle', { showIds: ['80000002', '80000001'] })];
    expect(netflixCsvShows(groups, [...round1, ...round2])).toEqual({ showIds: ['80000001', '80000002', '80000003'], unlinked: 1, ignored: 1 });
  });

  it('série sans rapport vue sur une ligne à 2 segments : titre entier jamais cherché, comptée comme ignorée (perte acceptée : « Lire la page »)', () => {
    const groups = groupNetflixCsvTitles(['Squid Game: Le Défi', 'Frieren: A', 'Frieren: B']);
    const round1 = [verdict('Squid Game'), verdict('Frieren', { showIds: ['80000003'] })];
    expect(netflixCsvFullSearches(groups, round1)).toEqual([]);
    expect(netflixCsvShows(groups, round1)).toEqual({ showIds: ['80000003'], unlinked: 0, ignored: 1 });
  });

  it('recherche d’une série (lignes d’épisode) : liens des seules fiches hors film / spécial / clip ; film et titre entier : tous les liens', () => {
    const groups = groupNetflixCsvTitles(['Naruto Shippuden: Saison 1: Épisode 2', 'Naruto Shippuden: Saison 1: Épisode 1', 'Demon Slayer: Infinity Castle', 'Le Voyage de Chihiro', 'Mercredi: Saison 1: Épisode 1', 'Dark: Saison 1: Épisode 1']);
    const verdicts = [
      verdict('Naruto Shippuden', { showIds: ['a', 'b', 'c'], seriesShowIds: ['a'], titleMatch: true }),
      // Série cherchée ET titre entier (vu une fois) : la série réduite, le titre entier complet
      verdict('Demon Slayer', { showIds: ['d', 'e'], seriesShowIds: ['d'] }),
      verdict('Demon Slayer: Infinity Castle', { showIds: ['e', 'f'], seriesShowIds: [] }),
      // Film (un seul segment) : tous ses liens
      verdict('Le Voyage de Chihiro', { showIds: ['g', 'h'], seriesShowIds: [] }),
      verdict('Mercredi', { titleMatch: true, seriesShowIds: [] }),
      verdict('Dark'),
    ];
    expect(netflixCsvShows(groups, verdicts)).toEqual({ showIds: ['a', 'd', 'e', 'f', 'g', 'h'], unlinked: 1, ignored: 1 });
  });

  it('verdict sans seriesShowIds (service worker d’une version précédente) : showIds', () => {
    const groups = groupNetflixCsvTitles(['Naruto Shippuden: Saison 1: Épisode 2', 'Naruto Shippuden: Saison 1: Épisode 1']);
    expect(netflixCsvShows(groups, [verdict('Naruto Shippuden', { showIds: ['a', 'b', 'c'] })])).toEqual({ showIds: ['a', 'b', 'c'], unlinked: 0, ignored: 0 });
  });

  it('série dont seuls des films sont liés : aucune série à lire, comptée comme ignorée (ni lien de série ni titre)', () => {
    const groups = groupNetflixCsvTitles(['Bubble: Épisode 1', 'Bubble: Épisode 2']);
    expect(netflixCsvShows(groups, [verdict('Bubble', { showIds: ['x'], seriesShowIds: [] })])).toEqual({ showIds: [], unlinked: 0, ignored: 1 });
  });
});
