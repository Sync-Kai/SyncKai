// Fonctions pures de l'onglet « En lecture » : synopsis en texte brut et liens de discussion.

/** Noms des caractères U+00A1 à U+00FF, dans l'ordre : majuscules et minuscules accentuées ont chacune le leur */
const LATIN_1 = (
  'iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(LATIN_1.map((name, i) => [name, String.fromCharCode(0xa1 + i)])),
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  OElig: 'Œ',
  oelig: 'œ',
  euro: '€',
  hearts: '♥',
};

/** Décode les entités HTML (nommées courantes et numériques) sans passer par le DOM */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      // Points de code invalides ou caractères de contrôle (sauf le retour à la ligne) : retirés
      if (!Number.isInteger(code) || (code < 32 && code !== 10) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Longueur maximale du synopsis conservé (texte affiché, cache de session) */
const MAX_DESCRIPTION = 4000;

/**
 * Synopsis AniList (`description(asHtml: false)`, mélange de HTML et de balisage AniList) → texte brut :
 * `<br>` → saut de ligne, autres balises retirées, spoilers `~!…!~` masqués, entités décodées,
 * lignes vides multiples réduites. Le résultat est inséré comme nœud texte (jamais d'innerHTML).
 */
export function sanitizeDescription(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const marked = raw
    .replace(/\r\n?/g, '\n')
    .replace(/~!([\s\S]*?)!~/g, '') // Spoilers AniList
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n');
  // Balises retirées jusqu'à stabilité : une balise imbriquée (« <<b>i> ») n'en recompose jamais une autre
  let stripped = marked;
  for (let previous = ''; stripped !== previous; ) {
    previous = stripped;
    stripped = stripped.replace(/<[^>]*>/g, '');
  }
  const text = stripped
    .replace(/<[^>]*$/, '') // Balise tronquée en fin de texte
    .replace(/(\*\*|__)(.+?)\1/g, '$2'); // Gras du balisage AniList
  const plain = decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!plain) return null;
  return plain.length > MAX_DESCRIPTION ? `${plain.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…` : plain;
}

/** Synopsis assez long pour être replié (« Lire la suite ») */
export function isLongDescription(text: string): boolean {
  return text.length > 280 || text.split('\n').length > 4;
}

const isEpisode = (episode: number | null): episode is number => episode !== null && Number.isInteger(episode) && episode >= 1;

/**
 * Recherche r/anime du fil de discussion d'un épisode (flair « Episode », titre romaji, « Episode N »).
 * null sans titre ou sans épisode connu.
 */
export function redditSearchUrl(romajiTitle: string | null, episode: number | null): string | null {
  const title = romajiTitle?.replace(/"/g, '').trim();
  if (!title || !isEpisode(episode)) return null;
  const query = `flair:Episode "${title}" "Episode ${episode}"`;
  return `https://www.reddit.com/r/anime/search/?q=${encodeURIComponent(query)}&restrict_sr=1&sort=relevance`;
}

/** Forum MyAnimeList de l'épisode, ou forum de la série si l'épisode est inconnu ; null sans fiche MAL */
export function malForumUrl(idMal: number | null, episode: number | null): string | null {
  if (idMal === null || !Number.isInteger(idMal) || idMal < 1) return null;
  return isEpisode(episode) ? `https://myanimelist.net/anime/${idMal}/_/episode/${episode}` : `https://myanimelist.net/anime/${idMal}/_/forum`;
}
