// Génère les visuels du Chrome Web Store, PNG RGB 24 bits sans alpha :
// - 5 captures × 3 langues, 1280×800 (docs/store/screenshots/<langue>/) ;
// - les tuiles promo 1400×560 et 440×280, en anglais (docs/store/promo-*.png).
// Usage : npm run screenshots [-- --locale fr --shot 2 | --shot marquee | --shot small] [-- --covers placeholder]
// Jaquettes : vraies jaquettes et bannières AniList par défaut (anilist-covers.ts) ; `--covers placeholder` ou
// SYNCKAI_SCREENSHOT_COVERS=placeholder : jaquettes de remplacement (covers.ts), sans requête réseau.
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isCoversMode, loadDemoCovers } from './anilist-covers.ts';
import { SHOT_FILES, SHOT_IDS, TILES } from './captions.ts';
import { launchBrowser, ROOT, startHarnessServer } from './harness.ts';
import { pngInfo, toRgbPng } from './png.ts';

const OUT = path.join(ROOT, 'docs/store/screenshots');
const LOCALES = ['fr', 'en', 'de'] as const;

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

const onlyLocale = arg('locale');
const onlyShot = arg('shot');
const coversMode = arg('covers') ?? process.env.SYNCKAI_SCREENSHOT_COVERS ?? 'anilist';
if (!isCoversMode(coversMode)) {
  console.error(`Jaquettes inconnues : « ${coversMode} » (anilist ou placeholder)`);
  process.exit(1);
}

const server = await startHarnessServer('screenshots', [], await loadDemoCovers(coversMode));
const { base } = server;

const browser = await launchBrowser();
let failures = 0;
try {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  page.on('pageerror', (error) => console.error('  [page]', error));
  page.on('console', (msg) => msg.type() === 'error' && console.error('  [console]', msg.text()));

  /** Rend banner.html, capture le viewport et l'écrit en PNG RGB 24 bits vérifié */
  const render = async (query: string, file: string, width: number, height: number): Promise<void> => {
    try {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await page.goto(`${base}scripts/screenshots/banner.html?${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 30_000 });
      const shotPng = Buffer.from(await page.screenshot({ type: 'png', omitBackground: false, clip: { x: 0, y: 0, width, height } }));
      const png = toRgbPng(shotPng);
      const info = pngInfo(png);
      if (info.width !== width || info.height !== height || info.colorType !== 2 || info.bitDepth !== 8) throw new Error(`PNG invalide : ${JSON.stringify(info)}`);
      await writeFile(file, png);
      console.log(`✓ ${path.relative(ROOT, file)} (${Math.round(png.length / 1024)} Ko)`);
    } catch (error: unknown) {
      failures++;
      console.error(`✗ ${path.relative(ROOT, file)} :`, error);
    }
  };

  const current = new Set(SHOT_IDS.map((shot) => `${SHOT_FILES[shot]}.png`));
  for (const locale of LOCALES) {
    if (onlyLocale && onlyLocale !== locale) continue;
    const dir = path.join(OUT, locale);
    await mkdir(dir, { recursive: true });
    // Génération complète : les captures d'une ancienne série (fichiers renommés) sont supprimées
    if (!onlyShot) {
      for (const name of await readdir(dir)) {
        if (!name.endsWith('.png') || current.has(name)) continue;
        await rm(path.join(dir, name));
        console.log(`– ${path.relative(ROOT, path.join(dir, name))} (obsolète, supprimée)`);
      }
    }
    for (const shot of SHOT_IDS) {
      if (onlyShot && onlyShot !== String(shot)) continue;
      await render(`shot=${shot}&locale=${locale}`, path.join(dir, `${SHOT_FILES[shot]}.png`), 1280, 800);
    }
  }

  // Tuiles promo : non localisables sur le Store, rendues une seule fois (en anglais)
  for (const [id, { file, width, height }] of Object.entries(TILES)) {
    if (!onlyShot || onlyShot === id) await render(`shot=${id}`, path.join(ROOT, 'docs/store', `${file}.png`), width, height);
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failures > 0 ? 1 : 0);
