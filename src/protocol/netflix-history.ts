// Import de l'historique Netflix : seule pièce embarquée par le script de contenu Netflix (budget). La page d'import pilote
// l'onglet Netflix par chrome.scripting.executeScript (fonction autonome `netflixTabOp`, voir platforms/netflix/tab-op.ts), qui
// s'exécute dans le monde isolé de l'extension, celui du script de contenu : les points de lecture sont demandés au pont
// du monde MAIN par le script de contenu, qui expose pour cela `loadHistory` sous ce symbole (Symbol.for).

/**
 * Échec de la demande d'une série : session Netflix expirée (401, 403), requêtes limitées (429), réseau ou délai dépassé,
 * erreur du serveur (5xx). Null reste une réponse : série inconnue de Netflix (404) ou forme inattendue.
 */
const NETFLIX_LOAD_FAILURES = ['logged-out', 'blocked', 'network', 'server'] as const;
export type NetflixLoadFailure = (typeof NETFLIX_LOAD_FAILURES)[number];
export const isNetflixLoadFailure = (value: unknown): value is NetflixLoadFailure => NETFLIX_LOAD_FAILURES.some((failure) => failure === value);

/** Clé (Symbol.for) de la fonction `(movieId) => Promise<métadonnées | NetflixLoadFailure | null>` exposée par le script de contenu Netflix */
export const NETFLIX_HISTORY_HOOK = 'synckai.netflix.history';
