import { t } from '../../i18n';
import { STORAGE_KEYS } from '../../protocol/storage-keys';
import { openPopupOn } from '../../browser/popup-screen';
import { createLogger } from '../../browser/logger';
import { getOpenSessions, sessionsStillOpen } from '../../browser/storage/sessions';
import { withStorageLock } from '../../browser/storage/lock';
import { addedListStatus, endSequelAlerts, setSequelStates, visibleSequels, type SequelSnapshot, type SequelStore } from '../../shared/sequels';
import type { SessionEpochs } from '../../shared/session-epochs';
import type { ListStatus, SyncOutcome } from '../../shared/sync.types';
import { addToList } from '../controls';
import { SEQUEL_NOTIFICATION_PREFIX, readSequelStore } from './check';

// Actions des notifications de suites (clic, boutons) et mise à jour du store depuis les pages. Le routage par
// préfixe d'id se fait dans airing.ts (aucun écouteur de plus).

const log = createLogger('sequels');
const GROUP_PREFIX = `${SEQUEL_NOTIFICATION_PREFIX}group:`;

export type SequelUpdate = 'seen' | 'dismissed' | 'removed' | 'restore' | 'listed';

/**
 * `restore` : masquée → vue ; sans id, toutes les suites masquées. `listed` : alerte terminée par « + À regarder », la suite
 * passe dans les séries de la liste avec `listStatus` (statut réel quand elle y était déjà, À regarder sinon)
 */
function applyUpdate(store: SequelStore, ids: readonly number[], update: SequelUpdate, listStatus?: ListStatus): SequelStore {
  if (update === 'listed') return endSequelAlerts(store, ids, listStatus);
  if (update !== 'restore') return setSequelStates(store, ids, update);
  const dismissed = store.records.filter((record) => record.state === 'dismissed' && (ids.length === 0 || ids.includes(record.snapshot.id)));
  return setSequelStates(store, dismissed.map((record) => record.snapshot.id), 'seen');
}

/**
 * Change le store, sous le verrou et avec les sessions ouvertes à l'instant, ou `before`, relevées avant une lecture des
 * listes (donnée du compte : jamais recréée après une déconnexion). False sans session ouverte.
 */
export async function writeSequels(change: (store: SequelStore) => SequelStore, before?: SessionEpochs): Promise<boolean> {
  const epochs = before ?? (await getOpenSessions());
  if (Object.keys(epochs).length === 0) return false;
  return withStorageLock(async () => {
    if (!(await sessionsStillOpen(epochs))) return false;
    await chrome.storage.local.set({ [STORAGE_KEYS.sequelsState]: change(await readSequelStore()) });
    return true;
  });
}

/** Change l'état de suites du store (voir writeSequels). False sans session ouverte. `listStatus` : avec `listed` seulement */
export function updateSequels(ids: readonly number[], update: SequelUpdate, before?: SessionEpochs, listStatus?: ListStatus): Promise<boolean> {
  return writeSequels((store) => applyUpdate(store, ids, update, listStatus), before);
}

