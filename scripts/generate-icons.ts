/**
 * Identité visuelle « Kai » : génère les SVG à texte puis rastérise tous les visuels en PNG.
 *
 * 1. Polices : WOFF de @fontsource (M PLUS Rounded 1c 800, Nunito 600) décompressés en TTF,
 *    seules polices chargées par resvg (polices système désactivées → rendu identique partout).
 * 2. Lockups : texte vectorisé en <path> (aucune dépendance de police à l'affichage),
 *    écrits dans assets/brand/.
 * 3. Rastérisation (@resvg/resvg-js) : icônes de l'extension (public/icons) et icône du store (docs/store).
 *
 * Usage : npm run icons
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BRAND = join(ROOT, 'assets', 'brand');
const FONT_CACHE = join(ROOT, 'node_modules', '.cache', 'synckai-fonts');
const FONTSOURCE = join(ROOT, 'node_modules', '@fontsource');

interface FontSpec {
  family: string;
  weight: number;
  woff: string;
}

interface Font extends FontSpec {
  /** Ascendant / descendant (hhea) en fraction de l'em : sert à placer la ligne de base comme en CSS. */
  ascent: number;
  descent: number;
}

interface TextRun {
  text: string;
  font: Font;
  size: number;
  letterSpacing?: number;
}

const DISPLAY: FontSpec = {
  family: 'M PLUS Rounded 1c',
  weight: 800,
  woff: join(FONTSOURCE, 'm-plus-rounded-1c', 'files', 'm-plus-rounded-1c-latin-800-normal.woff'),
};
const BODY: FontSpec = {
  family: 'Nunito',
  weight: 600,
  woff: join(FONTSOURCE, 'nunito', 'files', 'nunito-latin-600-normal.woff'),
};

// ─── Polices : WOFF 1.0 → SFNT (TTF) ──────────────────────────────────────

/** Reconstruit un fichier SFNT à partir d'un WOFF 1.0 (tables zlib) : resvg ne lit que TTF/OTF. */
function woffToSfnt(woff: Buffer): Buffer {
  if (woff.toString('ascii', 0, 4) !== 'wOFF') throw new Error('WOFF 1.0 attendu');
  const flavor = woff.readUInt32BE(4);
  const numTables = woff.readUInt16BE(12);
  const tables = Array.from({ length: numTables }, (_, i) => {
    const entry = 44 + i * 20;
    const offset = woff.readUInt32BE(entry + 4);
    const compLength = woff.readUInt32BE(entry + 8);
    const origLength = woff.readUInt32BE(entry + 12);
    const raw = woff.subarray(offset, offset + compLength);
    return {
      tag: woff.readUInt32BE(entry),
      checksum: woff.readUInt32BE(entry + 16),
      data: compLength < origLength ? inflateSync(raw) : raw,
    };
  });

  let entrySelector = 0;
  while (1 << (entrySelector + 1) <= numTables) entrySelector++;
  const searchRange = (1 << entrySelector) * 16;
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(searchRange, 6);
  header.writeUInt16BE(entrySelector, 8);
  header.writeUInt16BE(numTables * 16 - searchRange, 10);

  const parts: Buffer[] = [header];
  let offset = header.length;
  tables.forEach(({ tag, checksum, data }, i) => {
    const record = 12 + i * 16;
    header.writeUInt32BE(tag, record);
    header.writeUInt32BE(checksum, record + 4);
    header.writeUInt32BE(offset, record + 8);
    header.writeUInt32BE(data.length, record + 12);
    const padding = (4 - (data.length % 4)) % 4; // tables alignées sur 4 octets
    parts.push(data, Buffer.alloc(padding));
    offset += data.length + padding;
  });
  return Buffer.concat(parts);
}

function sfntTable(sfnt: Buffer, tag: string): Buffer {
  const numTables = sfnt.readUInt16BE(4);
  for (let i = 0; i < numTables; i++) {
    const record = 12 + i * 16;
    if (sfnt.toString('ascii', record, record + 4) !== tag) continue;
    const offset = sfnt.readUInt32BE(record + 8);
    return sfnt.subarray(offset, offset + sfnt.readUInt32BE(record + 12));
  }
  throw new Error(`Table ${tag} absente`);
}

function loadFont(spec: FontSpec, file: string): Font {
  const sfnt = woffToSfnt(readFileSync(spec.woff));
  writeFileSync(file, sfnt);
  const unitsPerEm = sfntTable(sfnt, 'head').readUInt16BE(18);
  const hhea = sfntTable(sfnt, 'hhea');
  return { ...spec, ascent: hhea.readInt16BE(4) / unitsPerEm, descent: -hhea.readInt16BE(6) / unitsPerEm };
}

mkdirSync(FONT_CACHE, { recursive: true });
const FONT_FILES = [
  join(FONT_CACHE, 'm-plus-rounded-1c-800.ttf'),
  join(FONT_CACHE, 'nunito-600.ttf'),
];
const display = loadFont(DISPLAY, FONT_FILES[0]);
const body = loadFont(BODY, FONT_FILES[1]);

