/**
 * Sortie du build indépendante du dossier du projet (relecture AMO : le relecteur construit ailleurs que la CI).
 *
 * Cause : crxjs remplace chaque import `?script` (src/background/platform-access.ts, src/import-cr/history-reader.ts) par un repère
 * `import.meta.CRX_DYNAMIC_SCRIPT_<id>`, où `<id>` est un hash du chemin absolu du script. Le hash du chunk est
 * calculé sur ce code intermédiaire, avant que crxjs n'y écrive le chemin final : contenu identique, mais nom
 * `background.ts-<hash>.js` (et donc `service-worker-loader.js`) différent d'un dossier à l'autre.
 * Correctif : nom fixe pour le chunk du service worker (le chargeur, régénéré à chaque build, l'importe par ce nom ;
 * aucun cache à invalider dans une extension). Les autres chunks gardent leur hash, indépendant du chemin.
 */

/** Nom fixe du chunk du service worker (importé par `service-worker-loader.js`) */
export const BACKGROUND_CHUNK_FILE = 'assets/background.js';

/**
 * Nom fixe du chunk de la page d'import d'historique, même cause : il contient l'import `?script` des lecteurs de
 * l'historique (src/import-cr/history-reader.ts), donc le même repère dépendant du dossier
 */
export const IMPORT_CR_CHUNK_FILE = 'assets/import-cr.js';

/** Page d'entrée de ce chunk (`build.rollupOptions.input` de vite.config.ts) */
const IMPORT_CR_PAGE = 'src/import-cr/import-cr.html';

/** Nom par défaut de Vite pour les autres chunks */
export const DEFAULT_CHUNK_FILE = 'assets/[name]-[hash].js';

/** Nom par défaut de Vite pour les autres fichiers émis (styles, polices, images) */
export const DEFAULT_ASSET_FILE = 'assets/[name]-[hash][extname]';

/** Dossier des catalogues de traduction chargés à la demande : `assets/locales/<code>.json` */
export const LOCALE_CATALOG_DIR = 'assets/locales';

/** Sous-ensemble de PreRenderedAsset utilisé ici (chemins des fichiers sources de l'asset) */
export interface AssetInfo {
  originalFileNames: readonly string[];
}

/**
 * `build.rollupOptions.output.assetFileNames` : catalogues `src/i18n/locales/<code>.json` (lus par i18n/index.ts via
 * l'URL émise) à nom lisible `assets/locales/<code>.json`, sans hash : aucun cache à invalider dans une extension (voir
 * plus haut). Rolldown regroupe les fichiers de contenu identique (deux catalogues identiques) sous le nom du
 * premier : scripts/verify-build.ts vérifie chaque langue par son contenu. Autres fichiers : nom haché de Vite.
 */
export function assetFileName(asset: AssetInfo): string {
  const catalog = asset.originalFileNames.some((file) => /(?:^|\/)src\/i18n\/locales\/[^/]+\.json$/.test(file.replaceAll('\\', '/')));
  return catalog ? `${LOCALE_CATALOG_DIR}/[name][extname]` : DEFAULT_ASSET_FILE;
}

/** Sous-ensemble de PreRenderedChunk utilisé ici */
export interface ChunkInfo {
  facadeModuleId: string | null;
}

/**
 * `build.rollupOptions.output.entryFileNames` et `chunkFileNames` (Rolldown nomme les entrées émises par crxjs,
 * dont le service worker, via `chunkFileNames`). `backgroundSource` = `background.service_worker` du manifeste source.
 */
export function jsFileNames(backgroundSource: string): (chunk: ChunkInfo) => string {
  const suffix = `/${backgroundSource.replace(/^\.?\//, '')}`;
  return (chunk) => {
    const id = chunk.facadeModuleId?.replaceAll('\\', '/') ?? '';
    if (id.endsWith(suffix)) return BACKGROUND_CHUNK_FILE;
    return id.endsWith(`/${IMPORT_CR_PAGE}`) ? IMPORT_CR_CHUNK_FILE : DEFAULT_CHUNK_FILE;
  };
}

/** Entrée `web_accessible_resources` (Manifest V3, par motifs ou par ID d'extension) */
export interface WebAccessibleResourceEntry {
  resources: string[];
}

/**
 * crxjs liste les scripts `?script` dans l'ordre de résolution des imports, variable d'un build à l'autre :
 * ressources triées dans chaque entrée (l'ordre est sans effet pour le navigateur), entrées laissées en place.
 */
export function sortWebAccessibleResources<E extends WebAccessibleResourceEntry>(entries: readonly E[]): E[] {
  return entries.map((entry) => ({ ...entry, resources: [...entry.resources].sort() }));
}

/**
 * Motifs d'accès de chaque plateforme optionnelle, par dossier de ses scripts enregistrés (`src/content/{dossier}/`).
 * Copie de PLATFORMS[…].optionalMatches (src/platforms/registry.ts, vérifiée par output-names.test.ts) : la configuration
 * de Vite n'importe pas le registre.
 */
export const REGISTERED_SCRIPT_MATCHES: Readonly<Record<string, readonly string[]>> = {
  netflix: ['https://*.netflix.com/*'],
  disney: ['https://*.disneyplus.com/*'],
  prime: ['https://*.primevideo.com/*'],
};