/** Id AniList d'une notification de suite seule, null s'il est illisible */
function sequelIdOf(notificationId: string): number | null {
  const id = Number(notificationId.slice(SEQUEL_NOTIFICATION_PREFIX.length));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Fiche AniList de la suite : celle du store, sinon l'URL canonique (enregistrement retiré entre-temps) */
async function snapshotOf(id: number): Promise<Pick<SequelSnapshot, 'idMal' | 'siteUrl'>> {
  const found = (await readSequelStore()).records.find((record) => record.snapshot.id === id);
  return found?.snapshot ?? { idMal: null, siteUrl: `https://anilist.co/anime/${id}` };
}

/** Dernière fenêtre normale, mise au premier plan : Chrome et Firefox 149+ refusent openPopup pour une fenêtre inactive */
async function focusLastWindow(): Promise<number | undefined> {
  try {
    const { id } = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (id !== undefined) await chrome.windows.update(id, { focused: true });
    return id;
  } catch (error) {
    log.warn('Fenêtre introuvable :', error);
    return undefined;
  }
}

/** Activité dans le popup ; refusé (Firefox < 149 : pas de geste utilisateur depuis une notification), la fiche de la première suite */
async function openGroup(): Promise<void> {
  if (await openPopupOn('activity', await focusLastWindow())) return;
  const [first] = visibleSequels(await readSequelStore());
  if (first !== undefined) await chrome.tabs.create({ url: first.snapshot.siteUrl });
}

/** Message de la notification après « + Plan to watch » ; `added` : au moins un service a écrit */
function addOutcome(outcome: SyncOutcome): { added: boolean; message: string } {
  if (outcome.status !== 'synced') return { added: false, message: outcome.status === 'error' ? outcome.message : t('error.unexpectedAdd') };
  const outcomes = outcome.results.map((result) => result.outcome);
  if (outcomes.some((o) => o.status === 'updated' || o.status === 'up-to-date')) return { added: true, message: t('sequel.added') };
  // Déjà dans une liste : l'alerte n'a plus d'objet, comme après un ajout
  if (outcomes.some((o) => o.status === 'skipped' && o.code === 'already-in-list')) return { added: true, message: t('sequel.inList') };
  const failed = outcomes.find((o) => o.status === 'error');
  return { added: false, message: failed?.status === 'error' ? failed.message : t('error.unexpectedAdd') };
}

async function addToPlanning(notificationId: string, id: number): Promise<void> {
  // Le store est purgé à la fin de la session : une notification restée dans la barre après une déconnexion ou un changement
  // de compte n'a plus d'enregistrement, et ne doit rien écrire dans la liste du compte actuel (on ouvre la fiche)
  const found = (await readSequelStore()).records.find((record) => record.snapshot.id === id);
  if (found === undefined) {
    await chrome.tabs.create({ url: (await snapshotOf(id)).siteUrl });
    await chrome.notifications.update(notificationId, { message: t('sequel.notification.openEntry') });
    return;
  }
  // `added` : l'alerte est terminée (ajoutée, ou déjà dans la liste) ; la suite rejoint les séries de la liste (« Annoncées »)
  const outcome = await addToList({ mediaId: id, malId: found.snapshot.idMal, status: 'PLANNING' });
  const { added, message } = addOutcome(outcome);
  if (added) await updateSequels([id], 'listed', undefined, addedListStatus(outcome));
  await chrome.notifications.update(notificationId, { message });
}

/** Clic sur le corps de la notification : la fiche de la suite, ou Activité pour la notification groupée */
export async function handleSequelClick(notificationId: string): Promise<void> {
  try {
    // Ouvrir d'abord, fermer ensuite : la notification reste si l'ouverture échoue
    if (notificationId.startsWith(GROUP_PREFIX)) await openGroup();
    else {
      const id = sequelIdOf(notificationId);
      if (id === null) return;
      await chrome.tabs.create({ url: (await snapshotOf(id)).siteUrl });
    }
    await chrome.notifications.clear(notificationId);
  } catch (error) {
    log.error('Ouverture impossible :', error);
  }
}

/** Boutons : suite seule 0 = ajouter, 1 = ouvrir ; groupée 0 = ouvrir Activité */
export async function handleSequelButton(notificationId: string, buttonIndex: number): Promise<void> {
  if (notificationId.startsWith(GROUP_PREFIX)) return buttonIndex === 0 ? handleSequelClick(notificationId) : undefined;
  if (buttonIndex === 1) return handleSequelClick(notificationId);
  if (buttonIndex !== 0) return;
  const id = sequelIdOf(notificationId);
  if (id === null) return;
  try {
    await addToPlanning(notificationId, id);
  } catch (error) {
    log.error('Ajout depuis la notification impossible :', error);
  }
}
