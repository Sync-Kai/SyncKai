import { afterEach, describe, expect, it, vi } from 'vitest';
import { t, tp } from '../../i18n';
import { MAX_NETFLIX_CSV_BYTES } from '../../platforms/netflix/history-csv';
import type { NetflixTitleVerdict } from '../../platforms/netflix/history';
import { onePieceShow, ranmaShow } from '../../shared/__fixtures__/netflix-history';
import { netflixSource, NETFLIX_REOPEN_MAX, readNetflixFile, sideBySideBounds } from './netflix';
import { sourceParams } from './source';
import { isTargetPage } from '../../platforms/target-pages';

// Onglet de l'historique Netflix : /viewingactivity redirige vers /settings/viewed (relevé le 2026-11-13)
describe('onglet de l’historique Netflix', () => {
  it('trouve la nouvelle page /settings/viewed et garde l’ancienne', () => {
    for (const url of ['https://www.netflix.com/settings/viewed', 'https://www.netflix.com/settings/viewed/', 'https://www.netflix.com/fr/settings/viewed', 'https://www.netflix.com/viewingactivity', 'https://www.netflix.com/be-fr/viewingactivity']) {
      expect(isTargetPage(url, netflixSource.tabPatterns), url).toBe(true);
    }
    for (const url of ['https://www.netflix.com/browse', 'https://www.netflix.com/settings/profile', 'https://www.netflix.com/watch/80000001']) {
      expect(isTargetPage(url, netflixSource.tabPatterns), url).toBe(false);
    }
  });

  it('ouvre la nouvelle page', () => {
    expect(netflixSource.home).toBe('https://www.netflix.com/settings/viewed');
  });
});

// ─── Fenêtres côte à côte (onglet Netflix caché = minuteries ralenties : 1 410 lignes en 53 min, relevé du 2026-12-08) ───

describe('fenêtres côte à côte', () => {
  it('moitiés gauche (page d’import) et droite (Netflix) de la zone disponible de l’écran', () => {
    expect(sideBySideBounds({ left: 0, top: 0, width: 1920, height: 1040 })).toEqual({
      page: { left: 0, top: 0, width: 960, height: 1040 },
      netflix: { left: 960, top: 0, width: 960, height: 1040 },
    });
    // Largeur impaire : le pixel de reste va à Netflix ; écran secondaire (availLeft non nul), barre en haut (availTop)
    expect(sideBySideBounds({ left: 1920, top: 25, width: 1365, height: 743 })).toEqual({
      page: { left: 1920, top: 25, width: 682, height: 743 },
      netflix: { left: 2602, top: 25, width: 683, height: 743 },
    });
  });
});

