import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../i18n';
import { STORAGE_KEYS } from '../../protocol/storage-keys';
import { isSequelStore, listedEntries, type SequelRecord, type SequelState, type SequelStore } from '../../shared/sequels';
import type { SyncOutcome } from '../../shared/sync.types';
import { installFakeChrome } from '../../test/fake-chrome';

// Actions des notifications de suites (clic, boutons) et mise à jour du store : vrai stockage (fausse API chrome),
// ajout à la liste, popup, onglets et notifications simulés.

const fakes = vi.hoisted(() => ({
  addToList: vi.fn<(payload: { mediaId: number; malId: number | null; status: string }) => Promise<unknown>>(),
  openPopupOn: vi.fn<(screen: string, windowId?: number) => Promise<boolean>>(),
  getLastFocused: vi.fn<(query: { windowTypes: string[] }) => Promise<{ id?: number }>>(),
  windowsUpdate: vi.fn<(id: number, options: { focused: boolean }) => Promise<unknown>>(),
  windowsCreate: vi.fn<(options: { url: string }) => Promise<unknown>>(),
  tabsCreate: vi.fn<(options: { url: string; windowId: number }) => Promise<unknown>>(),
  clear: vi.fn<(id: string) => Promise<boolean>>(),
  update: vi.fn<(id: string, options: { message: string }) => Promise<boolean>>(),
}));

vi.mock('../controls', () => ({ addToList: fakes.addToList }));
vi.mock('../../browser/popup-screen', () => ({ openPopupOn: fakes.openPopupOn }));

const fake = installFakeChrome({ extra: { notifications: { clear: fakes.clear, update: fakes.update }, tabs: { create: fakes.tabsCreate }, windows: { getLastFocused: fakes.getLastFocused, update: fakes.windowsUpdate, create: fakes.windowsCreate } } });
const { handleSequelButton, handleSequelClick, updateSequels } = await import('./actions');

setLocale('fr');

const SEED = { [STORAGE_KEYS.anilistToken]: { accessToken: 'a', expiresAt: Number.MAX_SAFE_INTEGER } };
const record = (id: number, state: SequelState, firstSeenAt: number): SequelRecord => ({
  snapshot: { id, idMal: id === 10 ? 1010 : null, title: `Suite ${id}`, format: 'TV', status: 'NOT_YET_RELEASED', coverUrl: null, siteUrl: `https://anilist.co/anime/${id}`, year: 2027, month: 1, day: 10, season: null, seasonYear: null, sourceId: 1, sourceTitle: 'Série 1' },
  state,
  firstSeenAt,
});
const seedStore = (...records: SequelRecord[]): void => {
  fake.local.seed({ ...SEED, [STORAGE_KEYS.sequelsState]: { records, known: records.map((r) => r.snapshot.id), seeded: ['anilist'], lastCheck: 1 } satisfies SequelStore });
};
const stored = (): SequelRecord[] => {
  const value: unknown = fake.local.peek(STORAGE_KEYS.sequelsState);
  if (!isSequelStore(value)) throw new Error('store absent');
  return value.records;
};
const listed = (): [number, string][] => {
  const value: unknown = fake.local.peek(STORAGE_KEYS.sequelsState);
  if (!isSequelStore(value)) throw new Error('store absent');
  return listedEntries(value).map((entry) => [entry.id, entry.listStatus]);
};
const states = (): Record<number, SequelState> => Object.fromEntries(stored().map((r) => [r.snapshot.id, r.state]));
const synced = (...statuses: ('updated' | 'skipped' | 'error')[]): SyncOutcome => ({
  status: 'synced',
  mediaTitle: 'Suite 10',
  results: statuses.map((status) => ({
    service: 'anilist',
    outcome: status === 'updated' ? { status, progress: 0, completed: false } : status === 'skipped' ? { status, reason: 'Déjà dans ta liste', code: 'already-in-list' } : { status, message: 'Échec' },
  })),
});

beforeEach(() => {
  fake.reset();
  Object.values(fakes).forEach((mock) => mock.mockReset());
  fakes.openPopupOn.mockResolvedValue(true);
  fakes.tabsCreate.mockResolvedValue({});
  fakes.clear.mockResolvedValue(true);
  fakes.update.mockResolvedValue(true);
  fakes.getLastFocused.mockResolvedValue({ id: 7 });
  fakes.windowsUpdate.mockResolvedValue({});
  fakes.windowsCreate.mockResolvedValue({});
  seedStore(record(10, 'new', 100), record(11, 'seen', 200), record(12, 'dismissed', 300));
});

