// Tests de bout en bout du popup : le vrai popup.ts tourne dans Chrome headless sur l'API chrome simulée
// (scripts/e2e/popup-frame.ts). On vérifie le DOM et les messages envoyés au service worker, pas les pixels.
// Lancement : npm run test:e2e
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'puppeteer';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import manifest from '../../manifest.json';
import { LOCALES, tl, tpl, type Locale, type MessageKey, type MessageParams } from '../../src/i18n';
import { launchBrowser, startHarnessServer, type HarnessServer } from '../screenshots/harness';
import type { SentMessage } from '../screenshots/mock-chrome';
import { PLATFORM_LINKS_KEY } from '../../src/platforms/links';
import { SETTINGS_STORAGE_KEY } from '../../src/shared/settings';
import { STORAGE_KEYS } from '../../src/protocol/storage-keys';
import { COMPARE_JOB_KEY, type CompareJob } from '../../src/shared/compare-job';
import { SETTINGS_PAGE_PARENTS, type SettingsSubPage } from '../../src/ui/settings/navigation';
import { E2E_RECO_MOVIE_TITLE, PLANTED_SECRETS, type E2EState, type FrameParams } from './protocol';

let server: HarnessServer;
let browser: Browser;
/**
 * Pages ouvertes par le test en cours, erreurs JavaScript relevées (un test échoue sur toute erreur de page) et langues
 * dont le catalogue a été demandé au serveur (chargement à la demande, src/i18n/index.ts)
 */
const opened: { page: Page; errors: string[]; catalogs: string[] }[] = [];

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

