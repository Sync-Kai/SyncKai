import { titleKey } from '../../shared/title';
import { MAX_NETFLIX_HISTORY_ROWS, needsMetadata, type NetflixRowTitle, type NetflixTitleVerdict } from './history';

// Historique Netflix depuis le fichier « Tout télécharger » de la page d'historique (pur, testé). Format relevé le
// 2026-12-08 sur des profils français, anglais et japonais : NetflixViewingHistory.csv, UTF-8 sans BOM, fins de ligne LF,
// en-tête « Title,Date » dans toutes les langues, une ligne par visionnage (la plus récente d'abord), champs entre
// guillemets, date M/D/YY (ignorée). Aucun identifiant Netflix : les séries sont retrouvées par les liens Netflix des
// fiches AniList trouvées pour leur titre (sources/netflix.ts). Le fichier est lu dans la page d'import, jamais envoyé.

/** Fichier plus gros : pas un historique Netflix (≈ 80 octets par ligne, 6 000 lignes ≈ 0,5 Mo) */
export const MAX_NETFLIX_CSV_BYTES = 10_000_000;

const clean = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Enregistrements CSV (RFC 4180) : « "" » dans un champ entre guillemets, virgules entre guillemets, LF ou CRLF ; `max` au plus */
function csvRecords(text: string, max: number): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length && records.length < max; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      record.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      field = '';
      // Ligne vide ignorée
      if (record.length > 1 || record[0] !== '') records.push(record);
      record = [];
    } else field += c;
  }
  if (records.length < max && (field !== '' || record.length > 0)) records.push([...record, field]);
  return records;
}

export type NetflixCsvRead = { ok: true; titles: string[]; partial: boolean } | { ok: false };

/** Texte du fichier → titres des lignes (les MAX_NETFLIX_HISTORY_ROWS plus récentes) ; autre fichier (en-tête différent) : refusé */
export function parseNetflixCsv(raw: string): NetflixCsvRead {
  const text = raw.startsWith('﻿') ? raw.slice(1) : raw;
  const [header, ...rows] = csvRecords(text, MAX_NETFLIX_HISTORY_ROWS + 2);
  if (header?.length !== 2 || header[0]?.trim() !== 'Title' || header[1]?.trim() !== 'Date') return { ok: false };
  const titles = rows.flatMap((row) => clean(row[0] ?? '').slice(0, 300) || []);
  return { ok: true, titles: titles.slice(0, MAX_NETFLIX_HISTORY_ROWS), partial: titles.length > MAX_NETFLIX_HISTORY_ROWS };
}

/**
 * Titre d'une ligne → série, saison, épisode. Segments séparés par « : » (deux-points ASCII puis espace) dans toutes les
 * langues relevées, japonais compris ; l'épisode n'est PAS entre guillemets (contrairement à la page, splitNetflixTitle).
 * Dernier segment = épisode, celui d'avant = saison à partir de 3 segments, le reste = série ; 1 segment : film (titre
 * entier). « Re:ZERO » (sans espace) et le deux-points pleine chasse « ： » d'un titre japonais ne sont jamais coupés.
 */
export function splitNetflixCsvTitle(title: string): NetflixRowTitle {
  const value = clean(title);
  const parts = value.split(/:\s+/).map(clean).filter(Boolean);
  if (parts.length < 2) return { series: value, season: null, episode: null };
  if (parts.length === 2) return { series: parts[0] ?? value, season: null, episode: parts[1] ?? null };
  return { series: parts.slice(0, -2).join(': '), season: parts.at(-2) ?? null, episode: parts.at(-1) ?? null };
}

/** Titres entiers gardés au plus par série vue avec ses saisons (une recherche AniList chacun) */
const MAX_FULL_TITLES = 3;

/** Série vue dans le fichier : son titre est cherché sur AniList (1er tour), les titres entiers au 2e tour si ce sont peut-être des films */
export interface NetflixCsvGroup {
  title: string;
  /** Titres entiers des lignes à 2 segments peut-être des films au titre avec « : » (voir groupNetflixCsvTitles) */
  full: string[];
  /** Toutes ses lignes ont un épisode (2 segments ou plus) : la recherche de la série ne lit pas les films liés */
  series: boolean;
}

