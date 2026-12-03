import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaRef } from '../shared/engagement.types';
import type { EpisodeInfo } from '../shared/episode.types';
import type { SyncOutcome } from '../shared/sync.types';
import { FakeEvent, installFakeChrome } from '../test/fake-chrome';

// Note et revisionnage envoyés par un script de contenu (SEC-04) : acceptés seulement pour une invite que le service
// worker a renvoyée à CET onglet (EPISODE_COMPLETED), pour la même série, une seule fois, dans les 10 minutes.
// Vrai routage (background.ts) ; synchro, file et écritures de l'engagement simulées.

const mocks = vi.hoisted(() => ({ syncEpisode: vi.fn(), rateMedia: vi.fn(), startRewatch: vi.fn() }));
vi.mock('./sync/sync-service', async (importOriginal) => ({ ...(await importOriginal<typeof import('./sync/sync-service')>()), syncEpisode: mocks.syncEpisode }));
vi.mock('./sync/queue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sync/queue')>()),
  recordSyncOutcome: async (_episode: unknown, _services: unknown, outcome: SyncOutcome) => outcome,
}));
vi.mock('./page-media/page-media', async (importOriginal) => ({ ...(await importOriginal<typeof import('./page-media/page-media')>()), refreshTabPageMedia: async () => undefined }));
vi.mock('./engagement', async (importOriginal) => ({ ...(await importOriginal<typeof import('./engagement')>()), rateMedia: mocks.rateMedia, startRewatch: mocks.startRewatch }));
// Scripts des plateformes (imports `?script` de crxjs, sans objet ici)
vi.mock('./platform-access', () => ({ listenPlatformAccess: (): void => undefined }));
vi.mock('./content-reinjection', () => ({ listenContentReinjection: (): void => undefined }));

type Respond = (response: unknown) => void;
const onMessage = new FakeEvent<[unknown, chrome.runtime.MessageSender, Respond]>();
const event = (): FakeEvent<unknown[]> => new FakeEvent<unknown[]>();

const fake = installFakeChrome({
  extensionId: 'synckai-test',
  extra: {
    runtime: {
      id: 'synckai-test',
      getURL: (path: string) => `chrome-extension://synckai-test/${path.replace(/^\//, '')}`,
      onMessage,
      onInstalled: event(),
      onStartup: event(),
    },
    commands: { onCommand: event() },
    notifications: { onClicked: event(), onButtonClicked: event() },
    permissions: { onAdded: event(), onRemoved: event() },
  },
});
fake.reset({ settings: { language: 'en' } });
await import('./background');

const POPUP: chrome.runtime.MessageSender = { id: 'synckai-test', url: 'chrome-extension://synckai-test/src/popup/popup.html' };
const tab = (id: number): chrome.runtime.MessageSender => ({ id: 'synckai-test', tab: { id } as chrome.tabs.Tab, url: 'https://www.crunchyroll.com/watch/GFRIEREN28/x' });

