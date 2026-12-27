import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kai } from './kai';

/** Nœud minimal (pas de DOM dans les tests unitaires) : balise, attributs, enfants, texte */
interface FakeNode {
  tag: string;
  attrs: Record<string, string>;
  children: FakeNode[];
  textContent: string;
  setAttribute(key: string, value: string): void;
  append(...nodes: FakeNode[]): void;
}

function fakeNode(tag: string): FakeNode {
  const node: FakeNode = {
    tag,
    attrs: {},
    children: [],
    textContent: '',
    setAttribute: (key, value) => {
      node.attrs[key] = value;
    },
    append: (...nodes) => {
      node.children.push(...nodes);
    },
  };
  return node;
}

/** Valeurs d'un attribut dans tout l'arbre */
const values = (node: FakeNode, name: string): string[] => [...(name in node.attrs ? [node.attrs[name]] : []), ...node.children.flatMap((child) => values(child, name))];
const draw = (...args: Parameters<typeof kai>): FakeNode => kai(...args) as unknown as FakeNode;

beforeEach(() => {
  vi.stubGlobal('document', { createElementNS: (_ns: string, tag: string) => fakeNode(tag) });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('kai', () => {
  it('par défaut : mêmes tracés et couleurs que le logo', () => {
    const logo = readFileSync(new URL('../../assets/brand/kai-icon.svg', import.meta.url), 'utf8');
    const node = draw('', { tile: true });
    for (const value of [...values(node, 'd'), ...values(node, 'stop-color')]) expect(logo).toContain(`"${value}"`);
  });

  it('un regard différent par expression', () => {
    const eyes = [draw(''), draw('', { expression: 'happy' }), draw('', { expression: 'sleep' }), draw('', { expression: 'saved' })].map((node) => values(node, 'd').at(-1));
    expect(new Set(eyes).size).toBe(4);
  });

  it('ids de dégradés propres à chaque instance', () => {
    const ids = [draw('', { tile: true }), draw('', { tile: true })].flatMap((node) => values(node, 'id'));
    expect(new Set(ids).size).toBe(4);
  });
});
