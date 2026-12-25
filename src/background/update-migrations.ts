import { migrateLegacySeriesOffsets } from '../browser/storage/agenda-store';
import { bindLegacyDataToSession } from '../browser/storage/account-data';
import { deleteMediaMappingsByPrefix, deleteMediaMappingsIfUnchanged, getMediaMappings } from '../browser/storage/mappings';
import { encryptLegacyTokens } from '../browser/storage/tokens';
import { updateSettings } from '../browser/storage/settings-store';
import { createLogger } from '../browser/logger';
import { isRecord } from '../shared/guards';
import { SETTINGS_STORAGE_KEY } from '../shared/settings';
import { mappingOrigin } from '../shared/sync.types';
import { markOtherSeriesPurgePending, runPendingOtherSeriesPurge } from './sync/mapping-purge';

const log = createLogger('background');

/**
 * Correspondances Netflix enregistrées par la 2.1.0 : calculées avant le correctif des films (série TV homonyme
 * retenue) et des fiches liées à un autre titre Netflix. Recalculées toutes seules au prochain épisode.
 */
const NETFLIX_MAPPINGS_FIXED_IN = '2.1.1';

/**
 * File de relance, notes en attente, synchros récentes et corrections liées au compte depuis la 2.2.0 : celles des
 * versions précédentes sont rattachées aux sessions ouvertes à la mise à jour (le compte connecté est le plus probable).
 */
const ACCOUNT_BINDING_IN = '2.2.0';

/** Délais par série datés depuis la 2.2.0 (DATA-03) : ceux des versions précédentes sont datés de la mise à jour */
const DATED_SERIES_OFFSETS_IN = '2.2.0';

/** Tokens OAuth chiffrés depuis la 2.2.0 (SEC-01) : ceux des versions précédentes, en clair, sont chiffrés à la mise à jour */
const ENCRYPTED_TOKENS_IN = '2.2.0';

/**
 * Correspondances Crunchyroll et ADN apprises avant le correctif SYNC-01 : une suite publiée comme une autre série de la
 * plateforme (Naruto Shippuden) a pu être mise en cache vers la série précédente (Naruto). Correspondances Netflix de la
 * même époque vers une suite (Ranma1/2 : saison 1 envoyée sur la saison 3). Vérifiées sur le catalogue AniList, une seule
 * fois (voir mapping-purge.ts).
 */
const OTHER_SERIES_MAPPINGS_FIXED_IN = '2.3.0';

/**
 * Alertes de suite activées par défaut depuis la 2.5.0 (TERMS-02) : un utilisateur qui avait coupé les alertes de sortie
 * en 2.4.2 garde une extension silencieuse (sequelAlerts coupé, l'alarme horaire est alors supprimée).
 */
const SEQUEL_ALERTS_ADDED_IN = '2.5.0';

/**
 * Correspondances Disney+ apprises avant le correctif des saisons : saison 1 liée seulement à d'autres plateformes sur
 * AniList, écartée, donc toutes les saisons décalées d'un cran (Tokyo Revengers saison 1 → fiche de la saison 2).
 */
const DISNEY_SEASONS_FIXED_IN = '2.6.0';

/** Compare deux versions « x.y.z » ; négatif si a < b, NaN si l'une est illisible. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Migrations à la mise à jour de l'extension (`runtime.onInstalled`, `reason === 'update'`). Chacune ne s'applique
 * qu'en venant d'une version antérieure à son correctif : les mises à jour suivantes gardent les choix manuels.
 */
export async function runUpdateMigrations(previousVersion: string | undefined): Promise<void> {
  if (previousVersion === undefined) return;
  // Version illisible (NaN) : aucune migration
  const before = (fixedIn: string): boolean => compareVersions(previousVersion, fixedIn) < 0;
  if (before(NETFLIX_MAPPINGS_FIXED_IN)) {
    const removed = await deleteMediaMappingsByPrefix('netflix:');
    if (removed > 0) log.info(`Mise à jour depuis ${previousVersion} : ${removed} correspondance(s) Netflix oubliée(s)`);
  }
  if (before(ACCOUNT_BINDING_IN)) {
    const bound = await bindLegacyDataToSession();
    if (bound > 0) log.info(`Mise à jour depuis ${previousVersion} : ${bound} élément(s) rattaché(s) au compte connecté`);
  }
  if (before(DATED_SERIES_OFFSETS_IN)) {
    const dated = await migrateLegacySeriesOffsets();
    if (dated > 0) log.info(`Mise à jour depuis ${previousVersion} : ${dated} délai(s) par série daté(s)`);
  }
  if (before(ENCRYPTED_TOKENS_IN)) {
    // Échec (IndexedDB indisponible) : tokens laissés lisibles, chiffrés au premier accès du service worker (token-access.ts)
    try {
      const sealed = await encryptLegacyTokens();
      if (sealed > 0) log.info(`Mise à jour depuis ${previousVersion} : ${sealed} token(s) chiffré(s)`);
    } catch (error: unknown) {
      log.warn('Tokens non chiffrés à la mise à jour :', error);
    }
  }
  if (before(OTHER_SERIES_MAPPINGS_FIXED_IN)) await markOtherSeriesPurgePending();
  if (before(SEQUEL_ALERTS_ADDED_IN)) await keepSequelAlertsOffForQuietUsers();
  if (before(DISNEY_SEASONS_FIXED_IN)) await forgetLearnedDisneyMappings(previousVersion);
  // Purge en attente, de cette mise à jour ou d'une précédente restée en échec (réseau) : jamais bloquante
  await runPendingOtherSeriesPurge();
}

/** Recalculées au prochain épisode ; choix de l'utilisateur et origine inconnue (peut-être un choix) gardés */
async function forgetLearnedDisneyMappings(previousVersion: string): Promise<void> {
  const learned = Object.entries(await getMediaMappings()).filter(([key, mapping]) => key.startsWith('disney:') && mappingOrigin(mapping) === 'learned');
  if (learned.length === 0) return;
  const removed = await deleteMediaMappingsIfUnchanged(Object.fromEntries(learned));
  log.info(`Mise à jour depuis ${previousVersion} : ${removed} correspondance(s) Disney+ oubliée(s)`);
}

/** Lit les réglages bruts (le normaliseur remplit les défauts et masquerait l'absence de la clé `sequelAlerts`). */
async function keepSequelAlertsOffForQuietUsers(): Promise<void> {
  const stored = (await chrome.storage.local.get(SETTINGS_STORAGE_KEY))[SETTINGS_STORAGE_KEY];
  if (!isRecord(stored) || stored.airingAlerts !== false || 'sequelAlerts' in stored) return;
  await updateSettings({ sequelAlerts: false });
  log.info('Mise à jour : alertes de sortie coupées, alertes de suite coupées aussi');
}
