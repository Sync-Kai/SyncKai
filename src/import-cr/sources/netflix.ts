import { joinSentences, t, tp } from '../../i18n';
import { MAX_HISTORY_SEASONS } from '../../platforms/crunchyroll/history';
import { isNetflixLoadFailure, NETFLIX_HISTORY_HOOK, type NetflixLoadFailure } from '../../protocol/netflix-history';
import {
  groupNetflixRows,
  keepsShow,
  needsMetadata,
  NETFLIX_TITLES_PER_REQUEST,
  readNetflixHistory,
  reduceNetflixShow,
  titleOnlyContradicted,
  type NetflixTab,
  type NetflixTitleGroup,
  type NetflixTitleVerdict,
} from '../../platforms/netflix/history';
import { groupNetflixCsvTitles, MAX_NETFLIX_CSV_BYTES, netflixCsvFullSearches, netflixCsvSearches, netflixCsvShows, parseNetflixCsv } from '../../platforms/netflix/history-csv';
import { netflixTabOp, type NetflixTabOp } from '../../platforms/netflix/tab-op';
import { containsMovie, isNetflixShowMetadata, type NetflixShowMetadata } from '../../platforms/netflix/metadata';
import { hasPlatformAccess, requestPlatformAccess } from '../../browser/platform-access';
import { getSettings } from '../../browser/storage/settings-access';
import { createLogger } from '../../browser/logger';
import { sendMessage } from '../../protocol/messages';
import { SOURCE_SITES } from './sites';
import { readErrorText, sleep, sourceParams, type HistorySource, type ReadContext, type ReadOutcome, type ReadProgress } from './source';

// Historique Netflix : onglet de la page d'historique (/settings/viewed) piloté d'ici (voir platforms/netflix/history.ts) : a) lignes
// (bouton « Voir plus » du site), b) filtre « anime » des titres distincts (AniList, paquets de NETFLIX_TITLES_PER_REQUEST),
// c) points de lecture des seules séries gardées (une requête Netflix chacune, espacées), d) une ligne par saison vue →
// même analyse que Crunchyroll et ADN. Les titres écartés sont seulement comptés. Variante « Depuis le fichier »
// (readNetflixFile) : a) remplacé par le fichier « Tout télécharger » choisi par l'utilisateur, sans identifiant Netflix.

const log = createLogger('import-cr');

/** Métadonnées d'une série demandées une à une, espacées (requête du site, avec sa session) */
const NETFLIX_SHOW_GAP_MS = 700;
/** Réponse nulle après ce délai : pont du monde MAIN muet (onglet ouvert avant une mise à jour) → recharger l'onglet */
const NETFLIX_SILENT_MS = 20_000;
/** Nouvelles tentatives du filtre AniList et de la lecture d'une série (quota, réseau, serveur) avant d'abandonner */
const NETFLIX_RETRY_MS = [5_000, 15_000] as const;
/** Onglet Netflix fermé pendant la lecture des séries : rouvert en arrière-plan au plus ce nombre de fois par lecture */
export const NETFLIX_REOPEN_MAX = 2;
/** Chargement de l'onglet rouvert attendu au plus ce délai, vérifié à cet intervalle */
const NETFLIX_REOPEN_WAIT_MS = 30_000;
const NETFLIX_REOPEN_POLL_MS = 500;
/** Onglet rouvert : réponses 'absent' tolérées (une par intervalle) le temps que son script de contenu s'installe */
const NETFLIX_REOPEN_ABSENT_TRIES = 10;

/**
 * Onglet Netflix piloté par scripting.executeScript (fonction autonome netflixTabOp, monde isolé de l'extension) : aucun
 * code de lecture de l'historique dans le script de contenu Netflix, qui n'expose que la demande des points de lecture.
 */
function netflixTab(tabId: number): NetflixTab & { show: (movieId: string) => Promise<unknown> } {
  const run = async (op: NetflixTabOp, movieId = ''): Promise<unknown> => {
    const [first] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: netflixTabOp, args: [op, NETFLIX_HISTORY_HOOK, movieId] });
    return first?.result;
  };
  return { state: () => run('state'), clickMore: () => run('click'), rows: () => run('rows'), show: (movieId) => run('show', movieId) };
}

/** Position et taille d'une fenêtre (pixels d'écran) */
export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Zone disponible de l'écran → moitié gauche pour la page d'import, moitié droite (pixel de reste compris) pour Netflix */
export function sideBySideBounds(area: WindowBounds): { page: WindowBounds; netflix: WindowBounds } {
  const half = Math.floor(area.width / 2);
  return {
    page: { left: area.left, top: area.top, width: half, height: area.height },
    netflix: { left: area.left + half, top: area.top, width: area.width - half, height: area.height },
  };
}