async function openPopup(params: FrameParams = {}): Promise<Page> {
  const page = await browser.newPage();
  const errors: string[] = [];
  const catalogs: string[] = [];
  opened.push({ page, errors, catalogs });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('request', (request) => {
    // Lecture du fichier par le chargeur, sans requête de module de Vite (`?url` des adresses, `?import` de l'anglais)
    const url = new URL(request.url());
    const locale = url.search === '' ? /\/src\/i18n\/locales\/([\w-]+)\.json$/.exec(url.pathname)?.[1] : undefined;
    if (locale !== undefined) catalogs.push(locale);
  });
  // Dimensions du popup (src/popup/popup.css)
  await page.setViewport({ width: 496, height: 600 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const entries = Object.entries({ locale: 'fr', ...params }).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  await page.goto(`${server.base}scripts/e2e/popup.html?${new URLSearchParams(entries).toString()}`, { waitUntil: 'load' });
  await page.waitForSelector('footer');
  return page;
}

async function trace(page: Page): Promise<E2EState> {
  const state = await page.evaluate(() => window.__e2e);
  if (!state) throw new Error('Traces e2e absentes (popup-frame.ts non chargé ?)');
  return state;
}

async function sent(page: Page, type: string): Promise<SentMessage[]> {
  return (await trace(page)).messages.filter((m) => m.type === type);
}

/** Attend le n-ième message `type` envoyé au service worker et le renvoie */
async function waitForMessage(page: Page, type: string, count = 1): Promise<SentMessage> {
  await page.waitForFunction((t: string, n: number) => (window.__e2e?.messages.filter((m) => m.type === t).length ?? 0) >= n, {}, type, count);
  const messages = await sent(page, type);
  return messages[count - 1];
}

const sel = (focus: string): string => `[data-focus="${focus}"]`;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function click(page: Page, focus: string): Promise<void> {
  await page.locator(sel(focus)).click();
}

async function text(page: Page, selector: string): Promise<string> {
  return page.$eval(selector, (el) => el.textContent?.trim() ?? '');
}

async function attr(page: Page, selector: string, name: string): Promise<string | null> {
  return page.$eval(selector, (el, n) => el.getAttribute(n), name);
}

/** Interrupteur (role="switch") allumé */
async function switchOn(page: Page, focus: string): Promise<boolean> {
  return (await attr(page, sel(focus), 'aria-checked')) === 'true';
}

/** Description de la ligne des Réglages qui porte un interrupteur */
async function rowHelp(page: Page, focus: string): Promise<string> {
  return page.$eval(sel(focus), (el) => el.closest('[data-settings-row]')?.querySelector('[data-row-description]')?.textContent?.trim() ?? '');
}

/** Lecteur préféré (Réglages › Plateformes) : option proposée, grisée (« Activer d'abord ») ou absente de la liste */
async function playerOption(page: Page, platform: string): Promise<'offered' | 'disabled' | 'absent'> {
  await click(page, 'player');
  await page.waitForSelector('[role="listbox"]');
  const state = await page.evaluate((key: string) => {
    const option = document.querySelector(`[data-focus="${key}"]`);
    return option === null ? 'absent' : option.getAttribute('aria-disabled') === 'true' ? 'disabled' : 'offered';
  }, `player-${platform}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[role="listbox"]', { hidden: true });
  return state;
}

/** Écran visible de la zone centrale : 0 En cours, 1 Activité, 2 Réglages, 3 accueil, 4 Pour toi, 5 Agenda, 6 Stats */
async function shownScreen(page: Page): Promise<number> {
  return page.$eval('main', (main) => [...main.children].findIndex((child) => child instanceof HTMLElement && !child.hidden));
}

async function focused(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute('data-focus') ?? null);
}

interface RowInfo {
  title: string;
  badge: string;
  progress: string;
}

/** Lignes « Mes séries » : titre, statut (sortie du prochain épisode ou retour d'action) et progression « Ép. x / y » */
async function watchingRows(page: Page): Promise<RowInfo[]> {
  return page.$$eval('main [data-series-row]', (items) =>
    items.map((li) => ({
      title: li.querySelector('[data-series-title]')?.getAttribute('title') ?? '',
      badge: li.querySelector('[data-status-text]')?.textContent?.trim() ?? '',
      progress: li.querySelector('[data-stepper-text]')?.textContent?.trim() ?? '',
    })),
  );
}

/** Titres des lignes de la section « Écarts AniList ↔ MAL » */
/** Titres des lignes de Réglages › Mes données › Écarts, dans l'ordre affiché */
async function compareRows(page: Page): Promise<string[]> {
  return page.$$eval('[data-diff] [data-diff-title]', (titles) => titles.map((title) => title.getAttribute('title') ?? ''));
}

/** Réglages › Mes données › Écarts AniList ↔ MAL, par la ligne de Mes données */
async function openCompare(page: Page): Promise<void> {
  await click(page, 'gear');
  await openCategory(page, 'compare');
  expect(await text(page, 'h1')).toBe(fr('compare.section'));
}

/** Change un réglage directement dans le stockage (comme une autre vue ouverte) */
async function setSetting(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    async (key: string, values: Record<string, unknown>) => {
      const stored = await chrome.storage.local.get(key);
      const current: unknown = stored[key];
      await chrome.storage.local.set({ [key]: { ...(typeof current === 'object' && current !== null ? current : {}), ...values } });
    },
    SETTINGS_STORAGE_KEY,
    patch,
  );
}

/** Attend que le lien `selector` pointe vers `href` */
async function waitForHref(page: Page, selector: string, href: string): Promise<void> {
  await page.waitForFunction((s: string, url: string) => document.querySelector(s)?.getAttribute('href') === url, {}, selector, href);
}

/** Ouvre une page depuis l'accueil des Réglages (page de second niveau : par sa page parente, comme à la main) */
async function openCategory(page: Page, category: SettingsSubPage): Promise<void> {
  const parent = SETTINGS_PAGE_PARENTS[category];
  if (parent !== 'home') await openCategory(page, parent);
  await click(page, `settings-cat-${category}`);
  await page.waitForSelector(sel('settings-home'));
}

/**
 * Change la langue dans Réglages › Langue (clic sur la ligne de la langue, bouton radio) : le popup est retraduit en
 * place, sans rechargement (un rechargement recrée la vue auto-dimensionnée de Chrome, qui s'affiche zoomée) ; un
 * marqueur posé sur `window` doit survivre
 */
async function switchLanguage(page: Page, locale: Locale): Promise<void> {
  await page.evaluate(() => Object.assign(window, { __e2eNoReload: true }));
  await page.locator(`[data-language-row="${locale}"]`).click();
  await page.waitForFunction((l: string) => document.documentElement.lang === l, {}, locale);
  await page.waitForSelector(`${sel(`language-${locale}`)}:checked`);
  expect(await page.evaluate(() => '__e2eNoReload' in window)).toBe(true);
}

interface LanguageRowInfo {
  value: string;
  label: string;
  checked: boolean;
}

/** Langues dont la page a demandé le catalogue au serveur, dans l'ordre */
function catalogRequests(page: Page): string[] {
  return [...(opened.find((entry) => entry.page === page)?.catalogs ?? [])];
}

/** Lignes de Réglages › Langue, dans l'ordre : valeur, libellé principal et état du bouton radio */
async function languageRows(page: Page): Promise<LanguageRowInfo[]> {
  return page.$$eval('[role="radiogroup"] [data-language-row]', (rows) =>
    rows.map((row) => {
      const input = row.querySelector('input[type="radio"]');
      return {
        value: row.getAttribute('data-language-row') ?? '',
        label: row.querySelector('[data-language-label]')?.textContent?.trim() ?? '',
        checked: input instanceof HTMLInputElement && input.checked,
      };
    }),
  );
}

// ─── Scénarios ────────────────────────────────────────────────────────────

const SOLO = '176496:58567';

describe('popup (bout en bout)', () => {
  it('s’ouvre sur « En cours » avec les séries, les pastilles d’épisode et la barre d’état (synchro non vue, sans la version)', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));

    expect(await attr(page, sel('rail-watching'), 'aria-current')).toBe('page');
    expect(await shownScreen(page)).toBe(0);
    // Carte « Reprendre » : la série mise à jour le plus récemment, hors de la liste
    expect(await page.$eval(`section[aria-label="${fr('watching.resume')}"] span[title]`, (el) => el.getAttribute('title'))).toBe('Dandadan');

    const rows = await watchingRows(page);
    expect(rows.map((r) => r.title).sort()).toEqual(['Frieren', 'Kaiju No. 8', 'One Piece', 'Solo Leveling', 'Spy x Family']);
    expect(rows.every((r) => r.badge.length > 0)).toBe(true);
    const badgeOf = (title: string): string => rows.find((r) => r.title === title)?.badge ?? '';
    // Épisode 3 sorti (le 4 est annoncé) alors que la progression est à 2
    expect(badgeOf('Solo Leveling')).toBe(fr('watching.badge.available', { episode: 3 }));
    // Prochain épisode dans moins d'un jour : compte à rebours
    expect(badgeOf('Kaiju No. 8').startsWith(fr('watching.badge.upcoming', { episode: 5, delay: '' }))).toBe(true);
    expect(rows.find((r) => r.title === 'Solo Leveling')?.progress).toBe(fr('watching.heroProgress', { progress: 2, total: 13 }));

    // Barre d'état : synchro d'il y a 3 min non vue (série en 1re ligne, « J'ai vu, masquer ») ; version : Réglages › Aide seulement
    const footer = await text(page, 'footer');
    expect(footer).toContain('Dandadan Season 2');
    expect(footer).toContain(fr('footer.syncedEpisode', { episode: 7 }));
    expect(footer).not.toContain(`v${manifest.version}`);
    await click(page, 'footer-dismiss');
    await page.waitForFunction(() => document.querySelector('[data-focus="footer-dismiss"]') === null);
    expect(await text(page, 'footer')).not.toContain('Dandadan Season 2');
    // Accès aux sites accordé : pas de bandeau
    expect(await page.$(sel('host-access'))).toBeNull();
  });

  it('menu du compte : logo AniList → menu au-dessus de la barre (statistiques, synchros de la semaine), une relecture du profil au plus, Échap ferme', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('chip-anilist'));
    // Profil de démo sans date de lecture : relu au démarrage, puis une fois à l'ouverture du menu
    await waitForMessage(page, 'GET_VIEWER');
    const before = (await sent(page, 'GET_VIEWER')).length;
    expect(await attr(page, sel('chip-anilist'), 'aria-haspopup')).toBe('menu');
    await click(page, 'chip-anilist');
    await page.waitForSelector('[role="menu"] [data-stat]');
    expect(await attr(page, sel('chip-anilist'), 'aria-expanded')).toBe('true');
    expect(await attr(page, '[role="menu"]', 'aria-label')).toBe(fr('accountMenu.label', { service: 'AniList' }));
    expect(await text(page, '[data-account-status]')).toBe(fr('accountMenu.connectedAs', { name: 'Kai_fan' }));
    const tiles = await page.$$eval('[role="menu"] [data-stat]', (els) => els.map((el) => (el as HTMLElement).innerText.replace(/\n+/g, ' ').trim()));
    const n = new Intl.NumberFormat('fr');
    expect(tiles).toEqual([
      `${n.format(142)} ${tl('fr', 'accountMenu.stats.anime_other')}`,
      `${n.format(3210)} ${tl('fr', 'accountMenu.stats.episodes_other')}`,
      `${fr('accountMenu.stats.daysValue', { days: '54' })} ${tl('fr', 'accountMenu.stats.days_other')}`,
    ]);
    expect(await text(page, '[data-week-value]')).toBe(fr('accountMenu.week.value_other', { count: 9 }));
    expect(await attr(page, '[data-week] [title]', 'title')).toBe(fr('accountMenu.week.title'));
    // Menu au-dessus de la barre, dans le popup, entre 288 et 376 px
    const box = await page.$eval('[role="menu"]', (el) => {
      const rect = el.getBoundingClientRect();
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, bottom: rect.bottom, footerTop: footer?.top ?? 0 };
    });
    expect(box.bottom).toBeLessThanOrEqual(box.footerTop);
    expect(box.width).toBeGreaterThanOrEqual(288);
    expect(box.width).toBeLessThanOrEqual(376);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(496);
    // Focus sur « Voir mon profil » (lien vers le profil, nouvel onglet), flèche vers « Déconnecter »
    expect(await page.evaluate(() => document.activeElement?.getAttribute('href'))).toBe('https://anilist.co/user/Kai_fan');
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe(fr('settings.account.logout'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('[role="menu"]') === null);
    expect(await focused(page)).toBe('chip-anilist');
    // Échap n'a fermé que le menu : le popup reste sur « En cours »
    expect(await shownScreen(page)).toBe(0);
    expect((await sent(page, 'GET_VIEWER')).length).toBeLessThanOrEqual(before + 1);
  });

  it('menu du compte : session expirée (« Reconnecter » d’abord, profil en cache), statistiques illisibles (tuiles masquées)', async () => {
    const expired = await openPopup({ account: 'expired' });
    await click(expired, 'chip-anilist');
    await expired.waitForSelector('[data-account-status="expired"]');
    expect(await attr(expired, '[role="menu"]', 'aria-label')).toBe(fr('accountMenu.labelExpired', { service: 'AniList' }));
    // Profil en cache lu à l'ouverture : « Voir mon profil » apparaît
    await expired.waitForFunction(() => document.querySelectorAll('[role="menu"] [role="menuitem"]').length === 3);
    const items = await expired.$$eval('[role="menu"] [role="menuitem"]', (els) => els.map((el) => el.textContent));
    expect(items).toEqual([fr('common.reconnect'), fr('accountMenu.profile'), fr('settings.account.logout')]);
    expect(await expired.$('[role="menu"] [data-stats]')).toBeNull();
    await expired.locator('[role="menu"] [role="menuitem"]').click();
    await waitForMessage(expired, 'LOGIN_ANILIST');

    const failed = await openPopup({ account: 'no-stats' });
    await click(failed, 'chip-anilist');
    await failed.waitForSelector('[role="menu"] [data-week-value]');
    await failed.waitForFunction(() => document.querySelector('[role="menu"] [data-skeleton]') === null);
    expect(await failed.$('[role="menu"] [data-stats]')).toBeNull();
    expect(await text(failed, '[data-account-status]')).toBe(fr('accountMenu.connectedAs', { name: 'Kai_fan' }));
  });

  it('panneau latéral (Chrome) : bouton « Ouvrir le panneau » sur un site quelconque, ouvert dans la fenêtre de l’onglet', async () => {
    const page = await openPopup({ panel: 'chrome' });
    await page.waitForSelector(sel('panel'));
    expect(await attr(page, sel('panel'), 'aria-label')).toBe(fr('panel.open'));
    await click(page, 'panel');
    await page.waitForFunction(() => (window.__e2e?.sidePanelOpens?.length ?? 0) > 0);
    expect((await trace(page)).sidePanelOpens).toEqual([1]);
  });

  it('sans API de panneau latéral : pas de bouton « Ouvrir le panneau »', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect(await page.$(sel('panel'))).toBeNull();
  });

  it('titre d’écran « En cours » / « Activité » en tête de la colonne, sans la ligne « SyncKai シンカイ »', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-activity'));
    expect(await text(page, '[data-screen-title] h1')).toBe(fr('nav.watching'));
    expect(await page.$('header')).toBeNull();
    expect(await page.evaluate(() => document.body.textContent?.includes('シンカイ') ?? false)).toBe(false);
    await click(page, 'rail-activity');
    await page.waitForFunction((title: string) => document.querySelector('[data-screen-title] h1')?.textContent?.trim() === title, {}, fr('nav.activity'));
    // Colonne de contenu à droite du rail (56 px), barre d'état sous la colonne seulement ; popup 496 × 600
    const box = await page.evaluate(() => {
      const rect = (selector: string) => {
        const r = document.querySelector(selector)?.getBoundingClientRect();
        return r ? { left: r.left, width: r.width, height: r.height, bottom: r.bottom } : null;
      };
      return { nav: rect('nav'), title: rect('[data-screen-title]'), main: rect('main'), footer: rect('footer'), width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    });
    expect(box).toMatchObject({ width: 496, height: 600, nav: { left: 0, width: 56, height: 600 }, title: { left: 56, width: 440 }, main: { left: 56, width: 440 }, footer: { left: 56, width: 440 } });
    expect(box.footer?.bottom).toBe(600);
  });

  it('rail : Tab depuis le premier élément mène au contenu ; ↓ puis Entrée sélectionne Activité ; bulle visible au focus', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-activity'));
    // Un seul arrêt de tabulation pour tout le rail (sections et pied) : Tab le quitte pour le contenu
    await page.focus(sel('rail-watching'));
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('nav') === null && document.activeElement?.closest('main') !== null)).toBe(true);
    // Le pied fait partie du groupe des flèches : Fin atteint les Réglages, dont la bulle s'affiche au focus
    await page.focus(sel('rail-watching'));
    await page.keyboard.press('End');
    expect(await focused(page)).toBe('gear');
    expect(await page.$eval('[data-rail-tooltip]', (el) => ((el as HTMLElement).hidden ? null : el.textContent?.trim()))).toBe(fr('nav.settings'));
    await page.keyboard.press('Home');

    // ↓ déplace le focus sans changer d'écran, Entrée sélectionne
    expect(await focused(page)).toBe('rail-watching');
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('rail-activity');
    expect(await shownScreen(page)).toBe(0);
    // Bulle à droite de l'élément focalisé, au premier plan (ni rognée ni recouverte par la colonne de contenu)
    const tip = await page.$eval('[data-rail-tooltip]', (el) => {
      const rect = el.getBoundingClientRect();
      // La bulle ignore le pointeur (pointer-events: none) : rendue cliquable le temps de la mesure
      const tipEl = el as HTMLElement;
      tipEl.style.pointerEvents = 'auto';
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      tipEl.style.pointerEvents = '';
      return { hidden: tipEl.hidden, text: el.textContent?.trim(), left: rect.left, right: rect.right, onTop: top === el || el.contains(top) };
    });
    expect(tip).toMatchObject({ hidden: false, text: fr('nav.activity'), onTop: true });
    expect(tip.left).toBeGreaterThanOrEqual(56);
    expect(tip.right).toBeLessThanOrEqual(496);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-focus="rail-activity"]')?.getAttribute('aria-current') === 'page');
    expect(await shownScreen(page)).toBe(1);
  });

  it('rail : cinq sections dans l’ordre puis panneau et Réglages, noms = titres', async () => {
    const page = await openPopup({ panel: 'chrome' });
    await page.waitForSelector(sel('rail-stats'));
    const names = await page.$$eval('[data-rail-section]', (buttons) => buttons.map((b) => b.getAttribute('aria-label')));
    // Les données de démo ont une suite annoncée : le nom d'Activité porte alors son complément (point du rail)
    expect(names.map((name, index) => (index === 1 ? name?.startsWith(fr('nav.activity')) : name))).toEqual([fr('nav.watching'), true, fr('reco.title'), fr('panel.tab.agenda'), fr('nav.stats')]);
    expect(await page.$$eval('[data-rail-footer]', (buttons) => buttons.map((b) => b.getAttribute('data-focus')))).toEqual(['panel', 'gear']);
    expect(await page.$(`${sel('rail-foryou')} [data-rail-badge], ${sel('rail-foryou')} [data-rail-dot]`)).toBeNull();
  });

  it('chaque section affiche son écran et son titre ; Réglages puis retour rend la section quittée', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-stats'));
    const title = (): Promise<string> => text(page, '[data-screen-title] h1');
    await click(page, 'rail-foryou');
    expect(await shownScreen(page)).toBe(4);
    expect(await title()).toBe(fr('reco.title'));
    await click(page, 'rail-agenda');
    expect(await shownScreen(page)).toBe(5);
    expect(await title()).toBe(fr('panel.tab.agenda'));
    await click(page, 'rail-stats');
    expect(await shownScreen(page)).toBe(6);
    expect(await title()).toBe(fr('nav.stats'));
    await click(page, 'gear');
    await page.waitForSelector(sel('back'));
    expect(await shownScreen(page)).toBe(2);
    await click(page, 'gear');
    await page.waitForSelector(sel('rail-stats'));
    expect(await shownScreen(page)).toBe(6);
    expect(await attr(page, sel('rail-stats'), 'aria-current')).toBe('page');
  });

  it('pied du rail resserré : 2 px entre panneau et Réglages, cibles 44 × 44', async () => {
    const page = await openPopup({ panel: 'chrome' });
    await page.waitForSelector(sel('panel'));
    const [panel, gear] = await page.evaluate(() => ['panel', 'gear'].map((key) => {
      const r = document.querySelector(`[data-focus="${key}"]`)?.getBoundingClientRect();
      return r ? { top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
    }));
    expect(panel).toMatchObject({ width: 44, height: 44 });
    expect(gear).toMatchObject({ width: 44, height: 44 });
    expect((gear?.top ?? 0) - (panel?.bottom ?? 0)).toBe(2);
  });

  it('496 × 545 : les sept boutons du rail et la barre d’état restent visibles', async () => {
    const page = await openPopup({ panel: 'chrome' });
    await page.setViewport({ width: 496, height: 545 });
    await page.waitForSelector(sel('rail-stats'));
    const hidden = await page.evaluate(() => {
      const nav = document.querySelector('nav')?.getBoundingClientRect();
      const buttons = [...document.querySelectorAll('[data-rail-section], [data-rail-footer]')];
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      const inView = (r: DOMRect | undefined): boolean => !!r && r.top >= 0 && r.bottom <= window.innerHeight;
      return { count: buttons.length, clipped: buttons.filter((b) => !inView(b.getBoundingClientRect()) || (nav && b.getBoundingClientRect().bottom > nav.bottom)).length, footer: inView(footer) };
    });
    expect(hidden).toEqual({ count: 7, clipped: 0, footer: true });
  });

  it('navigue entre En cours, Activité et Réglages, et change de langue', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-activity'));

    await click(page, 'rail-activity');
    expect(await attr(page, sel('rail-activity'), 'aria-current')).toBe('page');
    expect(await attr(page, sel('rail-watching'), 'aria-current')).toBeNull();
    expect(await shownScreen(page)).toBe(1);

    await click(page, 'gear');
    await page.waitForSelector(sel('back'));
    expect(await shownScreen(page)).toBe(2);
    // Un seul titre d'écran : celui de la barre des Réglages ; engrenage enfoncé, aucune section courante
    expect(await page.$$eval('h1', (titles) => titles.map((h) => h.textContent?.trim()))).toEqual([fr('nav.settings')]);
    expect(await attr(page, sel('gear'), 'aria-pressed')).toBe('true');
    expect(await page.$('nav button[aria-current="page"]')).toBeNull();

    // Retour : écran précédent (Activité)
    await click(page, 'back');
    await page.waitForSelector(sel('rail-activity'));
    expect(await shownScreen(page)).toBe(1);
    await click(page, 'rail-watching');
    expect(await shownScreen(page)).toBe(0);
    expect(await attr(page, sel('rail-activity'), 'aria-label')).toBe(fr('nav.activity'));

    // Langue : liste de boutons radio, « Automatique » en tête et coché par défaut, puis les 21 langues par endonyme ;
    // champ de recherche (au moins LANGUAGE_SEARCH_MIN langues), pas de ligne « Aider à traduire » (adresse absente).
    // Réglage par défaut (« auto ») remis en place : les données de démo choisissent la langue du popup ; navigateur en
    // français. Seul le catalogue français a été lu (anglais embarqué, autres langues à la demande)
    await setSetting(page, { language: 'auto' });
    await click(page, 'gear');
    await openCategory(page, 'language');
    expect(await attr(page, '[role="radiogroup"]', 'aria-label')).toBe(fr('settings.language.groupLabel'));
    const rows = await languageRows(page);
    expect(rows[0]).toEqual({ value: 'auto', label: fr('settings.language.auto'), checked: true });
    const order = rows.slice(1).map((row) => row.value);
    expect([...order].sort()).toEqual([...LOCALES].sort());
    expect(rows.filter((row) => row.checked).map((row) => row.value)).toEqual(['auto']);
    const labelOf = (value: string): string | undefined => rows.find((row) => row.value === value)?.label;
    expect(['de', 'en', 'fr', 'zh-CN', 'zh-TW'].map(labelOf)).toEqual(['Deutsch', 'English', 'Français', '简体中文', '繁體中文']);
    expect(labelOf('es')).not.toBe(labelOf('es-419'));
    // Endonymes triés selon la collation du navigateur (racine de CLDR, sans casse ni accents)
    const labels = rows.slice(1).map((row) => row.label);
    expect(await page.evaluate((list: string[]) => list.every((label, i) => i === 0 || (list[i - 1] ?? '').localeCompare(label, 'en', { sensitivity: 'base' }) <= 0), labels)).toBe(true);
    expect(await text(page, '[data-language-row="auto"]')).toContain(fr('settings.language.autoDetail', { language: 'Français' }));
    expect(await text(page, '[data-language-row="de"]')).toContain('Allemand');
    expect(await page.$(sel('language-translate'))).toBeNull();
    expect(catalogRequests(page)).toEqual(['fr']);
    // Champ de recherche : focus à l'ouverture de la page ; il filtre les langues (par endonyme, nom traduit ou code),
    // jamais « Automatique »
    expect(await focused(page)).toBe('language-search');
    const listed = async (): Promise<string[]> => (await languageRows(page)).map((row) => row.value);
    await page.type(sel('language-search'), 'zh');
    await page.waitForFunction(() => document.querySelectorAll('#sk-language-list [data-language-row]').length === 2);
    expect(await listed()).toEqual(['auto', 'zh-CN', 'zh-TW']);
    await page.type(sel('language-search'), 'xx');
    await page.waitForSelector('[data-language-empty]');
    expect(await text(page, '[data-language-empty]')).toBe(fr('settings.language.noResult'));
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    await page.waitForFunction((count: number) => document.querySelectorAll('#sk-language-list [data-language-row]').length === count, {}, LOCALES.length);
    // Popup retraduit en place, toujours sur Réglages › Langue ; allemand et japonais lus à la demande au premier
    // choix, une seule fois chacun
    for (const locale of ['en', 'de', 'ja', 'de', 'fr'] as const) {
      await switchLanguage(page, locale);
      expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale);
      expect(await shownScreen(page)).toBe(2);
      expect(await text(page, 'h1')).toBe(tl(locale, 'settings.section.language'));
      expect(await text(page, sel('settings-home'))).toBe(tl(locale, 'settings.cat.display'));
      expect(await attr(page, '[role="radiogroup"]', 'aria-label')).toBe(tl(locale, 'settings.language.groupLabel'));
      // Même ordre (endonymes) dans toutes les langues ; une seule langue cochée
      expect((await languageRows(page)).map((row) => [row.value, row.checked])).toEqual(['auto', ...order].map((value) => [value, value === locale]));
    }
    expect(catalogRequests(page)).toEqual(['fr', 'de', 'ja']);
    // Clavier : un seul arrêt de tabulation (boutons radio d'un même nom), flèches pour choisir ; le focus suit, y compris
    // vers une langue dont le catalogue n'est pas encore chargé (celle qui précède le français dans l'ordre affiché)
    const previous = order[order.indexOf('fr') - 1] ?? '';
    await page.focus(sel('language-fr'));
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction((l: string) => document.documentElement.lang === l, {}, previous);
    expect(await focused(page)).toBe(`language-${previous}`);
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.documentElement.lang === 'fr');
    expect(await focused(page)).toBe('language-fr');
    // Maj+Tab quitte le groupe d'un coup vers le champ de recherche (pas d'arrêt sur « Automatique » ni sur les langues)
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    expect(await focused(page)).toBe('language-search');
    // Retour à Affichage (ligne Langue focalisée, résumé de la langue), puis à l'accueil des Réglages (résumés traduits)
    await click(page, 'settings-home');
    await page.waitForSelector(sel('settings-cat-language'));
    expect(await focused(page)).toBe('settings-cat-language');
    expect(await text(page, sel('settings-cat-language'))).toContain(fr('settings.language.groupLabel'));
    await click(page, 'settings-home');
    await page.waitForSelector(sel('back'));
    expect(await focused(page)).toBe('settings-cat-display');
    expect(await text(page, sel('settings-cat-help'))).toContain(fr('settings.cat.help'));
    expect(await text(page, sel('settings-cat-display'))).toContain(fr('settings.summary.display'));
    await click(page, 'back');
    await page.waitForSelector(sel('rail-watching'));
    expect(await attr(page, sel('rail-watching'), 'aria-label')).toBe(fr('nav.watching'));
  });

  it('menu « ⋯ » : Abandonner demande confirmation (focus sur « Non »), « Oui » envoie SET_LIST_STATUS et retire la série', async () => {
    const page = await openPopup();
    await click(page, `more-${SOLO}`);
    await page.waitForSelector('[role="menu"]');
    expect(await attr(page, sel(`more-${SOLO}`), 'aria-expanded')).toBe('true');

    await click(page, `DROPPED-${SOLO}`);
    await page.waitForSelector(sel(`confirm-no-${SOLO}`));
    expect(await focused(page)).toBe(`confirm-no-${SOLO}`);
    expect(await text(page, sel(`confirm-no-${SOLO}`))).toBe(fr('watching.confirm.no'));
    expect(await sent(page, 'SET_LIST_STATUS')).toEqual([]);

    await click(page, `confirm-yes-${SOLO}`);
    const message = await waitForMessage(page, 'SET_LIST_STATUS');
    // Affiche de démo en data: URL → coverUrl null (https uniquement)
    expect(message.payload).toEqual({ mediaId: 176496, malId: 58567, status: 'DROPPED', coverUrl: null });
    await page.waitForSelector(sel(`more-${SOLO}`), { hidden: true });
    await page.waitForSelector('[data-watching-notice]');

    // Revalidation de la liste (~1 s) : la série ne revient pas
    const revalidations = (await sent(page, 'GET_WATCHING')).length + 1;
    await waitForMessage(page, 'GET_WATCHING', revalidations);
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
    expect((await watchingRows(page)).map((r) => r.title)).not.toContain('Solo Leveling');
  });

  it('« Actualiser » (en-tête de « Mes séries ») : nom accessible = infobulle, un clic relit la liste en forçant', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
    expect(await attr(page, sel('watching-refresh'), 'aria-label')).toBe(fr('watching.refresh'));
    expect(await attr(page, sel('watching-refresh'), 'title')).toBe(fr('watching.refresh'));

    const before = (await sent(page, 'GET_WATCHING')).length;
    await click(page, 'watching-refresh');
    const message = await waitForMessage(page, 'GET_WATCHING', before + 1);
    expect(message.payload).toEqual({ service: 'anilist', force: true });
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
  });

  it('largeur du contenu dans le flux : Firefox mesure la popup dessus, sans lire celle de `html` (sinon une barre de 1 px)', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    // `max-content` : largeur préférée du contenu, celle que Firefox demande (rien dans le flux : 0)
    const width = await page.evaluate(() => {
      document.documentElement.style.width = 'max-content';
      return document.documentElement.getBoundingClientRect().width;
    });
    expect(width).toBe(496);
  });

  it('496 × 545 : « Actualiser » entier et cliquable, Activité défile jusqu’à sa fin, barre d’état visible', async () => {
    const page = await openPopup();
    await page.setViewport({ width: 496, height: 545 });
    await page.waitForSelector(sel(`more-${SOLO}`));
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
    const inMain = (selector: string): Promise<boolean> =>
      page.$eval(selector, (el) => {
        const r = el.getBoundingClientRect();
        const m = document.querySelector('main')?.getBoundingClientRect();
        return !!m && r.top >= m.top && r.bottom <= m.bottom && r.left >= m.left && r.right <= m.right;
      });
    expect(await inMain(sel('watching-refresh'))).toBe(true);
    const before = (await sent(page, 'GET_WATCHING')).length;
    await click(page, 'watching-refresh');
    expect((await waitForMessage(page, 'GET_WATCHING', before + 1)).payload).toEqual({ service: 'anilist', force: true });

    await click(page, 'rail-activity');
    await page.waitForSelector('[data-screen="activity"] [data-activity] > *');
    await page.$eval('main', (main) => {
      main.scrollTop = main.scrollHeight;
    });
    const box = await page.evaluate(() => {
      const main = document.querySelector('main');
      const last = document.querySelector('[data-screen="activity"] [data-activity]')?.lastElementChild;
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      if (!main || !last) return null;
      return {
        lastBottomGap: main.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
        horizontal: main.scrollWidth - main.clientWidth,
        footerInView: !!footer && footer.top >= 0 && footer.bottom <= window.innerHeight,
      };
    });
    expect(box).not.toBeNull();
    const { lastBottomGap, ...rest } = box ?? { lastBottomGap: -1 };
    expect(rest).toEqual({ horizontal: 0, footerInView: true });
    expect(lastBottomGap).toBeGreaterThanOrEqual(0);
  });

  it('menu « ⋯ » : « Retirer de la liste » demande confirmation (focus sur « Annuler »), « Retirer » envoie REMOVE_FROM_LIST et retire la série', async () => {
    const page = await openPopup();
    await click(page, `more-${SOLO}`);
    await page.waitForSelector('[role="menu"]');
    expect(await text(page, sel(`REMOVE-${SOLO}`))).toBe(fr('list.remove'));

    await click(page, `REMOVE-${SOLO}`);
    await page.waitForSelector(sel(`confirm-no-${SOLO}`));
    expect(await focused(page)).toBe(`confirm-no-${SOLO}`);
    expect(await text(page, '[role="menu"] [role="group"]')).toContain(fr('list.remove.confirm'));
    // « Annuler » : rien n'est envoyé, le focus revient sur l'option
    await click(page, `confirm-no-${SOLO}`);
    await page.waitForSelector(sel(`REMOVE-${SOLO}`));
    expect(await focused(page)).toBe(`REMOVE-${SOLO}`);
    expect(await sent(page, 'REMOVE_FROM_LIST')).toEqual([]);

    await click(page, `REMOVE-${SOLO}`);
    await click(page, `confirm-yes-${SOLO}`);
    const message = await waitForMessage(page, 'REMOVE_FROM_LIST');
    expect(message.payload).toEqual({ media: { mediaId: 176496, malId: 58567, title: 'Solo Leveling' } });
    await page.waitForSelector(sel(`more-${SOLO}`), { hidden: true });
    await page.waitForSelector('[data-watching-notice]');
    expect(await text(page, '[data-watching-notice]')).toContain(fr('inline.removed', { title: 'Solo Leveling' }));

    // Revalidation de la liste (~1 s) : la série ne revient pas
    const revalidations = (await sent(page, 'GET_WATCHING')).length + 1;
    await waitForMessage(page, 'GET_WATCHING', revalidations);
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
    expect((await watchingRows(page)).map((r) => r.title)).not.toContain('Solo Leveling');
  });

  it('menu « ⋯ » : « Commentaire… » ouvre l’éditeur sous la série, lit le commentaire, « Enregistrer » envoie SET_LIST_NOTES ; Échap annule', async () => {
    const page = await openPopup();
    const input = sel(`notes-${SOLO}-input`);
    await click(page, `more-${SOLO}`);
    await click(page, `notes-${SOLO}`);
    await waitForMessage(page, 'GET_LIST_NOTES');
    expect((await sent(page, 'GET_LIST_NOTES'))[0]?.payload).toEqual({ media: { mediaId: 176496, malId: 58567, title: 'Solo Leveling' } });
    // Commentaire relu dans la zone de texte, qui a le focus ; rien à enregistrer tant qu'il n'a pas changé
    await page.waitForFunction((s: string) => document.querySelector<HTMLTextAreaElement>(s)?.value === 'Combat final à revoir', {}, input);
    expect(await focused(page)).toBe(`notes-${SOLO}-input`);
    expect(await page.$eval(sel(`notes-${SOLO}-save`), (el) => (el as HTMLButtonElement).disabled)).toBe(true);
    expect(await page.$eval(`[data-notes-row="${SOLO}"]`, (el) => el.textContent ?? '')).toContain('21 / 6000');

    await page.type(input, ' (épisode 12)');
    expect(await page.$eval(sel(`notes-${SOLO}-save`), (el) => (el as HTMLButtonElement).disabled)).toBe(false);
    // Aucun envoi à la frappe
    expect(await sent(page, 'SET_LIST_NOTES')).toEqual([]);
    await click(page, `notes-${SOLO}-save`);
    const message = await waitForMessage(page, 'SET_LIST_NOTES');
    expect(message.payload).toEqual({ media: { mediaId: 176496, malId: 58567, title: 'Solo Leveling' }, notes: 'Combat final à revoir (épisode 12)' });
    // Enregistré : éditeur fermé, focus rendu au bouton « ⋯ », pastille de retour sur la ligne
    await page.waitForSelector(`[data-notes-row="${SOLO}"]`, { hidden: true });
    expect(await focused(page)).toBe(`more-${SOLO}`);
    await page.waitForFunction((label: string) => document.body.textContent?.includes(label) === true, {}, fr('inline.notesSaved'));

    // Rouvert : nouveau commentaire relu ; Échap ferme sans rien envoyer
    await click(page, `more-${SOLO}`);
    await click(page, `notes-${SOLO}`);
    await page.waitForFunction((s: string) => document.querySelector<HTMLTextAreaElement>(s)?.value === 'Combat final à revoir (épisode 12)', {}, input);
    await page.type(input, ' brouillon');
    await page.keyboard.press('Escape');
    await page.waitForSelector(`[data-notes-row="${SOLO}"]`, { hidden: true });
    expect(await sent(page, 'SET_LIST_NOTES')).toHaveLength(1);
    expect(await shownScreen(page)).toBe(0);
  });

  it('« +1 » envoie ADJUST_PROGRESS (delta 1) et met la progression à jour', async () => {
    const page = await openPopup();
    await click(page, `${SOLO}-plus`);
    const message = await waitForMessage(page, 'ADJUST_PROGRESS');
    expect(message.payload).toEqual({ mediaId: 176496, malId: 58567, delta: 1 });
    await page.waitForFunction(
      (title: string, progress: string) =>
        [...document.querySelectorAll('main [data-series-row]')].some(
          (li) => li.querySelector('[data-series-title]')?.getAttribute('title') === title && li.querySelector('[data-stepper-text]')?.textContent === progress,
        ),
      {},
      'Solo Leveling',
      fr('watching.heroProgress', { progress: 3, total: 13 }),
    );
  });

  it('« +1 » en échec partiel : « Réessayer » envoie la progression absolue au seul service en échec', async () => {
    const page = await openPopup({ adjust: 'partial' });
    await click(page, `${SOLO}-plus`);
    expect((await waitForMessage(page, 'ADJUST_PROGRESS')).payload).toEqual({ mediaId: 176496, malId: 58567, delta: 1 });
    await page.waitForSelector(sel('watching-retry'));
    expect(await attr(page, sel('watching-retry'), 'aria-label')).toBe(fr('inline.retryOn', { services: 'MyAnimeList' }));

    await click(page, 'watching-retry');
    const retry = await waitForMessage(page, 'ADJUST_PROGRESS', 2);
    // Pas de delta réappliqué : AniList (déjà à 3) n'est pas visé
    expect(retry.payload).toEqual({ mediaId: 176496, malId: 58567, delta: 1, retry: { services: ['mal'], progress: 3 } });
    await page.waitForSelector(sel('watching-retry'), { hidden: true });
  });

  it('« +1 » au clavier : le focus reste sur le bouton pendant l’envoi (aria-disabled) et après les nouveaux rendus', async () => {
    const page = await openPopup({ adjust: 'slow' });
    const plus = `${SOLO}-plus`;
    await page.waitForSelector(sel(plus));
    // Tabulation depuis le début du popup jusqu'au « +1 » de Solo Leveling
    for (let i = 0; i < 80 && (await focused(page)) !== plus; i++) await page.keyboard.press('Tab');
    expect(await focused(page)).toBe(plus);
    const revalidations = (await sent(page, 'GET_WATCHING')).length + 1;

    await page.keyboard.press('Enter');
    await waitForMessage(page, 'ADJUST_PROGRESS');
    // Envoi en cours : bouton recréé avec aria-disabled (pas disabled), toujours focalisé
    expect(await attr(page, sel(plus), 'aria-disabled')).toBe('true');
    expect(await attr(page, sel(plus), 'disabled')).toBeNull();
    expect(await focused(page)).toBe(plus);
    // Entrée pendant l'envoi : ignorée
    await page.keyboard.press('Enter');

    // Réponse, retour « Épisode 3 vu », puis revalidation de la liste : le focus n'a pas quitté le « +1 »
    await page.waitForFunction((key: string) => document.querySelector(`[data-focus="${key}"]`)?.hasAttribute('aria-disabled') === false, {}, plus);
    expect(await focused(page)).toBe(plus);
    await waitForMessage(page, 'GET_WATCHING', revalidations);
    await page.waitForFunction(() => document.querySelector('main [aria-busy="false"]') !== null);
    expect(await focused(page)).toBe(plus);
    expect(await sent(page, 'ADJUST_PROGRESS')).toHaveLength(1);
  });

  it('lecteur ADN : « Ouvrir » reste sur Crunchyroll sans lien ADN, le menu propose « Chercher sur ADN », un lien appris bascule « Ouvrir »', async () => {
    const page = await openPopup();
    const openOn = (platform: string): string => `a[aria-label="${fr('watching.openOnAria', { title: 'Solo Leveling', platform })}"]`;
    await page.waitForSelector(openOn('Crunchyroll'));

    // Lecteur préféré ADN : aucun lien ADN connu → lien direct Crunchyroll conservé
    await page.evaluate(async (key: string) => {
      const stored = await chrome.storage.local.get(key);
      const current: unknown = stored[key];
      await chrome.storage.local.set({ [key]: { ...(typeof current === 'object' && current !== null ? current : {}), preferredPlayer: 'adn' } });
    }, SETTINGS_STORAGE_KEY);
    // « Chercher sur… › » : sous-menu des plateformes sans lien
    await click(page, `more-${SOLO}`);
    await click(page, `search-${SOLO}`);
    await page.waitForSelector(sel(`search-adn-${SOLO}`));
    expect(await attr(page, sel(`search-adn-${SOLO}`), 'href')).toBe('https://animationdigitalnetwork.com/video?search=Solo%20Leveling');
    expect(await text(page, sel(`search-adn-${SOLO}`))).toBe('ADN');
    expect(await attr(page, sel(`search-adn-${SOLO}`), 'aria-label')).toBe(fr('watching.searchOnAria', { title: 'Solo Leveling', platform: 'ADN' }));
    expect(await page.$(openOn('ADN'))).toBeNull();

    // Page de la série ADN visitée : lien appris → « Ouvrir » passe sur ADN, la recherche disparaît
    await page.evaluate(async (key: string) => {
      await chrome.storage.local.set({ [key]: { '176496': { links: { adn: 'https://animationdigitalnetwork.com/video/1234-solo-leveling' }, updatedAt: Date.now() } } });
    }, PLATFORM_LINKS_KEY);
    await page.waitForSelector(openOn('ADN'));
    expect(await attr(page, openOn('ADN'), 'href')).toBe('https://animationdigitalnetwork.com/video/1234-solo-leveling');
    await page.waitForSelector(sel(`search-adn-${SOLO}`), { hidden: true });
  });

  it('« Sur cette page » : fiche de l’onglet Crunchyroll, saison, et « Ajouter à À regarder » envoie ADD_TO_LIST PLANNING', async () => {
    const page = await openPopup({ scenario: 'page', pageList: 'missing' });
    await page.waitForSelector(sel('page-add-PLANNING'));
    const card = `section[aria-label="${fr('page.title')}"]`;
    const cardText = await text(page, card);
    expect(cardText).toContain('Mushoku Tensei: Jobless Reincarnation Season 2');
    expect(cardText).toContain(fr('page.seasonSlotPart', { season: 2, part: 1, parts: 2 }));
    expect(await text(page, sel('page-add-PLANNING'))).toBe(fr('page.addPlanning'));
    // Absente des listes : ni progression ni statut
    expect(await page.$(sel('page-plus'))).toBeNull();
    expect((await waitForMessage(page, 'RESOLVE_PAGE_MEDIA')).payload).toMatchObject({ page: { platform: 'crunchyroll', seriesId: 'DEMOMUSHOKU' } });

    await click(page, 'page-add-PLANNING');
    const message = await waitForMessage(page, 'ADD_TO_LIST');
    expect(message.payload).toEqual({ mediaId: 146065, malId: 51179, status: 'PLANNING' });
    await page.waitForSelector(`${card} [role="status"]`);
  });

  it('« Sur cette page » : menu « ⋯ » (statut actuel grisé), « Mettre en pause » envoie SET_LIST_STATUS, exclusion puis réactivation', async () => {
    const page = await openPopup({ scenario: 'page' });
    await page.waitForSelector(sel('page-plus'));
    await click(page, 'more-page');
    await page.waitForSelector('[role="menu"]');
    // En cours : aucun des trois statuts proposés n'est le statut actuel ; pas de commentaire (il est dans les détails)
    expect(await page.$(`${sel('PAUSED-page')}:disabled`)).toBeNull();
    expect(await page.$(sel('notes-page'))).toBeNull();
    await click(page, 'PAUSED-page');
    expect((await waitForMessage(page, 'SET_LIST_STATUS')).payload).toMatchObject({ mediaId: 146065, malId: 51179, status: 'PAUSED' });
    await page.waitForSelector('[data-page-card] [data-feedback]');

    // « Ne plus synchroniser cette série » : clé de la page et fiche AniList, puis « Réactiver la synchro »
    await click(page, 'more-page');
    await click(page, 'exclude-page');
    await page.waitForFunction(async () => ((await chrome.storage.local.get('excludedSeries')).excludedSeries as unknown[] | undefined)?.length === 1);
    const stored = await page.evaluate(async () => (await chrome.storage.local.get('excludedSeries')).excludedSeries as { platformKey: string; mediaId: number }[]);
    expect(stored[0]).toMatchObject({ platformKey: 'crunchyroll:DEMOMUSHOKU', mediaId: 146065 });
    expect(await text(page, '[data-page-card] [data-feedback]')).toBe(fr('popup.syncDisabled'));
    await click(page, 'more-page');
    await click(page, 'include-page');
    await page.waitForFunction(async () => ((await chrome.storage.local.get('excludedSeries')).excludedSeries as unknown[] | undefined)?.length === 0);
  });

  it('« Sur cette page » : série déjà en cours, contrôles de progression', async () => {
    const page = await openPopup({ scenario: 'page' });
    await page.waitForSelector(sel('page-plus'));
    expect(await page.$(sel('page-add-PLANNING'))).toBeNull();
    // La carte « Sur cette page » remplace « Reprendre »
    expect(await page.$(`section[aria-label="${fr('watching.resume')}"]`)).toBeNull();
  });

  it('« Sur cette page » : commentaire dans les détails repliés, « Enregistrer » envoie SET_LIST_NOTES (rien à la frappe)', async () => {
    const page = await openPopup({ scenario: 'page' });
    const card = `section[aria-label="${fr('page.title')}"]`;
    const toggle = `${card} [data-focus="page-details"]`;
    await page.waitForSelector(toggle);
    expect(await page.$('[data-focus="page-notes-input"]')).toBeNull();
    await page.locator(toggle).click();
    expect(await attr(page, toggle, 'aria-expanded')).toBe('true');
    await page.waitForSelector('[data-focus="page-notes-input"]');
    await page.type('[data-focus="page-notes-input"]', 'Superbe arc');
    expect(await sent(page, 'SET_LIST_NOTES')).toEqual([]);
    await page.locator('[data-focus="page-notes-save"]').click();
    const message = await waitForMessage(page, 'SET_LIST_NOTES');
    expect(message.payload).toMatchObject({ notes: 'Superbe arc' });
  });

  it('changement de langue : en-tête, onglets, carte « Sur cette page », commentaire et barre d’état retraduits sans rechargement', async () => {
    const page = await openPopup({ scenario: 'page' });
    const en = (key: MessageKey, params?: MessageParams): string => tl('en', key, params);
    const detailsToggle = '[data-focus="page-details"]';
    await page.waitForSelector(detailsToggle);
    expect(await text(page, detailsToggle)).toContain(fr('page.details'));
    const footer = await text(page, 'footer');

    await click(page, 'gear');
    await openCategory(page, 'language');
    await switchLanguage(page, 'en');
    // Même sous-page des Réglages, retraduite
    expect(await text(page, 'h1')).toBe(en('settings.section.language'));
    expect(await attr(page, sel('gear'), 'aria-label')).toBe(en('nav.settings'));

    await click(page, 'settings-home');
    await click(page, 'settings-home');
    await click(page, 'back');
    await page.waitForSelector(sel('rail-watching'));
    expect(await shownScreen(page)).toBe(0);
    expect(await attr(page, sel('rail-watching'), 'aria-label')).toBe(en('nav.watching'));
    // Suite « nouvelle » de la démo : pastille et libellé de l'Activité retraduits
    expect(await attr(page, sel('rail-activity'), 'aria-label')).toBe(en('nav.activityNewSequels'));
    expect(await text(page, '[data-screen-title] h1')).toBe(en('nav.watching'));
    expect(await page.$(`section[aria-label="${en('page.title')}"]`)).not.toBeNull();
    // Carte « Sur cette page » (Preact) : retraduite
    expect(await text(page, detailsToggle)).toContain(en('page.details'));
    expect(await text(page, 'footer')).not.toBe(footer);
    // Activité : section « À vérifier » (élément persistant) retraduite
    await click(page, 'rail-activity');
    const mainText = await page.$eval('main', (el) => el.textContent ?? '');
    expect(mainText).toContain(en('review.empty'));
    expect(mainText).not.toContain(fr('review.empty'));
    expect(await page.evaluate(() => '__e2eNoReload' in window)).toBe(true);
  });

  it('« Sur cette page » : série ignorée (Netflix, pas un anime) → mention neutre, sans « Réessayer »', async () => {
    const page = await openPopup({ scenario: 'page', pageMedia: 'untracked' });
    const card = `section[aria-label="${fr('page.title')}"]`;
    await page.waitForSelector(`${card} [role="status"]`);
    expect(await text(page, `${card} [role="status"]`)).toBe(fr('page.notTracked', { platform: 'Netflix' }));
    expect(await page.$(`${card} button`)).toBeNull();
  });

  it('Écarts AniList ↔ MAL (Réglages › Mes données) : jamais analysé, analyse, filtres, « Garder AniList » envoie APPLY_DIFFS', async () => {
    const page = await openPopup();
    // Activité : une ligne qui mène aux Réglages, sans compteur avant la première analyse
    await click(page, 'rail-activity');
    await page.waitForSelector(sel('activity-compare'));
    expect(await text(page, sel('activity-compare'))).toContain(fr('settings.compare.title'));
    expect(await page.$(`${sel('activity-compare')} [data-diff-count]`)).toBeNull();
    await click(page, 'activity-compare');
    await page.waitForSelector(sel('settings-home'));
    expect(await text(page, 'h1')).toBe(fr('compare.section'));
    // Retour : Mes données, focus sur la ligne des écarts
    await click(page, 'settings-home');
    expect(await text(page, 'h1')).toBe(fr('settings.cat.data'));
    expect(await focused(page)).toBe('settings-cat-compare');
    await click(page, 'settings-cat-compare');

    expect(await text(page, sel('compare-analyze'))).toBe(fr('compare.analyze'));
    await click(page, 'compare-analyze');
    await waitForMessage(page, 'COMPARE_LISTS');
    await page.waitForSelector(sel('compare-filter-all'));

    expect(await compareRows(page)).toHaveLength(7);
    expect(await text(page, sel('compare-filter-all'))).toBe(`${fr('compare.filter.all')} 7`);
    expect(await attr(page, sel('compare-filter-all'), 'aria-pressed')).toBe('true');
    expect(await text(page, '[data-compare-result]')).toContain(fr('compare.summary.compared_other', { count: 412 }));

    await click(page, 'compare-filter-status');
    expect(await attr(page, sel('compare-filter-status'), 'aria-pressed')).toBe('true');
    expect(await compareRows(page)).toEqual(['Blue Lock', 'Oshi no Ko']);
    // Filtre : boutons en lot « Aligner ce filtre sur … »
    expect(await text(page, sel('compare-bulk-anilist'))).toBe(fr('compare.bulk.filtered.anilist'));

    // Confirmation en lot : focus sur « Annuler », Échap ne quitte pas la page (Annuler la referme)
    await click(page, 'compare-bulk-anilist');
    await page.waitForSelector('[data-compare-confirm]');
    expect(await focused(page)).toBe('compare-bulk-cancel');
    await click(page, 'compare-bulk-cancel');
    await page.waitForSelector(sel('compare-bulk-anilist'));

    await click(page, 'compare-anilist-mal:49596');
    const message = await waitForMessage(page, 'APPLY_DIFFS');
    expect(message.payload).toEqual({ items: [{ mediaId: 137822, malId: 49596 }], source: 'anilist' });
    // Tâche acceptée : barre de progression à la place des boutons en lot, « Continue même si tu fermes cette page »
    await page.waitForSelector('[data-compare-running] [role="progressbar"]');
    expect(await text(page, '[data-compare-running]')).toContain(fr('compare.job.background'));
    expect(await page.$(sel('compare-bulk-anilist'))).toBeNull();
  });

  it('pause d’alignement : seul le compte à rebours change chaque seconde, sans recréer les nœuds de la page', async () => {
    const page = await openPopup({ scenario: 'compare' });
    // Analyse en mémoire : compteur des écarts sur la ligne de l'Activité
    await click(page, 'rail-activity');
    await page.waitForSelector(`${sel('activity-compare')} [data-diff-count]`);
    expect(await text(page, `${sel('activity-compare')} [data-diff-count]`)).toBe('7');
    await openCompare(page);
    await page.waitForSelector(sel('compare-filter-all'));
    const at = Date.now();
    const job: CompareJob = {
      kind: 'apply',
      source: 'anilist',
      status: 'running',
      total: 3,
      done: 1,
      updated: 1,
      skipped: 0,
      failed: 0,
      cursor: 1,
      itemCount: 3,
      current: { mediaId: 150672, malId: 52034 },
      cancelled: false,
      startedAt: at,
      updatedAt: at,
      message: null,
      messages: [],
      pausedUntil: at + 120_000,
      pauseReason: 'rate-limit',
      pauseService: 'anilist',
    };
    await page.evaluate(async (key: string, value: CompareJob) => chrome.storage.local.set({ [key]: value }), COMPARE_JOB_KEY, job);
    await page.waitForSelector('[data-job-pause]');

    // Nœuds de référence : une ligne d'écart, le rail du popup et la ligne de pause
    const first = await page.evaluate(() => {
      const w = window as Window & { __nodes?: Element[] };
      w.__nodes = [document.querySelector('[data-diff]'), document.querySelector('nav'), document.querySelector('[data-job-pause]')].filter((n): n is Element => n instanceof Element);
      return document.querySelector('[data-job-pause]')?.textContent ?? '';
    });
    expect(first).toContain('AniList');
    // Série en cours d'écriture : l'élément démarré de la tâche (`current`), seule ligne occupée
    expect(await page.$$eval('li[aria-busy="true"]', (rows) => rows.map((row) => row.textContent ?? ''))).toEqual([expect.stringContaining('Oshi no Ko')]);

    // Deux secondes plus tard : le compte à rebours a avancé, mais aucun nœud n'a été recréé
    await page.waitForFunction((text: string) => document.querySelector('[data-job-pause]')?.textContent !== text, { timeout: 3_000 }, first);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const same = await page.evaluate(() => {
      const w = window as Window & { __nodes?: Element[] };
      const now = [document.querySelector('[data-diff]'), document.querySelector('nav'), document.querySelector('[data-job-pause]')];
      return w.__nodes?.length === 3 && w.__nodes.every((node, i) => node === now[i] && node.isConnected);
    });
    expect(same).toBe(true);
    // Alignement en cours dans la barre d'état : mène à cette page (Réglages déjà ouverts : rien ne change)
    expect(await text(page, sel('footer-job'))).toContain(fr('compare.bulk.running', { done: 1, total: 3 }));
  });

  it('Réglages › Aide & à propos : version, liens, journal ; « Copier le rapport » copie un rapport sans token ni nom de compte', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'help');
    // Version : seul endroit qui l'affiche ; liens externes en nouvel onglet
    expect(await text(page, '[data-about-version]')).toContain(fr('settings.summary.version', { version: manifest.version }));
    expect(await attr(page, sel('about-source'), 'href')).toBe('https://github.com/Sync-Kai/SyncKai');
    expect(await attr(page, sel('about-privacy'), 'target')).toBe('_blank');
    expect(await attr(page, sel('about-whats-new'), 'href')).toBe('https://synckai.app/fr/changelog');
    expect(await attr(page, sel('help-report'), 'href')).toContain('https://github.com/Sync-Kai/SyncKai/issues/new');
    // Journal de démo (1 erreur) : nombre, liste dépliable avec l'erreur, note sous la carte
    expect(await text(page, '[data-journal-count]')).toBe(fr('settings.help.errors_one', { count: 1 }));
    await click(page, 'help-journal-toggle');
    await page.waitForSelector('[data-journal-list] li');
    expect(await attr(page, sel('help-journal-toggle'), 'aria-expanded')).toBe('true');
    const helpText = await page.$eval('main', (el) => el.textContent ?? '');
    expect(helpText).toContain(fr('settings.help.journalNote'));
    // Entrée de démo avec un jeton en clair (« Bearer … ») : masquée à l'affichage aussi
    for (const secret of Object.values(PLANTED_SECRETS)) expect(helpText).not.toContain(secret);
    await click(page, 'help-copy');
    await page.waitForFunction(() => (window.__e2e?.clipboard.length ?? 0) > 0);
    const [report] = (await trace(page)).clipboard;

    expect(report).toContain('SyncKai diagnostic report');
    expect(report).toContain(`Version: ${manifest.version}`);
    expect(report).toContain('### Recent errors (1)');
    for (const secret of Object.values(PLANTED_SECRETS)) expect(report).not.toContain(secret);
    expect(report).not.toContain('Kai_fan');
    await page.waitForFunction((label: string) => document.body.textContent?.includes(label) ?? false, {}, fr('settings.help.copied'));
  });

  it('Réglages : sous-page Notifications (focus sur le titre, retour sur la ligne d’origine), interrupteur rapide enregistré', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await page.waitForSelector(sel('settings-cat-notifications'));
    // Résumé de l'accueil : réglages de démo (notifications détaillées, alertes à l'heure)
    expect(await text(page, sel('settings-cat-notifications'))).toContain(`${fr('settings.notif.detailed.title')} · ${fr('settings.summary.airingOnTime')}`);

    await openCategory(page, 'notifications');
    expect(await text(page, 'h1')).toBe(fr('settings.cat.notifications'));
    expect(await focused(page)).toBe('settings-heading');
    expect(await page.$(sel('sk-airing'))).not.toBeNull();

    // Style illustré choisi dans les cartes : enregistré
    expect(await page.$$eval('[data-notif-art]', (arts) => arts.map((art) => art.getAttribute('data-notif-art')))).toEqual(['pill', 'bubble', 'alert']);
    await page.$eval('[data-choice="alerts-only"]', (label) => (label as HTMLElement).click());
    await page.waitForFunction(
      async (key: string) => {
        const value: unknown = (await chrome.storage.local.get(key))[key];
        return typeof value === 'object' && value !== null && 'notificationLevel' in value && value.notificationLevel === 'alerts-only';
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
    // « Vérifier maintenant » : CHECK_AIRING envoyé, ligne d'état du résultat (démo : 1 épisode notifié), bouton de nouveau actif
    await click(page, 'airing-check');
    await page.waitForFunction(() => window.__e2e?.messages.some((m) => m.type === 'CHECK_AIRING') ?? false);
    await page.waitForFunction(() => document.querySelector('[data-focus="airing-check"]')?.getAttribute('aria-busy') === null);
    expect(await attr(page, '[data-airing-status]', 'data-airing-status')).toBe('muted');
    expect(await text(page, '[data-airing-status]')).toContain(fr('airing.status.last', { relative: '' }).trim());

    // Échap : retour à l'accueil, focus rendu à la ligne de la catégorie
    await page.keyboard.press('Escape');
    await page.waitForSelector(sel('back'));
    expect(await focused(page)).toBe('settings-cat-notifications');
    // « ← Réglages » fait de même
    await openCategory(page, 'notifications');
    await click(page, 'settings-home');
    await page.waitForSelector(sel('back'));
    expect(await focused(page)).toBe('settings-cat-notifications');

    // Interrupteur rapide « Alertes de sortie » : réglage enregistré, résumé mis à jour
    expect(await attr(page, sel('sk-quick-airing'), 'aria-checked')).toBe('true');
    await click(page, 'sk-quick-airing');
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && 'airingAlerts' in value && value.airingAlerts === false;
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
    expect(await text(page, sel('settings-cat-notifications'))).toContain(fr('settings.summary.airingOff'));
    expect(await attr(page, sel('sk-quick-airing'), 'aria-checked')).toBe('false');
  });

  it('Réglages › Plateformes : activer Netflix demande l’accès à netflix.com, puis le lecteur Netflix devient proposé', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'platforms');
    await page.waitForSelector(sel('sk-netflix'));

    // Crunchyroll et ADN inclus ; accès Netflix non accordé : interrupteur éteint, Netflix grisé dans le lecteur préféré
    expect(await page.$$eval('[data-platform-state]', (nodes) => nodes.map((node) => node.getAttribute('data-platform-state')))).toEqual(['included', 'included']);
    expect(await switchOn(page, 'sk-netflix')).toBe(false);
    expect(await rowHelp(page, 'sk-netflix')).toBe(fr('settings.netflix.helpOff'));
    expect(await playerOption(page, 'netflix')).toBe('disabled');
    expect(await playerOption(page, 'crunchyroll')).toBe('offered');
    expect(await playerOption(page, 'disney')).toBe('absent');

    await click(page, 'sk-netflix');
    await page.waitForFunction(() => (window.__e2e?.permissionRequests.length ?? 0) > 0);
    expect((await trace(page)).permissionRequests).toEqual([['https://*.netflix.com/*']]);
    // Accès accordé (scripts aussi exécutés dans les onglets ouverts : aucune consigne de rechargement), option Netflix proposée
    await page.waitForSelector(`${sel('sk-netflix')}[aria-checked="true"]`);
    expect(await rowHelp(page, 'sk-netflix')).toBe(fr('settings.netflix.helpOn'));
    expect(await playerOption(page, 'netflix')).toBe('offered');
    // Aucun message au service worker : l'enregistrement des scripts suit la permission (permissions.onAdded)
    expect((await trace(page)).messages.filter((m) => m.type !== 'GET_WATCHING' && m.type !== 'GET_VIEWER' && m.type !== 'GET_MAL_VIEWER')).toEqual([]);

    // Lecteur Netflix choisi dans la liste : enregistré, focus rendu au bouton
    await click(page, 'player');
    await click(page, 'player-netflix');
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && 'preferredPlayer' in value && value.preferredPlayer === 'netflix';
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
    expect(await text(page, `${sel('player')} [data-select-value]`)).toBe('Netflix');
    expect(await focused(page)).toBe('player');

    // Retrait : permissions.remove, l'option repasse grisée et le lecteur revient sur Crunchyroll
    await click(page, 'sk-netflix');
    await page.waitForFunction(() => (window.__e2e?.permissionRemovals.length ?? 0) > 0);
    expect((await trace(page)).permissionRemovals).toEqual([['https://*.netflix.com/*']]);
    await page.waitForSelector(`${sel('sk-netflix')}[aria-checked="false"]`);
    await page.waitForFunction((label: string) => document.querySelector('[data-focus="player"] [data-select-value]')?.textContent === label, {}, 'Crunchyroll');
    expect(await playerOption(page, 'netflix')).toBe('disabled');
    // Le script d'un onglet déjà ouvert tourne jusqu'à son rechargement : consigne discrète
    const statuses = await page.$$eval('[role="status"]', (nodes) => nodes.map((node) => node.textContent ?? ''));
    expect(statuses).toContain(fr('settings.netflix.disabled'));
  });

  it('Réglages › Plateformes : activer Disney+ demande l’accès à disneyplus.com, jamais proposé comme lecteur préféré', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'platforms');
    await page.waitForSelector(sel('sk-disney'));
    expect(await switchOn(page, 'sk-disney')).toBe(false);
    expect(await rowHelp(page, 'sk-disney')).toBe(fr('settings.disney.helpOff'));

    await click(page, 'sk-disney');
    await page.waitForFunction(() => (window.__e2e?.permissionRequests.length ?? 0) > 0);
    expect((await trace(page)).permissionRequests).toEqual([['https://*.disneyplus.com/*']]);
    await page.waitForSelector(`${sel('sk-disney')}[aria-checked="true"]`);
    expect(await rowHelp(page, 'sk-disney')).toBe(fr('settings.disney.helpOn'));
    // Lecteur préféré inchangé : Disney+ n'y est jamais proposé, l'interrupteur Netflix reste éteint
    expect(await playerOption(page, 'disney')).toBe('absent');
    expect(await switchOn(page, 'sk-netflix')).toBe(false);

    await click(page, 'sk-disney');
    await page.waitForFunction(() => (window.__e2e?.permissionRemovals.length ?? 0) > 0);
    expect((await trace(page)).permissionRemovals).toEqual([['https://*.disneyplus.com/*']]);
    await page.waitForSelector(`${sel('sk-disney')}[aria-checked="false"]`);
    const statuses = await page.$$eval('[role="status"]', (nodes) => nodes.map((node) => node.textContent ?? ''));
    expect(statuses).toContain(fr('settings.disney.disabled'));
  });

  it('Réglages › Plateformes : activer Prime Video demande l’accès à primevideo.com, proposé comme lecteur préféré tant qu’il est activé', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'platforms');
    await page.waitForSelector(sel('sk-prime'));
    expect(await switchOn(page, 'sk-prime')).toBe(false);
    expect(await rowHelp(page, 'sk-prime')).toBe(fr('settings.prime.helpOff'));
    expect(await playerOption(page, 'prime')).toBe('disabled');

    await click(page, 'sk-prime');
    await page.waitForFunction(() => (window.__e2e?.permissionRequests.length ?? 0) > 0);
    expect((await trace(page)).permissionRequests).toEqual([['https://*.primevideo.com/*']]);
    await page.waitForSelector(`${sel('sk-prime')}[aria-checked="true"]`);
    expect(await rowHelp(page, 'sk-prime')).toBe(fr('settings.prime.helpOn'));
    // Prime Video proposé comme lecteur préféré (comme Netflix), les interrupteurs Netflix et Disney+ restent éteints
    expect(await playerOption(page, 'prime')).toBe('offered');
    expect(await playerOption(page, 'netflix')).toBe('disabled');
    expect(await switchOn(page, 'sk-netflix')).toBe(false);
    expect(await switchOn(page, 'sk-disney')).toBe(false);

    await click(page, 'sk-prime');
    await page.waitForFunction(() => (window.__e2e?.permissionRemovals.length ?? 0) > 0);
    expect((await trace(page)).permissionRemovals).toEqual([['https://*.primevideo.com/*']]);
    await page.waitForSelector(`${sel('sk-prime')}[aria-checked="false"]`);
    const statuses = await page.$$eval('[role="status"]', (nodes) => nodes.map((node) => node.textContent ?? ''));
    expect(statuses).toContain(fr('settings.prime.disabled'));
    expect(await playerOption(page, 'prime')).toBe('disabled');
  });

  it('Réglages › Plateformes : heure de sortie estimée par plateforme, − / + par 15 min et saisie au clavier', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'platforms');
    await page.waitForSelector(sel('offset-disney'));
    const stored = (platform: string, minutes: number): Promise<unknown> =>
      page.waitForFunction(
        async (key: string, p: string, m: number) => {
          const settings: unknown = (await chrome.storage.local.get(key))[key];
          if (typeof settings !== 'object' || settings === null || !('platformOffsets' in settings)) return false;
          const offsets: unknown = settings.platformOffsets;
          return typeof offsets === 'object' && offsets !== null && p in offsets && Object.entries(offsets).some(([name, value]) => name === p && value === m);
        },
        {},
        SETTINGS_STORAGE_KEY,
        platform,
        minutes,
      );
    // Les cinq plateformes, Disney+ compris
    expect(await page.$$eval('[data-offset-row]', (rows) => rows.length)).toBe(5);
    expect(await page.$eval(sel('offset-crunchyroll'), (input) => (input instanceof HTMLInputElement ? input.value : ''))).toBe('+60');

    await click(page, 'offset-crunchyroll-plus');
    await stored('crunchyroll', 75);
    await click(page, 'offset-crunchyroll-minus');
    await click(page, 'offset-crunchyroll-minus');
    await stored('crunchyroll', 45);

    // Saisie : enregistrée à Entrée ; hors bornes : signalée, rien d'enregistré, Échap rend la valeur
    await page.locator(sel('offset-disney')).click({ count: 3 });
    await page.keyboard.type('-30');
    await page.keyboard.press('Enter');
    await stored('disney', -30);
    await page.locator(sel('offset-disney')).click({ count: 3 });
    await page.keyboard.type('20000');
    await page.keyboard.press('Enter');
    expect(await attr(page, sel('offset-disney'), 'aria-invalid')).toBe('true');
    expect(await page.$('[data-offset-error]')).not.toBeNull();
    await page.keyboard.press('Escape');
    expect(await attr(page, sel('offset-disney'), 'aria-invalid')).toBe('false');
    // Échap consommé par le champ : toujours sur la page Plateformes
    expect(await text(page, 'h1')).toBe(fr('settings.cat.platforms'));
    await stored('disney', -30);
  });

  it('accès aux sites retiré : bandeau annoncé une seule fois, même nœud entre deux rendus', async () => {
    const page = await openPopup({ hostAccess: 'missing' });
    await page.waitForSelector(sel('host-access'));
    // Annonce par la région live unique de la page (role="alert"), le bandeau ne porte que data-alert
    await page.waitForFunction((message: string) => document.querySelector('[data-live-region][role="alert"]')?.textContent?.includes(message) ?? false, {}, fr('popup.hostAccessMissing'));
    await page.evaluate(() => {
      const w = window as Window & { __banner?: Element | null; __announces?: number };
      w.__banner = document.querySelector('[data-alert]');
      w.__announces = 0;
      const region = document.querySelector('[data-live-region]');
      if (region) new MutationObserver(() => (w.__announces = (w.__announces ?? 0) + 1)).observe(region, { childList: true, characterData: true, subtree: true });
    });

    // Nouveaux rendus : réglage modifié dans le stockage, changements d'écran
    await page.evaluate(async (key: string) => {
      const stored = await chrome.storage.local.get(key);
      const current: unknown = stored[key];
      await chrome.storage.local.set({ [key]: { ...(typeof current === 'object' && current !== null ? current : {}), preferredPlayer: 'adn' } });
    }, SETTINGS_STORAGE_KEY);
    await click(page, 'rail-activity');
    await click(page, 'rail-watching');
    await page.waitForFunction(() => document.querySelector('[data-focus="rail-watching"]')?.getAttribute('aria-current') === 'page');

    const result = await page.evaluate(() => {
      const w = window as Window & { __banner?: Element | null; __announces?: number };
      return { same: w.__banner !== null && w.__banner === document.querySelector('[data-alert]') && w.__banner?.isConnected === true, announces: w.__announces };
    });
    expect(result).toEqual({ same: true, announces: 0 });
  });

  it('accès aux sites retiré : bandeau, « Autoriser l’accès » appelle permissions.request', async () => {
    const page = await openPopup({ hostAccess: 'missing' });
    await page.waitForSelector(sel('host-access'));
    expect(await text(page, '[data-alert]')).toContain(fr('popup.hostAccessMissing'));
    expect(await text(page, sel('host-access'))).toBe(fr('popup.hostAccessAllow'));

    await click(page, 'host-access');
    await page.waitForFunction(() => (window.__e2e?.permissionRequests.length ?? 0) > 0);
    const expected = [...new Set([...manifest.host_permissions, ...manifest.content_scripts.flatMap((script) => script.matches)])];
    expect((await trace(page)).permissionRequests).toEqual([expected]);
    // Accès accordé : le bandeau disparaît
    await page.waitForSelector(sel('host-access'), { hidden: true });
  });

  it('service worker muet sur GET_WATCHING : erreur et « Réessayer » au bout du délai, puis la liste', async () => {
    const page = await openPopup({ watching: 'hang' });
    await page.waitForFunction((message: string) => document.querySelector('main [data-alert]')?.textContent?.includes(message) ?? false, {}, fr('popup.swTimeout'));
    expect(await watchingRows(page)).toEqual([]);

    const retry = await page.waitForSelector(`::-p-xpath(//main//*[@data-alert]//button[normalize-space()="${fr('common.retry')}"])`);
    await retry?.click();
    await waitForMessage(page, 'GET_WATCHING', 2);
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect(await page.$('main [data-alert]')).toBeNull();
  });

  it('service worker lent sur GET_WATCHING : erreur au bout du délai, puis la réponse tardive affiche la liste sans « Réessayer »', async () => {
    const page = await openPopup({ watching: 'slow' });
    await page.waitForFunction((message: string) => document.querySelector('main [data-alert]')?.textContent?.includes(message) ?? false, {}, fr('popup.swTimeout'));
    expect(await watchingRows(page)).toEqual([]);

    await page.waitForSelector(sel(`more-${SOLO}`));
    expect(await page.$('main [data-alert]')).toBeNull();
    expect(await sent(page, 'GET_WATCHING')).toHaveLength(1);
  });

  it('UI-04 : profil MAL jamais chargé et lecture en échec → erreur et « Réessayer » au lieu du squelette, puis le profil', async () => {
    const page = await openPopup({ viewer: 'missing' });
    await click(page, 'gear');
    await openCategory(page, 'accounts');
    const message = 'MyAnimeList injoignable (e2e)';
    await page.waitForFunction((m: string) => document.querySelector('main [data-alert]')?.getAttribute('data-alert') === m, {}, message);
    // Plus de squelette pour MAL ; déconnexion possible
    expect(await page.$(`[aria-label="${fr('settings.account.loading', { service: 'MyAnimeList' })}"]`)).toBeNull();
    expect(await page.$(sel('logout-mal'))).not.toBeNull();

    // « Réessayer » : nouvelle lecture du profil, qui s'affiche
    await page.locator('main [data-alert] button').click();
    await page.waitForSelector('main a[href^="https://myanimelist.net/profile/"]');
    expect(await page.$('main [data-alert]')).toBeNull();
    expect(await sent(page, 'GET_MAL_VIEWER')).toHaveLength(2);
  });

  it('Réglages › Affichage › Raccourcis : ligne décrite sans les touches, touches actuelles, « Modifier » ouvre chrome://extensions/shortcuts (BRW-02)', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'display');
    // Affichage : la ligne décrit les raccourcis, sans les touches
    expect(await text(page, sel('settings-cat-shortcuts'))).toContain(fr('settings.display.shortcutsHelp'));
    expect(await text(page, sel('settings-cat-shortcuts'))).not.toContain('Alt+');
    await click(page, 'settings-cat-shortcuts');
    await page.waitForSelector(sel('settings-home'));
    expect(await text(page, 'h1')).toBe(fr('settings.cat.shortcuts'));
    await page.waitForSelector('[data-shortcut-key="episode"]');
    expect(await text(page, 'kbd[data-shortcut-key="episode"]')).toBe('Alt+Maj+K');
    expect(await text(page, 'kbd[data-shortcut-key="panel"]')).toBe('Alt+Maj+1');
    // Alt+Shift+1 se tape Alt+Maj+& en AZERTY : indication discrète, touche K sans indication
    expect(await text(page, '[data-shortcut-hint="panel"]')).toBe(fr('settings.shortcut.azertyKey', { char: '&' }));
    expect(await page.$('[data-shortcut-hint="episode"]')).toBeNull();
    expect(await text(page, '#sk-shortcut-episode')).toBe(fr('settings.shortcuts.episode'));
    expect(await text(page, '#sk-shortcut-panel')).toBe(fr('settings.shortcuts.panel'));
    expect(await text(page, '[data-shortcuts-help]')).toBe(fr('settings.shortcuts.help'));
    // Libellé neutre vis-à-vis du navigateur
    expect(await attr(page, sel('shortcut'), 'aria-label')).toBe(fr('settings.shortcut.editAria'));
    expect(await attr(page, sel('panel-shortcut'), 'aria-label')).toBe(fr('settings.shortcut.panelEditAria'));
    expect(await text(page, sel('shortcut'))).toBe(fr('settings.shortcut.edit'));

    await click(page, 'shortcut');
    await page.waitForFunction(() => (window.__e2e?.openedTabs.length ?? 0) > 0);
    await click(page, 'panel-shortcut');
    await page.waitForFunction(() => (window.__e2e?.openedTabs.length ?? 0) > 1);
    expect((await trace(page)).openedTabs).toEqual(['chrome://extensions/shortcuts', 'chrome://extensions/shortcuts']);
    expect(await page.$('[data-shortcut-manual]')).toBeNull();

    // Retour : Affichage, focus rendu à la ligne Raccourcis
    await click(page, 'settings-home');
    await page.waitForSelector(sel('settings-cat-shortcuts'));
    expect(await focused(page)).toBe('settings-cat-shortcuts');
  });

  it('Réglages › Raccourcis : touche du panneau non définie → « Non défini », « Définir »', async () => {
    const page = await openPopup({ shortcuts: 'panel-unset' });
    await click(page, 'gear');
    await openCategory(page, 'shortcuts');
    await page.waitForSelector('[data-shortcut-key="panel"]');
    expect(await page.$('kbd[data-shortcut-key="panel"]')).toBeNull();
    expect(await text(page, '[data-shortcut-key="panel"]')).toBe(fr('settings.shortcuts.unset'));
    expect(await text(page, sel('panel-shortcut'))).toBe(fr('settings.shortcut.set'));
    expect(await text(page, 'kbd[data-shortcut-key="episode"]')).toBe('Alt+Maj+K');
  });

  it('Affichage : panneau latéral (onglet à l’ouverture, progression en direct) enregistré ; Synchronisation n’en montre plus rien', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'sync');
    await page.waitForSelector(sel('sk-auto'));
    expect(await page.$(sel('panel-tab-agenda'))).toBeNull();
    expect(await page.$(sel('shortcuts-link'))).toBeNull();
    await click(page, 'settings-home');

    await openCategory(page, 'display');
    expect(await text(page, 'h1')).toBe(fr('settings.cat.display'));
    expect(await text(page, sel('settings-cat-language'))).toContain(fr('settings.language.groupLabel'));
    // Onglet à l'ouverture : groupe radio, un seul arrêt de tabulation
    expect(await attr(page, sel('panel-tab-last'), 'aria-checked')).toBe('true');
    await click(page, 'panel-tab-agenda');
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && 'panelDefaultTab' in value && value.panelDefaultTab === 'agenda';
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
    expect(await attr(page, sel('panel-tab-agenda'), 'aria-checked')).toBe('true');
    expect(await attr(page, sel('panel-tab-last'), 'tabindex')).toBe('-1');
    expect(await attr(page, sel('sk-panel-live'), 'role')).toBe('switch');
  });

  it('Synchronisation : pause signalée, moment « vu » et pourcentage enregistrés ; lignes « Par série » avec leur nombre', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'sync');
    await page.waitForSelector(sel('sk-auto'));
    expect(await attr(page, sel('sk-auto'), 'aria-checked')).toBe('true');
    // Lecteur préféré et accès : page Plateformes, plus ici
    expect(await page.$(sel('player-crunchyroll'))).toBeNull();
    expect(await page.$(sel('sk-netflix'))).toBeNull();
    expect(await page.$(sel('player'))).toBeNull();
    // Démo : 2 correspondances, aucune série exclue
    expect(await text(page, `${sel('settings-cat-mappings')} [data-row-summary]`)).toBe('2');
    expect(await text(page, `${sel('settings-cat-exclusions')} [data-row-summary]`)).toBe('0');

    await click(page, 'sk-auto');
    await page.waitForSelector('[data-row-description][data-tone="warn"]');
    expect(await text(page, '[data-row-description][data-tone="warn"]')).toBe(fr('settings.autoSync.helpOff'));

    expect(await page.$eval(sel('trigger-credits'), (input) => input instanceof HTMLInputElement && input.checked)).toBe(true);
    await page.$eval('[data-choice="percentage"]', (label) => (label as HTMLElement).click());
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && 'completionTrigger' in value && value.completionTrigger === 'percentage' && 'autoSync' in value && value.autoSync === false;
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
    const rangeId = await attr(page, sel('pct'), 'id');
    expect(await text(page, `label[for="${rangeId ?? ''}"]`)).toBe(fr('settings.percentage.label'));
    // Curseur au clavier : valeur enregistrée au relâchement (change)
    await page.focus(sel('pct'));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && 'completionPercentage' in value && value.completionPercentage === 86;
      },
      {},
      SETTINGS_STORAGE_KEY,
    );
  });

  it('Synchronisation › Correspondances : groupes par plateforme, « Oublier » écrit et prévient le service worker, « Tout réinitialiser » confirmé sur place', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'mappings');
    await page.waitForSelector('[data-mapping]');
    expect(await text(page, 'h1')).toBe(fr('settings.section.mappings'));
    // La carte la plus fournie (Crunchyroll, à égalité : ordre du registre) est ouverte, ADN repliée
    expect(await attr(page, sel('maps-group-crunchyroll'), 'aria-expanded')).toBe('true');
    expect(await attr(page, sel('maps-group-adn'), 'aria-expanded')).toBe('false');
    await click(page, 'maps-group-adn');
    await page.waitForFunction(() => document.querySelector('[data-focus="maps-group-adn"]')?.getAttribute('aria-expanded') === 'true');

    // Recherche sans résultat, puis effacée
    await page.type(sel('mappings-search'), 'zzz');
    await page.waitForSelector('[data-mappings-empty]');
    expect(await text(page, '[data-mappings-empty]')).toContain(fr('settings.mappings.noResult', { query: 'zzz' }));
    await page.$eval(sel('mappings-search'), (input) => {
      (input as HTMLInputElement).value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForSelector('[data-mapping]');

    await click(page, 'forget-adn:DEMO-OnePiece');
    await page.waitForFunction(
      async (key: string) => {
        const stored = await chrome.storage.local.get(key);
        const value: unknown = stored[key];
        return typeof value === 'object' && value !== null && !('adn:DEMO-OnePiece' in value) && 'crunchyroll:DEMO-Dandadan:S2' in value;
      },
      {},
      STORAGE_KEYS.mediaMappings,
    );
    await page.waitForFunction(() => document.querySelector('[data-mapping-group="adn"]') === null);
    expect((await trace(page)).messages.map((m) => m.type)).toContain('MAPPINGS_CHANGED');

    // Zone de danger : confirmation sur place, focus sur « Annuler », Échap annule sans quitter la page
    await click(page, 'reset');
    await page.waitForSelector(sel('reset-confirm'));
    expect(await focused(page)).toBe('reset-cancel');
    await page.keyboard.press('Escape');
    await page.waitForSelector(sel('reset'));
    expect(await focused(page)).toBe('reset');
    expect(await text(page, 'h1')).toBe(fr('settings.section.mappings'));
    await click(page, 'reset');
    await click(page, 'reset-confirm');
    await page.waitForSelector('[data-mappings-empty]');
    expect(await text(page, '[data-mappings-empty]')).toContain(fr('settings.mappings.empty'));
    expect(await page.$eval(sel('reset'), (button) => (button as HTMLButtonElement).disabled)).toBe(true);
  });

  it('Synchronisation › Séries exclues : plateforme, année et date ; « Réactiver » retire la série ; liste vide', async () => {
    const page = await openPopup();
    await page.evaluate(async () => {
      await chrome.storage.local.set({
        excludedSeries: [
          { id: 'netflix:81000', platformKey: 'netflix:81000', mediaId: null, label: 'Pokémon Horizons', excludedAt: Date.now() - 40 * 24 * 3_600_000 },
          { id: 'prime:title:berserk:y1997', platformKey: 'prime:title:berserk:y1997', mediaId: null, label: 'Berserk', excludedAt: Date.now() },
        ],
      });
    });
    await click(page, 'gear');
    await openCategory(page, 'exclusions');
    await page.waitForSelector('[data-exclusion]');
    expect(await page.evaluate(() => [...document.querySelectorAll('[data-exclusion]')].map((row) => row.getAttribute('data-exclusion')))).toEqual(['prime:title:berserk:y1997', 'netflix:81000']);
    expect(await text(page, '[data-exclusion="prime:title:berserk:y1997"]')).toContain(`Prime Video · ${fr('settings.exclusions.seriesYear', { year: 1997 })}`);
    expect(await attr(page, sel('include-netflix:81000'), 'aria-label')).toBe(fr('settings.exclusions.reactivateAria', { title: 'Pokémon Horizons' }));

    await click(page, 'include-prime:title:berserk:y1997');
    await page.waitForFunction(() => document.querySelectorAll('[data-exclusion]').length === 1);
    await click(page, 'include-netflix:81000');
    await page.waitForSelector('[data-exclusions-empty]');
    expect(await text(page, '[data-exclusions-empty]')).toContain(fr('settings.exclusions.empty'));
    expect(await text(page, '[data-exclusions-empty]')).toContain(fr('common.stopSyncSeries'));
  });

  it('BAK-05 : « Exporter » depuis le popup ouvre la page Sauvegarde, qui lance l’export (pas de téléchargement dans le popup)', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'data');
    await click(page, 'backup-export');
    await page.waitForFunction(() => (window.__e2e?.openedTabs.length ?? 0) > 0);
    const [opened] = (await trace(page)).openedTabs;
    expect(new URL(opened ?? '').pathname).toBe('/src/import/import.html');
    expect(new URL(opened ?? '').searchParams.has('export')).toBe(true);
    // Aucun lien de téléchargement créé dans le popup
    expect(await page.$('a[download]')).toBeNull();
  });

  it('Mes données : « Importer un historique » ouvre la page d’import (plateforme choisie dans la page), ligne des écarts, note « Par série »', async () => {
    const page = await openPopup();
    await click(page, 'gear');
    await openCategory(page, 'data');
    const main = await page.$eval('main', (el) => el.textContent ?? '');
    expect(main).toContain(fr('settings.import.title'));
    expect(main).toContain(fr('settings.data.perSeries', { path: `${fr('settings.section.sync')} › ${fr('settings.section.perSeries')}` }));
    // Deux comptes connectés : ligne de navigation vers les écarts
    expect(await text(page, sel('settings-cat-compare'))).toContain(fr('settings.compare.title'));
    await click(page, 'history-import');
    await page.waitForFunction(() => (window.__e2e?.openedTabs.length ?? 0) > 0);
    const opened = (await trace(page)).openedTabs.map((url) => new URL(url));
    expect(opened.map((url) => [url.pathname, url.searchParams.get('platform')])).toEqual([['/src/import-cr/import-cr.html', null]]);
  });

  it('titre et jaquette de « En cours » : fiche AniList par défaut, MyAnimeList selon le réglage, seul compte MAL → MAL', async () => {
    const page = await openPopup();
    const title = sel(`title-${SOLO}`);
    await page.waitForSelector(title);
    const anilist = 'https://anilist.co/anime/176496';
    const mal = 'https://myanimelist.net/anime/58567';
    expect(await attr(page, title, 'href')).toBe(anilist);
    expect(await attr(page, title, 'target')).toBe('_blank');
    expect(await attr(page, title, 'rel')).toBe('noopener noreferrer');
    expect(await attr(page, title, 'aria-label')).toBe(fr('entry.openAria', { title: 'Solo Leveling', service: 'AniList' }));
    // Jaquette : même lien, hors tabulation (doublon du titre)
    const cover = await page.$eval(title, (a) => {
      const link = a.closest('li')?.querySelector('a[aria-hidden="true"]');
      return link ? { href: link.getAttribute('href'), tabindex: link.getAttribute('tabindex'), img: link.querySelector('div') !== null } : null;
    });
    expect(cover).toEqual({ href: anilist, tabindex: '-1', img: true });
    // « Ouvrir la fiche › » du menu : la fiche de chaque compte connecté, service préféré en tête
    await click(page, `more-${SOLO}`);
    await click(page, `site-${SOLO}`);
    await page.waitForSelector(sel(`site-anilist-${SOLO}`));
    expect(await attr(page, sel(`site-anilist-${SOLO}`), 'href')).toBe(anilist);
    expect(await attr(page, sel(`site-anilist-${SOLO}`), 'aria-label')).toBe(fr('page.openOn', { service: 'AniList' }));
    expect(await page.$$eval(`[data-submenu-list] [role="menuitem"]`, (els) => els.map((el) => el.getAttribute('data-focus')))).toEqual([`site-anilist-${SOLO}`, `site-mal-${SOLO}`]);
    expect(await attr(page, sel(`site-mal-${SOLO}`), 'href')).toBe(mal);
    // Échap ferme le sous-menu, puis le menu
    await page.keyboard.press('Escape');
    await page.waitForSelector(sel(`site-anilist-${SOLO}`), { hidden: true });
    await page.keyboard.press('Escape');
    await page.waitForSelector(sel(`site-${SOLO}`), { hidden: true });

    // Réglages › Comptes : « Fiche ouverte par défaut » (deux comptes connectés) → MyAnimeList
    await click(page, 'gear');
    await openCategory(page, 'accounts');
    await page.waitForSelector(sel('entry-service-mal'));
    expect(await attr(page, sel('entry-service-anilist'), 'aria-checked')).toBe('true');
    expect(await page.$('[data-entry-unavailable]')).toBeNull();
    await click(page, 'entry-service-mal');
    await page.waitForSelector(`${sel('entry-service-mal')}[aria-checked="true"]`);
    // Enregistrement sous le verrou du stockage (lecture puis écriture) : terminé après l'affichage du choix
    await page.waitForFunction(
      async (key: string) => ((await chrome.storage.local.get(key))[key] as { entryService?: string } | undefined)?.entryService === 'mal',
      { timeout: 5_000 },
      SETTINGS_STORAGE_KEY,
    );
    const saved = await page.evaluate(async (key: string) => (await chrome.storage.local.get(key))[key] as { entryService?: string } | undefined, SETTINGS_STORAGE_KEY);
    expect(saved?.entryService).toBe('mal');
    await click(page, 'settings-home');
    await click(page, 'back');
    await waitForHref(page, title, mal);
    expect(await attr(page, title, 'aria-label')).toBe(fr('entry.openAria', { title: 'Solo Leveling', service: 'MyAnimeList' }));
    // Le lien n'est qu'un lien : aucun message au service worker, aucun menu ouvert
    const before = (await trace(page)).messages.length;
    await page.$eval(title, (a) => a.addEventListener('click', (event) => event.preventDefault(), { once: true }));
    await page.locator(title).click();
    expect((await trace(page)).messages.length).toBe(before);
    expect(await page.$('[role="menu"]')).toBeNull();

    // AniList déconnecté : MyAnimeList seul, quel que soit le réglage ; le choix reste visible, désactivé et expliqué
    await setSetting(page, { entryService: 'anilist' });
    await page.evaluate(async (key: string) => chrome.storage.local.remove(key), STORAGE_KEYS.anilistToken);
    await waitForHref(page, title, mal);
    await click(page, 'gear');
    await openCategory(page, 'accounts');
    await page.waitForSelector(sel('logout-mal'));
    await page.waitForSelector(`${sel('entry-service-mal')}:disabled`);
    expect(await text(page, '[data-entry-unavailable]')).toBe(fr('settings.entry.unavailable'));
  });

  it('« Sur cette page » : titre et jaquette ouvrent la fiche, MyAnimeList avec le réglage', async () => {
    const page = await openPopup({ scenario: 'page' });
    const title = sel('page-entry');
    await page.waitForSelector(title);
    expect(await attr(page, title, 'href')).toBe('https://anilist.co/anime/146065');
    expect(await page.$eval(title, (a) => a.closest('section')?.querySelector('a[aria-hidden="true"]')?.getAttribute('href') ?? null)).toBe('https://anilist.co/anime/146065');

    await setSetting(page, { entryService: 'mal' });
    await waitForHref(page, title, 'https://myanimelist.net/anime/51179');
    expect(await attr(page, title, 'aria-label')).toBe(fr('entry.openAria', { title: 'Mushoku Tensei: Jobless Reincarnation Season 2', service: 'MyAnimeList' }));
    // Menu « ⋯ » de la carte › « Ouvrir la fiche › » : MyAnimeList (réglage) puis AniList
    await click(page, 'more-page');
    await click(page, 'site-page');
    await page.waitForSelector(sel('site-anilist-page'));
    expect(await attr(page, sel('site-anilist-page'), 'aria-label')).toBe(fr('page.openOn', { service: 'AniList' }));
    expect(await attr(page, sel('site-anilist-page'), 'href')).toBe('https://anilist.co/anime/146065');
    expect(await attr(page, sel('site-mal-page'), 'href')).toBe('https://myanimelist.net/anime/51179');
  });

  it('« Dernières synchros » : titre vers la fiche MyAnimeList quand elle est préférée et connue, AniList sinon', async () => {
    const page = await openPopup({ scenario: 'activity' });
    const dandadan = sel('recent-entry-cr:dandadan');
    const onePiece = sel('recent-entry-adn:op');
    await page.waitForSelector(dandadan);
    expect(await attr(page, dandadan, 'href')).toBe('https://anilist.co/anime/185660');

    await setSetting(page, { entryService: 'mal' });
    await waitForHref(page, dandadan, 'https://myanimelist.net/anime/60543');
    // Synchro enregistrée sans fiche MAL (version précédente) : repli sur AniList
    expect(await attr(page, onePiece, 'href')).toBe('https://anilist.co/anime/21');
  });

  it('Activité : « Suites annoncées » (3 lignes, puis « N autres ») ; × masque la suite et envoie UPDATE_SEQUELS « dismissed »', async () => {
    const page = await openPopup({ scenario: 'activity' });
    await click(page, 'rail-activity');
    await page.waitForSelector('[data-sequel="900001"]');
    expect(await page.$$eval('[data-sequel]', (rows) => rows.map((row) => row.getAttribute('data-sequel')))).toEqual(['900001', '900002', '900003']);
    expect(await page.$eval('[data-sequel="900001"]', (row) => row.textContent)).toContain('Frieren');
    expect(await text(page, sel('sequels-more'))).toBe(tpl('fr', 'sequel.more', 1));

    await click(page, 'sequel-dismiss-900001');
    // L'ouverture d'Activité a déjà marqué les suites comme vues : on cherche le message « dismissed »
    await page.waitForFunction(() => window.__e2e?.messages.some((m) => m.type === 'UPDATE_SEQUELS' && JSON.stringify(m.payload).includes('dismissed')) ?? false);
    expect((await sent(page, 'UPDATE_SEQUELS')).map((m) => m.payload)).toContainEqual({ ids: [900001], state: 'dismissed' });
    // Le stockage change : la ligne disparaît et la quatrième remonte
    await page.waitForSelector('[data-sequel="900001"]', { hidden: true });
    expect(await page.$$eval('[data-sequel]', (rows) => rows.map((row) => row.getAttribute('data-sequel')))).toEqual(['900002', '900003', '900004']);
  });

  it('UX-05 / UX-06 : état vide, astuce avec le vrai chemin « Réglages › Plateformes », cliquable', async () => {
    const page = await openPopup({ watching: 'empty' });
    await page.waitForSelector(sel('tip-settings'));
    expect(await text(page, '#sk-empty-title + p')).toBe(fr('watching.empty.text'));
    expect(await text(page, sel('tip-settings'))).toBe(`${fr('nav.settings')} › ${fr('settings.cat.platforms')}`);
    expect(await text(page, 'main aside p')).toContain('Netflix');

    await click(page, 'tip-settings');
    await page.waitForFunction((title: string) => document.querySelector('h1')?.textContent?.trim() === title, {}, fr('settings.cat.platforms'));
    expect(await shownScreen(page)).toBe(2);
  });

  it('état vide : une suggestion « Une idée ? » (fiche compacte) avec « Autre » et « Plus d’idées » ; démarrage à froid sans raison', async () => {
    const page = await openPopup({ watching: 'empty' });
    await page.waitForSelector('[data-empty-reco] [data-reco-item]');
    expect(await text(page, '[data-empty-reco] h3')).toBe(fr('reco.idea'));
    expect(await page.$('[data-empty-reco] [data-reco-why]')).not.toBeNull();
    const first = await text(page, '[data-empty-reco] [data-reco-item] a');
    await click(page, 'reco-another');
    await page.waitForFunction((title: string) => document.querySelector('[data-empty-reco] [data-reco-item] a')?.textContent?.trim() !== title, {}, first);
    expect(await text(page, sel('reco-more'))).toContain(fr('reco.more'));
    expect(await sent(page, 'GET_RECOMMENDATIONS')).toHaveLength(1);

    const cold = await openPopup({ watching: 'empty', reco: 'cold' });
    await cold.waitForSelector('[data-empty-reco] [data-reco-item]');
    expect(await cold.$('[data-empty-reco] [data-reco-why]')).toBeNull();
  });

  it('Mes séries vide : « Plus d’idées » ouvre Pour toi dans le popup, sans panneau', async () => {
    const page = await openPopup({ watching: 'empty', panel: 'chrome' });
    await page.waitForSelector(`[data-empty-reco] ${sel('reco-more')}`);
    await click(page, 'reco-more');
    await page.waitForFunction(() => document.querySelector('[data-focus="rail-foryou"]')?.getAttribute('aria-current') === 'page');
    expect(await shownScreen(page)).toBe(4);
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    expect((await trace(page)).sidePanelOpens ?? []).toEqual([]);
  });

  it('Pour toi : aucun GET_RECOMMENDATIONS avant l’ouverture, un seul ensuite ; titre et sous-titre ; Autre', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-foryou'));
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect(await sent(page, 'GET_RECOMMENDATIONS')).toHaveLength(0);
    await click(page, 'rail-foryou');
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    expect(await shownScreen(page)).toBe(4);
    expect(await text(page, '[data-screen-title] h1')).toBe(fr('reco.title'));
    expect(await text(page, '[data-screen-subtitle]')).toBe(fr('reco.basedOnScores'));
    const card = (): Promise<string> => text(page, '[data-screen="foryou"] [data-reco-item] a');
    const first = await card();
    await click(page, 'reco-another');
    await page.waitForFunction((title: string) => document.querySelector('[data-screen="foryou"] [data-reco-item] a')?.textContent?.trim() !== title, {}, first);
    // Ailleurs puis retour : le même contrôleur, aucune nouvelle demande
    await click(page, 'rail-watching');
    expect(await page.$('[data-screen-subtitle]')).toBeNull();
    await click(page, 'rail-foryou');
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    expect(await sent(page, 'GET_RECOMMENDATIONS')).toHaveLength(1);
  });

  it('filtre Films : la fiche est un film ; popup rouvert, filtre retenu', async () => {
    const page = await openPopup();
    await click(page, 'rail-foryou');
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    await click(page, 'reco-format-movies');
    await page.waitForFunction((title: string) => document.querySelector('[data-screen="foryou"] [data-reco-item] a')?.textContent?.trim() === title, {}, E2E_RECO_MOVIE_TITLE);
    expect(await attr(page, sel('reco-format-movies'), 'aria-checked')).toBe('true');
    // « Autre » : le seul film est tiré, plus rien dans ce filtre
    await click(page, 'reco-another');
    await page.waitForSelector(sel('reco-clear-filter'));
    expect(await text(page, '[data-screen="foryou"]')).toContain(fr('compare.filter.empty'));
    const saved = await page.evaluate(async () => (await chrome.storage.local.get('popupPrefs:sections'))['popupPrefs:sections']);
    expect(saved).toEqual({ recoFilter: { genre: null, format: 'movies' } });
    await click(page, 'reco-clear-filter');
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    expect(await attr(page, sel('reco-format-all'), 'aria-checked')).toBe('true');

    // Popup rouvert avec les préférences enregistrées
    const reopened = await openPopup({ recoFilter: 'movies' });
    await click(reopened, 'rail-foryou');
    await reopened.waitForSelector('[data-screen="foryou"] [data-reco-item]');
    expect(await text(reopened, '[data-screen="foryou"] [data-reco-item] a')).toBe(E2E_RECO_MOVIE_TITLE);
    expect(await attr(reopened, sel('reco-format-movies'), 'aria-checked')).toBe('true');
    expect(await sent(reopened, 'GET_RECOMMENDATIONS')).toHaveLength(1);
  });

  it('Agenda : aucun GET_AGENDA avant l’ouverture, une requête ensuite ; Semaine puis Annoncées ; ‹ › regroupés', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-agenda'));
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect(await sent(page, 'GET_AGENDA')).toHaveLength(0);
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    expect(await shownScreen(page)).toBe(5);
    expect(await text(page, '[data-screen-title] h1')).toBe(fr('panel.tab.agenda'));
    expect(await sent(page, 'GET_AGENDA')).toHaveLength(1);

    // Annoncées : les quatre suites de la démo et la série de la liste, groupées ; Semaine ramène la grille
    await click(page, 'agenda-view-announced');
    await page.waitForSelector('[data-screen="agenda"] [data-sequel-group]');
    const ids = await page.$$eval('[data-screen="agenda"] [data-sequel]', (rows) => rows.map((row) => row.getAttribute('data-sequel')).sort());
    expect(ids).toEqual(['900001', '900002', '900003', '900004', '900005']);
    await click(page, 'agenda-view-week');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');

    // ‹ en rafale : une seule requête, pour la semaine finale ; ailleurs puis retour : aucune requête de plus
    for (let i = 0; i < 3; i++) await click(page, 'agenda-prev');
    await pause(700);
    expect(await sent(page, 'GET_AGENDA')).toHaveLength(2);
    await click(page, 'rail-watching');
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    await pause(300);
    expect(await sent(page, 'GET_AGENDA')).toHaveLength(2);
  });

  it('Ajuster l’heure : enregistré, focus rendu au ⋯ de la série', async () => {
    const page = await openPopup();
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-focus^="agenda-menu-"]');
    // L'Agenda défile jusqu'à aujourd'hui : la première ligne de la semaine peut être cachée sous la navigation collante
    // (tout jour sauf le premier). On prend le « ⋯ » d'une ligne entièrement visible, quel que soit le jour du test.
    const menu = await page.waitForFunction(() => {
      const screen = document.querySelector('[data-screen="agenda"]');
      const nav = screen?.querySelector('[data-agenda-nav]')?.getBoundingClientRect().bottom ?? 0;
      const buttons = [...(screen?.querySelectorAll<HTMLElement>('[data-focus^="agenda-menu-"]') ?? [])];
      return buttons.find((b) => { const r = b.getBoundingClientRect(); return r.top >= nav && r.bottom <= innerHeight - 48; })?.dataset.focus ?? null;
    });
    await page.locator(sel(String(await menu.jsonValue()))).click();
    await page.locator('[data-focus^="agenda-adjust-"]').click();
    const field = '[data-focus^="agenda-offset-"]';
    await page.waitForSelector(field);
    const scheduleId = await page.$eval(field, (input) => (input instanceof HTMLElement ? (input.dataset.focus ?? '').replace('agenda-offset-', '') : ''));
    await page.focus(field);
    await page.$eval(field, (input) => {
      if (input instanceof HTMLInputElement) input.select();
    });
    await page.keyboard.type('90');
    await page.locator(sel(`agenda-save-${scheduleId}`)).click();
    await page.waitForFunction((f: string) => document.querySelector(f) === null, {}, field);
    expect(await focused(page)).toBe(`agenda-menu-${scheduleId}`);
    const offsets = await page.evaluate(async () => {
      const settings: unknown = (await chrome.storage.local.get('settings')).settings;
      return typeof settings === 'object' && settings !== null && 'seriesOffsets' in settings ? Object.values(settings.seriesOffsets as Record<string, { minutes: number }>).map((o) => o.minutes) : null;
    });
    expect(offsets).toEqual([90]);
  });

  it('Annoncées ne marque aucune suite comme vue (aucun UPDATE_SEQUELS « seen »), le point du rail sur Activité reste', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('rail-activity'));
    expect(await page.$(`${sel('rail-activity')} [data-rail-dot]`)).not.toBeNull();
    // Activité montée masquée à l'ouverture : aucune revérification (visible du popup)
    expect(await sent(page, 'CHECK_SHOWN_SEQUELS')).toHaveLength(0);
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    await click(page, 'agenda-view-announced');
    await page.waitForSelector('[data-screen="agenda"] [data-sequel="900001"]');
    await pause(500);
    expect((await sent(page, 'UPDATE_SEQUELS')).filter((m) => JSON.stringify(m.payload).includes('seen'))).toEqual([]);
    expect(await page.$(`${sel('rail-activity')} [data-rail-dot]`)).not.toBeNull();
    // La revérification des suites affichées, elle, part une fois
    expect(await sent(page, 'CHECK_SHOWN_SEQUELS')).toHaveLength(1);
    // Activité, elle, les marque vues
    await click(page, 'rail-activity');
    await page.waitForFunction(() => window.__e2e?.messages.some((m) => m.type === 'UPDATE_SEQUELS' && JSON.stringify(m.payload).includes('seen')) ?? false);
    // Activité affichée : sa propre revérification
    await waitForMessage(page, 'CHECK_SHOWN_SEQUELS', 2);
  });

  it('440 px : heure du Japon jamais tronquée ([data-agenda-jp] scrollWidth ≤ clientWidth)', async () => {
    const page = await openPopup();
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-jp]');
    const cells = await page.$$eval('[data-screen="agenda"] [data-agenda-jp]', (els) => els.map((el) => ({ scroll: el.scrollWidth, client: el.clientWidth })));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) expect(cell.scroll).toBeLessThanOrEqual(cell.client);
  });

  it('semaine vide : « Une idée ? » ouvre Pour toi', async () => {
    const page = await openPopup({ agenda: 'empty' });
    await click(page, 'rail-agenda');
    await page.waitForSelector(sel('agenda-discover'));
    await click(page, 'agenda-discover');
    await page.waitForFunction(() => document.querySelector('[data-focus="rail-foryou"]')?.getAttribute('aria-current') === 'page');
    expect(await shownScreen(page)).toBe(4);
    await page.waitForSelector('[data-screen="foryou"] [data-reco-item]');
  });

  it('496 × 545 : navigation collante sur toute la largeur de la colonne, dernier jour atteignable, barre d’état visible', async () => {
    const page = await openPopup();
    await page.setViewport({ width: 496, height: 545 });
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    // Défiler jusqu'en bas : la navigation reste collée en haut, sur toute la largeur utile de la colonne
    await page.$eval('main', (main) => {
      main.scrollTop = main.scrollHeight;
    });
    const box = await page.evaluate(() => {
      const main = document.querySelector('main');
      const nav = document.querySelector('[data-agenda-nav]');
      const days = [...document.querySelectorAll('[data-screen="agenda"] [data-agenda-day]')];
      const last = days.at(-1);
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      if (!main || !nav || !last) return null;
      const m = main.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      return {
        navLeft: n.left - m.left,
        navRight: m.left + main.clientWidth - n.right,
        navTop: n.top - m.top,
        lastBottomGap: m.bottom - last.getBoundingClientRect().bottom,
        horizontal: main.scrollWidth - main.clientWidth,
        footerInView: !!footer && footer.top >= 0 && footer.bottom <= window.innerHeight,
      };
    });
    expect(box).not.toBeNull();
    const { lastBottomGap, ...rest } = box ?? { lastBottomGap: -1 };
    expect(rest).toEqual({ navLeft: 0, navRight: 0, navTop: 0, horizontal: 0, footerInView: true });
    expect(lastBottomGap).toBeGreaterThanOrEqual(0);
  });

  it('maquette Agenda', async () => {
    // Captures pour la revue du propriétaire, seulement avec SYNCKAI_MOCKUP_DIR (aucun fichier écrit sinon)
    const dir = process.env.SYNCKAI_MOCKUP_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const page = await openPopup();
    await click(page, 'rail-agenda');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    await page.screenshot({ path: path.join(dir, 'agenda-week.png') });
    await click(page, 'agenda-view-announced');
    await page.waitForSelector('[data-screen="agenda"] [data-sequel-group]');
    await page.screenshot({ path: path.join(dir, 'agenda-announced.png') });
    await click(page, 'agenda-view-week');
    await page.waitForSelector('[data-screen="agenda"] [data-agenda-day]');
    await page.setViewport({ width: 496, height: 545 });
    await page.screenshot({ path: path.join(dir, 'agenda-week-zoom110.png') });
  });

  /** Barres de l'activité de Stats */
  const activityBars = (page: Page): Promise<number> => page.$$eval('[data-screen="stats"] [data-stats-block="activity"] [data-bar-columns] [data-bar]', (bars) => bars.length);

  it('Stats : aucune requête à l’ouverture si le profil a moins d’une heure ; période 7 j → 7 barres ; service MAL retenu au rouvrir, « Mes séries » inchangé', async () => {
    const page = await openPopup({ stats: 'both' });
    await page.waitForSelector(sel(`more-${SOLO}`));
    await click(page, 'rail-stats');
    await page.waitForSelector('[data-screen="stats"] [data-stats-block="decades"]');
    expect(await shownScreen(page)).toBe(6);
    expect(await text(page, '[data-screen-title] h1')).toBe(fr('nav.stats'));
    expect(await activityBars(page)).toBe(30);
    expect(await attr(page, sel('stats-service-anilist'), 'aria-checked')).toBe('true');
    // 7 j : sept barres, sans aucune lecture
    await click(page, 'stats-period-7d');
    await page.waitForFunction(() => document.querySelectorAll('[data-screen="stats"] [data-stats-block="activity"] [data-bar-columns] [data-bar]').length === 7);
    // MAL : statuts, moyenne et revisionnages, ni genres ni décennies ; choix enregistré dans les préférences du popup
    await click(page, 'stats-service-mal');
    await page.waitForSelector('[data-screen="stats"] [data-stats-block="rewatched"]');
    expect(await page.$('[data-screen="stats"] [data-stats-block="genres"]')).toBeNull();
    expect(await page.$('[data-screen="stats"] [data-stats-block="decades"]')).toBeNull();
    expect(await text(page, '[data-screen="stats"] [data-stats-block="rewatched"]')).toContain(tpl('fr', 'stats.rewatched', 14));
    const saved = await page.evaluate(async () => (await chrome.storage.local.get('popupPrefs:sections'))['popupPrefs:sections']);
    expect(saved).toEqual({ statsService: 'mal' });
    await pause(300);
    expect(await sent(page, 'GET_VIEWER')).toHaveLength(0);
    expect(await sent(page, 'GET_MAL_VIEWER')).toHaveLength(0);
    // « Mes séries » reste sur AniList (« Fiche ouverte par défaut » inchangé)
    await click(page, 'rail-watching');
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect((await sent(page, 'GET_WATCHING')).map((message) => JSON.stringify(message.payload))).not.toContain(JSON.stringify({ service: 'mal' }));
    const entryService = await page.evaluate(async () => {
      const settings: unknown = (await chrome.storage.local.get('settings')).settings;
      return typeof settings === 'object' && settings !== null && 'entryService' in settings ? settings.entryService : null;
    });
    expect(entryService).toBe('anilist');

    // Popup rouvert avec le choix enregistré : MAL d'emblée
    const reopened = await openPopup({ stats: 'both', statsService: 'mal' });
    await click(reopened, 'rail-stats');
    await reopened.waitForSelector('[data-screen="stats"] [data-stats-block="rewatched"]');
    expect(await attr(reopened, sel('stats-service-mal'), 'aria-checked')).toBe('true');
  });

  it('part d’un autre compte : aucune activité affichée', async () => {
    const page = await openPopup({ stats: 'foreign' });
    await click(page, 'rail-stats');
    await page.waitForSelector('[data-screen="stats"] [data-stats-block="statuses"]');
    expect(await text(page, '[data-screen="stats"] [data-activity-episodes]')).toBe(tpl('fr', 'accountMenu.week.value', 0));
    expect(await text(page, '[data-screen="stats"] [data-stats-block="activity"]')).toContain(fr('stats.activity.empty'));
    expect(await activityBars(page)).toBe(0);
    // MAL, même compte que la part : l'activité revient
    await click(page, 'stats-service-mal');
    await page.waitForFunction(() => document.querySelectorAll('[data-screen="stats"] [data-stats-block="activity"] [data-bar-columns] [data-bar]').length === 30);
  });

  it('496 × 545 : dernier bloc atteignable, barre d’état visible, pas de défilement horizontal', async () => {
    const page = await openPopup({ stats: 'both' });
    await page.setViewport({ width: 496, height: 545 });
    await click(page, 'rail-stats');
    await page.waitForSelector('[data-screen="stats"] [data-stats-block="decades"]');
    await page.$eval('main', (main) => {
      main.scrollTop = main.scrollHeight;
    });
    const box = await page.evaluate(() => {
      const main = document.querySelector('main');
      const last = document.querySelector('[data-screen="stats"] [data-stats-block="decades"]');
      const title = document.querySelector('[data-screen-title]')?.getBoundingClientRect();
      const footer = document.querySelector('footer')?.getBoundingClientRect();
      if (!main || !last) return null;
      const m = main.getBoundingClientRect();
      const blocks = [...document.querySelectorAll('[data-screen="stats"] [data-stats-block]')];
      return {
        lastBottomGap: Math.round(m.bottom - last.getBoundingClientRect().bottom),
        horizontal: main.scrollWidth - main.clientWidth,
        // Aucun bloc plus large que la colonne (libellés allemands, valeurs)
        overflowing: blocks.filter((block) => block.scrollWidth > block.clientWidth).map((block) => block.getAttribute('data-stats-block')),
        titleInView: !!title && title.top >= 0 && title.right <= window.innerWidth,
        footerInView: !!footer && footer.top >= 0 && footer.bottom <= window.innerHeight,
      };
    });
    expect(box).not.toBeNull();
    const { lastBottomGap, ...rest } = box ?? { lastBottomGap: -1 };
    expect(rest).toEqual({ horizontal: 0, overflowing: [], titleInView: true, footerInView: true });
    expect(lastBottomGap).toBeGreaterThanOrEqual(0);
  });

  it('maquette Stats', async () => {
    // Captures pour la revue du propriétaire, seulement avec SYNCKAI_MOCKUP_DIR (aucun fichier écrit sinon)
    const dir = process.env.SYNCKAI_MOCKUP_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const capture = async (params: FrameParams, file: string, last: string): Promise<Page> => {
      const page = await openPopup(params);
      await click(page, 'rail-stats');
      await page.waitForSelector(`[data-screen="stats"] [data-stats-block="${last}"]`);
      // Pointeur hors du rail (pas de bulle sur le contenu), rendu terminé
      await page.mouse.move(300, 300);
      await pause(300);
      await page.screenshot({ path: path.join(dir, file) });
      return page;
    };
    const anilist = await capture({ stats: 'both' }, 'stats-anilist.png', 'decades');
    await capture({ stats: 'mal' }, 'stats-mal.png', 'rewatched');
    await capture({ stats: 'empty' }, 'stats-empty.png', 'decades');
    await anilist.setViewport({ width: 496, height: 545 });
    await pause(300);
    await anilist.screenshot({ path: path.join(dir, 'stats-anilist-zoom110.png') });
    await anilist.$eval('main', (main) => {
      main.scrollTop = main.scrollHeight;
    });
    await pause(300);
    await anilist.screenshot({ path: path.join(dir, 'stats-anilist-zoom110-end.png') });
    // Page entière (contenu défilé compris) pour la comparaison avec la maquette
    await anilist.setViewport({ width: 496, height: 1600 });
    await pause(300);
    await anilist.screenshot({ path: path.join(dir, 'stats-anilist-full.png') });
  });

  it('« Mes séries » suit « Fiche ouverte par défaut » (Réglages › Comptes) : pas de sélecteur AniList / MAL', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    expect((await sent(page, 'GET_WATCHING')).map((m) => m.payload)).toEqual([{ service: 'anilist' }]);
    expect(await page.$('main [role="radiogroup"]')).toBeNull();
    expect(await attr(page, 'main ul[aria-label]', 'aria-label')).toContain('AniList');

    await setSetting(page, { entryService: 'mal' });
    await waitForMessage(page, 'GET_WATCHING', 2);
    expect((await sent(page, 'GET_WATCHING'))[1]?.payload).toEqual({ service: 'mal' });
    await page.waitForFunction(() => document.querySelector('main ul[aria-label]')?.getAttribute('aria-label')?.includes('MyAnimeList') === true);
  });

  it('tri : menu de choix exclusifs (focus sur le tri actif), « Titre (A → Z) » retrie la liste, l’enregistre et rend le focus au bouton', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel('sort-trigger'));
    await click(page, 'sort-trigger');
    await page.waitForSelector('[role="menu"] [role="menuitemradio"]');
    expect(await attr(page, sel('sort-trigger'), 'aria-expanded')).toBe('true');
    const options = await page.$$eval('[role="menu"] [role="menuitemradio"]', (els) => els.map((el) => [el.textContent?.trim(), el.getAttribute('aria-checked')]));
    expect(options).toEqual([
      [fr('watching.sort.nextEpisode'), 'true'],
      [fr('watching.sort.recent'), 'false'],
      [fr('watching.sort.title'), 'false'],
      [fr('watching.sort.remaining'), 'false'],
      [fr('watching.sort.time'), 'false'],
      [fr('watching.sort.status'), 'false'],
    ]);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-checked'))).toBe('true');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="menu"]', { hidden: true });
    expect(await focused(page)).toBe('sort-trigger');
    expect(await text(page, sel('sort-trigger'))).toBe(fr('watching.sort.title'));
    const titles = (await watchingRows(page)).map((r) => r.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
    expect(await page.evaluate(async () => (await chrome.storage.local.get('popupPrefs')).popupPrefs)).toEqual({ sort: 'title', dormantOpen: false });

    // Échap ferme sans rien changer
    await click(page, 'sort-trigger');
    await page.waitForSelector('[role="menu"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { hidden: true });
    expect(await focused(page)).toBe('sort-trigger');
  });

  /** Groupes du tri « État » dans l'ordre affiché : en-tête (« En diffusion · 2 ») et titres des séries */
  async function statusGroups(page: Page): Promise<{ heading: string; titles: string[] }[]> {
    return page.$$eval('main [data-status-groups] section', (sections) =>
      sections.map((section) => ({
        heading: section.querySelector('h3')?.textContent?.trim() ?? '',
        titles: [...section.querySelectorAll('[data-series-row] [data-series-title]')].map((el) => el.getAttribute('title') ?? ''),
      })),
    );
  }

  async function pickSort(page: Page, label: string): Promise<void> {
    await page.waitForSelector(sel('sort-trigger'));
    await click(page, 'sort-trigger');
    await page.waitForSelector('[role="menu"] [role="menuitemradio"]');
    await page.$$eval('[role="menu"] [role="menuitemradio"]', (els, wanted) => (els.find((el) => el.textContent?.trim() === wanted) as HTMLElement | undefined)?.click(), label);
    await page.waitForSelector('[role="menu"]', { hidden: true });
  }

  it('sort « État » shows headers « EN DIFFUSION · 2 »…, the dormant group stays last, the Resume series is not repeated', async () => {
    const page = await openPopup({ dormant: 'on' });
    await page.waitForSelector(sel('dormant-toggle'));
    await pickSort(page, fr('watching.sort.status'));
    await page.waitForSelector('main [data-status-groups]');
    expect(await text(page, sel('sort-trigger'))).toBe(fr('watching.sort.status'));
    // Dandadan (« Reprendre ») hors des groupes ; Frieren, Solo Leveling et Kaiju No. 8 en sommeil
    expect(await statusGroups(page)).toEqual([{ heading: `${fr('watching.statusGroup.airing')} · 2`, titles: ['Spy x Family', 'One Piece'] }]);
    expect(await page.$eval('main [data-status-groups] h3', (el) => getComputedStyle(el).textTransform)).toBe('uppercase');
    expect((await watchingRows(page)).map((row) => row.title)).not.toContain('Dandadan');
    expect(await page.$('[data-resume-card]')).not.toBeNull();
    // Groupe « En sommeil » après le dernier groupe d'état
    expect(await page.$eval('main [data-status-groups]', (groups) => {
      const dormant = document.querySelector('[data-dormant-group]');
      return dormant !== null && (groups.compareDocumentPosition(dormant) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    })).toBe(true);
    expect(await attr(page, 'main [data-status-groups]', 'aria-label')).toBe(fr('watching.listAria', { service: 'AniList', sort: fr('watching.sortAria.status') }));
    expect(await page.evaluate(async () => (await chrome.storage.local.get('popupPrefs')).popupPrefs)).toEqual({ sort: 'status', dormantOpen: false });

    // Un statut par série : en diffusion, à venir, terminée, à l'arrêt (en pause et annulée ensemble)
    const mixed = await openPopup({ airing: 'mixed' });
    await pickSort(mixed, fr('watching.sort.status'));
    await mixed.waitForSelector('main [data-status-groups]');
    expect(await statusGroups(mixed)).toEqual([
      { heading: `${fr('watching.statusGroup.airing')} · 1`, titles: ['One Piece'] },
      { heading: `${fr('watching.statusGroup.upcoming')} · 1`, titles: ['Spy x Family'] },
      { heading: `${fr('watching.statusGroup.finished')} · 1`, titles: ['Frieren'] },
      { heading: `${fr('watching.statusGroup.stopped')} · 2`, titles: ['Solo Leveling', 'Kaiju No. 8'] },
    ]);
  });

  it('série exclue : pastille « Exclue » sur la ligne, − seul (pas de +)', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`${SOLO}-plus`));
    await page.evaluate(async () => {
      await chrome.storage.local.set({ excludedSeries: [{ id: 'e2e', platformKey: null, mediaId: 176496, label: 'Solo Leveling', excludedAt: Date.now() }] });
    });
    await page.waitForSelector(`[data-series-row="${SOLO}"] [data-series-tag]`);
    expect(await text(page, `[data-series-row="${SOLO}"] [data-series-tag]`)).toBe(fr('common.excluded'));
    expect(await page.$(sel(`${SOLO}-plus`))).toBeNull();
    expect(await page.$(sel(`${SOLO}-minus`))).not.toBeNull();
  });

  it('six séries couvrant chaque statut : paires pastille de statut / pastille de sortie attendues', async () => {
    const page = await openPopup({ airing: 'mixed' });
    await page.waitForSelector(sel(`${SOLO}-plus`));
        const line = (key: string): Promise<{ status: string | null; chip: string | null; chipIcon: string | null }> =>
      page.$eval(`[data-series-row="${key}"]`, (_, k) => {
        const root = document.querySelector(`[data-series-row="${k}"]`) ?? document.body;
        return {
          status: root.querySelector('[data-series-status] [data-status-text]')?.textContent?.trim() ?? null,
          chip: root.querySelector('[data-series-chip]')?.textContent?.trim() ?? null,
          chipIcon: root.querySelector('[data-series-chip] svg')?.getAttribute('aria-hidden') ?? null,
        };
      }, key);
    // Solo Leveling : en pause sans date : la pastille remplace « Date inconnue »
    expect(await line(SOLO)).toEqual({ status: null, chip: fr('page.airing.HIATUS'), chipIcon: 'true' });
    // Frieren : terminée, 2 épisodes à voir : « Ép. 27 disponible » reste, pas de pastille
    const frieren = await line('154587:52991');
    expect(frieren.chip).toBeNull();
    expect(frieren.status).toContain('27');
    // Kaiju No. 8 : annulée et à jour : plus de « Série terminée »
    expect(await line('178754:59177')).toEqual({ status: null, chip: fr('page.airing.CANCELLED'), chipIcon: 'true' });
    // Spy x Family : pas encore sortie sans date
    expect(await line('177937:59027')).toEqual({ status: null, chip: fr('page.airing.NOT_YET_RELEASED'), chipIcon: 'true' });
    // One Piece : en diffusion : prochaine sortie et pastille « En diffusion » (mint)
    const onePiece = await line('21:21');
    expect(onePiece.chip).toBe(fr('page.airing.RELEASING'));
    expect(onePiece.status).not.toBeNull();
    expect(await page.$eval('[data-series-row="21:21"] [data-series-chip]', (el) => el.getAttribute('data-tone'))).toBe('ok');
    // Dandadan (« Reprendre ») : même pastille ; quatre lignes + la carte, Frieren sans pastille
    expect(await page.$$eval('[data-series-chip]', (chips) => chips.map((c) => c.getAttribute('data-tone')).sort())).toEqual(['error', 'muted', 'ok', 'ok', 'warn']);
  });

  it('avec « Exclue », la pastille de statut se tronque et garde son infobulle', async () => {
    const page = await openPopup({ airing: 'mixed' });
    await page.waitForSelector(sel(`${SOLO}-plus`));
    await page.evaluate(async () => {
      await chrome.storage.local.set({ excludedSeries: [{ id: 'e2e', platformKey: null, mediaId: 176496, label: 'Solo Leveling', excludedAt: Date.now() }] });
    });
    const row = `[data-series-row="${SOLO}"]`;
    await page.waitForSelector(`${row} [data-series-tag]`);
    const state = await page.$eval(row, (el) => {
      const chip = el.querySelector<HTMLElement>('[data-series-chip]');
      const tag = el.querySelector<HTMLElement>('[data-series-tag]');
      const line = el.querySelector<HTMLElement>('[data-series-status]');
      return { title: chip?.getAttribute('title') ?? null, truncates: chip?.querySelector('.truncate') !== null, tagWidth: tag?.getBoundingClientRect().width ?? 0, tagRight: tag?.getBoundingClientRect().right ?? 0, lineRight: line?.getBoundingClientRect().right ?? 0 };
    });
    expect(state.title).toBe(fr('page.airing.HIATUS'));
    expect(state.truncates).toBe(true);
    expect(state.tagWidth).toBeGreaterThan(0);
    expect(state.tagRight).toBeLessThanOrEqual(state.lineRight + 1);
  });

  it('temps restant : total « ≈ 24 h à rattraper · 5 séries » sous « Mes séries » (séries avec une valeur seulement, « Reprendre » comprise), valeur des lignes ; masqué sans aucune valeur', async () => {
    const page = await openPopup({ remaining: 'backlog' });
    await page.waitForSelector('[data-remaining-total]');
    // Dandadan (« Reprendre ») 4 + Solo Leveling 3 + Frieren 27 + Kaiju No. 8 4 + One Piece 22 épisodes × 24 min = 24 h ;
    // Spy x Family à jour : sans valeur
    expect(await text(page, '[data-remaining-total]')).toBe('≈ 24 h à rattraper · 5 séries');
    const value = (key: string, part: string): Promise<string | null> =>
      page.$eval(`[data-series-row="${key}"]`, (row, p) => {
        const el = row.querySelector('[data-series-remaining]');
        return el === null ? null : p === 'title' ? el.getAttribute('title') : (el.querySelector(p)?.textContent ?? null);
      }, part);
    const FRIEREN = '154587:52991';
    expect(await value(FRIEREN, '[data-remaining-text]')).toBe('≈ 11 h');
    expect(await value(FRIEREN, '.sr-only')).toBe('Environ 11 heures pour finir');
    expect(await value(FRIEREN, 'title')).toBe('27 épisodes × 24 min');
    expect(await value('177937:59027', 'title')).toBeNull();
    // À 496 px, la valeur tient sur la ligne du stepper (pas rejetée sur la ligne rognée)
    const fits = await page.$eval(`[data-series-row="${FRIEREN}"] [data-series-remaining]`, (el) => {
      const line = el.parentElement?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return line !== undefined && box.top >= line.top && box.bottom <= line.bottom && box.width > 0;
    });
    expect(fits).toBe(true);

    const unknown = await openPopup({ remaining: 'unknown' });
    await unknown.waitForSelector(sel(`more-${SOLO}`));
    expect(await unknown.$('[data-remaining-total]')).toBeNull();
    expect(await unknown.$('[data-series-remaining]')).toBeNull();
  });

  it('accueil sans compte : pas d’onglets, boutons de connexion, étapes ; erreur de connexion sous le bouton', async () => {
    const page = await openPopup({ accounts: 'none', login: 'error' });
    await page.waitForSelector(sel('connect-anilist'));
    expect(await shownScreen(page)).toBe(3);
    expect(await page.$('[role="tablist"]')).toBeNull();
    // Rail sans sections (Kai et Réglages seulement), pas de titre d'écran
    expect(await page.$('nav [data-focus^="rail-"]')).toBeNull();
    expect(await page.$(sel('gear'))).not.toBeNull();
    expect(await page.$('[data-screen-title]')).toBeNull();
    expect(await text(page, sel('connect-anilist'))).toBe(fr('common.connectService', { service: 'AniList' }));
    expect(await text(page, sel('connect-mal'))).toBe(fr('common.connectService', { service: 'MyAnimeList' }));
    expect(await page.$$eval('main ol li', (items) => items.map((li) => li.textContent?.trim()))).toEqual([fr('onboarding.step1'), fr('onboarding.step2'), fr('onboarding.step3')]);
    expect(await text(page, sel('tip-settings'))).toBe(`${fr('nav.settings')} › ${fr('settings.cat.platforms')}`);

    await click(page, 'connect-anilist');
    await waitForMessage(page, 'LOGIN_ANILIST');
    await page.waitForSelector('[data-alert]');
    expect(await text(page, '[data-alert]')).toBe(fr('auth.cancelled'));
  });

  it('accueil : connexion en cours (bouton occupé, clic ignoré) ; session expirée : « Reconnecter AniList »', async () => {
    const pending = await openPopup({ accounts: 'none', login: 'pending' });
    await click(pending, 'connect-mal');
    await waitForMessage(pending, 'LOGIN_MAL');
    await pending.waitForFunction(() => document.querySelector('[data-focus="connect-mal"]')?.getAttribute('aria-busy') === 'true');
    expect(await text(pending, sel('connect-mal'))).toBe(fr('common.connecting'));
    await click(pending, 'connect-mal');
    expect(await sent(pending, 'LOGIN_MAL')).toHaveLength(1);

    const expired = await openPopup({ accounts: 'expired' });
    await expired.waitForSelector(sel('connect-anilist'));
    await expired.waitForFunction((label: string) => document.querySelector('[data-focus="connect-anilist"]')?.textContent?.includes(label) === true, {}, fr('common.reconnectService', { service: 'AniList' }));
    expect(await text(expired, sel('connect-anilist'))).toContain(fr('common.sessionExpired'));
  });
});

