/** Un service worker (Chrome) ou une page d'événements (Firefox) sans événement ni appel d'API est arrêté après 30 s ; les attentes du budget AniList durent jusqu'à 60 s */
const KEEP_ALIVE_MS = 20_000;

/** Appel d'API toutes les 20 s pendant toute la tâche (sans écouteur ni écriture de stockage) ; `atStart` : aussi au départ */
export async function withKeepAlive<T>(task: () => Promise<T>, atStart = false): Promise<T> {
  const ping = (): void => {
    void chrome.runtime.getPlatformInfo().catch(() => undefined);
  };
  if (atStart) ping();
  const timer = setInterval(ping, KEEP_ALIVE_MS);
  try {
    return await task();
  } finally {
    clearInterval(timer);
  }
}