/** Fenêtre remise en taille normale (agrandie ou réduite : position ignorée), puis placée */
async function placeWindow(windowId: number, bounds: WindowBounds & { focused?: boolean }): Promise<void> {
  await chrome.windows.update(windowId, { state: 'normal' });
  await chrome.windows.update(windowId, bounds);
}

/**
 * Onglet Netflix et page d'import côte à côte, tous deux visibles : un onglet caché (autre onglet devant, fenêtre couverte
 * ou réduite) voit ses minuteries et son rendu ralentis par le navigateur (1 410 lignes en 53 min, relevé du 2026-12-08).
 * L'onglet Netflix passe dans sa propre fenêtre (jamais l'onglet actif de la fenêtre de la page d'import, qui serait alors
 * cachée à son tour). Aucune permission (windows, tabs.get / query sans URL). Échec (Firefox, gestionnaire de fenêtres) :
 * journalisé seulement, la lecture continue.
 */
export async function arrangeSideBySide(tabId: number): Promise<void> {
  try {
    // availLeft / availTop : hors de lib.dom, présents sur Chrome et Firefox
    const area: Screen & { availLeft?: number; availTop?: number } = screen;
    const bounds = sideBySideBounds({ left: area.availLeft ?? 0, top: area.availTop ?? 0, width: area.availWidth, height: area.availHeight });
    const [own, tab] = await Promise.all([chrome.windows.getCurrent(), chrome.tabs.get(tabId)]);
    const neighbours = await chrome.tabs.query({ windowId: tab.windowId });
    if (neighbours.length > 1) await chrome.windows.create({ tabId, ...bounds.netflix });
    else await placeWindow(tab.windowId, bounds.netflix);
    if (own.id !== undefined) await placeWindow(own.id, { ...bounds.page, focused: true });
  } catch (error: unknown) {
    log.warn('Fenêtres côte à côte impossibles :', error instanceof Error ? error.message : String(error));
  }
}

/** Filtre « anime » d'un paquet de titres (service worker), retenté après une erreur passagère (quota, réseau, réveil) */
async function checkTitles(titles: string[], stopped: () => boolean, signal: AbortSignal): Promise<{ ok: true; data: NetflixTitleVerdict[] } | { ok: false; message: string } | null> {
  for (let attempt = 0; ; attempt++) {
    let failure = t('crImport.error.unexpected');
    try {
      const result = await sendMessage('NETFLIX_IMPORT_TITLES', { titles });
      if (stopped()) return null;
      if (result.ok && result.data.length === titles.length) return { ok: true, data: result.data };
      if (!result.ok && result.code === 'NOT_CONNECTED') return { ok: false, message: result.message };
      if (!result.ok) failure = result.message;
    } catch (error: unknown) {
      log.warn('Filtre Netflix non transmis :', error instanceof Error ? error.message : String(error));
    }
    const wait = NETFLIX_RETRY_MS[attempt];
    if (wait === undefined) return { ok: false, message: failure };
    await sleep(wait, signal);
    if (stopped()) return null;
  }
}

/**
 * Métadonnées (avec points de lecture) d'une série : ses vidéos essayées tour à tour ; 'absent' / 'silent' : recharger l'onglet.
 * Page d'historique (sans `viaLink`) : la série renvoyée doit contenir une des vidéos vues.
 */
async function loadNetflixShow(tab: ReturnType<typeof netflixTab>, { movieIds, viaLink }: Pick<ShowCandidate, 'movieIds' | 'viaLink'>): Promise<NetflixShowMetadata | NetflixLoadFailure | null | 'absent' | 'silent'> {
  let failure: NetflixLoadFailure | null = null;
  for (const movieId of movieIds) {
    const started = Date.now();
    const raw = await tab.show(movieId);
    if (raw === 'absent') return 'absent';
    if (isNetflixLoadFailure(raw)) {
      // Erreur du serveur : peut-être cette seule vidéo, la suivante est essayée
      if (raw !== 'server') return raw;
      failure = raw;
      continue;
    }
    if (isNetflixShowMetadata(raw) && (viaLink || movieIds.some((id) => containsMovie(raw, id)))) return raw;
    if (Date.now() - started >= NETFLIX_SILENT_MS) return 'silent';
  }
  return failure;
}

/** Onglet encore ouvert ? (executeScript refusé : fermé, ou parti de netflix.com) */
async function tabExists(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.get(tabId);
    return true;
  } catch {
    return false;
  }
}

