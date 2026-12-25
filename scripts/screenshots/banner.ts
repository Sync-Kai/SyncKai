// Composition d'une capture 1280×800 (`?shot=1…5`) ou d'une tuile promo (`?shot=marquee|small`), style « Ciel » : un
// dégradé, une phrase et la vraie UI (popup, panneau, bulle sur lecteur) recadrée sur ce que l'image montre.
import { CAPTIONS, SHOT_IDS, TILE_TITLE, TILES, type ShotId, type TileId } from './captions';
import { localeParam, markReady, param, waitFor } from './params';

const tile = (Object.keys(TILES) as TileId[]).find((id) => id === param('shot'));
const shot: ShotId | TileId = tile ?? SHOT_IDS.find((id) => String(id) === param('shot')) ?? 1;
const locale = tile ? 'en' : localeParam();
const canvas = document.querySelector<HTMLElement>('#canvas');
if (!canvas) throw new Error('#canvas introuvable');
document.documentElement.lang = locale;
document.documentElement.dataset.shot = String(shot);

const px = (n: number): string => `${n}px`;

/** Largeur commune des cartes d'interface */
const WIDTH = 668;

interface View {
  src: string;
  /** Page avant agrandissement, en px CSS */
  width: number;
  height: number;
  zoom: number;
  radius?: number;
  /** Ce que l'image montre : la carte s'ajuste à ces éléments de la page rendue, quelle que soit la langue */
  show: (page: Document) => Iterable<Element | null | undefined>;
  /** Marge gardée autour, en px CSS de la page */
  pad?: { x: number; y: number };
}

/** Recadrages à faire une fois les pages rendues */
const crops: (() => void)[] = [];

function view({ src, width, height, zoom, radius = 26, show, pad = { x: 0, y: 0 } }: View): HTMLElement {
  const box = Object.assign(document.createElement('div'), { className: 'view' });
  const iframe = Object.assign(document.createElement('iframe'), { src });
  const size = { width: px(width * zoom), height: px(height * zoom) };
  Object.assign(iframe.style, size);
  // Page entière jusqu'au recadrage : dans une carte vide, les jaquettes `loading="lazy"` ne se chargent jamais
  Object.assign(box.style, size, { borderRadius: px(radius) });
  box.append(iframe);
  crops.push(() => {
    const page = iframe.contentDocument;
    const rects = page ? [...show(page)].map((node) => node?.getBoundingClientRect()) : [];
    const found = rects.filter((rect) => rect !== undefined);
    if (!found.length || found.length < rects.length) throw new Error(`Élément à cadrer introuvable : ${src}`);
    const left = Math.round(Math.min(...found.map((rect) => rect.left)) - pad.x * zoom);
    const top = Math.round(Math.min(...found.map((rect) => rect.top)) - pad.y * zoom);
    const right = Math.round(Math.max(...found.map((rect) => rect.right)) + pad.x * zoom);
    const bottom = Math.round(Math.max(...found.map((rect) => rect.bottom)) + pad.y * zoom);
    Object.assign(iframe.style, { left: px(-left), top: px(-top) });
    Object.assign(box.style, { width: px(right - left), height: px(bottom - top) });
  });
  return box;
}

const popup = (scenario: 'foryou' | 'stats', zoom: number): Pick<View, 'src' | 'width' | 'height' | 'zoom'> => ({ src: `./popup.html?locale=${locale}&scenario=${scenario}&zoom=${zoom}`, width: 496, height: 600, zoom });
const panel = (query: string, width: number, height: number, zoom: number): Pick<View, 'src' | 'width' | 'height' | 'zoom'> => ({ src: `./sidepanel.html?locale=${locale}&${query}&zoom=${zoom}`, width, height, zoom });

/** Lecteur au générique, bulle de synchro posée au-dessus */
function sync(zoom: number): HTMLElement[] {
  const player = Object.assign(document.createElement('div'), { className: 'view player' });
  const scene = Object.assign(document.createElement('iframe'), { src: `./player.html?locale=${locale}&kind=sync&layer=scene` });
  Object.assign(scene.style, { width: px(960), height: px(540) });
  player.append(scene);
  const bubble = view({
    src: `./player.html?locale=${locale}&kind=sync&layer=toast&toastZoom=${zoom}`,
    width: 400,
    height: 200,
    zoom,
    radius: 16 * zoom,
    show: (page) => [[...page.body.children].find((node) => node.shadowRoot)?.shadowRoot?.querySelector('.toast')],
  });
  return [player, bubble];
}

function icon(): HTMLElement {
  return Object.assign(document.createElement('img'), { className: 'icon', src: '../../assets/brand/kai-icon.svg', alt: '' });
}

function scene(): HTMLElement[] {
  switch (shot) {
    case 1:
      return sync(2.73);
    case 2:
      // Vraie franchise Mushoku Tensei, jusqu'à la saison en cours
      return [view({ ...panel('tab=nowPlaying&demo=mushoku&reveal=order', 424, 696, WIDTH / 398), show: (page) => [...page.querySelectorAll('[data-order-row]')].slice(0, 6), pad: { x: 12, y: 4 } })];
    case 3:
      return [view({ ...popup('foryou', WIDTH / 408), show: (page) => [page.querySelector('[data-reco]')] })];
    case 4:
      // Les deux premières saisons annoncées
      return [view({ ...panel('tab=agenda&view=announced', 432, 620, WIDTH / 424), show: (page) => [...page.querySelectorAll('[data-sequel-group]')].slice(0, 2), pad: { x: 8, y: 6 } })];
    case 5:
      return [view({ ...popup('stats', WIDTH / 424), show: (page) => [page.querySelector('[data-activity-episodes]')?.closest('.rounded-card'), page.querySelector('[data-stats]')], pad: { x: 8, y: 8 } })];
    case 'marquee':
      return sync(2.2);
    case 'small':
      return [icon()];
  }
}

const title = Object.assign(document.createElement('h1'), { className: 'headline', textContent: tile ? TILE_TITLE : CAPTIONS[locale][shot as ShotId] });
canvas.append(...scene(), title);

await Promise.all([...document.querySelectorAll('iframe')].map((iframe) => waitFor(() => iframe.contentDocument?.documentElement?.dataset.ready === '1', 20_000)));
crops.forEach((crop) => crop());

// Aucune ligne du titre ne touche l'interface ni ne sort de l'image (relevé par capture.ts), polices chargées
await document.fonts.ready;
const range = document.createRange();
range.selectNodeContents(title);
const cards = [...document.querySelectorAll('.view')].map((node) => node.getBoundingClientRect());
for (const line of range.getClientRects()) {
  if (line.right > innerWidth - 24 || cards.some((card) => line.right > card.left - 16 && line.bottom > card.top && line.top < card.bottom)) console.error(`Titre trop long : ${title.innerText}`);
}
await markReady();
