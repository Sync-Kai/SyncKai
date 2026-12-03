// Section affichée du popup (celle quittée pendant les Réglages) : « Pour toi », Agenda et Stats créent leur contrôleur à
// leur première apparition (rien ne part avant) ; l'Agenda et Stats sont relus quand la section devient la leur, pas à
// chaque changement d'état de l'interface.
import type { Screen, UiState } from './state';

export interface ShownScreenHandlers {
  foryou(): void;
  agenda(): void;
  stats(): void;
}

export interface ShownScreenFollower {
  /** À abonner au store de l'interface */
  follow: (ui: UiState) => void;
  /** Section affichée et relue (null pendant les Réglages) : à relire au changement de langue */
  lastShown: () => Screen | null;
}

export function createShownScreenFollower(handlers: ShownScreenHandlers): ShownScreenFollower {
  let lastShown: Screen | null = null;
  return {
    follow: ({ screen, previous }) => {
      const shown = screen === 'settings' ? previous : screen;
      if (shown === 'foryou') handlers.foryou();
      // Réglages ouverts : la section derrière est relue au retour (compte, langue ou réglages changés entre-temps)
      if (screen === 'settings') {
        lastShown = null;
        return;
      }
      if (shown === lastShown) return;
      lastShown = shown;
      if (shown === 'agenda') handlers.agenda();
      if (shown === 'stats') handlers.stats();
    },
    lastShown: () => lastShown,
  };
}