/** Page d'historique rouverte en arrière-plan (aucune permission), attendue jusqu'à son chargement (borné) ; null : arrêt */
async function reopenNetflixTab(signal: AbortSignal): Promise<number | null> {
  const { id } = await chrome.tabs.create({ url: netflixSource.home, active: false });
  if (id === undefined) throw new Error('Onglet Netflix rouvert sans identifiant');
  for (let waited = 0; waited < NETFLIX_REOPEN_WAIT_MS; waited += NETFLIX_REOPEN_POLL_MS) {
    if (signal.aborted || (await chrome.tabs.get(id)).status === 'complete') break;
    await sleep(NETFLIX_REOPEN_POLL_MS, signal);
  }
  return signal.aborted ? null : id;
}

type NetflixProgress = Extract<ReadProgress, { kind: 'netflix' }>;
/** `viaLink` : identifiant lié sur AniList demandé tel quel (fichier) ; Netflix peut renvoyer une autre série (identifiant d'une autre région) */
type ShowCandidate = Pick<NetflixTitleGroup, 'movieIds'> & { verdict: NetflixTitleVerdict; viaLink?: boolean };
const STOPPED: ReadOutcome = { kind: 'stopped' };

/** Progression publiée (rien après l'arrêt) */
function progressOf(ctx: ReadContext, initial: NetflixProgress): (patch: Partial<NetflixProgress>) => void {
  let progress = initial;
  return (patch) => {
    if (ctx.signal.aborted) return;
    progress = { ...progress, ...patch };
    ctx.progress(progress);
  };
}

/**
 * Filtre « anime » des titres distincts, par paquets de NETFLIX_TITLES_PER_REQUEST : un verdict par titre, ou fin de la
 * lecture. `offset` : titres déjà filtrés par un tour précédent (fichier), la progression continue sans revenir en arrière.
 */
async function filterTitles(titles: readonly string[], ctx: ReadContext, update: (patch: Partial<NetflixProgress>) => void, offset = 0): Promise<NetflixTitleVerdict[] | ReadOutcome> {
  const stopped = (): boolean => ctx.signal.aborted;
  update({ phase: 'titles', done: offset, total: offset + titles.length });
  const verdicts: NetflixTitleVerdict[] = [];
  for (let start = 0; start < titles.length; start += NETFLIX_TITLES_PER_REQUEST) {
    const chunk = titles.slice(start, start + NETFLIX_TITLES_PER_REQUEST);
    const result = await checkTitles(chunk, stopped, ctx.signal);
    if (result === null || stopped()) return STOPPED;
    if (!result.ok) return { kind: 'failed', error: result.message, reloadTabId: null };
    verdicts.push(...result.data);
    update({ done: offset + start + chunk.length });
  }
  return verdicts;
}

/**
 * Séries gardées lues sur Netflix (une requête chacune, espacées), puis une ligne par saison vue → analyse. `ignored` :
 * titres déjà écartés ; `countMissing` : une série introuvable compte parmi eux (lecture de la page : titre de l'historique).
 */