/** Script enregistré d'une plateforme optionnelle (`src/content/{dossier}/….iife.js`) : son dossier, sinon null */
function registeredScriptDir(resource: string, matchesByDir: Readonly<Record<string, readonly string[]>>): string | null {
  const dir = /^src\/content\/([a-z0-9-]+)\/[^/]+\.iife\.js$/.exec(resource)?.[1];
  return dir !== undefined && Object.hasOwn(matchesByDir, dir) ? dir : null;
}

/**
 * Dossiers (`src/content/{dossier}/`) des scripts injectés par une page de l'extension avec `scripting.executeScript({ files })`,
 * qui n'a pas besoin de `web_accessible_resources` : lecteurs de l'historique Crunchyroll / ADN (import-cr/history-reader.ts).
 * crxjs les range avec les scripts `?script` exposés aux sites des plateformes optionnelles : retirés, jamais exposés à un site.
 */
export const EXTENSION_INJECTED_SCRIPT_DIRS: readonly string[] = ['history'];

/** Script injecté par une page de l'extension (`src/content/{dossier}/….iife.js`, dossier de EXTENSION_INJECTED_SCRIPT_DIRS) */
export function isExtensionInjectedScript(resource: string): boolean {
  const dir = /^src\/content\/([a-z0-9-]+)\/[^/]+\.iife\.js$/.exec(resource)?.[1];
  return dir !== undefined && EXTENSION_INJECTED_SCRIPT_DIRS.includes(dir);
}

/** Retire des ressources exposées les scripts injectés par une page de l'extension ; une entrée vidée disparaît */
export function dropExtensionInjectedScripts<E extends WebAccessibleResourceEntry>(entries: readonly E[]): E[] {
  return entries
    .map((entry) => ({ ...entry, resources: entry.resources.filter((resource) => !isExtensionInjectedScript(resource)) }))
    .filter((entry) => entry.resources.length > 0);
}

/**
 * crxjs réunit tous les scripts `?script` (`<dynamic_resource>`) dans une seule entrée, exposée à l'union des motifs :
 * les scripts Netflix seraient accessibles depuis Disney+ et inversement. Chaque plateforme reçoit ici sa propre
 * entrée, limitée à ses motifs ; les autres ressources restent dans leur entrée d'origine.
 */
export function splitRegisteredScripts<E extends WebAccessibleResourceEntry & { matches?: string[] }>(
  entries: readonly E[],
  matchesByDir: Readonly<Record<string, readonly string[]>> = REGISTERED_SCRIPT_MATCHES,
): E[] {
  return entries.flatMap((entry) => {
    const byDir = new Map<string, string[]>();
    const others: string[] = [];
    for (const resource of entry.resources) {
      const dir = registeredScriptDir(resource, matchesByDir);
      if (dir === null) others.push(resource);
      else byDir.set(dir, [...(byDir.get(dir) ?? []), resource]);
    }
    if (byDir.size === 0) return [entry];
    // Ordre de la table, pas celui de crxjs : le manifeste doit être identique d'un build à l'autre (relecture AMO)
    const split = Object.entries(matchesByDir).flatMap(([dir, matches]) => {
      const resources = byDir.get(dir);
      return resources === undefined ? [] : [{ ...entry, matches: [...matches], resources }];
    });
    return others.length > 0 ? [{ ...entry, resources: others }, ...split] : split;
  });
}

/** Fichier du bundle de Rollup, réduit aux champs lus par `crxIifeIntermediates` */
export interface BundleFileInfo {
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  facadeModuleId?: string | null;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
}

/**
 * Intermédiaires de crxjs (2-H) : il ajoute chaque script `*.iife.ts` (manifeste ou `?script`) aux entrées du build principal,
 * puis le construit à part en IIFE autonome (`src/content/…/x.iife.js`). Le chunk `x.iife.ts-<hash>.js` du build principal, et
 * les chunks qu'il est seul à importer, ne sont chargés par personne : leurs noms, à retirer du paquet (vite.config.ts).
 * Les chunks atteints depuis une autre entrée (pages, service worker) sont conservés.
 */
export function crxIifeIntermediates(bundle: Readonly<Record<string, BundleFileInfo>>): string[] {
  const isIifeFacade = (file: BundleFileInfo): boolean => file.type === 'chunk' && /\.iife\.ts$/.test((file.facadeModuleId ?? '').replaceAll('\\', '/'));
  const reach = (starts: readonly string[]): Set<string> => {
    const seen = new Set<string>();
    for (let queue = [...starts], name = queue.pop(); name !== undefined; name = queue.pop()) {
      const file = bundle[name];
      if (seen.has(name) || file?.type !== 'chunk') continue;
      seen.add(name);
      queue.push(...(file.imports ?? []), ...(file.dynamicImports ?? []));
    }
    return seen;
  };
  const files = Object.entries(bundle);
  const fromIife = reach(files.filter(([, file]) => isIifeFacade(file)).map(([name]) => name));
  const fromOthers = reach(files.filter(([, file]) => file.isEntry === true && !isIifeFacade(file)).map(([name]) => name));
  return [...fromIife].filter((name) => !fromOthers.has(name)).sort();
}
