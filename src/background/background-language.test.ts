import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIRING_ALARM, SEQUEL_ALARM } from '../browser/airing-alarm';
import { catalogOf } from '../test/catalogs';
import { FakeEvent, installFakeChrome } from '../test/fake-chrome';
import type { AiringCheckResult } from '../shared/airing.types';
import type { SequelCheckResult } from '../shared/sequels';

// Langue du service worker (2026-10-15) : aucun écouteur storage.onChanged, qui réveillait le worker à chaque écriture
// locale d'une page ou d'un script de contenu (mesuré par scripts/ext-e2e/worker-wake.ext.ts) ; la langue des réglages
// est relue avant chaque traitement. Réglage changé sans événement (stockage semé) : comme pendant le sommeil du worker.

const texts = vi.hoisted(() => ({ airing: [] as string[], sequels: [] as string[] }));
/** Durée simulée de CHECK_AIRING (attente du quota AniList), ou échec */
const slow = vi.hoisted(() => ({ ms: 0, fails: false }));
const getPlatformInfo = vi.hoisted(() => vi.fn(async () => ({})));

// Textes traduits au moment du traitement, comme ceux des vrais modules (erreur d'API, bouton de notification)
vi.mock('./airing', async () => {
  const { t } = await import('../i18n');
  return {
    checkNewEpisodes: async (): Promise<AiringCheckResult> => {
      if (slow.ms > 0) await new Promise((resolve) => setTimeout(resolve, slow.ms));
      if (slow.fails) throw new Error('panne');
      return { checkedAt: 1, notified: 0, skipped: null, error: t('airing.unknownError') };
    },
    handleAiringAlarm: async (): Promise<void> => void texts.airing.push(t('common.open')),
    handleNotificationButton: async (): Promise<void> => undefined,
    handleNotificationClick: async (): Promise<void> => undefined,
  };
});

// Passe des suites (alarme unique `synckai:sequels`, PERF-04) : texte traduit au moment du traitement
vi.mock('./sequels/check', async (importActual) => {
  const { t } = await import('../i18n');
  return {
    ...(await importActual<typeof import('./sequels/check')>()),
    checkSequels: async (): Promise<SequelCheckResult> => {
      texts.sequels.push(t('common.open'));
      return { checkedAt: 1, found: 0, notified: 0, skipped: null, error: null };
    },
  };
});

// Scripts des plateformes (imports `?script` de crxjs, sans objet ici)
vi.mock('./platform-access', () => ({ listenPlatformAccess: (): void => undefined }));
vi.mock('./content-reinjection', () => ({ listenContentReinjection: (): void => undefined }));

type Respond =(response: unknown) => void;
const onMessage = new FakeEvent<[unknown, chrome.runtime.MessageSender, Respond]>();
const event = (): FakeEvent<unknown[]> => new FakeEvent<unknown[]>();

const fake = installFakeChrome({
  extensionId: 'synckai-test',
  extra: {
    runtime: {
      id: 'synckai-test',
      getPlatformInfo,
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

/** Message d'une page de l'extension (panneau latéral), réponse attendue */
function send(message: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    onMessage.emit(message, { id: 'synckai-test', url: 'chrome-extension://synckai-test/src/sidepanel/sidepanel.html' }, resolve);
  });
}

/** Langue changée dans les réglages pendant que le worker ne suivait rien : stockage remplacé sans événement */
function changeLanguageSilently(language: string): void {
  fake.local.seed({ settings: { language } });
}

/** Déclenchement de l'alarme horaire des sorties */
const airingAlarm = (): chrome.alarms.Alarm => ({ name: AIRING_ALARM, scheduledTime: Date.now(), persistAcrossSessions: true });

// LIFE-02 : Firefox arrête la page d'événements 30 s après le dernier événement ou appel d'API (relevé dans Firefox 162 :
// filtre de l'import Netflix coupé pendant les 60 s d'attente du quota AniList) ; un message en attente ne suffit pas
describe('message long : le service worker reste éveillé', () => {
  afterEach(() => {
    vi.useRealTimers();
    Object.assign(slow, { ms: 0, fails: false });
  });

  it.each([{ fails: false }, { fails: true }])('60 s d’attente (échec : $fails) : un appel d’API toutes les 20 s au plus, plus aucun après la réponse', async ({ fails }) => {
    await send({ type: 'CHECK_AIRING', payload: null });
    vi.useFakeTimers();
    if (fails) vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(slow, { ms: 60_500, fails });
    getPlatformInfo.mockClear();
    const response = send({ type: 'CHECK_AIRING', payload: null });
    await vi.advanceTimersByTimeAsync(20_500);
    expect(getPlatformInfo).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(41_000);
    await response;
    expect(getPlatformInfo).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getPlatformInfo).toHaveBeenCalledTimes(3);
  });

  it('message court : aucun appel', async () => {
    getPlatformInfo.mockClear();
    await send({ type: 'CHECK_AIRING', payload: null });
    expect(getPlatformInfo).not.toHaveBeenCalled();
  });
});

describe('langue du service worker', () => {
  it('aucun écouteur storage.onChanged posé par l’initialisation de la langue', async () => {
    // Initialisation terminée : un premier message traité
    await send({ type: 'CHECK_AIRING', payload: null });
    expect(fake.local.onChanged.hasListeners()).toBe(false);
    expect(fake.onStorageChanged.hasListeners()).toBe(false);
  });

  it('message traité après un changement de langue : réponse traduite dans la nouvelle langue', async () => {
    changeLanguageSilently('de');
    await expect(send({ type: 'CHECK_AIRING', payload: null })).resolves.toMatchObject({ error: catalogOf('de')['airing.unknownError'] });
    changeLanguageSilently('ja');
    await expect(send({ type: 'CHECK_AIRING', payload: null })).resolves.toMatchObject({ error: catalogOf('ja')['airing.unknownError'] });
  });

  it('alerte de sortie (alarme horaire) : texte dans la langue courante des réglages', async () => {
    changeLanguageSilently('fr');
    fake.alarms.onAlarm.emit(airingAlarm());
    await vi.waitFor(() => expect(texts.airing).toHaveLength(1));
    changeLanguageSilently('es-419');
    fake.alarms.onAlarm.emit(airingAlarm());
    await vi.waitFor(() => expect(texts.airing).toHaveLength(2));
    expect(texts.airing).toEqual([catalogOf('fr')['common.open'], catalogOf('es-419')['common.open']]);
  });

  it('alarme des suites : passe lancée par l’écouteur onAlarm existant, dans la langue courante', async () => {
    changeLanguageSilently('de');
    fake.alarms.onAlarm.emit({ name: SEQUEL_ALARM, scheduledTime: Date.now(), persistAcrossSessions: true });
    await vi.waitFor(() => expect(texts.sequels).toEqual([catalogOf('de')['common.open']]));
    expect(texts.airing).toHaveLength(2);
  });
});
