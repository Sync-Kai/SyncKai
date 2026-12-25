import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t, tp } from '../../i18n';
import { netflixSource, readNetflixFile } from '../../import-cr/sources/netflix';
import { readErrorText, sourceParams, type ReadOutcome } from '../../import-cr/sources/source';
import type { NetflixTitleVerdict } from '../../platforms/netflix/history';
import { NETFLIX_HISTORY_HOOK } from '../../protocol/netflix-history';
import { ranmaShow } from '../../shared/__fixtures__/netflix-history';
import { advance, useBridgeFakeTimers } from '../../test/ports';
import { createNetflixBridgeClient } from './bridge-client';
import {
  decodeNetflixHandshake,
  decodeNetflixRequest,
  encodeNetflixPortOffer,
  encodeNetflixResponse,
  NETFLIX_BRIDGE_VERSION,
  NETFLIX_HANDSHAKE_EVENT,
  NETFLIX_PORT_OFFER,
  type NetflixBridgeError,
  type NetflixShowMetadata,
} from './bridge-protocol';

// Import de l'historique Netflix joint au VRAI client du pont : page d'import (sources/netflix.ts) → fonction injectée dans
// l'onglet (netflixTabOp) → `loadHistory` (bridge-client.ts) → pont MAIN simulé. Les tests de chaque côté simulent l'autre.

vi.mock('../../browser/storage/settings-access', () => ({ getSettings: () => Promise.resolve({ completionPercentage: 90, completionTrigger: 'credits' }) }));

const TAB = 9;
type Answer = NetflixShowMetadata | { error: NetflixBridgeError; status?: number } | null;

const channels: MessageChannel[] = [];

/** Onglet Netflix : pont répondant selon `answer` (null = muet) ; filtre AniList : verdict par titre ; `rows` : lignes de la page d'historique */
function browser(verdicts: Record<string, Partial<NetflixTitleVerdict>>, answer: (movieId: string) => Answer, rows: { href: string; text: string }[] = []) {
  const asked: string[] = [];
  const document = new EventTarget();
  const window = new EventTarget();
  document.addEventListener(NETFLIX_HANDSHAKE_EVENT, (event) => {
    const handshake = event instanceof CustomEvent ? decodeNetflixHandshake(event.detail) : null;
    if (!handshake) return;
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port1.addEventListener('message', ({ data }) => {
      const request = decodeNetflixRequest(data);
      if (!request) return;
      asked.push(request.movieId);
      const body = answer(request.movieId);
      if (body) channel.port1.postMessage(encodeNetflixResponse({ v: NETFLIX_BRIDGE_VERSION, id: request.id, ...('error' in body ? { ok: false, ...body } : { ok: true, data: body }) }));
    });
    channel.port1.start();
    const offer = encodeNetflixPortOffer({ v: NETFLIX_BRIDGE_VERSION, type: NETFLIX_PORT_OFFER, nonce: handshake.nonce });
    queueMicrotask(() => window.dispatchEvent(new MessageEvent('message', { data: offer, origin: 'https://www.netflix.com', ports: [channel.port2] })));
  });
  const client = createNetflixBridgeClient({ target: document, messages: window, origin: 'https://www.netflix.com', isTrusted: () => true });
  vi.stubGlobal(Symbol.for(NETFLIX_HISTORY_HOOK), (movieId: string) => client.loadHistory(movieId, new AbortController().signal));
  const state = { path: '/settings/viewed', rows: rows.length, more: false, gate: false, list: true, hidden: false };
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: ({ payload }: { payload: { titles: string[] } }) => Promise.resolve({ ok: true, data: payload.titles.map((title) => ({ title, showIds: [], titleMatch: false, titleEntries: [], ...verdicts[title] })) }) },
    scripting: {
      executeScript: async ({ func, args }: { func: (...args: unknown[]) => unknown; args: unknown[] }) => [{ result: args[0] === 'state' ? state : args[0] === 'rows' ? rows : await func(...args) }],
    },
  });
  return { asked };
}

/** Lecture menée à son terme en temps simulé */
async function settle(reading: Promise<ReadOutcome>): Promise<ReadOutcome> {
  let finished = false;
  void reading.finally(() => (finished = true));
  while (!finished) await advance(500);
  return reading;
}
const ctx = { signal: new AbortController().signal, progress: () => undefined };
const readFile = (...titles: string[]): Promise<ReadOutcome> => settle(readNetflixFile(TAB, new Blob([['Title,Date', ...titles.map((title) => `"${title}: Saison 1: Épisode 5","12/3/26"`), ''].join('\n')]), ctx));

beforeEach(() => {
  useBridgeFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const channel of channels.splice(0)) channel.port1.close();
});