describe('lecture Netflix : onglet mis côte à côte avant les clics', () => {
  const NETFLIX_TAB = 7;
  const OWN_WINDOW = 1;
  const NETFLIX_WINDOW = 2;

  /** Navigateur simulé : l'onglet Netflix dans `tabsInItsWindow` onglets ; la page n'est pas l'historique (lecture vite finie) */
  function browser(tabsInItsWindow: number, fail = false) {
    const calls: string[] = [];
    const windows = {
      getCurrent: vi.fn(() => (fail ? Promise.reject(new Error('windows indisponible')) : Promise.resolve({ id: OWN_WINDOW }))),
      create: vi.fn((info: object) => (calls.push('create'), Promise.resolve({ id: 3, ...info }))),
      update: vi.fn((id: number, info: object) => (calls.push(`update ${id}`), Promise.resolve({ id, ...info }))),
    };
    const executeScript = vi.fn(() => (calls.push('executeScript'), Promise.resolve([{ result: { path: '/browse', rows: 0, more: false, gate: false, list: false, hidden: true } }])));
    vi.stubGlobal('chrome', {
      windows,
      tabs: {
        get: vi.fn(() => Promise.resolve({ id: NETFLIX_TAB, windowId: NETFLIX_WINDOW })),
        query: vi.fn(() => Promise.resolve(Array.from({ length: tabsInItsWindow }, (_, i) => ({ id: NETFLIX_TAB + i, windowId: NETFLIX_WINDOW })))),
      },
      scripting: { executeScript },
    });
    vi.stubGlobal('screen', { availLeft: 0, availTop: 0, availWidth: 1600, availHeight: 900 });
    return { windows, executeScript, calls };
  }

  const read = () => netflixSource.read(NETFLIX_TAB, { signal: new AbortController().signal, progress: () => undefined });

  afterEach(() => vi.unstubAllGlobals());

  it('onglet partageant sa fenêtre : déplacé dans une fenêtre à droite, la page d’import à gauche, AVANT la lecture', async () => {
    const { windows, calls } = browser(3);
    expect(await read()).toMatchObject({ kind: 'failed', error: t('crImport.read.error.wrong-page', sourceParams(netflixSource)) });
    expect(windows.create).toHaveBeenCalledWith({ tabId: NETFLIX_TAB, left: 800, top: 0, width: 800, height: 900 });
    expect(windows.update).toHaveBeenCalledWith(OWN_WINDOW, { state: 'normal' });
    expect(windows.update).toHaveBeenCalledWith(OWN_WINDOW, { left: 0, top: 0, width: 800, height: 900, focused: true });
    expect(calls.indexOf('create')).toBeLessThan(calls.indexOf('executeScript'));
  });

  it('onglet seul dans sa fenêtre : cette fenêtre remise en taille normale puis placée à droite', async () => {
    const { windows } = browser(1);
    await read();
    expect(windows.create).not.toHaveBeenCalled();
    expect(windows.update).toHaveBeenCalledWith(NETFLIX_WINDOW, { state: 'normal' });
    expect(windows.update).toHaveBeenCalledWith(NETFLIX_WINDOW, { left: 800, top: 0, width: 800, height: 900 });
  });

  it('placement impossible (API absente ou refusée) : la lecture continue', async () => {
    const { executeScript } = browser(3, true);
    expect(await read()).toMatchObject({ kind: 'failed', error: t('crImport.read.error.wrong-page', sourceParams(netflixSource)) });
    expect(executeScript).toHaveBeenCalled();
  });
});

// ─── Fichier « Tout télécharger » (NetflixViewingHistory.csv, format relevé le 2026-12-08 ; lignes inventées) ───

vi.mock('../../browser/storage/settings-access', () => ({ getSettings: () => Promise.resolve({ completionPercentage: 90, completionTrigger: 'credits' }) }));