async function readShows(
  firstTabId: number,
  candidates: readonly ShowCandidate[],
  ctx: ReadContext,
  update: (patch: Partial<NetflixProgress>) => void,
  read: { items: number; pages: number; partial: boolean; ignored: number; countMissing: boolean; titles: number; moreUnrecognized?: boolean; notice?: string },
): Promise<ReadOutcome> {
  const stopped = (): boolean => ctx.signal.aborted;
  let tabId = firstTabId;
  let tab = netflixTab(tabId);
  let reopened = 0;
  let absentTries = 0;
  /** Rang de la dernière série toujours en erreur du serveur (5xx) après ses nouvelles tentatives */
  let unread: number | null = null;
  const unreadable = (code: NetflixLoadFailure): ReadOutcome => ({ kind: 'failed', error: readErrorText(netflixSource, code === 'server' ? 'network' : code), reloadTabId: null });
  update({ phase: 'shows', done: 0, total: candidates.length });
  const shows = new Map<string, { show: NetflixShowMetadata; verdict: NetflixTitleVerdict }>();
  let ignored = read.ignored;
  for (const [index, candidate] of candidates.entries()) {
    if (index > 0) await sleep(NETFLIX_SHOW_GAP_MS, ctx.signal);
    if (stopped()) return STOPPED;
    let show: Awaited<ReturnType<typeof loadNetflixShow>>;
    let retries = 0;
    for (;;) {
      try {
        show = await loadNetflixShow(tab, candidate);
      } catch (error: unknown) {
        // Onglet fermé (fichier : pendant le filtre AniList) : rouvert en arrière-plan, la même série redemandée ; ouvert mais refusé → interrompue
        if (stopped() || reopened >= NETFLIX_REOPEN_MAX || (await tabExists(tabId))) throw error;
        reopened++;
        log.info(`Onglet Netflix fermé pendant la lecture des séries : rouvert (${reopened}/${NETFLIX_REOPEN_MAX})`);
        const next = await reopenNetflixTab(ctx.signal);
        if (next === null) return STOPPED;
        tabId = next;
        tab = netflixTab(tabId);
        absentTries = NETFLIX_REOPEN_ABSENT_TRIES;
        continue;
      }
      if (stopped()) return STOPPED;
      // Coupure, limite de Netflix, erreur du serveur : la même série redemandée (session expirée : inutile)
      const wait = isNetflixLoadFailure(show) && show !== 'logged-out' ? NETFLIX_RETRY_MS[retries++] : undefined;
      if (wait !== undefined) {
        await sleep(wait, ctx.signal);
        if (stopped()) return STOPPED;
        continue;
      }
      if (show !== 'absent' || absentTries === 0) break;
      absentTries--;
      await sleep(NETFLIX_REOPEN_POLL_MS, ctx.signal);
      if (stopped()) return STOPPED;
    }
    absentTries = 0;
    if (show === 'absent' || show === 'silent') return { kind: 'failed', error: t('crImport.read.error.noScript', sourceParams(netflixSource)), reloadTabId: tabId };
    // Erreur du serveur propre à une série : comptée, la lecture continue ; deux de suite ou tout autre échec : fin de la lecture
    if (isNetflixLoadFailure(show) && (show !== 'server' || unread === index - 1)) return unreadable(show);
    // Série lue liée sur AniList (ou au même titre) ; deux titres de l'historique peuvent mener à la même série
    // Fichier : la série renvoyée pour un lien AniList est gardée même sous un autre identifiant (relevé : Ranma ½ 81301833 → 81171925), liée comme telle
    if (show === 'server') {
      unread = index;
      ignored++;
    } else if (show && candidate.viaLink) shows.set(show.showId, { show, verdict: { ...candidate.verdict, showIds: [...candidate.verdict.showIds, show.showId] } });
    else if (show && keepsShow(candidate.verdict, show)) shows.set(show.showId, { show, verdict: candidate.verdict });
    else if (read.countMissing) ignored++;
    update({ done: index + 1 });
  }

  const { completionPercentage, completionTrigger } = await getSettings();
  if (stopped()) return STOPPED;
  const seasons = [...shows.values()].flatMap(({ show, verdict }) => {
    const watched = reduceNetflixShow(show, completionPercentage, completionTrigger);
    // Titre seul nettement contredit par la série (prises de vues réelles) : ignoré comme les titres sans fiche
    if (watched.length === 0 || !titleOnlyContradicted(verdict, show, watched)) return watched;
    ignored++;
    return [];
  });
  // Chiffres seulement : jamais de titre de l'historique dans le journal
  log.info(`Historique Netflix : ${read.items} lignes, ${read.titles} titres, ${shows.size} séries gardées, ${seasons.length} saisons vues`);
  if (seasons.length === 0 && unread !== null) return unreadable('server');
  if (seasons.length === 0) return { kind: 'failed', error: null, reloadTabId: null, notice: joinSentences([tp('crImport.netflix.noAnime', read.titles), read.notice ?? '']) };
  const stats = { items: read.items, pages: read.pages, partial: read.partial || seasons.length > MAX_HISTORY_SEASONS, ignored, ...(read.moreUnrecognized ? { moreUnrecognized: true } : {}) };
  return { kind: 'done', history: { seasons: seasons.slice(0, MAX_HISTORY_SEASONS), stats }, ...(read.notice ? { notice: read.notice } : {}) };
}

/** Échec imprévu : onglet fermé, rechargé ou parti de netflix.com (executeScript échoue) */
function interrupted(ctx: ReadContext, error: unknown): ReadOutcome {
  if (ctx.signal.aborted) return STOPPED;
  log.warn('Lecture de l’historique Netflix interrompue :', error instanceof Error ? error.message : String(error));
  return { kind: 'failed', error: t('crImport.read.error.interrupted'), reloadTabId: null };
}

