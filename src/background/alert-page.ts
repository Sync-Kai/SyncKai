import { createLogger } from '../browser/logger';

// Page ouverte depuis une notification (alertes de sortie et de suite) : airing.ts et sequels/actions.ts.

const log = createLogger('alert-page');

/** Dernière fenêtre normale, mise au premier plan : Chrome et Firefox 149+ refusent openPopup pour une fenêtre inactive */
export async function focusLastWindow(): Promise<number | undefined> {
  try {
    const { id } = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (id !== undefined) await chrome.windows.update(id, { focused: true });
    return id;
  } catch (error) {
    log.warn('Fenêtre introuvable :', error);
    return undefined;
  }
}

/**
 * Ouvre `url` au premier plan (tabs.create seul laisse la fenêtre derrière les autres), dans une nouvelle fenêtre s'il n'y en a
 * aucune, puis ferme la notification. Lève si l'ouverture échoue : la notification reste.
 */
export async function openAlertPage(notificationId: string, url: string): Promise<void> {
  const windowId = await focusLastWindow();
  if (windowId === undefined) await chrome.windows.create({ url });
  else await chrome.tabs.create({ url, windowId });
  await chrome.notifications.clear(notificationId);
}
