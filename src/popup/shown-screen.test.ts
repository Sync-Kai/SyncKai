import { describe, expect, it, vi } from 'vitest';
import { createShownScreenFollower } from './shown-screen';
import type { UiState } from './state';

// Section affichée du popup : contrôleurs créés à la première apparition, Agenda et Stats relus à chaque visite

function harness() {
  const handlers = { foryou: vi.fn<() => void>(), agenda: vi.fn<() => void>(), stats: vi.fn<() => void>() };
  const follower = createShownScreenFollower(handlers);
  const go = (...states: UiState[]): void => {
    for (const state of states) follower.follow(state);
  };
  return { handlers, follower, go };
}

describe('createShownScreenFollower', () => {
  it('Stats relue à chaque visite, pas à chaque changement d’état de l’interface', () => {
    const { handlers, go } = harness();
    go({ screen: 'stats', previous: 'watching' }, { screen: 'stats', previous: 'watching' });
    expect(handlers.stats).toHaveBeenCalledTimes(1);
    go({ screen: 'watching', previous: 'watching' }, { screen: 'stats', previous: 'watching' });
    expect(handlers.stats).toHaveBeenCalledTimes(2);
  });

  it('Stats → Réglages → retour à Stats : relue au retour, pas à l’ouverture des Réglages', () => {
    const { handlers, follower, go } = harness();
    go({ screen: 'stats', previous: 'watching' });
    go({ screen: 'settings', previous: 'stats' });
    expect(handlers.stats).toHaveBeenCalledTimes(1);
    expect(follower.lastShown()).toBeNull();
    go({ screen: 'stats', previous: 'stats' });
    expect(handlers.stats).toHaveBeenCalledTimes(2);
    expect(follower.lastShown()).toBe('stats');
  });

  it('Agenda : relu au retour des Réglages ; « Pour toi » créé même derrière les Réglages', () => {
    const { handlers, go } = harness();
    go({ screen: 'agenda', previous: 'watching' }, { screen: 'settings', previous: 'agenda' }, { screen: 'agenda', previous: 'agenda' });
    expect(handlers.agenda).toHaveBeenCalledTimes(2);
    go({ screen: 'settings', previous: 'foryou' });
    expect(handlers.foryou).toHaveBeenCalledTimes(1);
    expect(handlers.stats).not.toHaveBeenCalled();
  });
});