describe('lecture Netflix depuis le fichier', () => {
  const NETFLIX_TAB = 9;
  const CSV = [
    'Title,Date',
    '"Ranma ½: Saison 1: Épisode 5","12/3/26"',
    '"Ranma ½: Saison 1: Épisode 4","12/2/26"',
    '"One Piece: Elbaph Arc: Épisode 1170","12/1/26"',
    '"Alice in Borderland: Saison 1: Épisode 1","11/30/26"',
    '"Mercredi: Saison 1: Épisode 1","11/29/26"',
    '"Demon Slayer: Infinity Castle","11/28/26"',
    '',
  ].join('\n');

  /** Filtre AniList simulé (verdict par titre) et onglet Netflix simulé (métadonnées par identifiant de série) */
  function browser(verdicts: Record<string, Partial<NetflixTitleVerdict>>) {
    const searched: string[][] = [];
    const sendMessage = vi.fn((message: { type: string; payload: { titles: string[] } }) => {
      searched.push(message.payload.titles);
      return Promise.resolve({ ok: true, data: message.payload.titles.map((title) => ({ title, showIds: [], titleMatch: false, titleEntries: [], ...verdicts[title] })) });
    });
    const shows: unknown[] = [];
    const executeScript = vi.fn((injection: { target: { tabId: number }; args: unknown[] }) => {
      const [op, , movieId] = injection.args;
      shows.push(`${injection.target.tabId}:${String(op)}:${String(movieId)}`);
      return Promise.resolve<{ result: unknown }[]>([{ result: [ranmaShow(), onePieceShow(true)].find((show) => show.showId === movieId) ?? null }]);
    });
    const windows = { getCurrent: vi.fn(), create: vi.fn(), update: vi.fn() };
    const tabs = { get: vi.fn(), query: vi.fn(), create: vi.fn() };
    vi.stubGlobal('chrome', { runtime: { sendMessage }, scripting: { executeScript }, windows, tabs });
    return { searched, shows, sendMessage, executeScript, windows, tabs };
  }

  const read = (file: Blob) => readNetflixFile(NETFLIX_TAB, file, { signal: new AbortController().signal, progress: () => undefined });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lien AniList que Netflix renvoie vers une autre série (relevé du 2026-12-08 : Ranma ½ 81301833 → 81171925, 6 positions) : la série renvoyée est gardée', async () => {
    const { executeScript } = browser({ 'Ranma ½': { showIds: ['81301833'] } });
    executeScript.mockImplementation((injection: { target: { tabId: number }; args: unknown[] }) =>
      Promise.resolve([{ result: injection.args[2] === '81301833' ? { ...ranmaShow(), showId: '81171925' } : null }]),
    );
    const outcome = await read(new Blob([CSV], { type: 'text/csv' }));
    expect(outcome).toMatchObject({ kind: 'done', history: { seasons: [{ seriesId: '81171925', seasonNumber: 1, episodeNumber: 5 }] } });
  });

  it('filtre AniList, puis métadonnées par identifiant lié sur AniList seulement, puis analyse ; titre seul compté, jamais demandé', async () => {
    const { searched, shows, windows } = browser({
      'Ranma ½': { showIds: ['81301833'] },
      'One Piece': { showIds: ['80107103'] },
      'Alice in Borderland': { titleMatch: true },
      // Film au titre avec « : » vu une fois, série liée par le titre : titre entier cherché au 2e tour
      'Demon Slayer': { titleMatch: true },
      'Demon Slayer: Infinity Castle': { showIds: ['81000000'] },
    });
    const outcome = await read(new Blob([CSV], { type: 'text/csv' }));
    expect(searched).toEqual([['Ranma ½', 'One Piece', 'Alice in Borderland', 'Mercredi'], ['Demon Slayer'], ['Demon Slayer: Infinity Castle']]);
    expect(shows).toEqual(['9:show:81301833', '9:show:80107103', '9:show:81000000']);
    // Aucune fenêtre déplacée : pas de clics à faire sur la page
    expect(windows.getCurrent).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: 'done',
      history: {
        seasons: [
          { seriesId: '81301833', seasonNumber: 1, episodeNumber: 5 },
          { seriesId: '80107103', seasonNumber: 40, episodeNumber: 1170 },
        ],
        // Mercredi : pas un anime ; Alice in Borderland : comptée à part (sans lien Netflix sur AniList)
        stats: { items: 6, pages: 1, partial: false, ignored: 1 },
      },
      notice: tp('crImport.netflix.unlinked', 1),
    });
  });

  it('série : seuls les liens des fiches hors film / spécial / clip sont lus (Naruto Shippuden : 8 liens, 1 série)', async () => {
    const { shows } = browser({
      'Ranma ½': { showIds: ['81301833', '70000001', '70000002'], seriesShowIds: ['81301833'] },
      'One Piece': { showIds: ['80107103', '70000003'], seriesShowIds: ['80107103'] },
      'Demon Slayer': { titleMatch: true, seriesShowIds: [] },
      'Demon Slayer: Infinity Castle': { showIds: ['81000000', '70000004'], seriesShowIds: [] },
    });
    await read(new Blob([CSV], { type: 'text/csv' }));
    // Titre entier (film possible) : tous ses liens
    expect(shows).toEqual(['9:show:81301833', '9:show:80107103', '9:show:81000000', '9:show:70000004']);
  });

  // Chaque recherche coûte une requête AniList de la limite par minute (relevé du 2026-12-08) : titres entiers au 2e tour, si la série est liée
  it('titre entier d’une série sans rapport (ligne à 2 segments vue une fois) : jamais cherché, série ignorée', async () => {
    const { searched, shows } = browser({ 'Ranma ½': { showIds: ['81301833'] } });
    const outcome = await read(new Blob(['Title,Date\n"Ranma ½: Saison 1: Épisode 5","12/3/26"\n"Squid Game: Le Défi","12/2/26"\n']));
    expect(searched).toEqual([['Ranma ½', 'Squid Game']]);
    expect(shows).toEqual(['9:show:81301833']);
    expect(outcome).toMatchObject({ kind: 'done', history: { seasons: [{ seriesId: '81301833', seasonNumber: 1, episodeNumber: 5 }], stats: { ignored: 1 } } });
  });

  it('progression des titres : jamais en arrière entre les deux tours (total agrandi au 2e)', async () => {
    browser({ 'Demon Slayer': { titleMatch: true }, 'Demon Slayer: Infinity Castle': { showIds: ['81000000'] } });
    const titles: [number, number][] = [];
    await readNetflixFile(NETFLIX_TAB, new Blob([CSV]), {
      signal: new AbortController().signal,
      progress: (progress) => (progress.kind === 'netflix' && progress.phase === 'titles' ? titles.push([progress.done, progress.total]) : undefined),
    });
    expect(titles).toEqual([[0, 5], [4, 5], [5, 5], [5, 6], [6, 6]]);
  });

  it('10 titres : 3 messages au service worker (4 + 4 + 2)', async () => {
    const { searched } = browser({});
    const rows = Array.from({ length: 10 }, (_, i) => `"Série ${i}: Saison 1: Épisode 1","12/1/26"`);
    await read(new Blob([['Title,Date', ...rows, ''].join('\n')]));
    expect(searched.map((titles) => titles.length)).toEqual([4, 4, 2]);
  });

  it('autre fichier, ou fichier trop gros : erreur, rien n’est demandé', async () => {
    const { sendMessage, executeScript } = browser({});
    expect(await read(new Blob(['Name,Date\n"A","1/1/26"\n']))).toEqual({ kind: 'failed', error: t('crImport.netflix.wrongFile'), reloadTabId: null });
    expect(await read(new Blob([new Uint8Array(MAX_NETFLIX_CSV_BYTES + 1)]))).toEqual({ kind: 'failed', error: t('crImport.netflix.wrongFile'), reloadTabId: null });
    expect(sendMessage).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('fichier sans ligne : historique vide', async () => {
    browser({});
    expect(await read(new Blob(['Title,Date\n']))).toEqual({ kind: 'failed', error: null, reloadTabId: null, notice: t('crImport.netflix.empty') });
  });

  it('seulement des titres sans lien Netflix : aucun anime lu, le compte des séries sans lien ajouté', async () => {
    browser({ 'Alice in Borderland': { titleMatch: true } });
    const outcome = await read(new Blob(['Title,Date\n"Alice in Borderland: Saison 1: Épisode 1","11/30/26"\n']));
    expect(outcome).toMatchObject({ kind: 'failed', error: null, notice: expect.stringContaining(tp('crImport.netflix.unlinked', 1)) });
  });
  // ─── Onglet Netflix fermé pendant la lecture des séries (relevé du 2026-12-08 : fermé pendant le filtre AniList → « interrompue ») ───

  const REOPENED_TAB = 10;
  const RANMA_CSV = 'Title,Date\n"Ranma ½: Saison 1: Épisode 5","12/3/26"\n';
  const closed = (tabId: number) => Promise.reject(new Error(`No tab with id: ${tabId}.`));

  /** Onglet du lancement fermé (executeScript et tabs.get refusés) ; onglets suivants : `answers` (null = Ranma ½) puis la série */
  function closedTab(answers: unknown[] = []) {
    const mocks = browser({ 'Ranma ½': { showIds: ['81301833'] } });
    mocks.executeScript.mockImplementation((injection: { target: { tabId: number }; args: unknown[] }) => {
      if (injection.target.tabId === NETFLIX_TAB) return closed(NETFLIX_TAB);
      const answer = answers.length > 0 ? answers.shift() : null;
      return Promise.resolve([{ result: answer ?? (injection.args[2] === '81301833' ? ranmaShow() : null) }]);
    });
    mocks.tabs.get.mockImplementation((tabId: number) => (tabId === NETFLIX_TAB ? closed(tabId) : Promise.resolve({ id: tabId, status: 'complete' })));
    mocks.tabs.create.mockResolvedValue({ id: REOPENED_TAB });
    return mocks;
  }

  /** Lecture menée à son terme sous minuteries simulées (attentes de l'onglet rouvert, écarts entre séries) */
  async function settle<T>(promise: Promise<T>): Promise<T> {
    let finished = false;
    void promise.finally(() => (finished = true));
    while (!finished) await vi.advanceTimersByTimeAsync(250);
    return promise;
  }

  it('onglet fermé avant les séries : rouvert en arrière-plan, la même série redemandée, lecture terminée', async () => {
    vi.useFakeTimers();
    const { tabs, executeScript } = closedTab();
    const outcome = await settle(read(new Blob([RANMA_CSV])));
    expect(outcome).toMatchObject({ kind: 'done', history: { seasons: [{ seriesId: '81301833', seasonNumber: 1, episodeNumber: 5 }] } });
    expect(tabs.create).toHaveBeenCalledTimes(1);
    expect(tabs.create).toHaveBeenCalledWith({ url: netflixSource.home, active: false });
    expect(executeScript.mock.calls.map(([injection]) => `${injection.target.tabId}:${String(injection.args[2])}`)).toEqual(['9:81301833', '10:81301833']);
  });

  it('onglet rouvert encore en chargement, puis script de contenu pas encore prêt (absent) : attendu, lecture terminée', async () => {
    vi.useFakeTimers();
    const { tabs } = closedTab(['absent']);
    const statuses = ['loading', 'complete'];
    tabs.get.mockImplementation((tabId: number) => (tabId === NETFLIX_TAB ? closed(tabId) : Promise.resolve({ id: tabId, status: statuses.length > 1 ? statuses.shift() : statuses[0] })));
    const outcome = await settle(read(new Blob([RANMA_CSV])));
    expect(outcome).toMatchObject({ kind: 'done', history: { seasons: [{ seriesId: '81301833', seasonNumber: 1, episodeNumber: 5 }] } });
    expect(tabs.create).toHaveBeenCalledTimes(1);
  });

  it('onglet toujours ouvert mais injection refusée (parti de netflix.com) : interrompue, rien n’est rouvert', async () => {
    vi.useFakeTimers();
    const { tabs } = closedTab();
    tabs.get.mockResolvedValue({ id: NETFLIX_TAB, status: 'complete' });
    expect(await settle(read(new Blob([RANMA_CSV])))).toEqual({ kind: 'failed', error: t('crImport.read.error.interrupted'), reloadTabId: null });
    expect(tabs.create).not.toHaveBeenCalled();
  });

  it('« Arrêter » pendant le chargement de l’onglet rouvert : arrêtée', async () => {
    vi.useFakeTimers();
    const { tabs } = closedTab();
    tabs.get.mockImplementation((tabId: number) => (tabId === NETFLIX_TAB ? closed(tabId) : Promise.resolve({ id: tabId, status: 'loading' })));
    const controller = new AbortController();
    const outcome = readNetflixFile(NETFLIX_TAB, new Blob([RANMA_CSV]), { signal: controller.signal, progress: () => undefined });
    for (let tick = 0; tick < 40 && tabs.create.mock.calls.length === 0; tick++) await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(2_000);
    controller.abort();
    expect(await settle(outcome)).toEqual({ kind: 'stopped' });
  });

  it('onglet rouvert refermé encore et encore : rouvert au plus NETFLIX_REOPEN_MAX fois, puis interrompue', async () => {
    vi.useFakeTimers();
    const { tabs, executeScript } = closedTab();
    let next = REOPENED_TAB;
    tabs.create.mockImplementation(() => Promise.resolve({ id: next++ }));
    executeScript.mockImplementation((injection: { target: { tabId: number } }) => closed(injection.target.tabId));
    // Onglet rouvert : chargé, puis fermé dès qu'on l'utilise
    const seen = new Set<number>();
    tabs.get.mockImplementation((tabId: number) => (tabId === NETFLIX_TAB || seen.has(tabId) ? closed(tabId) : (seen.add(tabId), Promise.resolve({ id: tabId, status: 'complete' }))));
    expect(await settle(read(new Blob([RANMA_CSV])))).toEqual({ kind: 'failed', error: t('crImport.read.error.interrupted'), reloadTabId: null });
    expect(NETFLIX_REOPEN_MAX).toBe(2);
    expect(tabs.create).toHaveBeenCalledTimes(NETFLIX_REOPEN_MAX);
  });
});
