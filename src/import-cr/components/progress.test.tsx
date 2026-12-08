// @vitest-environment happy-dom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n';
import type { ReadingStep } from '../view';
import { ReadingCard } from './progress';

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(async () => {
  await act(() => render(null, container));
  container.remove();
});

const netflix = (patch: Partial<Extract<ReadingStep, { kind: 'netflix' }>> = {}): ReadingStep => ({ kind: 'netflix', phase: 'rows', done: 120, total: 0, rows: 120, titles: 0, tabId: 9, ...patch });

async function show(step: ReadingStep, onSideBySide = vi.fn()): Promise<typeof onSideBySide> {
  await act(() => render(<ReadingCard step={step} platform="netflix" onStop={vi.fn()} onSideBySide={onSideBySide} />, container));
  return onSideBySide;
}

const sideBySide = (): HTMLElement | null => container.querySelector('[data-focus="cr-side-by-side"]');

// Onglet Netflix caché : minuteries ralenties par le navigateur (1 410 lignes en 53 min, relevé du 2026-12-08)
describe('lecture Netflix : onglet en arrière-plan', () => {
  it('onglet caché pendant les lignes : avertissement et « Afficher côte à côte », qui replace les fenêtres', async () => {
    const onSideBySide = await show(netflix({ hidden: true }));
    expect(container.textContent).toContain(t('crImport.netflix.hidden'));
    expect(sideBySide()?.textContent).toContain(t('crImport.netflix.sideBySide'));
    await act(() => sideBySide()?.click());
    expect(onSideBySide).toHaveBeenCalledTimes(1);
  });

  it('onglet de nouveau visible, ou phase suivante (plus de clics) : plus d’avertissement', async () => {
    for (const step of [netflix({ hidden: false }), netflix(), netflix({ phase: 'titles', hidden: true, total: 40 })]) {
      await show(step);
      expect(container.textContent).not.toContain(t('crImport.netflix.hidden'));
      expect(sideBySide()).toBeNull();
    }
  });
});
