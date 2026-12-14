import { getLocale, t, tl, tpl, type Locale } from '../i18n/core';
import type { StreamingPlatform } from './episode.types';
import { STREAMING_PLATFORMS } from '../platforms/registry';
import { releasedEpisodes, isFinished } from './released-episodes';
import { episodesToCatchUp, remainingMinutes } from './remaining-time';
import type { AiringStatus, NextEpisodeBadge, PlatformLink, WatchingEntry, WatchingList, WatchingSort } from './watching.types';

export { airedEpisodes, releasedEpisodes } from './released-episodes';

// Fonctions pures partagées par le service worker (tri, liens) et le popup (affichage).

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** GET_WATCHING sans `force` (ouverture du popup ou du panneau) : liste en cache servie sans requête pendant 90 s (PERF-04) */
export const WATCHING_REVALIDATE_MS = 90 * 1000;
/** Alertes de sortie : liste « En cours » rechargée par la vérification horaire au-delà de 12 h (ALRT-01) */
export const WATCHING_MAX_AGE_MS = 12 * HOUR;
/** Tolérance d'horloge : une liste datée du futur au-delà est périmée */
const WATCHING_CLOCK_SKEW_MS = 5 * MINUTE;

/**
 * Liste en cache utilisable sans requête : moins de `maxAgeMs`, et aucune synchro SyncKai depuis sa lecture
 * (`lastSyncAt`, ms) qui aurait changé une progression.
 */
export function isWatchingFresh(list: Pick<WatchingList, 'fetchedAt'> | null, now: number, maxAgeMs: number, lastSyncAt: number | null = null): boolean {
  if (!list) return false;
  const age = now - list.fetchedAt;
  if (age < -WATCHING_CLOCK_SKEW_MS || age >= maxAgeMs) return false;
  return lastSyncAt === null || lastSyncAt <= list.fetchedAt;
}


/** Délai compact avant une sortie : "12 min", "18 h", "2 j" (arrondi à l'inférieur, minimum 1). */
function formatCountdown(ms: number): string {
  if (ms < HOUR) return t('time.countdown.minutes', { count: Math.max(1, Math.floor(ms / MINUTE)) });
  if (ms < DAY) return t('time.countdown.hours', { count: Math.max(1, Math.floor(ms / HOUR)) });
  return t('time.countdown.days', { count: Math.floor(ms / DAY) });
}

/**
 * Pastille d'état d'une ligne, dans la langue active, à l'instant `now` (ms) — exemples en français :
 * - available : "Ép. 3 disponible" (des épisodes sortis n'ont pas encore été vus)
 * - upcoming  : "Ép. 5 dans 18 h" / "Ép. 3 dans 2 j" / "Ép. 4 dans 12 min",
 *               ou "Prochain épisode bientôt" (série en cours de diffusion sans date à venir connue)
 * - finished  : "Série terminée"
 * - unknown   : "Date inconnue"
 */
export function nextEpisodeBadge(entry: WatchingEntry, now: number): NextEpisodeBadge {
  const next = entry.nextEpisode;
  // Données en cache : un épisode annoncé dont l'heure est passée est considéré comme sorti
  const aired = releasedEpisodes(entry, now);

  if (aired !== null && aired > entry.progress) {
    return { kind: 'available', label: t('watching.badge.available', { episode: entry.progress + 1 }) };
  }
  if (next && next.airingAt > now) {
    return { kind: 'upcoming', label: t('watching.badge.upcoming', { episode: next.episode, delay: formatCountdown(next.airingAt - now) }) };
  }
  if (isFinished(entry)) return { kind: 'finished', label: t('watching.badge.finished') };
  // Diffusion en cours, ou épisode annoncé déjà passé (cache) hors pause : la suite arrive
  if (entry.airingStatus === 'RELEASING' || (next && entry.airingStatus !== 'HIATUS')) {
    return { kind: 'upcoming', label: t('watching.badge.soon') };
  }
  return { kind: 'unknown', label: t('watching.badge.unknown') };
}

/** Statut de sortie d'une série à afficher en pastille (« Mes séries ») ; terminée (« Série terminée » reste) et statut inconnu : aucune */
export type ReleaseChip = 'RELEASING' | 'NOT_YET_RELEASED' | 'HIATUS' | 'CANCELLED';

export function releaseChip(entry: WatchingEntry): ReleaseChip | null {
  const status = entry.airingStatus;
  return status === 'RELEASING' || status === 'NOT_YET_RELEASED' || status === 'HIATUS' || status === 'CANCELLED' ? status : null;
}

/**
 * Pastille de la ligne 2 de « Mes séries » : celle de `nextEpisodeBadge`, sauf « Série terminée » et « Date inconnue »,
 * que la pastille de statut remplace (null). Le tri garde `nextEpisodeBadge`.
 */
export function listBadge(entry: WatchingEntry, now: number): NextEpisodeBadge | null {
  const badge = nextEpisodeBadge(entry, now);
  return (badge.kind === 'finished' || badge.kind === 'unknown') && releaseChip(entry) !== null ? null : badge;
}

