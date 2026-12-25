import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// ARCH-05 : captures renommées dans docs/store sans mise à jour du README, quatre images cassées sur la page GitHub
it('README : chaque image et chaque lien relatif mène à un fichier du dépôt', () => {
  const readme = readFileSync('README.md', 'utf8');
  const targets = [...readme.matchAll(/(?:src|href)="([^"]+)"|\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? match[2] ?? '').filter((target) => !/^(?:https?:|mailto:|#)/.test(target));
  expect(targets.length).toBeGreaterThan(5);
  expect(targets.filter((target) => !existsSync(target.split('#')[0]))).toEqual([]);
});