// ─── « Mes séries » › En sommeil ───────────────────────────────────────────

describe('popup › séries en sommeil (bout en bout)', () => {
  const FRIEREN = '154587:52991';
  const SOLO_ROW = '176496:58567';
  const KAIJU = '178754:59177';

  /** Séries du groupe, dans l'ordre affiché, avec leur ligne 2 */
  async function dormantRows(page: Page): Promise<{ key: string; title: string; line: string }[]> {
    return page.$$eval('[data-dormant-row]', (items) =>
      items.map((li) => ({
        key: li.getAttribute('data-dormant-row') ?? '',
        title: li.querySelector('[data-series-title]')?.getAttribute('title') ?? '',
        line: li.querySelector('[data-status-text]')?.textContent?.trim() ?? '',
      })),
    );
  }

  async function openGroup(): Promise<Page> {
    const page = await openPopup({ dormant: 'on' });
    await page.waitForSelector(sel('dormant-toggle'));
    await click(page, 'dormant-toggle');
    await page.waitForSelector('[data-dormant-body]:not([hidden])');
    return page;
  }

  it('group collapsed by default, opens, Pause shows « … mise en pause · Annuler », Annuler restores', async () => {
    const page = await openPopup({ dormant: 'on' });
    await page.waitForSelector(sel('dormant-toggle'));
    // Replié : en-tête (nom, nombre, seuil), séries hors de la liste principale
    expect(await attr(page, sel('dormant-toggle'), 'aria-expanded')).toBe('false');
    expect(await page.$('[data-dormant-body][hidden]')).not.toBeNull();
    expect(await text(page, '[data-dormant-count]')).toBe('3');
    expect(await text(page, sel('dormant-toggle'))).toContain(fr('watching.dormant.subtitle', { days: 30 }));
    const main = (await watchingRows(page)).map((row) => row.title);
    expect(main).not.toContain('Frieren');
    expect(main).not.toContain('Kaiju No. 8');

    // Déplié (préférence enregistrée) : la plus longtemps inactive d'abord, « Ép. x / y · vu il y a … »
    await click(page, 'dormant-toggle');
    await page.waitForSelector('[data-dormant-body]:not([hidden])');
    expect(await page.evaluate(async () => ((await chrome.storage.local.get('popupPrefs')).popupPrefs as { dormantOpen?: boolean } | undefined)?.dormantOpen)).toBe(true);
    expect(await dormantRows(page)).toEqual([
      { key: FRIEREN, title: 'Frieren', line: 'Ép. 26 / 28 · vu il y a 2 mois' },
      { key: SOLO_ROW, title: 'Solo Leveling', line: 'Ép. 2 / 13 · vu il y a 7 semaines' },
      { key: KAIJU, title: 'Kaiju No. 8', line: 'Ép. 2 / 11 · vu il y a 5 semaines' },
    ]);

    // Pause : sans confirmation, une tâche d'une série dans le service worker (seuls les services où elle est encore en cours)
    await click(page, `dormant-pause-${FRIEREN}`);
    expect((await waitForMessage(page, 'START_DORMANT_JOB')).payload).toMatchObject({ service: 'anilist', status: 'PAUSED', entries: [{ mediaId: 154587 }] });
    await page.waitForSelector(sel('watching-undo'));
    expect(await text(page, '[data-watching-notice]')).toBe(`${fr('watching.dormant.paused', { title: 'Frieren' })}${fr('watching.dormant.undo')}`);
    expect(await text(page, '[data-watching-notice] span.min-w-0')).toBe('Frieren mise en pause');
    // Le focus arrive un tick après le bandeau (after-render, setTimeout 0)
    await page.waitForFunction((key: string) => document.activeElement?.getAttribute('data-focus') === key, {}, 'watching-undo');
    expect((await dormantRows(page)).map((row) => row.title)).toEqual(['Solo Leveling', 'Kaiju No. 8']);

    // Annuler : CURRENT sur les services écrits, la série revient dans la liste principale (active pour un seuil)
    await click(page, 'watching-undo');
    expect((await waitForMessage(page, 'UNDO_DORMANT_JOB')).payload).toMatchObject({ startedAt: expect.any(Number) as unknown });
    await page.waitForFunction((label: string) => document.querySelector('[data-watching-notice]')?.textContent?.includes(label) === true, {}, 'Frieren remise en cours');
    expect(await page.$(sel('watching-undo'))).toBeNull();
    await page.waitForFunction(() => [...document.querySelectorAll('main [data-series-row] [data-series-title]')].some((el) => el.getAttribute('title') === 'Frieren'));
    // Le bouton cliqué a disparu avec son bandeau : focus au titre de la série remise en cours, jamais sur <body>
    await page.waitForFunction((key: string) => document.activeElement?.getAttribute('data-focus') === key, {}, `title-${FRIEREN}`);
    expect((await dormantRows(page)).map((row) => row.title)).toEqual(['Solo Leveling', 'Kaiju No. 8']);
  });

  it('« Tout mettre en pause » asks for confirmation (focus on « Non », Échap cancels), then one job of the service worker for the series', async () => {
    const page = await openGroup();
    await click(page, 'dormant-pause-all');
    await page.waitForSelector('[data-inline-confirm]');
    expect(await focused(page)).toBe('confirm-no-dormant-pause-all');
    expect(await text(page, '[data-inline-confirm]')).toContain('Mettre 3 séries en pause ?');
    expect(await text(page, '[data-inline-confirm]')).toContain('Sur AniList et MyAnimeList. Tu pourras annuler juste après.');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-inline-confirm]', { hidden: true });
    expect(await focused(page)).toBe('dormant-pause-all');
    expect(await sent(page, 'START_DORMANT_JOB')).toHaveLength(0);

    await click(page, 'dormant-pause-all');
    await click(page, 'confirm-yes-dormant-pause-all');
    // Un seul message : le service worker écrit les séries une à une (tâche de fond, POP-05), le popup ne lit que la tâche
    const started = (await waitForMessage(page, 'START_DORMANT_JOB')).payload as { service: string; entries: { mediaId: number }[] };
    expect({ service: started.service, ids: started.entries.map((e) => e.mediaId) }).toEqual({ service: 'anilist', ids: [154587, 176496, 178754] });
    await page.waitForSelector(sel('watching-undo'));
    expect(await sent(page, 'SET_LIST_STATUS')).toHaveLength(0);
    expect(await text(page, '[data-watching-notice] span.min-w-0')).toBe('3 séries mises en pause');
    // Plus de série en sommeil : plus de groupe
    expect(await page.$('[data-dormant-group]')).toBeNull();
  });

  it('lot rythmé : le focus parti dans l’éditeur de commentaire pendant « Tout mettre en pause », puis pendant « Annuler », y reste à la fin', async () => {
    const SPY = '177937:59027';
    const input = sel(`notes-${SPY}-input`);
    const page = await openPopup({ dormant: 'on', pace: 'slow' });
    await page.waitForSelector(sel('dormant-toggle'));
    await click(page, 'dormant-toggle');
    await page.waitForSelector('[data-dormant-body]:not([hidden])');
    const noticeSays = (label: string): Promise<unknown> => page.waitForFunction((l: string) => document.querySelector('[data-watching-notice]')?.textContent?.includes(l) === true, {}, label);
    // Le focus de fin de lot serait posé un tick après le bandeau (after-render, setTimeout 0) : on lui en laisse le temps
    const settle = (): Promise<unknown> => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));

    // Lot lancé (une série par seconde), éditeur ouvert dans la liste principale pendant qu'il tourne
    await click(page, 'dormant-pause-all');
    await click(page, 'confirm-yes-dormant-pause-all');
    await waitForMessage(page, 'START_DORMANT_JOB');
    await click(page, `more-${SPY}`);
    await click(page, `notes-${SPY}`);
    await page.waitForFunction((s: string) => document.activeElement === document.querySelector(s), {}, input);
    expect(await page.$(`${sel('dormant-pause-all')}[aria-busy="true"]`)).not.toBeNull();
    await noticeSays('3 séries mises en pause');
    await settle();
    // Jamais sur « Annuler » : Espace ou Entrée tapé dans l'éditeur annulerait tout le lot
    expect(await focused(page)).toBe(`notes-${SPY}-input`);

    // « Annuler » (rythmé aussi), focus rendu à l'éditeur pendant qu'il tourne : jamais tiré vers un titre remis en cours
    await click(page, 'watching-undo');
    await waitForMessage(page, 'UNDO_DORMANT_JOB');
    await page.focus(input);
    expect(await page.$(`${sel('watching-undo')}[aria-busy="true"]`)).not.toBeNull();
    await noticeSays('3 séries remises en cours');
    await settle();
    expect(await focused(page)).toBe(`notes-${SPY}-input`);
  });

  it('Abandonner : confirmation en ligne (focus sur « Non »), puis DROPPED depuis CURRENT ; Garder : la série retourne dans la liste', async () => {
    const page = await openGroup();
    await click(page, `dormant-drop-${KAIJU}`);
    await page.waitForSelector(`[data-dormant-row="${KAIJU}"] [data-inline-confirm]`);
    expect(await focused(page)).toBe(`confirm-no-${KAIJU}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-inline-confirm]', { hidden: true });
    expect(await focused(page)).toBe(`dormant-drop-${KAIJU}`);
    await click(page, `dormant-drop-${KAIJU}`);
    await click(page, `confirm-yes-${KAIJU}`);
    expect((await waitForMessage(page, 'START_DORMANT_JOB')).payload).toMatchObject({ status: 'DROPPED', entries: [{ mediaId: 178754 }] });
    await page.waitForFunction((label: string) => document.querySelector('[data-watching-notice]')?.textContent?.includes(label) === true, {}, 'Kaiju No. 8 abandonnée');

    // Le « Annuler » de l'abandon est encore affiché : « Garder » ne doit jamais y porter le focus (Entrée annulerait Kaiju)
    expect(await page.$(sel('watching-undo'))).not.toBeNull();
    await click(page, `dormant-keep-${SOLO_ROW}`);
    await page.waitForFunction(() => [...document.querySelectorAll('main [data-series-row] [data-series-title]')].some((el) => el.getAttribute('title') === 'Solo Leveling'));
    await page.waitForFunction((key: string) => document.activeElement?.getAttribute('data-focus') === key, {}, `dormant-keep-${FRIEREN}`);
    expect(await focused(page)).not.toBe('watching-undo');
    expect((await dormantRows(page)).map((row) => row.title)).toEqual(['Frieren']);
    // Marque écrite sous le verrou du stockage, juste après l'affichage
    await page.waitForFunction(async (key: string) => (await chrome.storage.local.get(key))[key] !== undefined, {}, STORAGE_KEYS.watchingKeptDormant);
    const kept = await page.evaluate(async (key: string) => (await chrome.storage.local.get(key))[key] as Record<string, { marks: Record<string, unknown> }> | undefined, STORAGE_KEYS.watchingKeptDormant);
    expect(Object.keys(kept?.anilist?.marks ?? {})).toEqual(['176496']);
    // « Garder » n'écrit rien sur les services
    expect(await sent(page, 'START_DORMANT_JOB')).toHaveLength(1);
  });

  it('« Seuil : 30 jours » opens Settings › Display', async () => {
    const page = await openGroup();
    expect(await text(page, sel('dormant-threshold'))).toBe('Seuil : 30 jours');
    await click(page, 'dormant-threshold');
    await page.waitForSelector(sel('dormant-30'));
    expect(await shownScreen(page)).toBe(2);
    expect(await text(page, '#sk-settings-title')).toBe(fr('settings.cat.display'));
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-focus') === 'dormant-30');
    expect(await focused(page)).toBe('dormant-30');
  });

  it('sans statut de liste connu (cache 2.4.x) : aucun groupe', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO_ROW}`));
    expect(await page.$('[data-dormant-group]')).toBeNull();
  });
});

