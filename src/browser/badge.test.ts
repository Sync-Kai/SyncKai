import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { flashSyncBadge as Flash, refreshReviewBadge as Refresh, showSyncingFace as Syncing } from './badge';

const state = vi.hoisted(() => ({ reviews: 0, failed: 0, autoSync: true, expired: false }));

vi.mock('./storage/reviews', () => ({ getPendingReviews: async () => Array.from({ length: state.reviews }) }));
vi.mock('./storage/engagement-store', () => ({ getPendingRatings: async () => [] }));
vi.mock('./storage/sync-queue-store', () => ({ getSyncQueue: async () => [{ status: 'pending' }, ...Array.from({ length: state.failed }, () => ({ status: 'failed' }))] }));
vi.mock('./storage/content-settings', () => ({ getContentSettings: async () => ({ autoSync: state.autoSync }) }));
vi.mock('./storage/tokens', () => ({ isSessionExpired: async (service: string) => state.expired && service === 'mal' }));

let icon = '';
let badge = '';
let api: { flashSyncBadge: typeof Flash; refreshReviewBadge: typeof Refresh; showSyncingFace: typeof Syncing };

beforeEach(async () => {
  Object.assign(state, { reviews: 0, failed: 0, autoSync: true, expired: false });
  icon = badge = '';
  vi.useFakeTimers();
  vi.stubGlobal('chrome', {
    action: {
      setIcon: async ({ path }: { path: Record<string, string> }) => {
        icon = path[16];
      },
      setBadgeText: async ({ text }: { text: string }) => {
        badge = text;
      },
      setBadgeBackgroundColor: async () => undefined,
    },
  });
  vi.resetModules();
  api = await import('./badge');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('icône de la barre d’outils', () => {
  it.each([
    ['rien à signaler, essai en attente', {}, '/icons/icon-16.png', ''],
    ['vérifications en attente', { reviews: 2 }, '/icons/icon-16.png', '2'],
    ['synchro automatique coupée', { autoSync: false }, '/icons/kai-paused-16.png', ''],
    ['synchro abandonnée, même synchro coupée', { failed: 1, autoSync: false }, '/icons/kai-error-16.png', '1'],
    ['session expirée', { expired: true }, '/icons/kai-error-16.png', ''],
  ])('%s', async (_name, change, expectedIcon, expectedBadge) => {
    Object.assign(state, change);
    await api.refreshReviewBadge();
    expect([icon, badge]).toEqual([expectedIcon, expectedBadge]);
  });

  it('synchro : regard vers la flèche, coche 4 s sans badge, puis retour au repos avec le compteur', async () => {
    state.reviews = 1;
    await api.showSyncingFace();
    expect(icon).toBe('/icons/kai-syncing-16.png');
    // Rafraîchissement lancé avant la coche, fini après elle : il ne l'efface pas
    const late = api.refreshReviewBadge();
    await api.flashSyncBadge();
    await late;
    expect([icon, badge]).toEqual(['/icons/kai-saved-16.png', '']);
    await vi.advanceTimersByTimeAsync(4_000);
    expect([icon, badge]).toEqual(['/icons/icon-16.png', '1']);
  });

  it('icône refusée par le navigateur : aucune erreur, badge à jour', async () => {
    state.reviews = 3;
    chrome.action.setIcon = () => Promise.reject(new Error('refusé'));
    await api.refreshReviewBadge();
    expect(badge).toBe('3');
  });
});
