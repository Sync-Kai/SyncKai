import { describe, expect, it } from 'vitest';
import { LOCALES } from '../i18n/locale-codes';
import { seriesOffset, withSeriesOffset } from './agenda';
import { isOptionalPlatform, STREAMING_PLATFORMS } from '../platforms/registry';
import { ACCESS_PLAYERS, DEFAULT_SETTINGS, formatOffsetDraft, isPreferredPlayerOption, MAX_SERIES_OFFSETS, normalizeSettings, OFFSET_RANGE, OFFSET_STEP, parseOffsetDraft, parseOffsetInput, stepOffset } from './settings';

describe('normalizeSettings', () => {
  it('retourne les valeurs par défaut sans données', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('corrompu')).toEqual(DEFAULT_SETTINGS);
  });

  it('conserve des réglages valides', () => {
    const settings = {
      autoSync: false,
      completionTrigger: 'percentage',
      completionPercentage: 90,
      notificationLevel: 'detailed',
      preferredPlayer: 'adn',
      entryService: 'mal',
      ratingPrompt: false,
      catchUpBadge: false,
      airingAlerts: false,
      sequelAlerts: false,
      sequelNotifications: false,
      airingDelayHours: 3,
      language: 'de',
      platformOffsets: { crunchyroll: 30, adn: -15, netflix: 90, disney: 60, prime: 45 },
      seriesOffsets: { '21': { minutes: 120, at: 5 } },
      panelDefaultTab: 'agenda',
      panelLiveProgress: false,
      dormantAfterDays: 90,
    } as const;
    expect(normalizeSettings(settings)).toEqual(settings);
  });

  it('badge des séries à rattraper : affiché par défaut, valeur non booléenne → défaut', () => {
    expect(DEFAULT_SETTINGS.catchUpBadge).toBe(true);
    expect(normalizeSettings({ catchUpBadge: 'no' }).catchUpBadge).toBe(true);
  });

  it('alertes de suite : actives par défaut, une valeur non booléenne redevient active, false est conservé', () => {
    expect(normalizeSettings({})).toMatchObject({ sequelAlerts: true, sequelNotifications: true });
    expect(normalizeSettings({ sequelAlerts: 'non', sequelNotifications: 0 })).toMatchObject({ sequelAlerts: true, sequelNotifications: true });
    expect(normalizeSettings({ sequelAlerts: false, sequelNotifications: false })).toMatchObject({ sequelAlerts: false, sequelNotifications: false });
  });

  it('seuil des séries en sommeil : 30 par défaut, 30 / 60 / 90 / null conservés, toute autre valeur → 30', () => {
    expect(normalizeSettings({}).dormantAfterDays).toBe(30);
    expect(normalizeSettings({ dormantAfterDays: null }).dormantAfterDays).toBeNull();
    for (const days of [30, 60, 90]) expect(normalizeSettings({ dormantAfterDays: days }).dormantAfterDays).toBe(days);
    for (const bad of [45, 0, -30, '60', undefined, NaN]) expect(normalizeSettings({ dormantAfterDays: bad }).dormantAfterDays).toBe(30);
  });

  it('migre les réglages sans délais de sortie (≤ 1.9) : délais par défaut, le reste conservé', () => {
    const legacy = { autoSync: false, preferredPlayer: 'adn', airingDelayHours: 1, language: 'fr' };
    expect(normalizeSettings(legacy)).toMatchObject({
      autoSync: false,
      preferredPlayer: 'adn',
      airingDelayHours: 1,
      platformOffsets: { crunchyroll: 60, adn: 60 },
      seriesOffsets: {},
    });
  });

  it('borne et arrondit les délais de plateforme, rejette les valeurs invalides', () => {
    expect(normalizeSettings({ platformOffsets: { crunchyroll: 99_999, adn: -5000, netflix: 7.4 } }).platformOffsets).toEqual({ crunchyroll: 10080, adn: -1440, netflix: 7, disney: 60, prime: 60 });
    expect(normalizeSettings({ platformOffsets: { crunchyroll: 12.6, adn: 'tard' } }).platformOffsets).toEqual({ crunchyroll: 13, adn: 60, netflix: 60, disney: 60, prime: 60 });
    expect(normalizeSettings({ platformOffsets: [1, 2] }).platformOffsets).toEqual({ crunchyroll: 60, adn: 60, netflix: 60, disney: 60, prime: 60 });
  });

  it('ne garde que les délais de série valides', () => {
    expect(
      normalizeSettings({ seriesOffsets: { '21': { minutes: 30, at: 1 }, '0': { minutes: 10, at: 1 }, abc: { minutes: 5, at: 1 }, '7': { minutes: Number.NaN, at: 1 }, '8': { minutes: 20_000, at: 1 }, '-3': { minutes: 1, at: 1 }, '9': 'x' } }).seriesOffsets,
    ).toEqual({ '21': { minutes: 30, at: 1 }, '8': { minutes: 10080, at: 1 } });
    expect(normalizeSettings({ seriesOffsets: [30] }).seriesOffsets).toEqual({});
    // Date illisible : la plus ancienne (évincée en premier)
    expect(normalizeSettings({ seriesOffsets: { '5': { minutes: 15, at: 'hier' } } }).seriesOffsets).toEqual({ '5': { minutes: 15, at: 0 } });
  });

  it('format ≤ 2.1 (minutes seules) : relu, daté du plus ancien', () => {
    expect(normalizeSettings({ seriesOffsets: { '21': 30, '8': 20_000 } }).seriesOffsets).toEqual({ '21': { minutes: 30, at: 0 }, '8': { minutes: 10080, at: 0 } });
  });

  it('200 délais réglés dans le désordre puis « Ajuster l’heure » sur l’id 21 : le réglage de l’id 21 est gardé (DATA-03)', () => {
    let settings = normalizeSettings({});
    for (let i = 0; i < MAX_SERIES_OFFSETS; i++) settings = normalizeSettings(withSeriesOffset(settings, 1000 + ((i * 37) % MAX_SERIES_OFFSETS), 60, 1_000 + i));
    settings = normalizeSettings(withSeriesOffset(settings, 21, 120, 10_000));
    expect(seriesOffset(settings, 21)).toBe(120);
    expect(Object.keys(settings.seriesOffsets)).toHaveLength(MAX_SERIES_OFFSETS);
  });

  it('au-delà de la limite : les délais les plus récemment réglés sont gardés, jamais selon le mediaId (DATA-03)', () => {
    // 200 délais réglés dans le désordre des identifiants (ids 1000 → 1199, dates mélangées)
    const ids = Array.from({ length: MAX_SERIES_OFFSETS }, (_, i) => 1000 + ((i * 37) % MAX_SERIES_OFFSETS));
    const many = Object.fromEntries(ids.map((id, i) => [String(id), { minutes: 60, at: 1_000 + i }]));
    const settings = normalizeSettings({ seriesOffsets: many });
    expect(Object.keys(settings.seriesOffsets)).toHaveLength(MAX_SERIES_OFFSETS);

    // « Ajuster l'heure » sur une série au plus petit identifiant : gardée, la plus ancienne évincée
    const next = normalizeSettings(withSeriesOffset(settings, 21, 120, 10_000)).seriesOffsets;
    expect(Object.keys(next)).toHaveLength(MAX_SERIES_OFFSETS);
    expect(next['21']).toEqual({ minutes: 120, at: 10_000 });
    expect(next[String(ids[0])]).toBeUndefined();
    expect(next[String(ids[1])]).toBeDefined();
  });

  it('migre l’ancien réglage showToast (≤ 1.3)', () => {
    expect(normalizeSettings({ showToast: false }).notificationLevel).toBe('alerts-only');
    expect(normalizeSettings({ showToast: true }).notificationLevel).toBe('discreet');
    expect(normalizeSettings({ showToast: false, notificationLevel: 'detailed' }).notificationLevel).toBe('detailed');
  });

  it('rejette un niveau de notification ou un lecteur inconnus', () => {
    expect(normalizeSettings({ preferredPlayer: 'netflix' }).preferredPlayer).toBe('netflix');
    expect(normalizeSettings({ notificationLevel: 'bruyant', preferredPlayer: 'hidive' })).toMatchObject({
      notificationLevel: 'discreet',
      preferredPlayer: 'crunchyroll',
    });
  });

  it('accepte chaque langue proposée, rejette une langue inconnue (auto par défaut)', () => {
    for (const language of LOCALES) expect(normalizeSettings({ language }).language).toBe(language);
    expect(normalizeSettings({ language: 'fr' }).language).toBe('fr');
    // Code exact seulement : ni région inconnue, ni casse différente, ni langue non proposée
    for (const language of ['es-MX', 'pt-br', 'zh', 'he', 'klingon', 3, null]) expect(normalizeSettings({ language }).language).toBe('auto');
    expect(normalizeSettings({}).language).toBe('auto');
  });

  it('borne et arrondit le pourcentage, rejette les valeurs invalides', () => {
    expect(normalizeSettings({ completionPercentage: 40 }).completionPercentage).toBe(70);
    expect(normalizeSettings({ completionPercentage: 100 }).completionPercentage).toBe(98);
    expect(normalizeSettings({ completionPercentage: 87.6 }).completionPercentage).toBe(88);
    expect(normalizeSettings({ completionPercentage: Number.NaN }).completionPercentage).toBe(85);
    expect(normalizeSettings({ completionTrigger: 'autre' }).completionTrigger).toBe('credits');
  });

  it('migre les réglages sans options du panneau (≤ 1.9) : dernier onglet, progression en direct affichée', () => {
    const legacy = { autoSync: false, language: 'de', platformOffsets: { crunchyroll: 30, adn: 90 } };
    expect(normalizeSettings(legacy)).toMatchObject({ autoSync: false, language: 'de', panelDefaultTab: 'last', panelLiveProgress: true });
  });

  it('rejette un onglet de panneau inconnu ou une progression en direct non booléenne', () => {
    expect(normalizeSettings({ panelDefaultTab: 'settings', panelLiveProgress: 'oui' })).toMatchObject({ panelDefaultTab: 'last', panelLiveProgress: true });
    expect(normalizeSettings({ panelDefaultTab: 'nowPlaying' }).panelDefaultTab).toBe('nowPlaying');
    expect(normalizeSettings({ panelLiveProgress: false }).panelLiveProgress).toBe(false);
  });
});

