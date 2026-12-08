import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n';
import { netflixSource, sideBySideBounds } from './netflix';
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
