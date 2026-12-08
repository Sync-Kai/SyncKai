import { describe, expect, it } from 'vitest';
import { MAX_SEARCH_BATCH, MEDIA_FIELDS, NETFLIX_FILTER_FIELDS } from './media';
import { NETFLIX_TITLES_PER_REQUEST } from '../../platforms/netflix/history';

// Complexité AniList d'une recherche groupée (plafond 500 par requête) : ≈ 1 point par champ demandé (imbriqués compris),
// + 2 pour Page et media. Modèle vérifié sur MEDIA_FIELDS (35 mesuré le 2026-10-14 : 18 alias → « got 630 ») ; le chiffre
// de la sélection allégée du filtre Netflix reste NON mesuré tant que le propriétaire n'a pas envoyé une vraie requête de
// NETFLIX_TITLES_PER_REQUEST alias (build de dev) : ce test ne prouve que l'arithmétique.
const ANILIST_MAX_COMPLEXITY = 500;
const complexity = (fields: string): number => (fields.match(/[A-Za-z_]\w*/g) ?? []).length + 2;

describe('complexité des recherches groupées', () => {
  it('MEDIA_FIELDS : 35 par recherche, MAX_SEARCH_BATCH sous le plafond', () => {
    expect(complexity(MEDIA_FIELDS)).toBe(35);
    expect(complexity(MEDIA_FIELDS) * MAX_SEARCH_BATCH).toBeLessThanOrEqual(ANILIST_MAX_COMPLEXITY);
  });

  it('filtre Netflix (sélection allégée) : 19 par recherche, NETFLIX_TITLES_PER_REQUEST sous le plafond', () => {
    expect(complexity(NETFLIX_FILTER_FIELDS)).toBe(19);
    expect(complexity(NETFLIX_FILTER_FIELDS) * NETFLIX_TITLES_PER_REQUEST).toBeLessThanOrEqual(ANILIST_MAX_COMPLEXITY);
  });
});
