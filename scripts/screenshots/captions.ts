import type { StoreLocale } from './params';

// Textes des visuels du Store (docs/store/screenshots.md), style « Ciel » : une seule phrase par image. `\n` = retour à la
// ligne voulu ; un titre qui touche l'interface est signalé en console (banner.ts).

export type ShotId = 1 | 2 | 3 | 4 | 5;

export const SHOT_IDS: readonly ShotId[] = [1, 2, 3, 4, 5];

export const SHOT_FILES: Record<ShotId, string> = {
  1: '01-sync-at-credits',
  2: '02-watch-order',
  3: '03-for-you',
  4: '04-announced',
  5: '05-stats',
};

/** Tuiles promo : non localisables sur le Chrome Web Store, donc en anglais */
export type TileId = 'marquee' | 'small';

export const TILES: Record<TileId, { file: string; width: number; height: number }> = {
  marquee: { file: 'promo-1400x560', width: 1400, height: 560 },
  small: { file: 'promo-440x280', width: 440, height: 280 },
};

export const TILE_TITLE = 'Your anime list,\non autopilot.';

export const CAPTIONS: Record<StoreLocale, Record<ShotId, string>> = {
  fr: {
    1: 'Tu regardes,\nta liste suit.',
    2: 'Toute la saga,\ndans l’ordre.',
    3: 'Ton prochain\nanime.',
    4: 'Les suites,\ndès l’annonce.',
    5: 'Tes animes\nen chiffres.',
  },
  en: {
    1: 'You watch.\nIt’s tracked.',
    2: 'The whole saga,\nin order.',
    3: 'Your next\nanime.',
    4: 'Never miss\na sequel.',
    5: 'Your anime,\nin numbers.',
  },
  de: {
    1: 'Geschaut.\nGespeichert.',
    2: 'Die ganze Saga,\nder Reihe nach.',
    3: 'Dein nächster\nAnime.',
    4: 'Fortsetzungen\nim Blick.',
    5: 'Deine Animes\nin Zahlen.',
  },
};