// ─── Activité ─────────────────────────────────────────────────────────────

describe('popup › Activité (bout en bout)', () => {
  const REVIEW_KEY = 'crunchyroll:DEMO-Kaiju8:S2';
  const NOW = Date.now();
  const episode = (title: string, number: number) => ({
    platform: 'crunchyroll',
    episodeId: `DEMO${number}`,
    seriesId: `DEMO-${title}`,
    seriesSlug: title.toLowerCase(),
    animeTitle: title,
    seasonNumber: 1,
    seasonTitle: null,
    seasonEpisodeNumber: number,
    displayedEpisodeNumber: number,
    episodeTitle: null,
    url: 'https://www.crunchyroll.com/watch/demo',
  });

  /** Écrit dans le stockage (comme le service worker) : les contrôleurs suivent storage.onChanged */
  async function seed(page: Page, values: Record<string, unknown>): Promise<void> {
    await page.evaluate(async (v: Record<string, unknown>) => chrome.storage.local.set(v), values);
  }

  async function openActivity(): Promise<Page> {
    const page = await openPopup({ scenario: 'activity' });
    await click(page, 'rail-activity');
    await page.waitForSelector(`[data-review="${REVIEW_KEY}"]`);
    return page;
  }

  it('« À vérifier » : suggestion cochée, autre fiche choisie, « Confirmer » envoie RESOLVE_REVIEW ; résultat, « Fermer », état vide', async () => {
    const page = await openActivity();
    expect(await attr(page, sel('rail-activity'), 'aria-label')).toBe(tl('fr', 'nav.activityPending_one', { count: 1 }));
    expect(await text(page, '#sk-review-title')).toBe(`${fr('inline.toCheck')} · 1`);
    expect(await attr(page, sel(`cand-${REVIEW_KEY}-178754`), 'aria-pressed')).toBe('true');
    await click(page, `cand-${REVIEW_KEY}-153288`);
    await page.waitForSelector(`${sel(`cand-${REVIEW_KEY}-153288`)}[aria-pressed="true"]`);
    await click(page, `review-confirm-${REVIEW_KEY}`);
    expect((await waitForMessage(page, 'RESOLVE_REVIEW')).payload).toEqual({ key: REVIEW_KEY, mediaId: 153288, progress: 5 });
    // Vérification retirée du stockage : la carte reste le temps de lire le résultat, focus sur « Fermer »
    await page.waitForSelector(sel(`review-close-${REVIEW_KEY}`));
    expect(await text(page, '[data-review-feedback]')).toContain('Kaiju No. 8 Season 2');
    await click(page, `review-close-${REVIEW_KEY}`);
    await page.waitForSelector('[data-review-empty]');
    expect(await text(page, '[data-review-empty]')).toBe(fr('review.empty'));
    expect(await focused(page)).toBe('review-title');
    expect(await attr(page, sel('rail-activity'), 'aria-label')).toBe(fr('nav.activity'));
  });

  it('« À vérifier » : recherche (fiches déjà proposées retirées), « Ne plus synchroniser » exclut la série et retire la carte', async () => {
    const page = await openActivity();
    await page.locator(sel(`review-search-${REVIEW_KEY}`)).fill('Kaiju');
    await page.keyboard.press('Enter');
    expect((await waitForMessage(page, 'SEARCH_ANIME')).payload).toEqual({ query: 'Kaiju' });
    await page.waitForFunction((label: string) => document.querySelector('main article')?.textContent?.includes(label) === true, {}, fr('review.results', { count: 0 }));
    await click(page, `review-exclude-${REVIEW_KEY}`);
    await page.waitForSelector('[data-review-empty]');
    const stored = await page.evaluate(async () => (await chrome.storage.local.get('excludedSeries')).excludedSeries);
    expect(stored).toEqual([expect.objectContaining({ label: 'Kaiju No. 8', mediaId: null })]);
  });

  it('« Échec » et « En attente » : sections distinctes, « Réessayer » envoie RETRY_QUEUED, la synchro quitte la file, bandeau du résultat', async () => {
    const page = await openActivity();
    await seed(page, {
      syncQueue: [
        { id: 'crunchyroll:DEMO4', episode: episode('Dandadan', 4), services: ['mal'], attempts: 6, status: 'failed', nextAttemptAt: NOW, firstFailedAt: NOW - 3_600_000, lastError: 'MyAnimeList ne répond pas.' },
        { id: 'crunchyroll:DEMO7', episode: episode('Frieren', 7), services: null, attempts: 1, status: 'pending', nextAttemptAt: NOW + 300_000, firstFailedAt: NOW - 60_000, lastError: 'AniList est injoignable.' },
      ],
    });
    await page.waitForSelector(sel('queue-retry-crunchyroll:DEMO4'));
    const titles = await page.$$eval('[data-activity] h2', (list) => list.map((h) => h.textContent?.trim() ?? ''));
    expect(titles.slice(0, 2)).toEqual([`${fr('queue.failedHeading')} · 1`, `${fr('queue.pendingHeading')} · 1`]);
    // Pastille : vérification + synchro abandonnée (pas celle en attente)
    expect(await attr(page, sel('rail-activity'), 'aria-label')).toBe(tl('fr', 'nav.activityPending_other', { count: 2 }));
    await click(page, 'queue-retry-crunchyroll:DEMO4');
    expect((await waitForMessage(page, 'RETRY_QUEUED')).payload).toEqual({ id: 'crunchyroll:DEMO4' });
    await page.waitForSelector(sel('queue-retry-crunchyroll:DEMO4'), { hidden: true });
    expect(await text(page, '[data-feedback="success"]')).toContain('Kaiju No. 8');
    expect(await page.$(sel('queue-retry-crunchyroll:DEMO7'))).not.toBeNull();
  });

  it('« À noter » : 10 étoiles au clavier, Entrée envoie RATE_MEDIA (note sur 10), la carte part, bandeau « Note … enregistrée »', async () => {
    const page = await openActivity();
    await seed(page, { pendingRatings: [{ id: 'anilist:154587', mediaId: 154587, malId: 52991, title: 'Frieren', coverUrl: null, completedAt: NOW - 7_200_000 }] });
    const slider = sel('rate-anilist:154587');
    await page.waitForSelector(slider);
    expect(await page.$$eval(`${slider} [data-star]`, (stars) => stars.length)).toBe(10);
    await page.focus(slider);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    expect((await waitForMessage(page, 'RATE_MEDIA')).payload).toEqual({ media: { mediaId: 154587, malId: 52991, title: 'Frieren' }, score: 9.5, fromCard: true });
    await page.waitForSelector(slider, { hidden: true });
    expect(await text(page, '[data-feedback="success"]')).toContain('Frieren');
  });

  it('« Dernières synchros » : « Corriger » envoie REOPEN_REVIEW ; ⊘ exclut la série (pastille « Exclue »)', async () => {
    const page = await openActivity();
    await click(page, 'correct-cr:dandadan');
    expect((await waitForMessage(page, 'REOPEN_REVIEW')).payload).toEqual({ key: 'cr:dandadan' });
    await click(page, 'exclude-cr:solo');
    await page.waitForSelector('[data-recent="cr:solo"] [data-recent-excluded]');
    expect(await text(page, '[data-recent="cr:solo"] [data-recent-excluded]')).toBe(fr('common.excluded'));
  });
});