async function readNetflix(tabId: number, ctx: ReadContext): Promise<ReadOutcome> {
  const stopped = (): boolean => ctx.signal.aborted;
  const update = progressOf(ctx, { kind: 'netflix', phase: 'rows', done: 0, total: 0 });
  try {
    await arrangeSideBySide(tabId);
    const read = await readNetflixHistory(netflixTab(tabId), { sleep: (ms) => sleep(ms, ctx.signal), stopped }, (rows, _clicks, hidden) => update({ done: rows, hidden }));
    if (read === null || stopped()) return STOPPED;
    if (!read.ok) return { kind: 'failed', error: readErrorText(netflixSource, read.code), reloadTabId: read.code === 'unavailable' ? tabId : null };
    const { rows, clicks, partial, moreUnrecognized } = read.read;
    const groups = groupNetflixRows(rows);
    if (groups.length === 0) return { kind: 'failed', error: null, reloadTabId: null, notice: t('crImport.netflix.empty') };

    const verdicts = await filterTitles(
      groups.map((group) => group.title),
      ctx,
      update,
    );
    if (!Array.isArray(verdicts)) return verdicts;
    const candidates = groups.flatMap((group, index) => {
      const verdict = verdicts[index];
      return verdict !== undefined && needsMetadata(verdict) ? [{ movieIds: group.movieIds, verdict }] : [];
    });
    return await readShows(tabId, candidates, ctx, update, { items: rows.length, pages: clicks + 1, partial, ignored: groups.length - candidates.length, countMissing: true, titles: groups.length, moreUnrecognized });
  } catch (error: unknown) {
    return interrupted(ctx, error);
  }
}

/**
 * Historique depuis le fichier « Tout télécharger » de la page d'historique (NetflixViewingHistory.csv, choisi par
 * l'utilisateur, lu ici, jamais envoyé ni gardé) : titres sans identifiant → filtre AniList, puis séries des liens Netflix
 * des fiches trouvées lues dans l'onglet Netflix (mêmes requêtes que la lecture de la page). SyncKai ne clique rien.
 */
export async function readNetflixFile(tabId: number, file: Blob, ctx: ReadContext): Promise<ReadOutcome> {
  const update = progressOf(ctx, { kind: 'netflix', phase: 'rows', done: 0, total: 0, file: true });
  const wrongFile: ReadOutcome = { kind: 'failed', error: t('crImport.netflix.wrongFile'), reloadTabId: null };
  try {
    if (file.size > MAX_NETFLIX_CSV_BYTES) return wrongFile;
    const csv = parseNetflixCsv(await file.text());
    if (ctx.signal.aborted) return STOPPED;
    if (!csv.ok) return wrongFile;
    const groups = groupNetflixCsvTitles(csv.titles);
    if (groups.length === 0) return { kind: 'failed', error: null, reloadTabId: null, notice: t('crImport.netflix.empty') };
    update({ done: csv.titles.length });

    // 1er tour : les séries ; 2e tour : titres entiers (films possibles) des seules séries liées (une requête AniList par recherche)
    const series = await filterTitles(netflixCsvSearches(groups), ctx, update);
    if (!Array.isArray(series)) return series;
    const full = await filterTitles(netflixCsvFullSearches(groups, series), ctx, update, series.length);
    if (!Array.isArray(full)) return full;
    const { showIds, unlinked, ignored } = netflixCsvShows(groups, [...series, ...full]);
    // Série lue par l'identifiant que lie AniList (Netflix peut la renvoyer sous l'identifiant de la région du profil)
    const candidates = showIds.map((id) => ({ movieIds: [id], verdict: { title: id, showIds: [id], titleMatch: false, titleEntries: [] }, viaLink: true }));
    const notice = unlinked > 0 ? tp('crImport.netflix.unlinked', unlinked) : undefined;
    return await readShows(tabId, candidates, ctx, update, { items: csv.titles.length, pages: 1, partial: csv.partial, ignored, countMissing: false, titles: groups.length, ...(notice ? { notice } : {}) });
  } catch (error: unknown) {
    return interrupted(ctx, error);
  }
}

export const netflixSource: HistorySource = {
  id: 'netflix',
  // Page de l'historique du profil (lisible seulement là) : /settings/viewed depuis le 2026-11-13, l'ancienne /viewingactivity gardée
  tabPatterns: ['https://www.netflix.com/settings/viewed*', 'https://www.netflix.com/*/settings/viewed*', 'https://www.netflix.com/viewingactivity*', 'https://www.netflix.com/*/viewingactivity*'],
  home: 'https://www.netflix.com/settings/viewed',
  site: SOURCE_SITES.netflix,
  initialProgress: { kind: 'netflix', phase: 'rows', done: 0, total: 0 },
  // Accès optionnel, le même que dans Réglages (permission de la plateforme, voir browser/platform-access.ts)
  hasAccess: () => hasPlatformAccess('netflix'),
  requestAccess: () => requestPlatformAccess('netflix'),
  read: readNetflix,
};
