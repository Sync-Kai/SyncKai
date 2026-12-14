import { afterEach, describe, expect, it } from 'vitest';
import { episodesToCatchUp, seriesToCatchUp, formatDuration, formatRemaining, formatRemainingTotal, remainingMinutes } from './remaining-time';
import type { WatchingEntry } from './watching.types';
import { setLocale } from '../i18n';

// Textes attendus en français, sauf mention contraire
setLocale('fr');
afterEach(() => setLocale('fr'));

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const HOUR = 3_600_000;

function entry(overrides: Partial<WatchingEntry> = {}): WatchingEntry {
  return {
    mediaId: 1,
    malId: 10,
    title: 'Anime',
    coverUrl: null,
    progress: 0,
    totalEpisodes: null,
    updatedAt: null,
    nextEpisode: null,
    airingStatus: null,
    episodeMinutes: 24,
    platforms: [],
    lastSync: null,
    siteUrl: 'https://anilist.co/anime/1',
    ...overrides,
  };
}

const finished = (overrides: Partial<WatchingEntry> = {}): WatchingEntry => entry({ airingStatus: 'FINISHED', totalEpisodes: 23, progress: 7, ...overrides });
const airing = (overrides: Partial<WatchingEntry> = {}): WatchingEntry =>
  entry({ airingStatus: 'RELEASING', totalEpisodes: 12, progress: 2, nextEpisode: { episode: 5, airingAt: NOW + 2 * HOUR }, ...overrides });
/** Série terminée dont le reste vaut exactement `minutes` (1 épisode de cette durée) */
const lasting = (minutes: number): WatchingEntry => finished({ totalEpisodes: 2, progress: 1, episodeMinutes: minutes });

describe('episodesToCatchUp', () => {
  it('série terminée : total − progression', () => {
    expect(episodesToCatchUp(finished(), NOW)).toBe(16);
  });

  it('série annulée : total − progression', () => {
    expect(episodesToCatchUp(finished({ airingStatus: 'CANCELLED' }), NOW)).toBe(16);
  });

  it('en diffusion, prochain épisode E5 pas encore sorti : 4 sortis − 2 vus', () => {
    expect(episodesToCatchUp(airing(), NOW)).toBe(2);
  });

  it('en diffusion, E5 annoncé dans le passé (cache) : 5 sortis − 2 vus', () => {
    expect(episodesToCatchUp(airing({ nextEpisode: { episode: 5, airingAt: NOW - HOUR } }), NOW)).toBe(3);
  });

  it('épisodes sortis inconnus : null', () => {
    expect(episodesToCatchUp(airing({ nextEpisode: null }), NOW)).toBeNull();
    expect(episodesToCatchUp(entry({ airingStatus: 'HIATUS', totalEpisodes: 12, progress: 2 }), NOW)).toBeNull();
    expect(episodesToCatchUp(entry({ airingStatus: 'NOT_YET_RELEASED', totalEpisodes: 12 }), NOW)).toBeNull();
    expect(episodesToCatchUp(finished({ totalEpisodes: null }), NOW)).toBeNull();
  });

  it('rien de sorti (épisode 1 à venir, ou pas encore sortie) : null, pas 0', () => {
    expect(episodesToCatchUp(airing({ progress: 0, nextEpisode: { episode: 1, airingAt: NOW + HOUR } }), NOW)).toBeNull();
    expect(episodesToCatchUp(entry({ airingStatus: 'NOT_YET_RELEASED', nextEpisode: { episode: 1, airingAt: NOW + HOUR } }), NOW)).toBeNull();
    expect(episodesToCatchUp(entry({ airingStatus: 'NOT_YET_RELEASED', nextEpisode: { episode: 3, airingAt: NOW - HOUR } }), NOW)).toBeNull();
  });

  it('à jour ou en avance : 0', () => {
    expect(episodesToCatchUp(finished({ progress: 23 }), NOW)).toBe(0);
    expect(episodesToCatchUp(airing({ progress: 6 }), NOW)).toBe(0);
  });
});

