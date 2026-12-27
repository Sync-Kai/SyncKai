import { svgEl } from './svg';

// Tracés en style "stroke" (viewBox 24x24), inspirés de Lucide
const ICON_PATHS = {
  spinner: ['M21 12a9 9 0 1 1-6.219-8.56'],
  external: ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  alert: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'M12 8v4', 'M12 16h.01'],
  check: ['M5 12.5 10 17.5 19 7'],
  search: ['M19 11a8 8 0 1 1-16 0a8 8 0 1 1 16 0', 'm21 21-4.3-4.3'],
  trash: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  gear: [
    'M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  ],
  back: ['M19 12H5', 'M11 6 5 12l6 6'],
  chevronDown: ['M6 9l6 6 6-6'],
  chevronRight: ['M9 6l6 6-6 6'],
  sortNext: ['M7 4v16', 'M3 16l4 4 4-4', 'M14 6h7', 'M14 12h5', 'M14 18h3'],
  screen: ['M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M8 21h8'],
  // Points de suspension : segments nuls rendus en disques par stroke-linecap="round"
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  ban: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'm4.9 4.9 14.2 14.2'],
  minus: ['M5 12h14'],
  plus: ['M12 5v14', 'M5 12h14'],
  pause: ['M9 5v14', 'M15 5v14'],
  xCircle: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'm15 9-6 6', 'm9 9 6 6'],
  checkCircle: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'm8 12.5 2.8 2.8L16.5 9.5'],
  retry: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5'],
  clock: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'M12 7v5l3 2'],
  // Fenêtre avec volet à droite : panneau latéral
  panel: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M15 4v16'],
  // Trois barres verticales sur une ligne de base : statistiques
  chart: ['M4 20h16', 'M7 20v-7', 'M12 20V5', 'M17 20v-10'],
  calendar: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M3 10h18', 'M8 3v4', 'M16 3v4'],
  star: ['M12 2.6l2.85 5.95 6.55.85-4.8 4.55 1.25 6.5L12 17.3l-5.85 3.15 1.25-6.5-4.8-4.55 6.55-.85z'],
  // Catégories des Réglages
  user: ['M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0', 'M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6'],
  sync: ['M20 11a8 8 0 0 0-14.5-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.5 4.5L20 16', 'M20 20v-4h-4'],
  bell: ['M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  // Information (note sous un réglage indisponible)
  info: ['M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0', 'M12 16v-4', 'M12 8h.01'],
  // Écran sur pied : Plateformes ; fenêtre à barre de titre : Affichage
  monitor: ['M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M8 21h8', 'M12 17v4'],
  window: ['M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z', 'M3 9h18'],
  globe: ['M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0', 'M3 12h18', 'M12 3c3 3 3 15 0 18', 'M12 3c-3 3-3 15 0 18'],
  help: ['M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14', 'M12 17.2v.1'],
  // Clavier : touches en segments nuls (disques), barre d'espace
  keyboard: ['M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M6 10h.01', 'M10 10h.01', 'M14 10h.01', 'M18 10h.01', 'M8 14h8'],
  pencil: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z'],
  // Barre d'état : « J'ai vu, masquer », import d'historique en cours, aperçu de l'import prêt à valider
  close: ['M18 6 6 18', 'M6 6l12 12'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
  checkSquare: ['M9 11l3 3 8-8', 'M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9'],
  // Menu du compte : « Se déconnecter »
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  // Aide & à propos : rapport de diagnostic, signalement, journal d'erreurs, nouveautés, confidentialité, code source
  clipboard: ['M9 3h6a1 1 0 0 1 1 1v2H8V4a1 1 0 0 1 1-1z', 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2', 'M9 12h6', 'M9 16h4'],
  bug: [
    'M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z',
    'M12 9v9',
    'M9 5.5 7.5 4',
    'M15 5.5 16.5 4',
    'M8 11H4',
    'M20 11h-4',
    'M8 15H4.5',
    'M19.5 15H16',
  ],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  // Dé (bouton « Autre » des suggestions)
  dice: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M8 8h.01', 'M16 8h.01', 'M12 12h.01', 'M8 16h.01', 'M16 16h.01'],
  sparkles: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 15v4', 'M17 17h4', 'M5 3v3', 'M3.5 4.5h3'],
  shield: ['M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z', 'm9 12 2 2 4-4'],
  code: ['m16 18 6-6-6-6', 'm8 6-6 6 6 6', 'M14 4l-4 16'],
  // Tris de « Mes séries » : dernière mise à jour, titre (A → Z), épisodes restants
  history: ['M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5', 'M3.5 4v4.5H8', 'M12 8v4l2.5 1.5'],
  sortAlpha: ['M4 15l3-8 3 8M5 12.5h4', 'M14 7h5l-5 10h5'],
  hourglass: ['M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9'],
  sortRemaining: ['M5.5 4h13a1.5 1.5 0 0 1 0 4h-13a1.5 1.5 0 0 1 0-4z', 'M5.5 10h8a1.5 1.5 0 0 1 0 4h-8a1.5 1.5 0 0 1 0-4z', 'M5.5 16h3a1.5 1.5 0 0 1 0 4h-3a1.5 1.5 0 0 1 0-4z'],
  // Bandeau d'accès (triangle au trait) et étapes de l'accueil (lecture)
  triangle: ['M10.3 4.2 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z', 'M12 9.5v4', 'M12 17.2h.01'],
  play: ['M8 5.5 18.5 12 8 18.5z'],
  // Panneau « En lecture » : aucune vidéo, point de synchro dépassé, plateforme désactivée
  videoOff: ['M10.7 6H14a2 2 0 0 1 2 2v2.5l5.2-3a.5.5 0 0 1 .8.4v8.2', 'M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2', 'm2 2 20 20'],
  skip: ['M5 5l10 7-10 7z', 'M19 5v14'],
  power: ['M12 2v10', 'M18.4 6.6a9 9 0 1 1-12.8 0'],
  // Page d'import, « Comment ça marche » : jamais de recul, aperçu avant import, clic sur « Voir plus » seulement
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0'],
  pointer: ['M4 3l7.5 18 2.4-7.1L21 11.5z', 'M14 14l6 6'],
  // Page Sauvegarde : fichier choisi
  file: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5'],
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function icon(name: IconName, className = 'h-4 w-4', strokeWidth = '2'): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    class: `shrink-0 ${className}`,
  });
  for (const d of ICON_PATHS[name]) svg.append(svgEl('path', { d }));
  // Petit triangle "lecture" plein à l'intérieur de l'écran
  if (name === 'screen') svg.append(svgEl('path', { d: 'M10 8l5 2.5-5 2.5z', fill: 'currentColor' }));
  return svg;
}