describe('normalizeSettings › fiche ouverte par défaut', () => {
  it('réglages antérieurs (sans le champ) : AniList', () => {
    expect(normalizeSettings({ autoSync: false, preferredPlayer: 'adn' }).entryService).toBe('anilist');
  });

  it('conserve MyAnimeList, rejette un service inconnu', () => {
    expect(normalizeSettings({ entryService: 'mal' }).entryService).toBe('mal');
    expect(normalizeSettings({ entryService: 'kitsu' }).entryService).toBe('anilist');
    expect(normalizeSettings({ entryService: 42 }).entryService).toBe('anilist');
  });
});

describe('parseOffsetInput (UI-05)', () => {
  it('champ vide ou blanc : NaN, jamais 0', () => {
    expect(parseOffsetInput('')).toBeNaN();
    expect(parseOffsetInput('   ')).toBeNaN();
  });

  it('nombre saisi : sa valeur (validation par l’appelant)', () => {
    expect(parseOffsetInput('0')).toBe(0);
    expect(parseOffsetInput('-30')).toBe(-30);
    expect(parseOffsetInput('12.5')).toBe(12.5);
  });
});

describe('ACCESS_PLAYERS', () => {
  it('= plateformes à accès optionnel proposables comme lecteur préféré (registre des plateformes)', () => {
    expect(ACCESS_PLAYERS).toEqual(STREAMING_PLATFORMS.filter((platform) => isOptionalPlatform(platform) && isPreferredPlayerOption(platform)));
  });
});