describe('remainingMinutes', () => {
  it('épisodes à rattraper × durée', () => {
    expect(remainingMinutes(finished(), NOW)).toBe(384);
    expect(remainingMinutes(airing(), NOW)).toBe(48);
  });

  it('en diffusion sans date, en pause ou pas encore sortie : null', () => {
    expect(remainingMinutes(airing({ nextEpisode: null }), NOW)).toBeNull();
    expect(remainingMinutes(entry({ airingStatus: 'HIATUS', totalEpisodes: 12, progress: 2 }), NOW)).toBeNull();
    expect(remainingMinutes(entry({ airingStatus: 'NOT_YET_RELEASED', totalEpisodes: 12 }), NOW)).toBeNull();
    expect(remainingMinutes(entry({ airingStatus: 'NOT_YET_RELEASED', nextEpisode: { episode: 1, airingAt: NOW + HOUR } }), NOW)).toBeNull();
  });

  it('à jour ou en avance : null', () => {
    expect(remainingMinutes(finished({ progress: 23 }), NOW)).toBeNull();
    expect(remainingMinutes(airing({ progress: 4 }), NOW)).toBeNull();
    expect(remainingMinutes(airing({ progress: 7 }), NOW)).toBeNull();
  });

  it('durée d\'épisode inconnue (absente, null ou invalide) : null', () => {
    const { episodeMinutes: _omitted, ...withoutMinutes } = finished();
    expect(remainingMinutes(withoutMinutes, NOW)).toBeNull();
    expect(remainingMinutes(finished({ episodeMinutes: null }), NOW)).toBeNull();
    expect(remainingMinutes(finished({ episodeMinutes: 0 }), NOW)).toBeNull();
    expect(remainingMinutes(finished({ episodeMinutes: Number.NaN }), NOW)).toBeNull();
    expect(remainingMinutes(finished({ episodeMinutes: -24 }), NOW)).toBeNull();
    expect(formatRemaining(finished({ episodeMinutes: Number.NaN }), NOW)).toBeNull();
    expect(formatRemaining(finished({ episodeMinutes: -24 }), NOW)).toBeNull();
  });
});

describe('formatDuration', () => {
  it('valeur courte et phrase lue (unité longue)', () => {
    // Espaces d'ICU : insécable devant « heures », ordinaire devant « minutes »
    expect(formatDuration(384)).toEqual({ text: '≈ 6,5 h', spoken: 'Environ 6,5\u00a0heures pour finir' });
    expect(formatDuration(47)).toEqual({ text: '≈ 45 min', spoken: 'Environ 45 minutes pour finir' });
  });

  it('frontière de l\'heure : décidée sur la valeur arrondie', () => {
    expect(formatDuration(57).text).toBe('≈ 55 min');
    expect(formatDuration(58).text).toBe('≈ 1 h');
    expect(formatDuration(59).text).toBe('≈ 1 h');
    expect(formatDuration(58).spoken).toBe('Environ 1\u00a0heure pour finir');
  });

  it('frontière des 10 h', () => {
    expect(formatDuration(584).text).toBe('≈ 9,5 h');
    expect(formatDuration(585).text).toBe('≈ 10 h');
    expect(formatDuration(599).text).toBe('≈ 10 h');
  });

  it('grandes valeurs : séparateur de milliers de la langue', () => {
    expect(formatDuration(1100 * 24).text).toBe('≈ 440 h');
    expect(formatDuration(1667 * 60).text).toBe('≈ 1\u202f667 h');
    setLocale('de');
    expect(formatDuration(1667 * 60).text).toBe('≈ 1.667 Std.');
  });
});

