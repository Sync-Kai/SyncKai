/**
 * Mêmes textes sur les deux stores : le résumé et la description de docs/store/amo-metadata.json (envoyés à AMO avec chaque
 * version par release.yml) sont ceux de docs/store/listing-*.md (collés à la main dans le Chrome Web Store), et citent
 * toutes les plateformes (Netflix oublié en 2.1.0).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLATFORM_LABELS } from '../src/platforms/registry.ts';
import { isRecord } from '../src/shared/guards.ts';

interface AmoMetadata {
  summary: Record<string, string>;
  description: Record<string, string>;
  version?: unknown;
}

const LOCALES = [
  { listing: 'en', amo: 'en-US' },
  { listing: 'fr', amo: 'fr' },
  { listing: 'de', amo: 'de' },
] as const;

function isAmoMetadata(value: unknown): value is AmoMetadata {
  return isRecord(value) && isRecord(value.summary) && isRecord(value.description);
}

/** Blocs ``` d'une fiche : description courte, puis description détaillée */
const blocks = (listing: string): string[] =>
  [...readFileSync(new URL(`../docs/store/listing-${listing}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').matchAll(/^```\n([\s\S]*?)\n```$/gm)].map((match) => match[1]);

const amo: unknown = JSON.parse(readFileSync(new URL('../docs/store/amo-metadata.json', import.meta.url), 'utf8'));

describe('docs/store/amo-metadata.json', () => {
  it('a la forme attendue par l’API AMO (summary, description)', () => {
    expect(isAmoMetadata(amo)).toBe(true);
  });

  it('respecte les limites de l’API AMO (notes de relecture ≤ 3000, résumé ≤ 250 caractères)', () => {
    // Dépassement refusé à l'envoi (« Ensure this field has no more than 3000 characters », 2.2.0)
    if (!isAmoMetadata(amo)) throw new Error('amo-metadata.json invalide');
    const notes = isRecord(amo.version) && typeof amo.version.approval_notes === 'string' ? amo.version.approval_notes : '';
    expect(notes.length).toBeGreaterThan(0);
    expect([...notes].length).toBeLessThanOrEqual(3000);
    for (const summary of Object.values(amo.summary)) expect([...String(summary)].length).toBeLessThanOrEqual(250);
  });

  for (const { listing, amo: locale } of LOCALES) {
    it(`reprend les textes de listing-${listing}.md, toutes plateformes citées (${locale})`, () => {
      if (!isAmoMetadata(amo)) throw new Error('amo-metadata.json invalide');
      const [short, detailed] = blocks(listing);
      expect(amo.summary[locale]).toBe(short);
      expect(amo.description[locale]).toBe(detailed);
      for (const label of Object.values(PLATFORM_LABELS)) expect(`${short}\n${detailed}`).toContain(label);
    });
  }
});