/**
 * Titres (plus récents d'abord) → séries distinctes (titre normalisé), dans l'ordre du dernier visionnage. Une ligne à 2
 * segments est peut-être un film au titre avec « : » (« Demon Slayer: Infinity Castle ») : son titre entier est gardé pour le
 * 2e tour (netflixCsvFullSearches) s'il est le seul de sa série, une ligne par visionnage comprise (plusieurs : des
 * épisodes), ou si d'autres lignes de la série ont une saison (ses épisodes en ont une) : les MAX_FULL_TITLES plus récents.
 */
export function groupNetflixCsvTitles(titles: readonly string[]): NetflixCsvGroup[] {
  const groups = new Map<string, { title: string; full: Map<string, string>; seasons: boolean; film: boolean }>();
  for (const title of titles) {
    const { series, season, episode } = splitNetflixCsvTitle(title);
    const key = titleKey(series);
    const group = groups.get(key) ?? { title: series, full: new Map<string, string>(), seasons: false, film: false };
    groups.set(key, group);
    if (episode === null) group.film = true;
    else if (season !== null) group.seasons = true;
    else if (!group.full.has(titleKey(title))) group.full.set(titleKey(title), clean(title));
  }
  return [...groups.values()].map(({ title, full, seasons, film }) => ({ title, full: seasons || full.size === 1 ? [...full.values()].slice(0, MAX_FULL_TITLES) : [], series: !film }));
}

/** 1er tour : titres distincts des séries (une recherche AniList chacun), dans l'ordre des séries */
export function netflixCsvSearches(groups: readonly NetflixCsvGroup[]): string[] {
  const searches = new Map<string, string>();
  for (const { title } of groups) if (!searches.has(titleKey(title))) searches.set(titleKey(title), title);
  return [...searches.values()];
}

/**
 * 2e tour : titres entiers des seules séries dont la recherche a trouvé un lien Netflix ou le titre (needsMetadata). Chaque
 * recherche coûte une requête AniList de la limite par minute (relevé du 2026-12-08) ; un titre entier d'une série sans
 * rapport (le plus souvent pas un anime) n'est jamais cherché : la série reste ignorée. Titre déjà cherché au 1er tour
 * (série d'un autre groupe) : pas renvoyé, son verdict sert.
 */
export function netflixCsvFullSearches(groups: readonly NetflixCsvGroup[], verdicts: readonly NetflixTitleVerdict[]): string[] {
  const byKey = new Map(verdicts.map((verdict) => [titleKey(verdict.title), verdict]));
  const searches = new Map<string, string>();
  for (const { title, full } of groups) {
    const verdict = byKey.get(titleKey(title));
    if (!verdict || !needsMetadata(verdict)) continue;
    for (const film of full) if (!byKey.has(titleKey(film))) searches.set(titleKey(film), film);
  }
  return [...searches.values()];
}

/**
 * Séries Netflix à lire : identifiants liés par les fiches AniList trouvées (distincts, ordre du dernier visionnage).
 * Recherche d'une série (lignes d'épisode) : liens des seules fiches hors film / spécial / clip (`seriesShowIds` : Naruto
 * Shippuden lie 8 séries Netflix, films compris, pour 1 vue) ; film (un segment) et titre entier : tous les liens.
 * Verdicts des deux tours (netflixCsvSearches puis netflixCsvFullSearches).
 * Une série dont seule une fiche porte le titre, sans lien Netflix, ne peut pas être lue sans identifiant : comptée
 * (`unlinked`, la lecture de la page la retrouve), jamais devinée ni cherchée sur Netflix. Ni lien ni titre : ignorée.
 */
export function netflixCsvShows(groups: readonly NetflixCsvGroup[], verdicts: readonly NetflixTitleVerdict[]): { showIds: string[]; unlinked: number; ignored: number } {
  const byKey = new Map(verdicts.map((verdict) => [titleKey(verdict.title), verdict]));
  const showIds = new Set<string>();
  let unlinked = 0;
  let ignored = 0;
  for (const group of groups) {
    // Première recherche = la série ; les suivantes, les titres entiers (films possibles), sans verdict s'ils n'ont pas été cherchés
    const searches = [group.title, ...group.full];
    const found = searches.flatMap((search) => byKey.get(titleKey(search)) ?? []);
    const ids = searches.flatMap((search, index) => {
      const verdict = byKey.get(titleKey(search));
      return !verdict ? [] : group.series && index === 0 ? (verdict.seriesShowIds ?? verdict.showIds) : verdict.showIds;
    });
    if (ids.length > 0) ids.forEach((id) => showIds.add(id));
    else if (found.some((verdict) => verdict.titleMatch)) unlinked++;
    else ignored++;
  }
  return { showIds: [...showIds], unlinked, ignored };
}