function send(message: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> {
  return new Promise((resolve) => onMessage.emit(message, sender, resolve));
}

const FRIEREN: MediaRef = { mediaId: 154587, malId: 52991, title: 'Frieren' };
const episode: EpisodeInfo = {
  platform: 'crunchyroll',
  episodeId: 'GFRIEREN28',
  seriesId: 'GFRIEREN',
  seriesSlug: 'frieren',
  animeTitle: 'Frieren',
  seasonNumber: 1,
  seasonTitle: null,
  seasonEpisodeNumber: 28,
  displayedEpisodeNumber: 28,
  episodeTitle: null,
  url: 'https://www.crunchyroll.com/watch/GFRIEREN28/x',
};
const WRITTEN: SyncOutcome = { status: 'synced', mediaTitle: 'Frieren', results: [{ service: 'anilist', outcome: { status: 'updated', progress: 28, completed: true } }] };
const FAILED: SyncOutcome = { status: 'synced', mediaTitle: 'Frieren', results: [{ service: 'anilist', outcome: { status: 'error', message: 'Network' } }] };

/** Fin de série vue dans l'onglet `tabId` : la synchro renvoie l'invite `prompts` */
async function completeIn(tabId: number, prompts: Extract<SyncOutcome, { status: 'synced' }>['prompts']): Promise<void> {
  mocks.syncEpisode.mockResolvedValueOnce({ ...WRITTEN, prompts });
  await send({ type: 'EPISODE_COMPLETED', payload: { episode, services: null } }, tab(tabId));
}
const rate = (sender: chrome.runtime.MessageSender, media: MediaRef = FRIEREN): Promise<unknown> => send({ type: 'RATE_MEDIA', payload: { media, score: 8 } }, sender);

beforeEach(() => {
  fake.reset({ settings: { language: 'en' } });
  vi.clearAllMocks();
  mocks.rateMedia.mockResolvedValue(WRITTEN);
  mocks.startRewatch.mockResolvedValue(WRITTEN);
});
afterEach(() => vi.useRealTimers());

describe('RATE_MEDIA depuis une page tierce (SEC-04)', () => {
  it('sans invite renvoyée à l’onglet : refusé, rien n’est écrit', async () => {
    expect(await rate(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.rateMedia).not.toHaveBeenCalled();
  });

  it('après l’invite de note : écrit une fois, le second message identique est refusé', async () => {
    await completeIn(1, { rate: FRIEREN });
    expect(await rate(tab(1))).toEqual(WRITTEN);
    expect(await rate(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.rateMedia).toHaveBeenCalledTimes(1);
  });

  it('l’invite de l’onglet 1 n’autorise ni l’onglet 2 ni une autre série', async () => {
    await completeIn(1, { rate: FRIEREN });
    expect(await rate(tab(2))).toMatchObject({ status: 'error' });
    expect(await rate(tab(1), { ...FRIEREN, malId: 1 })).toMatchObject({ status: 'error' });
    expect(await rate(tab(1), { ...FRIEREN, mediaId: 1 })).toMatchObject({ status: 'error' });
    expect(mocks.rateMedia).not.toHaveBeenCalled();
  });

  it('invite expirée (plus de 10 minutes) : refusé', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await completeIn(1, { rate: FRIEREN });
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1);
    expect(await rate(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.rateMedia).not.toHaveBeenCalled();
  });

  it('échec de l’écriture : l’invite est gardée (« Réessayer »), puis consommée par la réussite', async () => {
    await completeIn(1, { rate: FRIEREN });
    mocks.rateMedia.mockResolvedValueOnce(FAILED);
    expect(await rate(tab(1))).toEqual(FAILED);
    expect(await rate(tab(1))).toEqual(WRITTEN);
    expect(await rate(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.rateMedia).toHaveBeenCalledTimes(2);
  });

  it('garde : depuis le popup (carte « À noter »), accepté sans invite, à chaque fois', async () => {
    await send({ type: 'RATE_MEDIA', payload: { media: FRIEREN, score: 8, fromCard: true } }, POPUP);
    await send({ type: 'RATE_MEDIA', payload: { media: FRIEREN, score: 8, fromCard: true } }, POPUP);
    expect(mocks.rateMedia).toHaveBeenCalledTimes(2);
    expect(mocks.rateMedia).toHaveBeenCalledWith(FRIEREN, 8, true);
  });
});

describe('START_REWATCH depuis une page tierce (SEC-04)', () => {
  const start = (sender: chrome.runtime.MessageSender): Promise<unknown> => send({ type: 'START_REWATCH', payload: { media: FRIEREN, progress: 3 } }, sender);

  it('sans invite de revisionnage : refusé ; une invite de note ne l’autorise pas', async () => {
    expect(await start(tab(1))).toMatchObject({ status: 'error' });
    await completeIn(1, { rate: FRIEREN });
    expect(await start(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.startRewatch).not.toHaveBeenCalled();
  });

  it('après l’invite de revisionnage : écrit une fois', async () => {
    await completeIn(1, { rewatch: { ...FRIEREN, progress: 3 } });
    expect(await start(tab(1))).toEqual(WRITTEN);
    expect(await start(tab(1))).toMatchObject({ status: 'error' });
    expect(mocks.startRewatch).toHaveBeenCalledTimes(1);
    expect(mocks.startRewatch).toHaveBeenCalledWith(FRIEREN, 3);
  });
});