describe('formatRemaining', () => {
  it('série terminée 7/23 à 24 min : « ≈ 6,5 h », lu et détaillé', () => {
    // Unité longue d'Intl.NumberFormat : espace insécable entre le nombre et « heures » en français
    expect(formatRemaining(finished(), NOW)).toEqual({ text: '≈ 6,5 h', spoken: 'Environ 6,5 heures pour finir', detail: '16 épisodes × 24 min' });
  });

  it('série en diffusion : détail des épisodes sortis à voir', () => {
    expect(formatRemaining(airing(), NOW)?.detail).toBe('2 épisodes sortis à voir × 24 min');
    expect(formatRemaining(airing({ progress: 3 }), NOW)?.detail).toBe('1 épisode sorti à voir × 24 min');
  });

  it('un seul épisode d\'une série terminée : singulier', () => {
    expect(formatRemaining(lasting(24), NOW)?.detail).toBe('1 épisode × 24 min');
  });

  it('moins d\'une heure : arrondi à 5 min, 5 min au minimum', () => {
    expect(formatRemaining(lasting(3), NOW)?.text).toBe('≈ 5 min');
    expect(formatRemaining(lasting(47), NOW)?.text).toBe('≈ 45 min');
    expect(formatRemaining(lasting(47), NOW)?.spoken).toBe('Environ 45 minutes pour finir');
  });

  it('de 1 h à moins de 10 h : demi-heure la plus proche, une décimale', () => {
    expect(formatRemaining(lasting(95), NOW)?.text).toBe('≈ 1,5 h');
    expect(formatRemaining(lasting(60), NOW)?.text).toBe('≈ 1 h');
  });

  it('10 h et plus : heures entières', () => {
    expect(formatRemaining(lasting(1240), NOW)?.text).toBe('≈ 21 h');
  });

  it('rien à afficher : null', () => {
    expect(formatRemaining(finished({ progress: 23 }), NOW)).toBeNull();
    expect(formatRemaining(finished({ episodeMinutes: null }), NOW)).toBeNull();
  });

  it('allemand : « ≈ 6,5 Std. »', () => {
    setLocale('de');
    expect(formatRemaining(finished(), NOW)?.text).toBe('≈ 6,5 Std.');
  });

  it('japonais : « 約6.5時間 », sans espace', () => {
    setLocale('ja');
    expect(formatRemaining(finished(), NOW)?.text).toBe('約6.5時間');
  });

  it('anglais : point décimal et détail au pluriel', () => {
    setLocale('en');
    expect(formatRemaining(finished(), NOW)).toEqual({ text: '≈ 6.5 h', spoken: 'About 6.5 hours to finish', detail: '16 episodes × 24 min' });
  });
});

describe('formatRemainingTotal', () => {
  it('somme des séries qui ont une valeur, arrondie comme une ligne : « ≈ 24 h à rattraper · 5 séries »', () => {
    // 5 × 12 épisodes × 24 min = 24 h ; la série à jour et celle sans durée ne comptent pas
    const backlog = [1, 2, 3, 4, 5].map((id) => finished({ mediaId: id, totalEpisodes: 13, progress: 1 }));
    const entries = [...backlog, finished({ progress: 23 }), finished({ episodeMinutes: null })];
    expect(formatRemainingTotal(entries, NOW)).toBe('≈ 24 h à rattraper · 5 séries');
  });

  it('une seule série : singulier', () => {
    expect(formatRemainingTotal([finished(), finished({ progress: 23 })], NOW)).toBe('≈ 6,5 h à rattraper · 1 série');
  });

  it('aucune série avec une valeur (à jour, durée inconnue) ou liste vide : null', () => {
    expect(formatRemainingTotal([finished({ progress: 23 }), finished({ episodeMinutes: null })], NOW)).toBeNull();
    expect(formatRemainingTotal([], NOW)).toBeNull();
  });

  it('un seul « ≈ » (préfixe traduit de la durée) : japonais « 約… »', () => {
    setLocale('ja');
    const text = formatRemainingTotal([finished()], NOW);
    expect(text).toContain('約6.5時間');
    expect(text).not.toContain('≈');
    setLocale('en');
    expect(formatRemainingTotal([finished(), lasting(30)], NOW)).toBe('≈ 7 h to catch up · 2 series');
  });
});

describe('seriesToCatchUp', () => {
  const NOW = Date.UTC(2026, 11, 14, 8, 19);
  const DAY = 86_400_000;

  it('compte une série en retard même sans durée d’épisode connue (cas réel : 2 séries, badge à 1)', () => {
    const tempal = entry({ mediaId: 1, airingStatus: 'FINISHED', progress: 11, totalEpisodes: 12, nextEpisode: null, episodeMinutes: 24 });
    const shinja = entry({ mediaId: 2, airingStatus: 'RELEASING', progress: 9, totalEpisodes: null, nextEpisode: { episode: 11, airingAt: NOW + 6 * DAY }, episodeMinutes: null });
    const upToDate = entry({ mediaId: 3, airingStatus: 'RELEASING', progress: 10, totalEpisodes: 12, nextEpisode: { episode: 11, airingAt: NOW + DAY }, episodeMinutes: 24 });
    expect(seriesToCatchUp([tempal, shinja, upToDate], NOW)).toBe(2);
  });
});
