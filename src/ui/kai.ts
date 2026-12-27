import { gradient, shapes, svgEl, type Shape } from './svg';

// ── Mascotte Kai (une flèche de synchro qui dessine un casque) ──────────────
// Tracés de assets/brand/kai-icon.svg (repère 128×128), un seul dessin pour toutes les tailles. Aucun innerHTML :
// construit nœud par nœud, utilisable en Shadow DOM fermé (bulle de synchro des scripts de contenu).

export type KaiExpression = 'happy' | 'sleep' | 'saved';

export interface KaiOptions {
  /** Absent : yeux ouverts, comme le logo */
  expression?: KaiExpression;
  /** Tuile bleu nuit derrière Kai (look icône de barre d'outils) ; sans elle, le dessin est recadré au plus près */
  tile?: boolean;
  /** Anime le corps (squish), désactivé si l'utilisateur préfère réduire les animations */
  squish?: boolean;
}

const USER = { gradientUnits: 'userSpaceOnUse' } as const;
const EYE_CYAN = '#7FE9FF';
/** Yeux : tracés et épaisseur de leur trait, par expression */
const EYES: Record<KaiExpression | 'open', ReadonlyArray<readonly [d: string, width: string]>> = {
  open: [['M50 62V78M78 62V78', '12']],
  happy: [['M39 75Q47.5 54 56 75M72 75Q80.5 54 89 75', '9.5']],
  sleep: [['M41 72H57M71 72H87', '9.5']],
  // Clin d'œil en coche, comme l'icône de la barre d'outils (FACES de scripts/generate-icons.ts)
  saved: [['M48 62V78', '12'], ['M67 71L75 79L90 60', '9.5']],
};

let kaiInstance = 0;

/** Mascotte Kai. Ids de dégradés propres à chaque instance, pour que plusieurs Kai d'une même page ne se marchent pas dessus */
export function kai(className: string, { expression, tile = false, squish = false }: KaiOptions = {}): SVGSVGElement {
  const id = `sk-kai${++kaiInstance}`;
  const helmet = `url(#${id}-helmet)`;
  const body: Shape[] = [
    ['path', { d: 'M106 62V70A36 36 0 0 1 70 106H58A36 36 0 0 1 22 70V66A36 36 0 0 1 58 30H74', stroke: helmet, 'stroke-width': '12' }],
    ['path', { d: 'M75 18L93 30L75 42Z', fill: helmet, stroke: helmet, 'stroke-width': '5' }],
    ...EYES[expression ?? 'open'].map(([d, width]): Shape => ['path', { d, stroke: EYE_CYAN, 'stroke-width': width }]),
  ];

  const svg = svgEl('svg', {
    viewBox: tile ? '0 0 128 128' : '12 12 104 104',
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    class: `shrink-0 overflow-visible ${className}`,
  });
  const defs = svgEl('defs', {});
  defs.append(gradient('linearGradient', `${id}-helmet`, { x1: '24', y1: '26', x2: '106', y2: '108', ...USER }, [['0', '#FFB38A'], ['0.5', '#F58AC4'], ['1', '#8E7BFF']]));
  svg.append(defs);
  if (tile) {
    defs.append(gradient('linearGradient', `${id}-tile`, { x1: '0', y1: '0', x2: '128', y2: '128', ...USER }, [['0', '#2B2350'], ['1', '#15112A']]));
    svg.append(svgEl('rect', { width: '128', height: '128', rx: '28', fill: `url(#${id}-tile)` }));
  }
  const group = svgEl('g', squish ? { class: 'origin-[64px_112px] motion-safe:animate-squish' } : {});
  group.append(...shapes(body));
  svg.append(group);
  return svg;
}