const GROUP_ORDER: Record<NextEpisodeBadge['kind'], number> = { available: 0, upcoming: 1, unknown: 2, finished: 3 };

/** Plus récemment mis à jour en tête, dates inconnues en dernier (`|| 0` absorbe le NaN de -∞ - -∞) */
const byUpdatedDesc = (a: WatchingEntry, b: WatchingEntry): number =>
  (b.updatedAt ?? Number.NEGATIVE_INFINITY) - (a.updatedAt ?? Number.NEGATIVE_INFINITY) || 0;

/** Date de sortie à venir, null si inconnue ou déjà passée */
const upcomingAt = (entry: WatchingEntry, now: number): number | null =>
  entry.nextEpisode && entry.nextEpisode.airingAt > now ? entry.nextEpisode.airingAt : null;

/**
 * Tri de l'onglet "En cours" : épisodes disponibles d'abord (le plus récemment mis à jour en tête),
 * puis prochaines sorties (la plus proche en tête), puis sans date, puis séries terminées.
 */
export function sortWatching(entries: readonly WatchingEntry[], now: number): WatchingEntry[] {
  // Pastille calculée une seule fois par entrée ; Array.prototype.sort est stable
  const ranked = entries.map((entry) => ({ entry, group: GROUP_ORDER[nextEpisodeBadge(entry, now).kind] }));
  ranked.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.group === GROUP_ORDER.upcoming) {
      // Sortie datée la plus proche en tête ; « bientôt » (sans date à venir) ensuite, par mise à jour
      const da = upcomingAt(a.entry, now);
      const db = upcomingAt(b.entry, now);
      if (da !== null && db !== null) return da - db;
      if (da !== null || db !== null) return da !== null ? -1 : 1;
    }
    return byUpdatedDesc(a.entry, b.entry);
  });
  return ranked.map(({ entry }) => entry);
}

/** Comparateur de titres de la langue active (recréé seulement quand la langue change) */
let collator: { locale: Locale; compare: (a: string, b: string) => number } | null = null;
function compareTitles(a: string, b: string): number {
  const locale = getLocale();
  if (collator?.locale !== locale) collator = { locale, compare: new Intl.Collator(locale, { sensitivity: 'base' }).compare };
  return collator.compare(a, b);
}
const byTitle = (a: WatchingEntry, b: WatchingEntry): number => compareTitles(a.title, b.title);

/** Moins d'épisodes à rattraper (sortis, pas encore vus) en tête ; inconnu ou rien de sorti en dernier ; à égalité, par titre */
function byRemaining(now: number): (a: WatchingEntry, b: WatchingEntry) => number {
  return (a, b) => {
    const ra = episodesToCatchUp(a, now);
    const rb = episodesToCatchUp(b, now);
    if (ra !== null && rb !== null && ra !== rb) return ra - rb;
    if ((ra === null) !== (rb === null)) return ra === null ? 1 : -1;
    return byTitle(a, b);
  };
}

/** Durée à rattraper la plus courte en tête ; inconnue ou nulle en dernier ; à égalité, par titre */
function byTime(now: number): (a: WatchingEntry, b: WatchingEntry) => number {
  return (a, b) => {
    const ma = remainingMinutes(a, now);
    const mb = remainingMinutes(b, now);
    if (ma !== null && mb !== null && ma !== mb) return ma - mb;
    if ((ma === null) !== (mb === null)) return ma === null ? 1 : -1;
    return byTitle(a, b);
  };
}

/** Groupe du tri « État » (spec 2.5.0 §5.5) : en pause et annulée réunies dans `stopped`, statut inconnu à part */
export interface WatchingStatusGroup {
  id: 'airing' | 'upcoming' | 'finished' | 'stopped' | 'unknown';
  entries: WatchingEntry[];
}

const STATUS_GROUPS: readonly WatchingStatusGroup['id'][] = ['airing', 'upcoming', 'finished', 'stopped', 'unknown'];

const STATUS_GROUP_OF: Record<AiringStatus, WatchingStatusGroup['id']> = {
  RELEASING: 'airing',
  NOT_YET_RELEASED: 'upcoming',
  FINISHED: 'finished',
  HIATUS: 'stopped',
  CANCELLED: 'stopped',
};

/**
 * Tri « État » : groupes dans l'ordre en diffusion, à venir, terminées, à l'arrêt, statut inconnu ; dans un groupe, l'ordre
 * « prochain épisode » (`sortWatching`) ; groupes vides absents. Suit `airingStatus` (une série terminée y a son groupe,
 * même sans pastille).
 */
export function groupWatchingByStatus(entries: readonly WatchingEntry[], now: number): WatchingStatusGroup[] {
  const sorted = sortWatching(entries, now);
  return STATUS_GROUPS.flatMap((id) => {
    const members = sorted.filter((entry) => (entry.airingStatus === null ? 'unknown' : STATUS_GROUP_OF[entry.airingStatus]) === id);
    return members.length > 0 ? [{ id, entries: members }] : [];
  });
}