describe('import Netflix : série renvoyée sous un autre identifiant', () => {
  it('fichier : lien AniList 81301833, série 81171925 du profil renvoyée (Ranma ½, relevé du 2026-12-08) : importée', async () => {
    browser({ 'Ranma ½': { showIds: ['81301833'] } }, () => ({ ...ranmaShow(), showId: '81171925' }));
    expect(await readFile('Ranma ½')).toMatchObject({ kind: 'done', history: { seasons: [{ seriesId: '81171925', seasonNumber: 1, episodeNumber: 5 }], stats: { ignored: 0 } } });
  });

  it('page : série sans la vidéo vue refusée, même au bon titre ; la vidéo suivante du titre est essayée', async () => {
    const rows = [1, 2].map((id) => ({ href: `/title/${id}`, text: `Ranma ½ : Saison 1 : "Épisode ${id}"` }));
    const { asked } = browser({ 'Ranma ½': { titleMatch: true } }, () => ranmaShow(), rows);
    expect(await settle(netflixSource.read(TAB, ctx))).toMatchObject({ kind: 'failed', error: null, notice: tp('crImport.netflix.noAnime', 1) });
    expect(asked).toEqual(['1', '2']);
  });
});

// Séries demandées une à une après plusieurs minutes de filtre AniList : session expirée, limite de Netflix ou coupure entre-temps
describe('import Netflix : lecture d’une série en échec', () => {
  /** `count` séries liées sur AniList (identifiants 1, 2…), une ligne du fichier chacune */
  const titles = (count: number): string[] => Array.from({ length: count }, (_, i) => `Série ${i + 1}`);
  const linked = (count: number): Record<string, Partial<NetflixTitleVerdict>> => Object.fromEntries(titles(count).map((title, i) => [title, { showIds: [String(i + 1)] }]));
  const show = (movieId: string): NetflixShowMetadata => ({ ...ranmaShow(), showId: movieId });
  const ids = (outcome: ReadOutcome): string[] => (outcome.kind === 'done' ? outcome.history.seasons.map((season) => season.seriesId) : []);
  const failed = (code: 'logged-out' | 'blocked' | 'network') => ({ kind: 'failed', error: readErrorText(netflixSource, code), reloadTabId: null });

  it('session expirée (401) : « connecte-toi », dès la première série ; jamais « aucun épisode d’anime terminé »', async () => {
    const { asked } = browser(linked(3), () => ({ error: 'http', status: 401 }));
    expect(await readFile(...titles(3))).toEqual(failed('logged-out'));
    expect(asked).toEqual(['1']);
  });

  it('Netflix limite les requêtes (429) sans fin : la lecture s’arrête avec sa raison, aucune série perdue en silence', async () => {
    browser(linked(2), (movieId) => (movieId === '1' ? show(movieId) : { error: 'http', status: 429 }));
    expect(await readFile(...titles(2))).toEqual(failed('blocked'));
  });

  it('coupure réseau de 10 s au milieu de 12 séries : les 12 sont lues', async () => {
    let cut: number | null = null;
    browser(linked(12), (movieId) => {
      if (movieId === '6') cut ??= Date.now();
      return cut !== null && Date.now() - cut < 10_000 ? { error: 'network' } : show(movieId);
    });
    const outcome = await readFile(...titles(12));
    expect(outcome).toMatchObject({ kind: 'done', history: { stats: { ignored: 0 } } });
    expect(ids(outcome)).toEqual(titles(12).map((_, i) => String(i + 1)));
  });

  it('réseau coupé pour de bon : erreur réseau', async () => {
    browser(linked(2), () => ({ error: 'network' }));
    expect(await readFile(...titles(2))).toEqual(failed('network'));
  });

  it('une seule série toujours en erreur serveur (5xx) : comptée dans les titres ignorés, les autres importées', async () => {
    browser(linked(4), (movieId) => (movieId === '2' ? { error: 'http', status: 503 } : show(movieId)));
    const outcome = await readFile(...titles(4));
    expect(outcome).toMatchObject({ kind: 'done', history: { stats: { ignored: 1 } } });
    expect(ids(outcome)).toEqual(['1', '3', '4']);
  });

  it('erreur serveur de deux séries de suite, ou de la seule série : Netflix injoignable', async () => {
    browser(linked(4), (movieId) => (movieId === '2' || movieId === '3' ? { error: 'http', status: 500 } : show(movieId)));
    expect(await readFile(...titles(4))).toEqual(failed('network'));
    browser(linked(1), () => ({ error: 'http', status: 500 }));
    expect(await readFile(...titles(1))).toEqual(failed('network'));
  });

  it('« Arrêter » pendant l’attente d’une nouvelle tentative : arrêtée', async () => {
    browser(linked(2), () => ({ error: 'network' }));
    const controller = new AbortController();
    const reading = readNetflixFile(TAB, new Blob(['Title,Date\n"Série 1: Saison 1: Épisode 5","12/3/26"\n']), { signal: controller.signal, progress: () => undefined });
    await advance(3_000);
    controller.abort();
    expect(await settle(reading)).toEqual({ kind: 'stopped' });
  });

  it('série inconnue de Netflix (404) : passée sans erreur ; pont muet : « recharge l’onglet »', async () => {
    browser(linked(2), (movieId) => (movieId === '1' ? { error: 'http', status: 404 } : show(movieId)));
    expect(ids(await readFile(...titles(2)))).toEqual(['2']);
    browser(linked(1), () => null);
    expect(await readFile(...titles(1))).toEqual({ kind: 'failed', error: t('crImport.read.error.noScript', sourceParams(netflixSource)), reloadTabId: TAB });
  });
});