// ─── « Sur cette page » › Amis AniList ─────────────────────────────────────

describe('popup › amis AniList (bout en bout)', () => {
  const card = '[data-page-card]';
  const summary = `${card} [data-friends-summary]`;
  const section = `${card} [data-friends-section]`;

  it('résumé « 7 amis · ★ 8,6 » : une demande pour la fiche affichée, puis le clic ouvre les détails sur la partie des amis', async () => {
    const page = await openPopup({ scenario: 'page', friends: 'on' });
    await page.waitForSelector(summary);
    expect(await text(page, summary)).toMatch(new RegExp(`${tpl('fr', 'friends.summary', 7)} · ★ 8,6`));
    // Trois avatars au plus dans la ligne de résumé
    expect(await page.$$eval(`${summary} [data-friend-avatar]`, (els) => els.length)).toBe(3);
    expect((await sent(page, 'GET_ANILIST_FRIENDS')).map((m) => m.payload)).toEqual([{ mediaId: 146065 }]);
    const details = `${card} [data-focus="page-details"]`;
    expect(await attr(page, details, 'aria-expanded')).toBe('false');
    expect(await page.$(section)).toBeNull();

    await page.locator(summary).click();
    expect(await attr(page, details, 'aria-expanded')).toBe('true');
    await page.waitForSelector(section);
    // Dernière partie des détails, amenée dans la vue ; focus sur la section
    await page.waitForFunction((s: string) => {
      const el = document.querySelector(s);
      if (!el) return false;
      const box = el.getBoundingClientRect();
      return box.top >= 0 && box.top < window.innerHeight && el.contains(document.activeElement);
    }, {}, section);
    expect(await page.$$eval(`${section} [data-friend]`, (els) => els.length)).toBe(5);
    expect(await text(page, `${section} [data-friends-band]`)).toContain(fr('friends.average'));
    expect(await text(page, section)).toContain(fr('friends.privacy'));
    expect(await text(page, section)).toContain(fr('friends.status.CURRENT'));
    // Rien de plus demandé : la fiche n'a pas changé
    expect(await sent(page, 'GET_ANILIST_FRIENDS')).toHaveLength(1);
  });

  it('aucun ami (réponse none) : ni résumé, ni partie dans les détails', async () => {
    const page = await openPopup({ scenario: 'page' });
    await waitForMessage(page, 'GET_ANILIST_FRIENDS');
    await page.locator(`${card} [data-focus="page-details"]`).click();
    await page.waitForSelector(sel('page-notes-input'));
    expect(await page.$(summary)).toBeNull();
    expect(await page.$(section)).toBeNull();
  });

  it('chargement, détails ouverts : squelette aria-busy à la place des amis', async () => {
    const page = await openPopup({ scenario: 'page', friends: 'hang' });
    await page.locator(`${card} [data-focus="page-details"]`).click();
    await page.waitForSelector(`${section} [aria-busy="true"]`);
    expect(await attr(page, `${section} [aria-busy="true"]`, 'aria-label')).toBe(fr('friends.loading'));
    expect(await page.$(summary)).toBeNull();
  });

  it('erreur : « Indisponible » et « Réessayer » dans les détails ; le nouvel essai affiche les amis', async () => {
    const page = await openPopup({ scenario: 'page', friends: 'error' });
    await waitForMessage(page, 'GET_ANILIST_FRIENDS');
    expect(await page.$(summary)).toBeNull();
    await page.locator(`${card} [data-focus="page-details"]`).click();
    await page.waitForSelector(`${section} [data-tone="error"]`);
    expect(await text(page, section)).toContain(fr('friends.unavailable'));
    await click(page, 'friends-retry');
    await waitForMessage(page, 'GET_ANILIST_FRIENDS', 2);
    await page.waitForSelector(`${section} [data-friend]`);
    await page.waitForSelector(summary);
  });
});

