// Tests de bout en bout du panneau latéral : le vrai sidepanel.ts tourne dans Chrome headless sur l'API chrome simulée
// (scripts/e2e/sidepanel-frame.ts). Réponses du service worker retenues et navigations de l'onglet simulées pour
// reproduire les courses de l'audit (UI-01, UI-02, UI-03). Lancement : npm run test:e2e
import type { Browser, Page } from 'puppeteer';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { tl, tpl, type MessageKey, type MessageParams } from '../../src/i18n';
import { SETTINGS_STORAGE_KEY } from '../../src/shared/settings';
import { launchBrowser, startHarnessServer, type HarnessServer } from '../screenshots/harness';
import type { SentMessage } from '../screenshots/mock-chrome';
import type { PanelFrameParams } from './protocol';

let server: HarnessServer;
let browser: Browser;
const opened: { page: Page; errors: string[] }[] = [];

beforeAll(async () => {
  server = await startHarnessServer('e2e');
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

afterEach(async () => {
  const pages = opened.splice(0);
  await Promise.all(pages.map(({ page }) => page.close()));
  expect(pages.flatMap(({ errors }) => errors)).toEqual([]);
});

const fr = (key: MessageKey, params?: MessageParams): string => tl('fr', key, params);

// ─── Outils ───────────────────────────────────────────────────────────────

async function openPanel(params: PanelFrameParams): Promise<Page> {
  const page = await browser.newPage();
  const errors: string[] = [];
  opened.push({ page, errors });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewport({ width: 400, height: 800 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const entries = Object.entries({ locale: 'fr', ...params }).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  await page.goto(`${server.base}scripts/e2e/sidepanel.html?${new URLSearchParams(entries).toString()}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__e2ePanel !== undefined);
  return page;
}

// Commandes du panneau de test (`window.__e2ePanel`, voir E2EPanelControls) : corps sérialisés et exécutés dans la page
const hold = {
  release: (page: Page, type: string): Promise<void> => page.evaluate((t: string) => window.__e2ePanel?.release(t), type),
};
const tab = {
  navigate: (page: Page, series: 'frieren' | 'dandadan'): Promise<void> => page.evaluate((s: 'frieren' | 'dandadan') => window.__e2ePanel?.navigate(s), series),
  updated: (page: Page, change: 'complete' | 'url'): Promise<void> => page.evaluate((c: 'complete' | 'url') => window.__e2ePanel?.emitUpdated(c), change),
};

async function messages(page: Page, type: string): Promise<SentMessage[]> {
  return page.evaluate((t: string) => (window.__e2e?.messages ?? []).filter((m) => m.type === t), type);
}

async function waitForMessages(page: Page, type: string, count: number): Promise<void> {
  await page.waitForFunction((t: string, n: number) => (window.__e2e?.messages.filter((m) => m.type === t).length ?? 0) >= n, {}, type, count);
}

async function pageReads(page: Page): Promise<number> {
  return page.evaluate(() => window.__e2ePanel?.pageReads() ?? 0);
}

/** Titre de la fiche affichée (null : squelette ou autre état) */
async function shownTitle(page: Page): Promise<string | null> {
  return page.evaluate(() => document.querySelector('[role="tabpanel"] h2')?.textContent?.trim() ?? null);
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const seriesOf = (message: SentMessage): unknown => {
  const payload = message.payload;
  return typeof payload === 'object' && payload !== null && 'page' in payload && typeof payload.page === 'object' && payload.page !== null && 'seriesTitle' in payload.page
    ? payload.page.seriesTitle
    : null;
};

// ─── Scénarios ────────────────────────────────────────────────────────────

describe('panneau latéral (bout en bout)', () => {
  it('UI-01 : l’onglet termine son chargement pendant la résolution de la fiche → la fiche s’affiche', async () => {
    const page = await openPanel({ cache: 'none', hold: 'RESOLVE_PAGE_MEDIA' });
    await waitForMessages(page, 'RESOLVE_PAGE_MEDIA', 1);
    const reads = await pageReads(page);
    expect(await page.$(`[aria-label="${fr('panel.nowPlaying.loading')}"]`)).not.toBeNull();

    // Fin de chargement de l'onglet suivi : presence.ts rappelle setTab(même onglet), la page est relue
    await tab.updated(page, 'complete');
    await page.waitForFunction((n: number) => (window.__e2ePanel?.pageReads() ?? 0) > n, {}, reads);
    await pause(100);

    await hold.release(page, 'RESOLVE_PAGE_MEDIA');
    await page.waitForSelector('[role="tabpanel"] h2', { timeout: 3_000 });
    expect(await shownTitle(page)).toBe('Frieren: Beyond Journey’s End');
    expect(await page.$(`[aria-label="${fr('panel.nowPlaying.loading')}"]`)).toBeNull();
  });

  it('« Note et commentaire » : section repliée puis commentaire replié, « Enregistrer » envoie SET_LIST_NOTES (rien à la frappe), aperçu du texte relu', async () => {
    const page = await openPanel({ hold: 'SET_LIST_NOTES' });
    const toggle = '[data-focus="panel-notes-toggle"]';
    // Sections de la fiche repliées par défaut (maquette PanelLecture)
    await page.waitForSelector('[data-focus="panel-section-notes"][aria-expanded="false"]');
    await page.locator('[data-focus="panel-section-notes"]').click();
    await page.waitForSelector(toggle, { visible: true });
    expect(await page.$eval(toggle, (el) => el.textContent ?? '')).toContain(fr('notes.add'));

    await page.locator(toggle).click();
    await page.waitForSelector('[data-focus="panel-notes-input"]');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('panel-notes-input');
    await page.type('[data-focus="panel-notes-input"]', 'Superbe arc');
    expect(await messages(page, 'SET_LIST_NOTES')).toEqual([]);

    await page.locator('[data-focus="panel-notes-save"]').click();
    await waitForMessages(page, 'SET_LIST_NOTES', 1);
    const [message] = await messages(page, 'SET_LIST_NOTES');
    expect(message?.payload).toMatchObject({ media: { mediaId: 154587 }, notes: 'Superbe arc' });
    // Enregistrement en cours : bouton occupé, la saisie reste en place
    expect(await page.$eval('[data-focus="panel-notes-save"]', (el) => el.getAttribute('aria-busy'))).toBe('true');
    await hold.release(page, 'SET_LIST_NOTES');

    // Enregistré : éditeur replié, aperçu du commentaire relu (RESOLVE_PAGE_MEDIA sans cache), retour affiché
    await page.waitForFunction((s: string) => document.querySelector(s)?.textContent?.includes('Superbe arc') === true, {}, toggle);
    await page.waitForFunction((label: string) => document.body.textContent?.includes(label) === true, {}, fr('inline.notesSaved'));
  });

  it('« Ta liste » : menu « ⋯ » (menu de la série du popup) → « Retirer de la liste » confirmé → REMOVE_FROM_LIST, la carte propose l’ajout', async () => {
    const page = await openPanel({});
    await page.waitForSelector('[data-focus="more-panel"]');
    await page.locator('[data-focus="more-panel"]').click();
    await page.waitForSelector('[data-focus="REMOVE-panel"]');
    // Focus sur la première option ; statut actuel grisé, fiches et exclusion proposées
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('PAUSED-panel');
    expect(await page.$eval('[data-focus="COMPLETED-panel"]', (el) => (el as HTMLButtonElement).disabled)).toBe(false);
    expect(await page.$('[data-focus="site-panel"]')).not.toBeNull();
    expect(await page.$('[data-focus="exclude-panel"]')).not.toBeNull();

    await page.locator('[data-focus="REMOVE-panel"]').click();
    await page.waitForSelector('[data-focus="confirm-no-panel"]');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('confirm-no-panel');
    // Échap annule la confirmation, le menu reste ouvert
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-focus="REMOVE-panel"]');
    expect(await messages(page, 'REMOVE_FROM_LIST')).toEqual([]);

    await page.locator('[data-focus="REMOVE-panel"]').click();
    await page.locator('[data-focus="confirm-yes-panel"]').click();
    await waitForMessages(page, 'REMOVE_FROM_LIST', 1);
    const [message] = await messages(page, 'REMOVE_FROM_LIST');
    expect(message?.payload).toMatchObject({ media: { mediaId: 154587, title: 'Frieren: Beyond Journey’s End' } });

    // Fiche relue : absente des listes → boutons d'ajout, plus de menu « ⋯ », commentaire indisponible (expliqué)
    await page.waitForSelector('[data-focus="page-add-PLANNING"]');
    expect(await page.$('[data-focus="more-panel"]')).toBeNull();
    expect(await page.$eval('[data-focus="panel-notes-toggle"]', (el) => (el as HTMLButtonElement).disabled)).toBe(true);
    expect(await page.evaluate(() => document.body.textContent ?? '')).toContain(fr('notes.notInList'));
    await page.waitForFunction((label: string) => document.body.textContent?.includes(label) === true, {}, fr('inline.removed', { title: 'Frieren' }));
  });

  it('UI-02 : +1 puis épisode d’une autre série avant la réponse → la fiche de la nouvelle page reste affichée', async () => {
    const page = await openPanel({ hold: 'ADJUST_PROGRESS' });
    await page.waitForSelector('[data-focus="page-plus"]:not([disabled])');
    expect(await shownTitle(page)).toBe('Frieren: Beyond Journey’s End');

    await page.locator('[data-focus="page-plus"]').click();
    await waitForMessages(page, 'ADJUST_PROGRESS', 1);

    // Épisode suivant lancé dans le lecteur : autre série dans le même onglet
    await tab.navigate(page, 'dandadan');
    await tab.updated(page, 'url');
    await page.waitForFunction(() => document.querySelector('[role="tabpanel"] h2')?.textContent?.trim() === 'Dandadan', { timeout: 5_000 });
    const resolvedBefore = (await messages(page, 'RESOLVE_PAGE_MEDIA')).length;

    await hold.release(page, 'ADJUST_PROGRESS');
    await pause(600);

    // Aucune résolution de la page quittée, fiche et retour de l'action absents de la nouvelle page
    expect((await messages(page, 'RESOLVE_PAGE_MEDIA')).slice(resolvedBefore).map(seriesOf)).toEqual([]);
    expect(await shownTitle(page)).toBe('Dandadan');
    expect(await page.$('[data-focus="page-plus"][aria-busy="true"]')).toBeNull();
  });

  it('« En lecture » : titre, jaquette et ordre de visionnage ouvrent la fiche (AniList par défaut, MyAnimeList avec le réglage)', async () => {
    const page = await openPanel({});
    const title = '[role="tabpanel"] h2 a[data-focus="panel-entry"]';
    const href = (selector: string): Promise<string | null> => page.$eval(selector, (a) => a.getAttribute('href'));
    await page.waitForSelector(title);
    // Ordre de visionnage : en-tête replié (barre d'une cellule par entrée principale), puis déplié
    await page.waitForSelector('[data-focus="panel-section-order"][aria-expanded="false"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-order-cell]').length === 8);
    expect(await page.$$eval('[data-order-cell="watched"]', (cells) => cells.length)).toBe(3);
    await page.locator('[data-focus="panel-section-order"]').click();
    await page.waitForSelector('[data-focus="panel-section-order"][aria-expanded="true"]');
    // Trois entrées vues d'affilée : une seule ligne regroupée, dépliable
    await page.waitForSelector('[data-order-run]');
    await page.locator('[data-order-run]').click();
    await page.waitForSelector('[data-focus="order-entry-990001"]');
    // Cinq lignes montrées, la suite annoncée derrière « Afficher N de plus »
    await page.locator('[data-order-more]').click();
    await page.waitForSelector('[data-focus="order-entry-182255"]');
    expect(await page.$('[data-focus="order-entry-170068"]')).toBeNull();
    expect(await page.$('[data-relation-badge]')).not.toBeNull();
    expect(await page.$('[data-focus="order-watch-182255"]')).not.toBeNull();
    // « Tout » : l'extra (histoire annexe) rejoint la frise
    await page.locator('[data-focus="order-mode-all"]').click();
    await page.waitForSelector('[data-focus="order-entry-170068"]');

    expect(await href(title)).toBe('https://anilist.co/anime/154587');
    expect(await page.$eval(title, (a) => a.getAttribute('aria-label'))).toBe(fr('entry.openAria', { title: 'Frieren: Beyond Journey’s End', service: 'AniList' }));
    // Jaquette : même lien, hors tabulation
    expect(await page.$eval('[role="tabpanel"] a[aria-hidden="true"][tabindex="-1"]', (a) => a.getAttribute('href'))).toBe('https://anilist.co/anime/154587');
    expect(await href('[data-focus="order-entry-182255"]')).toBe('https://anilist.co/anime/182255');

    await page.evaluate(async (key: string) => {
      const current: unknown = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: { ...(typeof current === 'object' && current !== null ? current : {}), entryService: 'mal' } });
    }, SETTINGS_STORAGE_KEY);
    await page.waitForFunction((s: string) => document.querySelector(s)?.getAttribute('href') === 'https://myanimelist.net/anime/52991', {}, title);
    expect(await href('[data-focus="order-entry-182255"]')).toBe('https://myanimelist.net/anime/59978');
    // Entrée sans fiche MyAnimeList connue : repli sur AniList
    expect(await href('[data-focus="order-entry-170068"]')).toBe('https://anilist.co/anime/170068');
    // Lien AniList de « Discussion » conservé
    expect(await page.$('[role="tabpanel"] a[href="https://anilist.co/anime/154587"]')).not.toBeNull();
  });

  it('UI-03 : GET_AGENDA en échec pendant un rendu du panneau → « données périmées » et Réessayer restent affichés', async () => {
    const page = await openPanel({ tab: 'agenda', agenda: 'error', hold: 'GET_AGENDA' });
    await waitForMessages(page, 'GET_AGENDA', 1);
    // Fiche « En lecture » chargée en arrière-plan (rendus du panneau pendant la requête)
    await page.waitForFunction(() => (window.__e2e?.messages.filter((m) => m.type === 'GET_PANEL_MEDIA').length ?? 0) >= 1);
    const reads = await pageReads(page);
    // Nouveau rendu pendant la requête : l'onglet suivi se recharge
    await tab.updated(page, 'complete');
    await page.waitForFunction((n: number) => (window.__e2ePanel?.pageReads() ?? 0) > n, {}, reads);
    await pause(100);

    await hold.release(page, 'GET_AGENDA');
    await page.waitForSelector('[data-focus="agenda-retry"]', { timeout: 3_000 });
    const alert = await page.$eval('[role="tabpanel"] [data-alert]', (el) => el.textContent ?? '');
    expect(alert).toContain(fr('agenda.stale', { error: 'AniList 429 (e2e)' }));
    expect(await messages(page, 'GET_AGENDA')).toHaveLength(1);
  });

  it('hors page de streaming : onglets affichés, Agenda par défaut, « En lecture » montre la ligne neutre et « Activer … »', async () => {
    const page = await openPanel({ site: 'other' });
    await page.waitForSelector('[role="tablist"]');
    await page.waitForSelector('#sk-tab-agenda[aria-selected="true"]');
    expect(await page.$eval('#sk-tab-nowPlaying', (el) => el.getAttribute('aria-selected'))).toBe('false');
    expect(await page.$eval('[role="tabpanel"]', (el) => el.id)).toBe('sk-tabpanel-agenda');
    expect(await page.$('[data-off-target]')).toBeNull();
    // Choix automatique, jamais mémorisé comme « dernier onglet » (« En lecture » revient sur une page de streaming)
    expect(await page.evaluate(async () => (await chrome.storage.local.get('panelLastTab')).panelLastTab)).toBe('nowPlaying');

    await page.locator('#sk-tab-nowPlaying').click();
    await page.waitForSelector('[role="tabpanel"] [data-off-target]');
    const notice = await page.$eval('[data-off-target]', (el) => el.textContent ?? '');
    expect(notice).toContain(fr('panel.offTargetPlatforms', { platforms: 'Crunchyroll et ADN' }));
    expect(await page.$$eval('[data-off-target] [data-enable-platform]', (buttons) => buttons.map((button) => button.getAttribute('data-enable-platform')))).toEqual([
      'netflix',
      'disney',
      'prime',
    ]);
    // Aucune fiche demandée hors page de streaming
    expect(await messages(page, 'RESOLVE_PAGE_MEDIA')).toEqual([]);
  });

  it('Agenda : le sélecteur « Annoncées » montre les suites groupées par période, « Semaine » ramène la grille', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.waitForSelector('[data-focus="agenda-view-announced"]');
    await page.locator('[data-focus="agenda-view-announced"]').click();
    await page.waitForSelector('[data-sequel-group]');
    const groups = await page.$$eval('[data-sequel-group]', (els) => els.map((el) => ({ key: el.getAttribute('data-sequel-group'), ids: [...el.querySelectorAll('[data-sequel]')].map((row) => row.getAttribute('data-sequel')) })));
    // Quatre suites et une série de la liste réparties en groupes ; chacune apparaît une seule fois
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups.flatMap((g) => g.ids).sort()).toEqual(['900001', '900002', '900003', '900004', '900005']);
    expect(await page.$eval('[data-sequel="900003"]', (row) => row.textContent)).toContain(fr('sequel.dateUnknown'));
    expect(await page.$eval('[data-sequel="900005"]', (row) => row.textContent)).toContain(fr('sequel.listedAs', { status: fr('page.status.PLANNING') }));
    expect(await page.$('[data-focus="sequel-add-900005"]')).toBeNull();

    await page.locator('[data-focus="agenda-view-week"]').click();
    await page.waitForSelector('[data-sequel-group]', { hidden: true });
  });

  it('Agenda défilé : navigation collée au haut de la zone défilante, sans bande de 4 px au-dessus', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.setViewport({ width: 400, height: 600 });
    await page.waitForSelector('[data-agenda-day]');
    const gap = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-scroll-root]');
      const nav = document.querySelector('[data-agenda-nav]');
      if (!root || !nav) return null;
      root.scrollTop = root.scrollHeight;
      // Semaine plus haute que la zone : la navigation est bien collée, pas à sa place d'origine
      if (root.scrollTop === 0) return 'no-scroll';
      return nav.getBoundingClientRect().top - root.getBoundingClientRect().top;
    });
    expect(gap).toBe(0);
  });

  it('barre d’état (même composant que le popup) : en bas de chaque onglet ; sans chrome.action.openPopup, message en texte', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.waitForSelector('[data-status-bar] footer [data-focus="chip-anilist"]');
    // Dernier élément du panneau, sous la zone défilante
    expect(await page.evaluate(() => document.querySelector('#app')?.lastElementChild?.firstElementChild?.matches('[data-status-bar]') ?? false)).toBe(true);
    // Synchro de démo d'il y a 3 min, non vue : série puis épisode, « J'ai vu, masquer »
    expect(await page.$eval('[data-status-series]', (el) => el.textContent)).toBe('Dandadan Season 2');
    expect(await page.$eval('[data-status-message]', (el) => el.tagName)).toBe('SPAN');
    await page.locator('#sk-tab-nowPlaying').click();
    expect(await page.$('[data-status-bar] footer')).not.toBeNull();
  });

  it('menu du compte (même composant que le popup) : logo MAL → statistiques et synchros de la semaine ; à 320 px, jamais hors du panneau ; Échap ferme', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.waitForSelector('[data-status-bar] footer [data-focus="chip-mal"]');
    await page.locator('[data-focus="chip-mal"]').click();
    await page.waitForSelector('[role="menu"] [data-stat]');
    // Compteur de la semaine lu après l'ouverture (squelette « 0 » d'ici là)
    await page.waitForSelector('[role="menu"] [data-week-value]:not(:has([data-skeleton]))');
    expect(await page.$eval('[role="menu"]', (el) => el.getAttribute('aria-label'))).toBe(fr('accountMenu.label', { service: 'MyAnimeList' }));
    const tiles = await page.$$eval('[role="menu"] [data-stat]', (els) => els.map((el) => (el as HTMLElement).innerText.replace(/\n+/g, ' ').trim()));
    const n = new Intl.NumberFormat('fr');
    expect(tiles).toEqual([
      `${n.format(139)} ${tl('fr', 'accountMenu.stats.anime_other')}`,
      `${n.format(3164)} ${tl('fr', 'accountMenu.stats.episodes_other')}`,
      `${fr('accountMenu.stats.daysValue', { days: '53' })} ${tl('fr', 'accountMenu.stats.days_other')}`,
    ]);
    expect(await page.$eval('[data-week-value]', (el) => el.textContent)).toBe(fr('accountMenu.week.value_other', { count: 9 }));
    expect(await page.evaluate(() => document.activeElement?.getAttribute('href'))).toBe('https://myanimelist.net/profile/Kai_fan');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('[role="menu"]') === null);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('chip-mal');

    await page.setViewport({ width: 320, height: 800 });
    await page.locator('[data-focus="chip-anilist"]').click();
    await page.waitForSelector('[role="menu"] [data-stat]');
    const box = await page.$eval('[role="menu"]', (el) => el.getBoundingClientRect().toJSON() as DOMRect);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(320);
    expect(box.width).toBeGreaterThanOrEqual(288);
  });

  it('onglets : à toute largeur, un libellé est affiché en entier ou replié en icône, jamais coupé (« Now play… »)', async () => {
    const cut: string[] = [];
    for (const locale of ['en', 'fr', 'de', 'ru'] as const) {
      const page = await openPanel({ locale, tab: 'agenda' });
      for (const selected of ['agenda', 'nowPlaying', 'discover']) {
        await page.locator(`[data-focus="tab-${selected}"]`).click();
        await page.waitForSelector(`[data-focus="tab-${selected}"][aria-selected="true"]`);
        for (let width = 320; width <= 520; width += 10) {
          await page.setViewport({ width, height: 600 });
          const labels = await page.$$eval('[role="tablist"] [data-focus^="tab-"]', (tabs) =>
            tabs.map((tab) => {
              const label = [...tab.querySelectorAll('span')].find((span) => span.textContent !== '') as HTMLElement;
              const box = label.getBoundingClientRect();
              // Replié : hors de l'onglet (passé à la ligne, masquée) ou réduit à 1 px (sr-only)
              const shown = box.width > 1 && box.top < tab.getBoundingClientRect().bottom;
              return { text: label.textContent, shown, cut: shown && label.scrollWidth > label.clientWidth, on: tab.getAttribute('aria-selected') === 'true' };
            }),
          );
          for (const label of labels) if (label.cut || (label.on && !label.shown)) cut.push(`${locale} ${width} px, ${selected} : ${label.text}`);
        }
      }
    }
    expect(cut).toEqual([]);
  });

  it('barre d’état : clic sur la synchro → popup ouvert sur Activité (demande dans storage.session), × marque la synchro vue', async () => {
    const page = await openPanel({ tab: 'agenda', popup: 'open' });
    await page.waitForSelector('button[data-focus="footer-synced"]');
    await page.locator('[data-focus="footer-synced"]').click();
    await page.waitForFunction(() => (window.__e2e?.popupOpens ?? 0) === 1);
    expect(await page.evaluate(async () => (await chrome.storage.session.get('popupScreen')).popupScreen)).toMatchObject({ screen: 'activity' });
    // Marque « vu » : synchro masquée, écrite dans storage.local
    await page.waitForFunction(() => document.querySelector('[data-status-series]') === null);
    expect(typeof (await page.evaluate(async () => (await chrome.storage.local.get('statusBar:syncsSeenAt'))['statusBar:syncsSeenAt']))).toBe('number');
  });

  it('UX-05 : hors page cible, la ligne neutre cite les plateformes suivies, puis celles à activer (et le vrai chemin des Réglages)', async () => {
    const path = `${fr('nav.settings')} › ${fr('settings.cat.platforms')}`;
    const off = await openPanel({ site: 'other', tab: 'nowPlaying' });
    await off.locator('#sk-tab-nowPlaying').click();
    // Plateformes suivies (pastilles), puis, sous un trait, celles à activer avec le chemin des Réglages en lien
    const offText = fr('panel.offTargetEnable', { platforms: 'Netflix, Disney+ et Prime Video', path });
    await off.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, fr('panel.offTargetPlatforms', { platforms: 'Crunchyroll et ADN' }));
    await off.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, offText);
    expect(await off.$$eval('[data-off-target] [data-platform-chip]', (chips) => chips.map((chip) => chip.getAttribute('data-platform-chip')))).toEqual(['crunchyroll', 'adn']);
    expect(await off.$eval('[data-focus="off-target-settings"]', (el) => el.textContent)).toBe(path);

    const granted = await openPanel({ site: 'other', netflix: 'granted' });
    // Agenda par défaut hors page de streaming : la ligne neutre est dans l'onglet « En lecture »
    await granted.locator('#sk-tab-nowPlaying').click();
    // Netflix accordé, Disney+ et Prime Video non : Netflix rejoint les plateformes suivies, les deux autres restent citées comme à activer
    await granted.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, fr('panel.offTargetPlatforms', { platforms: 'Crunchyroll, ADN et Netflix' }));
    await granted.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, fr('panel.offTargetEnable', { platforms: 'Disney+ et Prime Video', path }));
    expect(await granted.evaluate(() => document.body.textContent ?? '')).not.toContain(offText);

    // Boutons « Activer Disney+ » puis « Activer Prime Video » : demande d'accès directe, la ligne cite ensuite les cinq plateformes, sans bouton
    const enableButtons = (): Promise<(string | null)[]> => granted.$$eval('[data-enable-platform]', (buttons) => buttons.map((button) => button.getAttribute('data-enable-platform')));
    expect(await enableButtons()).toEqual(['disney', 'prime']);
    await granted.locator('[data-enable-platform="disney"]').click();
    await granted.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, fr('panel.offTargetPlatforms', { platforms: 'Crunchyroll, ADN, Netflix et Disney+' }));
    expect(await enableButtons()).toEqual(['prime']);
    await granted.locator('[data-enable-platform="prime"]').click();
    await granted.waitForFunction((t: string) => document.body.textContent?.includes(t) ?? false, {}, fr('panel.offTargetPlatforms', { platforms: 'Crunchyroll, ADN, Netflix, Disney+ et Prime Video' }));
    expect(await granted.$$('[data-enable-platform]')).toHaveLength(0);
  });

  it('UI-05 : Entrée sur un délai vide ne l’enregistre pas (0 min) : champ signalé invalide, éditeur ouvert', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.locator('[data-focus^="agenda-menu-"]').click();
    await page.locator('[data-focus^="agenda-adjust-"]').click();
    await page.waitForSelector('[data-focus^="agenda-offset-"]');
    const field = '[data-focus^="agenda-offset-"]';
    await page.focus(field);
    await page.$eval(field, (input) => {
      if (input instanceof HTMLInputElement) input.select();
    });
    await page.keyboard.press('Backspace');
    expect(await page.$eval(field, (input) => (input instanceof HTMLInputElement ? input.value : null))).toBe('');
    await page.keyboard.press('Enter');

    await page.waitForSelector(`${field}[aria-invalid="true"]`);
    const offsets = await page.evaluate(async () => {
      const stored = await chrome.storage.local.get('settings');
      const settings: unknown = stored.settings;
      return typeof settings === 'object' && settings !== null && 'seriesOffsets' in settings ? settings.seriesOffsets : null;
    });
    expect(offsets).toEqual({});
  });

  it('UI-05 : Échap et Annuler dans l’éditeur de délai rendent le focus au « ⋯ » de la même série (pas à la suivante)', async () => {
    const page = await openPanel({ tab: 'agenda' });
    const activeFocusKey = (): Promise<string | null> => page.evaluate(() => (document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.focus ?? null) : null));
    for (const close of ['escape', 'cancel'] as const) {
      await page.locator('[data-focus^="agenda-menu-"]').click();
      await page.locator('[data-focus^="agenda-adjust-"]').click();
      await page.waitForSelector('[data-focus^="agenda-offset-"]');
      const scheduleId = await page.$eval('[data-focus^="agenda-offset-"]', (input) => (input instanceof HTMLElement ? (input.dataset.focus ?? '').replace('agenda-offset-', '') : ''));
      await page.focus('[data-focus^="agenda-offset-"]');
      if (close === 'escape') await page.keyboard.press('Escape');
      else await page.$eval('[data-focus^="agenda-cancel-"]', (button) => (button instanceof HTMLElement ? button.click() : undefined));
      await page.waitForFunction(() => document.querySelector('[data-focus^="agenda-offset-"]') === null);
      expect(await activeFocusKey(), close).toBe(`agenda-menu-${scheduleId}`);
    }
  });

  it('calendrier de la semaine : mois parcourus sans requête, une requête par semaine choisie, ‹ › regroupés, semaine déjà reçue revue sans requête', async () => {
    const page = await openPanel({ tab: 'agenda' });
    await page.waitForSelector('[data-focus^="agenda-open-"]');
    const weeks = async (): Promise<unknown[]> => (await messages(page, 'GET_AGENDA')).map((m) => m.payload);
    const before = (await weeks()).length;
    const shown = (): Promise<string | null> => page.$eval('[data-agenda-day]', (el) => el.getAttribute('data-agenda-day'));
    const start = await shown();

    // Calendrier : focus sur la liste des semaines, mois suivants et précédents parcourus au clavier
    await page.locator('[data-focus="agenda-week"]').click();
    await page.waitForSelector('[data-week-calendar] [role="listbox"]');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('listbox');
    for (const key of ['PageDown', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowDown'] as const) await page.keyboard.press(key);
    await pause(400);
    expect(await weeks()).toHaveLength(before);
    const chosen = await page.$eval('[data-week-calendar] [data-active]', (el) => el.getAttribute('data-week'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-week-calendar]') === null);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('agenda-week');
    await waitForMessages(page, 'GET_AGENDA', before + 1);
    expect((await weeks()).at(-1)).toEqual({ weekStart: chosen });
    await page.waitForFunction((key: string | null) => document.querySelector('[data-agenda-day]')?.getAttribute('data-agenda-day') === key, {}, chosen);

    // ‹ en rafale : une seule requête, pour la semaine finale
    for (let i = 0; i < 3; i++) await page.locator('[data-focus="agenda-prev"]').click();
    await pause(700);
    expect(await weeks()).toHaveLength(before + 2);

    // « Aujourd'hui » : semaine du départ, déjà reçue (cache ou réponse) : aucune nouvelle requête
    await page.locator('[data-focus="agenda-today"]').click();
    await page.waitForFunction((key: string | null) => document.querySelector('[data-agenda-day]')?.getAttribute('data-agenda-day') === key, {}, start);
    // Puis la semaine choisie dans le calendrier, revue sans requête
    await page.locator('[data-focus="agenda-week"]').click();
    await page.waitForSelector('[data-week-calendar] [role="listbox"]');
    // Mois de la semaine choisie (un mois et demi plus loin) : mois suivants, sans requête
    for (let i = 0; i < 3 && (await page.$(`[data-week-calendar] [data-week="${chosen}"]`)) === null; i++) await page.keyboard.press('PageDown');
    await page.locator(`[data-week-calendar] [data-week="${chosen}"]`).click();
    await page.waitForFunction((key: string | null) => document.querySelector('[data-agenda-day]')?.getAttribute('data-agenda-day') === key, {}, chosen);
    await pause(400);
    expect(await weeks()).toHaveLength(before + 2);
  });

  it('bouton « Fermer » à côté de l’engrenage : ferme le panneau ; masqué dans les Réglages (titres longs à 320 px)', async () => {
    const page = await openPanel({});
    const close = '[data-focus="close-panel"]';
    await page.waitForSelector(close);
    expect(await page.$eval(close, (el) => el.getAttribute('aria-label'))).toBe(fr('common.close'));

    await page.locator('[data-focus="gear"]').click();
    await page.waitForSelector('[data-focus="settings-cat-display"]');
    expect(await page.$(close)).toBeNull();
    await page.locator('[data-focus="gear"]').click();
    await page.waitForSelector(close);

    // API simulée sans sidePanel.close : fermeture par window.close()
    await page.evaluate(() => {
      window.close = () => void document.body.setAttribute('data-closed', '');
    });
    await page.locator(close).click();
    await page.waitForSelector('body[data-closed]');
  });

  it('Réglages › Affichage › Raccourcis (vue partagée avec le popup) : ligne décrite, touches actuelles, retour « ← Affichage »', async () => {
    const page = await openPanel({});
    await page.locator('[data-focus="gear"]').click();
    await page.locator('[data-focus="settings-cat-display"]').click();
    const row = '[data-focus="settings-cat-shortcuts"]';
    await page.waitForSelector(row);
    expect(await page.$eval(row, (el) => el.textContent ?? '')).toContain(fr('settings.shortcuts.pointer'));

    await page.locator(row).click();
    await page.waitForSelector('kbd[data-shortcut-key="panel"]');
    expect(await page.$eval('kbd[data-shortcut-key="episode"]', (el) => el.textContent?.trim())).toBe('Alt+Maj+K');
    expect(await page.$eval('kbd[data-shortcut-key="panel"]', (el) => el.textContent?.trim())).toBe('Alt+Maj+1');
    expect(await page.$eval('#sk-shortcut-panel', (el) => el.textContent?.trim())).toBe(fr('settings.shortcuts.panel'));
    expect(await page.$('[data-focus="shortcut"]')).not.toBeNull();
    expect(await page.$('[data-focus="panel-shortcut"]')).not.toBeNull();
    // Page de second niveau : le retour nomme la page parente
    expect(await page.$eval('[data-focus="settings-home"]', (el) => el.textContent?.trim())).toBe(fr('settings.cat.display'));
    expect(await page.$eval('[data-focus="settings-home"]', (el) => el.getAttribute('aria-label'))).toBe(fr('settings.backToAria', { page: fr('settings.cat.display') }));
  });
});

// ─── « En lecture » › Amis AniList ─────────────────────────────────────────

describe('panneau latéral › amis AniList (bout en bout)', () => {
  const header = '[data-focus="panel-section-friends"]';
  const section = '[data-friends-section]';
  const summary = '[data-list-card] [data-friends-summary]';
  const count = (page: Page, selector: string): Promise<number> => page.$$eval(selector, (els) => els.length);
  const textOf = (page: Page, selector: string): Promise<string> => page.$eval(selector, (el) => (el instanceof HTMLElement ? el.innerText : '').trim());

  it('section : 5 amis, « Voir les 2 autres » les ajoute sur place, le profil s’ouvre dans un nouvel onglet', async () => {
    const page = await openPanel({ friends: 'on' });
    await page.waitForSelector(header);
    expect((await messages(page, 'GET_ANILIST_FRIENDS')).map((m) => m.payload)).toEqual([{ mediaId: 154587 }]);
    // Section repliable après « Note et commentaire », repliée par défaut, nombre d'amis dans l'en-tête
    const order = await page.$$eval('[data-details-card] [aria-controls]', (els) => els.map((el) => el.getAttribute('data-focus')));
    expect(order.indexOf('panel-section-friends')).toBe(order.indexOf('panel-section-notes') + 1);
    expect(await page.$eval(header, (el) => el.getAttribute('aria-expanded'))).toBe('false');
    expect(await page.$eval(`${header} [data-collapsible-count]`, (el) => el.textContent?.trim())).toBe('7');

    await page.$eval(header, (el) => (el as HTMLElement).click());
    await page.waitForSelector(`${section} [data-friend]`);
    expect(await count(page, `${section} [data-friend]`)).toBe(5);
    const more = '[data-focus="friends-more"]';
    expect(await textOf(page, more)).toBe(tpl('fr', 'friends.more', 2));
    await page.$eval(more, (el) => (el as HTMLElement).click());
    await page.waitForFunction((s: string) => document.querySelectorAll(`${s} [data-friend]`).length === 7, {}, section);
    expect(await page.$(more)).toBeNull();
    // Focus sur le premier ami ajouté (le bouton a disparu)
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-focus'))).toBe('friends-profile-3000006');

    const profile = '[data-focus="friends-profile-3000001"]';
    expect(await page.$eval(profile, (el) => [el.getAttribute('href'), el.getAttribute('target'), el.getAttribute('rel')])).toEqual(['https://anilist.co/user/Mizu_demo/', '_blank', 'noopener noreferrer']);
    expect(await page.$eval(profile, (el) => el.getAttribute('aria-label'))).toBe(fr('panel.nowPlaying.newTab', { label: fr('friends.profileAria', { name: 'Mizu_demo' }) }));
    expect(await page.$eval('[data-focus="friends-all"]', (el) => [el.getAttribute('href'), el.getAttribute('target')])).toEqual(['https://anilist.co/anime/154587', '_blank']);
    // Statut à la troisième personne, progression, note ou « — »
    expect(await textOf(page, '[data-friend="3000001"]')).toContain(fr('friends.status.CURRENT'));
    expect(await textOf(page, '[data-friend="3000001"]')).toContain(fr('watching.heroProgress', { progress: 8, total: 28 }));
    expect(await textOf(page, '[data-friend="3000007"] [data-friend-score]')).toBe('—');
    expect(await textOf(page, `${section} [data-friends-band]`)).toContain('8,6');
  });

  it('résumé de « Ta liste » : ouvre la section des amis', async () => {
    const page = await openPanel({ friends: 'on' });
    await page.waitForSelector(summary);
    expect(await textOf(page, summary)).toContain(`${tpl('fr', 'friends.summary', 7)} · ★ 8,6`);
    await page.$eval(summary, (el) => (el as HTMLElement).click());
    await page.waitForFunction((h: string) => document.querySelector(h)?.getAttribute('aria-expanded') === 'true', {}, header);
    await page.waitForSelector(`${section} [data-friend]`);
    // Le focus arrive une frame après l'ouverture (requestAnimationFrame)
    await page.waitForFunction((key: string) => document.activeElement?.getAttribute('data-focus') === key, {}, 'panel-section-friends');
  });

  it('réponse none : ni résumé ni section', async () => {
    const page = await openPanel({});
    await waitForMessages(page, 'GET_ANILIST_FRIENDS', 1);
    await pause(100);
    expect(await page.$(header)).toBeNull();
    expect(await page.$(summary)).toBeNull();
  });

  it('erreur : « Indisponible » et « Réessayer » dans la section ouverte, puis la liste', async () => {
    const page = await openPanel({ friends: 'error' });
    await page.waitForSelector(header);
    await page.$eval(header, (el) => (el as HTMLElement).click());
    await page.waitForSelector(`${section} [data-tone="error"]`);
    expect(await textOf(page, section)).toContain(fr('friends.unavailable'));
    await page.$eval('[data-focus="friends-retry"]', (el) => (el as HTMLElement).click());
    await waitForMessages(page, 'GET_ANILIST_FRIENDS', 2);
    await page.waitForSelector(`${section} [data-friend]`);
  });

  it('chargement, section repliée : ni ligne d’en-tête ni résumé tant que la réponse manque (pas de ligne qui apparaît puis disparaît)', async () => {
    const page = await openPanel({ friends: 'hang' });
    await waitForMessages(page, 'GET_ANILIST_FRIENDS', 1);
    await pause(100);
    expect(await page.$(header)).toBeNull();
    expect(await page.$(summary)).toBeNull();
  });
});

describe('onglet Découvrir', () => {
  const card = '[data-reco] [data-reco-item]';
  const titleOf = (page: Page): Promise<string> => page.$eval(`${card} a`, (el) => el.textContent?.trim() ?? '');
  const textOf = (page: Page, selector: string): Promise<string> => page.$eval(selector, (el) => (el instanceof HTMLElement ? el.innerText : '').trim());
  const sentFor = async (page: Page, type: string): Promise<unknown[]> => (await messages(page, type)).map((m) => m.payload);

  it('ouvert : une suggestion avec sa raison, « Autre » tire une autre fiche, « Pas intéressé » puis « Annuler » la rend', async () => {
    const page = await openPanel({ tab: 'discover' });
    await page.waitForSelector(card);
    expect(await sentFor(page, 'GET_RECOMMENDATIONS')).toEqual([{}]);
    expect(await page.$('[data-reco-cold]')).toBeNull();
    expect(await page.$('[data-reco-why]')).not.toBeNull();
    const first = await titleOf(page);

    // « Autre » : mouvement réduit, la nouvelle fiche remplace aussitôt l'ancienne (jamais la même)
    await page.locator('[data-focus="reco-another"]').click();
    await page.waitForFunction((title: string) => document.querySelector('[data-reco] [data-reco-item] a')?.textContent?.trim() !== title, {}, first);
    const second = await titleOf(page);
    expect(second).not.toBe(first);
    expect(await textOf(page, '[data-reco]')).toContain(first);

    await page.locator('[data-focus="reco-dismiss"]').click();
    await page.waitForSelector('[data-focus="reco-undo"]');
    await waitForMessages(page, 'UPDATE_RECOMMENDATION', 1);
    expect((await sentFor(page, 'UPDATE_RECOMMENDATION'))[0]).toMatchObject({ action: 'dismissed' });
    expect(await page.$('[data-focus="reco-dismiss"]')).toBeNull();

    await page.locator('[data-focus="reco-undo"]').click();
    await page.waitForSelector('[data-focus="reco-dismiss"]');
    await waitForMessages(page, 'UPDATE_RECOMMENDATION', 2);
    expect((await sentFor(page, 'UPDATE_RECOMMENDATION'))[1]).toMatchObject({ action: 'undo' });
    expect(await titleOf(page)).toBe(second);
  });

  it('démarrage à froid : la note « En attendant » précède des fiches sans raison', async () => {
    const page = await openPanel({ tab: 'discover', reco: 'cold' });
    await page.waitForSelector(card);
    expect(await textOf(page, '[data-reco-cold]')).toContain(fr('reco.cold.title'));
    expect(await page.$('[data-reco-why]')).toBeNull();
  });

  it('l’onglet est choisi depuis la barre d’onglets : la liste est demandée à son premier affichage seulement', async () => {
    const page = await openPanel({});
    await page.waitForSelector('#sk-tab-discover');
    expect(await messages(page, 'GET_RECOMMENDATIONS')).toEqual([]);
    await page.locator('#sk-tab-discover').click();
    await page.waitForSelector(card);
    await page.locator('#sk-tab-nowPlaying').click();
    await page.locator('#sk-tab-discover').click();
    await page.waitForSelector(card);
    expect(await messages(page, 'GET_RECOMMENDATIONS')).toHaveLength(1);
  });
});