describe('clic sur la notification', () => {
  it('ouvre avant de fermer la notification (elle reste si l’ouverture échoue)', async () => {
    const order: string[] = [];
    fakes.openPopupOn.mockImplementation(async () => order.push('open') > 0);
    fakes.clear.mockImplementation(async () => order.push('clear') > 0);
    await handleSequelClick('synckai-sequel:group:5');
    expect(order).toEqual(['open', 'clear']);
  });

  it('id illisible : clic ignoré', async () => {
    await handleSequelClick('synckai-sequel:abc');
    await handleSequelButton('synckai-sequel:1.5', 0);
    expect(fakes.tabsCreate).not.toHaveBeenCalled();
    expect(fakes.addToList).not.toHaveBeenCalled();
  });

  it('suite seule : navigateur au premier plan, fiche ouverte dans cette fenêtre, puis notification fermée (PNL-02)', async () => {
    const order: string[] = [];
    fakes.windowsUpdate.mockImplementation(async () => order.push('focus'));
    fakes.tabsCreate.mockImplementation(async () => order.push('tab'));
    fakes.clear.mockImplementation(async () => order.push('clear') > 0);
    await handleSequelClick('synckai-sequel:10');
    expect(fakes.windowsUpdate).toHaveBeenCalledWith(7, { focused: true });
    expect(fakes.tabsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/10', windowId: 7 });
    expect(order).toEqual(['focus', 'tab', 'clear']);
    expect(fakes.clear).toHaveBeenCalledWith('synckai-sequel:10');
  });

  it('suite seule, aucune fenêtre normale : fiche dans une nouvelle fenêtre ; refusée, la notification reste (PNL-02)', async () => {
    fakes.getLastFocused.mockRejectedValue(new Error('No last-focused window'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleSequelClick('synckai-sequel:10');
    expect(fakes.windowsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/10' });
    expect(fakes.clear).toHaveBeenCalledTimes(1);
    fakes.windowsCreate.mockRejectedValue(new Error('Failed to create window'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await handleSequelClick('synckai-sequel:10');
    expect(fakes.clear).toHaveBeenCalledTimes(1);
  });

  it('groupée : met au premier plan la dernière fenêtre normale, puis ouvre Activité dans cette fenêtre (XB-02)', async () => {
    const order: string[] = [];
    fakes.windowsUpdate.mockImplementation(async () => order.push('focus'));
    fakes.openPopupOn.mockImplementation(async () => order.push('open') > 0);
    await handleSequelClick('synckai-sequel:group:5');
    expect(fakes.getLastFocused).toHaveBeenCalledWith({ windowTypes: ['normal'] });
    expect(fakes.windowsUpdate).toHaveBeenCalledWith(7, { focused: true });
    expect(fakes.openPopupOn).toHaveBeenCalledWith('activity', 7);
    expect(order).toEqual(['focus', 'open']);
    expect(fakes.tabsCreate).not.toHaveBeenCalled();
    expect(fakes.clear).toHaveBeenCalledWith('synckai-sequel:group:5');
  });

  it('groupée, popup refusé : ouvre la fiche de la première suite visible (la plus récente)', async () => {
    fakes.openPopupOn.mockResolvedValue(false);
    await handleSequelClick('synckai-sequel:group:5');
    expect(fakes.tabsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/11', windowId: 7 });
    expect(fakes.clear).toHaveBeenCalledWith('synckai-sequel:group:5');
  });

  it('groupée, aucune fenêtre normale : popup tenté sans fenêtre, puis le repli', async () => {
    fakes.getLastFocused.mockRejectedValue(new Error('No last-focused window'));
    fakes.openPopupOn.mockResolvedValue(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleSequelClick('synckai-sequel:group:5');
    expect(fakes.windowsUpdate).not.toHaveBeenCalled();
    expect(fakes.openPopupOn).toHaveBeenCalledWith('activity', undefined);
    expect(fakes.windowsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/11' });
  });
});

describe('boutons', () => {
  it('bouton 0 : ajoute à Planning, passe la suite dans listed (À regarder) et met la notification à jour', async () => {
    fakes.addToList.mockResolvedValue(synced('updated'));
    await handleSequelButton('synckai-sequel:10', 0);
    expect(fakes.addToList).toHaveBeenCalledWith({ mediaId: 10, malId: 1010, status: 'PLANNING' });
    expect(states()).toEqual({ 11: 'seen', 12: 'dismissed' });
    expect(listed()).toEqual([[10, 'PLANNING']]);
    expect(fakes.update).toHaveBeenCalledWith('synckai-sequel:10', { message: 'Ajoutée à À regarder' });
  });

  it('bouton 0 : déjà dans la liste → alerte terminée (retirée, id gardé dans known), message dédié', async () => {
    fakes.addToList.mockResolvedValue(synced('skipped'));
    await handleSequelButton('synckai-sequel:10', 0);
    expect(states()[10]).toBeUndefined();
    expect(listed()).toEqual([[10, 'PLANNING']]);
    expect(fake.local.peek(STORAGE_KEYS.sequelsState)).toMatchObject({ known: [10, 11, 12] });
    expect(fakes.update).toHaveBeenCalledWith('synckai-sequel:10', { message: 'Déjà dans ta liste' });
  });

  it('bouton 0 : déjà dans la liste En cours (pas encore sortie) → fiche de la liste En cours, pas À regarder (AN2)', async () => {
    fakes.addToList.mockResolvedValue({ status: 'synced', mediaTitle: 'Suite 10', results: [{ service: 'anilist', outcome: { status: 'skipped', reason: 'Déjà dans ta liste', code: 'already-in-list', listStatus: 'CURRENT' } }] });
    await handleSequelButton('synckai-sequel:10', 0);
    expect(states()[10]).toBeUndefined();
    expect(listed()).toEqual([[10, 'CURRENT']]);
  });

  it('bouton 0 : déjà dans la liste Terminée → alerte terminée, rien dans listed (AN2)', async () => {
    fakes.addToList.mockResolvedValue({ status: 'synced', mediaTitle: 'Suite 10', results: [{ service: 'anilist', outcome: { status: 'skipped', reason: 'Déjà dans ta liste', code: 'already-in-list', listStatus: 'COMPLETED' } }] });
    await handleSequelButton('synckai-sequel:10', 0);
    expect(states()[10]).toBeUndefined();
    expect(listed()).toEqual([]);
    expect(fake.local.peek(STORAGE_KEYS.sequelsState)).toMatchObject({ known: [10, 11, 12] });
  });

  it('bouton 0 : succès partiel (un service en échec) → retirée, ajoutée', async () => {
    fakes.addToList.mockResolvedValue(synced('updated', 'error'));
    await handleSequelButton('synckai-sequel:10', 0);
    expect(states()[10]).toBeUndefined();
  });

  it('bouton 0 : échec → message d\'erreur, suite conservée', async () => {
    fakes.addToList.mockResolvedValue({ status: 'error', message: 'Limite atteinte' } satisfies SyncOutcome);
    await handleSequelButton('synckai-sequel:10', 0);
    expect(states()[10]).toBe('new');
    expect(fakes.update).toHaveBeenCalledWith('synckai-sequel:10', { message: 'Limite atteinte' });
  });

  it('bouton 0 d\u2019une ancienne notification (suite absente du store du compte actuel) : aucun ajout, la fiche s\u2019ouvre au premier plan et la notification se ferme', async () => {
    await handleSequelButton('synckai-sequel:99', 0);
    expect(fakes.addToList).not.toHaveBeenCalled();
    expect(fakes.windowsUpdate).toHaveBeenCalledWith(7, { focused: true });
    expect(fakes.tabsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/99', windowId: 7 });
    expect(fakes.clear).toHaveBeenCalledWith('synckai-sequel:99');
  });

  it('bouton 1 : ouvre la fiche', async () => {
    await handleSequelButton('synckai-sequel:10', 1);
    expect(fakes.tabsCreate).toHaveBeenCalledWith({ url: 'https://anilist.co/anime/10', windowId: 7 });
    expect(fakes.addToList).not.toHaveBeenCalled();
  });

  it('notification groupée, bouton 0 : comme le clic', async () => {
    await handleSequelButton('synckai-sequel:group:5', 0);
    expect(fakes.openPopupOn).toHaveBeenCalledWith('activity', 7);
  });
});

describe('updateSequels', () => {
  it('seen / dismissed / removed', async () => {
    expect(await updateSequels([10], 'seen')).toBe(true);
    expect(await updateSequels([11], 'dismissed')).toBe(true);
    expect(await updateSequels([12], 'removed')).toBe(true);
    expect(states()).toEqual({ 10: 'seen', 11: 'dismissed' });
  });

  it('listed : enregistrement retiré, fiche dans listed (À regarder)', async () => {
    expect(await updateSequels([11], 'listed')).toBe(true);
    expect(states()).toEqual({ 10: 'new', 12: 'dismissed' });
    expect(listed()).toEqual([[11, 'PLANNING']]);
  });

  it('listed avec le statut réel de la liste (« Déjà dans ta liste » depuis une page) : En cours gardé (AN2)', async () => {
    expect(await updateSequels([11], 'listed', undefined, 'CURRENT')).toBe(true);
    expect(listed()).toEqual([[11, 'CURRENT']]);
  });

  it('restore avec ids : dismissed → seen, les autres états inchangés', async () => {
    expect(await updateSequels([10, 12], 'restore')).toBe(true);
    expect(states()).toEqual({ 10: 'new', 11: 'seen', 12: 'seen' });
  });

  it('restore sans id : rétablit toutes les suites masquées', async () => {
    seedStore(record(10, 'dismissed', 100), record(11, 'new', 200), record(12, 'dismissed', 300));
    expect(await updateSequels([], 'restore')).toBe(true);
    expect(states()).toEqual({ 10: 'seen', 11: 'new', 12: 'seen' });
  });

  it('aucune session ouverte : false, store inchangé', async () => {
    fake.local.seed({ [STORAGE_KEYS.sequelsState]: { records: [record(10, 'new', 100)], known: [10], seeded: ['anilist'], lastCheck: 1 } satisfies SequelStore });
    expect(await updateSequels([10], 'dismissed')).toBe(false);
    expect(states()).toEqual({ 10: 'new' });
  });
});