describe('popup › hauteur donnée par Chrome (zoom)', () => {
  // Valide la mise en page à viewport fixe, pas le dimensionnement automatique du popup par Chrome
  /** Barre d'état entièrement dans la fenêtre, dernière série atteignable en faisant défiler la zone centrale, pas de défilement de la page */
  async function fitState(page: Page): Promise<{ footerBottom: number; innerHeight: number; lastRowVisible: boolean; pageOverflow: boolean }> {
    return page.evaluate(() => {
      const main = document.querySelector('main');
      const rows = [...document.querySelectorAll('main [data-series-row]')];
      const last = rows[rows.length - 1];
      if (!main || !last) throw new Error('Liste « Mes séries » absente');
      main.scrollTop = main.scrollHeight;
      const mainBox = main.getBoundingClientRect();
      const lastBox = last.getBoundingClientRect();
      // Le corps est calé sur la fenêtre : c'est lui qui ne doit pas déborder (la boîte de html garde les 600 px demandés)
      const root = document.body;
      return {
        footerBottom: document.querySelector('footer')?.getBoundingClientRect().bottom ?? Infinity,
        innerHeight: window.innerHeight,
        lastRowVisible: lastBox.bottom <= mainBox.bottom + 1 && lastBox.top >= mainBox.top,
        pageOverflow: root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth,
      };
    });
  }

  it('fenêtre de 545 px (600 px à 110 %) : barre d’état visible, liste défilante, aucun défilement de la page', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    await page.setViewport({ width: 496, height: 545 });
    // Deux images : l'événement resize et la mise en page qui suit
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const state = await fitState(page);
    expect(state.footerBottom).toBeLessThanOrEqual(state.innerHeight);
    expect(state.lastRowVisible).toBe(true);
    expect(state.pageOverflow).toBe(false);
  });

  it('fenêtre de 600 px : inchangé, barre d’état au bord bas', async () => {
    const page = await openPopup();
    await page.waitForSelector(sel(`more-${SOLO}`));
    const state = await fitState(page);
    expect(state.footerBottom).toBe(600);
    expect(state.pageOverflow).toBe(false);
  });
});