const RENDER_FONTS: ResvgRenderOptions['font'] = {
  loadSystemFonts: false,
  fontFiles: FONT_FILES,
  defaultFontFamily: BODY.family,
};

// ─── Texte vectorisé ──────────────────────────────────────────────────────

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const round = (value: number): number => Math.round(value * 100) / 100;

function textSvg({ text, font, size, letterSpacing = 0 }: TextRun, x: number, y: number): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="400">` +
    `<text x="${x}" y="${y}" font-family="${font.family}" font-weight="${font.weight}" font-size="${size}" letter-spacing="${letterSpacing}">${escapeXml(text)}</text></svg>`
  );
}

/** Contours du texte (ligne de base en y), via la sortie usvg de resvg. */
function outline(run: TextRun, x: number, y: number): string {
  const usvg = new Resvg(textSvg(run, x, y), { font: RENDER_FONTS }).toString();
  const paths = [...usvg.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
  if (paths.length === 0) throw new Error(`Police introuvable pour « ${run.text} »`);
  return paths.join(' ').replace(/-?\d+\.\d+/g, (n) => String(round(Number(n))));
}

function inkRight(run: TextRun): number {
  const box = new Resvg(textSvg(run, 0, 200), { font: RENDER_FONTS }).getBBox();
  if (!box) throw new Error(`Rendu vide pour « ${run.text} »`);
  return box.x + box.width;
}

/** Chasse (avance) du texte comme en CSS, espacement final inclus : bord droit de « texte+H » − celui de « H ». */
function advance(run: TextRun): number {
  return inkRight({ ...run, text: `${run.text}H` }) - inkRight({ ...run, text: 'H' });
}

/** Ligne de base d'une ligne CSS (line-height donné) commençant en `top`. */
function baseline(font: Font, size: number, lineHeight: number, top: number): number {
  const content = (font.ascent + font.descent) * size;
  return top + (lineHeight - content) / 2 + font.ascent * size;
}

// ─── Composition SVG ──────────────────────────────────────────────────────

/** Imbrique un SVG de assets/brand (ids préfixés pour rester uniques) à la position donnée. */
function embed(file: string, idPrefix: string, x: number, y: number, size: number): string {
  const source = readFileSync(join(BRAND, file), 'utf8');
  const viewBox = /viewBox="([^"]+)"/.exec(source)?.[1];
  if (!viewBox) throw new Error(`${file} : viewBox manquant`);
  const inner = source.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  // Titres et commentaires retirés jusqu'à stabilité (un retrait n'en recompose jamais un autre)
  let stripped = inner;
  for (let previous = ''; stripped !== previous; ) {
    previous = stripped;
    stripped = stripped.replace(/<title>[\s\S]*?<\/title>|<!--[\s\S]*?-->/g, '');
  }
  const content = stripped
    .replace(/id="([^"]+)"/g, `id="${idPrefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${idPrefix}$1)`)
    .trim();
  return `<svg x="${round(x)}" y="${round(y)}" width="${size}" height="${size}" viewBox="${viewBox}">\n${content}\n</svg>`;
}

interface WordmarkTheme {
  sync: string;
  kai: readonly [string, string, string];
  sparkle: string;
}

/**
 * Logotype « Sync » + « Kai » en dégradé + étincelle (lockup §4, 56 px / interligne 60).
 * Renvoie les éléments SVG et le bord droit occupé (étincelle comprise).
 */
function wordmark(theme: WordmarkTheme, idPrefix: string, x: number, top: number, size: number): { svg: string; right: number } {
  const run = (text: string): TextRun => ({ text, font: display, size, letterSpacing: -0.01 * size });
  const scale = size / 56;
  const y = baseline(display, size, 60 * scale, top);
  const kaiX = x + advance(run('Sync'));
  const kaiRight = kaiX + advance(run('Kai'));
  // Étincelle : position CSS absolue right:-11px, top:-6px sur la boîte « Kai » (20 × 20)
  const sparkleX = kaiRight - 9 * scale;
  const sparkleY = top - 6 * scale;
  const [c0, c1, c2] = theme.kai;
  const svg = [
    `<defs><linearGradient id="${idPrefix}kai" x1="${round(kaiX)}" y1="0" x2="${round(kaiRight)}" y2="0" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0" stop-color="${c0}"/><stop offset="0.55" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>`,
    `<path fill="${theme.sync}" d="${outline(run('Sync'), x, y)}"/>`,
    `<path fill="url(#${idPrefix}kai)" d="${outline(run('Kai'), kaiX, y)}"/>`,
    `<path fill="${theme.sparkle}" transform="translate(${round(sparkleX)} ${round(sparkleY)}) scale(${round(scale)})" d="M10 0 Q11 9 20 10 Q11 11 10 20 Q9 11 0 10 Q9 9 10 0 Z"/>`,
  ].join('\n');
  return { svg, right: sparkleX + 20 * scale };
}