describe('Délai par plateforme, champ des Réglages › Plateformes', () => {
  it('− / + : pas de 15 min, calé sur un multiple de 15 dans le sens du clic', () => {
    expect(OFFSET_STEP).toBe(15);
    expect(stepOffset(60, 1)).toBe(75);
    expect(stepOffset(60, -1)).toBe(45);
    // Valeur saisie hors du pas : le premier multiple de 15 dans le sens du clic
    expect(stepOffset(65, 1)).toBe(75);
    expect(stepOffset(65, -1)).toBe(60);
    expect(stepOffset(-7, 1)).toBe(0);
    expect(stepOffset(-7, -1)).toBe(-15);
    expect(stepOffset(0, -1)).toBe(-15);
  });

  it('− / + : bornés à −1440…10080', () => {
    expect(stepOffset(OFFSET_RANGE.min, -1)).toBe(OFFSET_RANGE.min);
    expect(stepOffset(OFFSET_RANGE.max, 1)).toBe(OFFSET_RANGE.max);
    expect(stepOffset(10_075, 1)).toBe(OFFSET_RANGE.max);
    expect(stepOffset(-1_430, -1)).toBe(OFFSET_RANGE.min);
  });

  it('saisie : entier signé dans les bornes, sinon null (jamais enregistré)', () => {
    expect(parseOffsetDraft('60')).toBe(60);
    expect(parseOffsetDraft(' +75 ')).toBe(75);
    expect(parseOffsetDraft('-30')).toBe(-30);
    // Signe moins typographique affiché par le champ
    expect(parseOffsetDraft('\u221230')).toBe(-30);
    expect(parseOffsetDraft('0')).toBe(0);
    expect(parseOffsetDraft('-0')).toBe(0);
    expect(parseOffsetDraft(String(OFFSET_RANGE.min))).toBe(OFFSET_RANGE.min);
    expect(parseOffsetDraft(String(OFFSET_RANGE.max))).toBe(OFFSET_RANGE.max);
    for (const raw of ['', '  ', '+', '-', '12.5', '1e3', '60 min', 'abc', '--5', String(OFFSET_RANGE.min - 1), String(OFFSET_RANGE.max + 1)]) {
      expect(parseOffsetDraft(raw)).toBeNull();
    }
  });

  it('affichage : signe toujours écrit, moins typographique, sans séparateur de milliers', () => {
    expect(formatOffsetDraft(60)).toBe('+60');
    expect(formatOffsetDraft(0)).toBe('0');
    expect(formatOffsetDraft(-30)).toBe('\u221230');
    expect(formatOffsetDraft(10_080)).toBe('+10080');
    // Aller-retour : ce qui est affiché se relit tel quel
    for (const value of [OFFSET_RANGE.min, -15, 0, 60, OFFSET_RANGE.max]) expect(parseOffsetDraft(formatOffsetDraft(value))).toBe(value);
  });
});