/** Tri de « Mes séries » selon le mode choisi (nouveau tableau, tri stable). */
export function sortWatchingBy(entries: readonly WatchingEntry[], sort: WatchingSort, now: number): WatchingEntry[] {
  switch (sort) {
    case 'next-episode':
      return sortWatching(entries, now);
    case 'recent':
      return [...entries].sort(byUpdatedDesc);
    case 'title':
      return [...entries].sort(byTitle);
    case 'remaining':
      return [...entries].sort(byRemaining(now));
    case 'time':
      return [...entries].sort(byTime(now));
    case 'status':
      return groupWatchingByStatus(entries, now).flatMap((group) => group.entries);
  }
}

/** Clé stable d'une série de la liste (une fiche MAL peut ne pas avoir d'identifiant AniList) */
export function entryKey(entry: Pick<WatchingEntry, 'mediaId' | 'malId'>): string {
  return `${entry.mediaId ?? '-'}:${entry.malId ?? '-'}`;
}

/** Entrée « En cours » de cette série (fiche AniList, ou fiche MAL sans équivalent AniList) */
export function isSameSeries(media: Pick<WatchingEntry, 'mediaId' | 'malId'>): (entry: WatchingEntry) => boolean {
  return (entry) => (media.mediaId !== null && entry.mediaId === media.mediaId) || (media.malId !== null && entry.malId === media.malId);
}

/**
 * Lien utilisé par « Ouvrir » : la plateforme préférée si l'anime y est, sinon la première disponible.
 * Choix assumé : sans lien connu sur la plateforme préférée, « Ouvrir » ouvre le lien direct de l'autre
 * plateforme plutôt qu'une page de recherche ; la recherche sur la préférée est proposée dans le menu « ⋯ ».
 * null si aucune plateforme connue (le bouton est alors masqué).
 * La pastille de plateforme des jaquettes suit ce lien (même plateforme que « Ouvrir »).
 */
export function choosePlatformLink(entry: Pick<WatchingEntry, 'platforms'>, preferred: StreamingPlatform): PlatformLink | null {
  const byPlatform = (platform: StreamingPlatform): PlatformLink | undefined => entry.platforms.find((link) => link.platform === platform);
  // Repli dans l'ordre fixe des plateformes (Crunchyroll, ADN, puis Netflix), pas dans l'ordre des liens
  for (const platform of [preferred, ...STREAMING_PLATFORMS]) {
    const link = byPlatform(platform);
    if (link) return link;
  }
  return null;
}

/** Série mise en avant dans la carte « Reprendre » : la dernière synchronisée par SyncKai, sinon null. */
export function pickHeroEntry(entries: readonly WatchingEntry[]): WatchingEntry | null {
  let hero: WatchingEntry | null = null;
  for (const entry of entries) {
    if (entry.lastSync && (!hero?.lastSync || entry.lastSync.at > hero.lastSync.at)) hero = entry;
  }
  return hero;
}

/**
 * "il y a 20 min", "il y a 2 h", "hier", "il y a 3 jours" (fr) — pour la barre d'état et les métadonnées.
 * Langue active par défaut ; `locale` permet de forcer une langue (tests).
 */
export function formatRelativeTime(timestamp: number, now: number, locale: Locale = getLocale()): string {
  const diff = now - timestamp;
  if (diff < MINUTE) return tl(locale, 'time.justNow');
  if (diff < HOUR) return tl(locale, 'time.minutesAgo', { count: Math.floor(diff / MINUTE) });
  if (diff < DAY) return tl(locale, 'time.hoursAgo', { count: Math.floor(diff / HOUR) });
  if (diff < 2 * DAY) return tl(locale, 'time.yesterday');
  return tpl(locale, 'time.daysAgo', Math.floor(diff / DAY));
}

/**
 * Liste « En cours » après une écriture de progression réussie (+1 / −1, synchro automatique) : la série (id AniList ou
 * MAL) prend la nouvelle progression, ou quitte la liste si elle est terminée. null si la série n'y est pas ou si rien ne
 * change (aucune écriture à faire). Garde à jour, sans relecture du service, ce qui en dépend (badge des séries à rattraper).
 */
export function withWrittenProgress(
  entries: readonly WatchingEntry[],
  media: { mediaId: number | null; malId: number | null },
  progress: number,
  completed: boolean,
  now: number,
): WatchingEntry[] | null {
  const same = (entry: WatchingEntry): boolean => (media.mediaId !== null && entry.mediaId === media.mediaId) || (media.malId !== null && entry.malId === media.malId);
  const index = entries.findIndex(same);
  if (index === -1) return null;
  if (completed) return entries.filter((entry) => !same(entry));
  if (entries[index].progress === progress) return null;
  return entries.map((entry, i) => (i === index ? { ...entry, progress, updatedAt: now } : entry));
}