const DARK: WordmarkTheme = { sync: '#FFFFFF', kai: ['#FFB38A', '#F58AC4', '#A58FFF'], sparkle: '#7FE9FF' };
const LIGHT: WordmarkTheme = { sync: '#1F1838', kai: ['#E8703F', '#D94A93', '#6F58E8'], sparkle: '#1FA9CC' };

const svgDocument = (width: number, height: number, title: string, content: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
  `<title>${title}</title>\n<!-- Généré par scripts/generate-icons.ts (texte vectorisé) : ne pas éditer à la main -->\n${content}\n</svg>\n`;

/** Lockup horizontal (§4) : icône 100 px, gouttière 22, logotype + baseline « WATCH · SYNC · KEEP TRACK ». */
function lockup(theme: WordmarkTheme, taglineColor: string, idPrefix: string): string {
  const textX = 122;
  const top = 8; // colonne texte (60 + 8 + 16 = 84 px) centrée sur l'icône de 100 px
  const mark = wordmark(theme, idPrefix, textX, top, 56);
  const tagline: TextRun = { text: 'WATCH · SYNC · KEEP TRACK', font: body, size: 13, letterSpacing: 0.32 * 13 };
  const taglineRight = textX + advance(tagline) - 0.32 * 13;
  const width = Math.ceil(Math.max(mark.right, taglineRight)) + 2;
  return svgDocument(width, 100, 'SyncKai', [
    embed('kai-icon.svg', idPrefix, 0, 0, 100),
    mark.svg,
    `<path fill="${taglineColor}" d="${outline(tagline, textX, baseline(body, 13, 16, top + 68))}"/>`,
  ].join('\n'));
}

// ─── Expressions de l'icône (src/browser/badge.ts) ────────────────────────

/** Yeux du logo (seul tracé cyan), remplacés par ceux de l'expression */
const EYES_PATH = /<path [^>]*#7FE9FF[^>]*\/>/;
const drawn = (d: string, width: number): string => `<path d="${d}" stroke="#7FE9FF" stroke-width="${width}"/>`;
const pixels = (d: string): string => `<path d="${d}" fill="#7FE9FF"/>`;

/** Yeux par expression : dessin 32 px (repère 128) et dessin 16 px, posé sur la grille de pixels */
const FACES: Readonly<Record<string, { large: string; small: string }>> = {
  syncing: { large: drawn('M59 57V69M86 57V69', 12), small: pixels('M6 6h2v3h-2zM10 6h2v3h-2z') },
  saved: { large: drawn('M48 62V78', 12) + drawn('M67 71L75 79L90 60', 9.5), small: pixels('M5 7h2v4h-2zM11 6h1v2h-1zM10 7h1v3h-1zM8 8h1v2h-1zM9 9h1v2h-1z') },
  paused: { large: drawn('M41 72H57M71 72H87', 9.5), small: pixels('M4 8h3v2h-3zM9 8h3v2h-3z') },
  error: { large: drawn('M43 60L55 70L43 80M85 60L73 70L85 80', 9.5), small: pixels('M4 7h2v1h-2zM5 8h2v1h-2zM4 9h2v1h-2zM10 7h2v1h-2zM9 8h2v1h-2zM10 9h2v1h-2z') },
};

// ─── Rastérisation ────────────────────────────────────────────────────────

function rasterize(source: string, output: string, width: number, eyes?: string): void {
  let svg = readFileSync(join(BRAND, source), 'utf8');
  if (eyes !== undefined) {
    if (!EYES_PATH.test(svg)) throw new Error(`${source} : yeux introuvables`);
    svg = svg.replace(EYES_PATH, eyes);
  }
  const image = new Resvg(svg, { font: RENDER_FONTS, fitTo: { mode: 'width', value: width }, shapeRendering: 2 }).render();
  const target = join(ROOT, output);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, image.asPng());
  console.log(`${output} (${image.width}×${image.height})`);
}

const generated: ReadonlyArray<readonly [string, string]> = [
  ['kai-lockup-dark.svg', lockup(DARK, '#8E96C8', 'dark-')],
  ['kai-lockup-light.svg', lockup(LIGHT, '#5A6190', 'light-')],
];
for (const [file, svg] of generated) {
  writeFileSync(join(BRAND, file), svg);
  console.log(`assets/brand/${file}`);
}

rasterize('kai-icon-16.svg', 'public/icons/icon-16.png', 16);
rasterize('kai-icon.svg', 'public/icons/icon-32.png', 32);
rasterize('kai-icon.svg', 'public/icons/icon-48.png', 48);
rasterize('kai-icon.svg', 'public/icons/icon-128.png', 128);
rasterize('kai-icon.svg', 'docs/store/icon-128.png', 128);
for (const [face, eyes] of Object.entries(FACES)) {
  rasterize('kai-icon-16.svg', `public/icons/kai-${face}-16.png`, 16, eyes.small);
  rasterize('kai-icon.svg', `public/icons/kai-${face}-32.png`, 32, eyes.large);
}
