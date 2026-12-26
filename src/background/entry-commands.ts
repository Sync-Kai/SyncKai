import { t } from '../i18n';
import { isSessionOpen } from '../browser/storage/sessions';
import { expireCachedWatching } from '../browser/storage/watching-cache';
import { isSessionExpired } from '../browser/storage/tokens';
import { SessionChangedError, type SessionEpochs } from '../shared/session-epochs';
import type { ServiceOutcome, ServiceResult } from '../shared/sync.types';
import { entryIdOn, TRACKER_LABELS, type TrackerId } from '../shared/tracker.types';
import { ApiError } from './errors';
import type { RequestLane } from './rate-limit';
import { isSameSeries } from '../shared/watching';
import { withEntryLock } from './sync/entry-lock';
import type { ListEntryState } from './sync/rules';
import type { CatalogMedia, TrackerEntry, TrackerService } from './ports/tracker';
import { createLogger } from '../browser/logger';
import { dropSuggestion } from './recommendations/messages';

// Écriture gardée sur une fiche d'un service (audit 1-I6 / 6-P3) : verrou de la fiche → lecture fraîche → décision pure
// → session revérifiée → écriture. Seul chemin d'écriture des actions sur une entrée (+1 / −1, statut, ajout, note,
// revisionnage, commentaire, retrait), de la synchro et de l'import : un nouveau chemin ne peut plus oublier une étape.

const log = createLogger('entry');

/** Fiche visée sur un service */
export interface EntryTarget {
  tracker: TrackerService;
  id: number;
}

/** Décision prise sur l'entrée relue : résultat sans écriture, ou écriture (faite seulement si la session est toujours ouverte) */
export type EntryStep<R> = { done: R } | { write: () => Promise<R> };

export interface GuardedWrite<R> {
  /** Session du service à laquelle appartient l'écriture : vérifiée avant le verrou puis juste avant l'écriture */
  epoch: number | undefined;
  /** File des requêtes (import : 'background', places réservées avant l'appel) */
  lane?: RequestLane;
  /**
   * Décision pure sur l'entrée relue sous le verrou. `tracker` : le service lié à la session `epoch` (L2), le seul par
   * lequel écrire (une requête partie après une reconnexion à un autre compte est refusée avant l'envoi)
   */
  decide(current: TrackerEntry, tracker: TrackerService): EntryStep<R>;
  /** Résultat quand la session est fermée (déconnexion, autre compte) : rien n'est écrit */
  sessionClosed(): R | Promise<R>;
}

/** Écriture gardée sur UNE fiche ; lève les erreurs d'API (l'appelant décide de leur rendu ou d'une relance). */
export async function runGuarded<R>({ tracker, id }: EntryTarget, { epoch, lane, decide, sessionClosed }: GuardedWrite<R>): Promise<R> {
  if (epoch === undefined || !(await isSessionOpen(tracker.id, epoch))) return sessionClosed();
  // Requêtes liées à la session (L2) : entre la dernière vérification et la lecture du token par la requête, une
  // déconnexion suivie d'une connexion à un autre compte ne lui donne jamais le nouveau token
  const bound = tracker.forSession(epoch);
  // Entrée créée par cette écriture : la série ne doit plus être suggérée
  let created = false;
  // Sous le verrou de la fiche : deux actions simultanées (panneau et popup, synchro et +1) ne se perdent pas
  const result = await withEntryLock(tracker.id, id, async (): Promise<R> => {
    try {
      // Lecture fraîche juste avant l'écriture (la liste a pu changer depuis un autre appareil)
      const current = await bound.getEntry(id, lane);
      const step = decide(current, bound);
      if ('done' in step) return step.done;
      // Déconnexion (puis autre compte) pendant la lecture ou l'attente du verrou : la décision vaut pour l'ancienne session
      if (!(await isSessionOpen(tracker.id, epoch))) return sessionClosed();
      const written = await step.write();
      created = current.entry === null;
      return written;
    } catch (error: unknown) {
      // Requête refusée avant l'envoi : session fermée ou remplacée depuis la vérification
      if (error instanceof SessionChangedError) return sessionClosed();
      throw error;
    }
  });
  // Hors du verrou de la fiche ; un échec ici ne remet pas en cause l'écriture
  if (created) await dropSuggestion(tracker.id, id).catch((error: unknown) => log.warn('Suggestion non retirée du lot :', error));
  return result;
}

/**
 * Identifiant de la fiche sur un service (une seule résolution, audit 6-D9) : AniList = la fiche du catalogue ou de
 * l'écran ; MAL = l'idMal du catalogue, sinon celui de l'écran (entrée MAL sans fiche AniList, idMal absent du catalogue).
 */
export function entryTargetId(service: TrackerId, ref: { mediaId: number | null; malId: number | null }, catalog: CatalogMedia | null = null): number | null {
  return entryIdOn(service, catalog ? { mediaId: catalog.mediaId, malId: catalog.idMal ?? ref.malId } : ref);
}

/** Services connectés où la série a un identifiant */
export function entryTargets(trackers: readonly TrackerService[], ref: { mediaId: number | null; malId: number | null }, catalog: CatalogMedia | null = null): EntryTarget[] {
  return trackers.flatMap((tracker) => {
    const id = entryTargetId(tracker.id, ref, catalog);
    return id !== null ? [{ tracker, id }] : [];
  });
}

/** Résultat d'une action sur un service, avec l'entrée lue avant l'écriture (null : non lue, session fermée ou erreur) */
export interface ServiceRun {
  result: ServiceResult;
  title: string | null;
  entry: ListEntryState | null;
}

/** Action sur une entrée : décision pure sur l'entrée relue (résultat sans écriture, ou écriture qui rend son résultat) */
export interface EntryCommand {
  /** Libellé du journal en cas d'échec (« ajustement », « changement de statut »…) */
  readonly name: string;
  decide(current: TrackerEntry, target: EntryTarget): ServiceOutcome | (() => Promise<ServiceOutcome>);
}

function sessionExpired(service: TrackerId): ServiceOutcome {
  return { status: 'error', message: t('api.sessionExpired', { service: TRACKER_LABELS[service] }), code: 'TOKEN_INVALID' };
}

function errorOutcome(error: unknown): ServiceOutcome {
  return error instanceof ApiError ? { status: 'error', message: error.message, code: error.code } : { status: 'error', message: t('error.unexpected') };
}

/** Action sur UNE fiche ; ne lève jamais (l'échec est un résultat) */
async function runOnService(target: EntryTarget, command: EntryCommand, epochs: SessionEpochs): Promise<ServiceRun> {
  const service = target.tracker.id;
  try {
    return await runGuarded<ServiceRun>(target, {
      epoch: epochs[service],
      // Token refusé pendant l'action (la lecture a fermé la session) : « Session expirée », comme une écriture refusée
      sessionClosed: async () => ({
        result: { service, outcome: (await isSessionExpired(service)) ? sessionExpired(service) : { status: 'skipped', reason: t('sync.sessionClosed') } },
        title: null,
        entry: null,
      }),
      decide: (current, tracker) => {
        const step = command.decide(current, { tracker, id: target.id });
        const run = (outcome: ServiceOutcome): ServiceRun => ({ result: { service, outcome }, title: current.title, entry: current.entry });
        return typeof step === 'function' ? { write: async () => run(await step()) } : { done: run(step) };
      },
    });
  } catch (error: unknown) {
    log.error(`${TRACKER_LABELS[service]} : échec (${command.name})`, error);
    return { result: { service, outcome: errorOutcome(error) }, title: null, entry: null };
  }
}

/**
 * Action sur chaque fiche visée, en parallèle. `epochs` : sessions auxquelles appartient l'action (relevées avant
 * toute requête, ou celles d'une carte « À noter ») ; rien n'est écrit sur une session fermée ou rouverte depuis.
 */
export function runOnServices(targets: readonly EntryTarget[], command: EntryCommand, epochs: SessionEpochs): Promise<ServiceRun[]> {
  return Promise.all(targets.map((target) => runOnService(target, command, epochs)));
}

/**
 * Progression écrite à la main (+1 / −1, ajout à « En cours », revisionnage), absente des dernières synchros : reportée
 * dans la liste « En cours » en cache des services écrits, relue à la prochaine ouverture (POP-01). Sinon un popup rouvert
 * dans les 90 s montrait l'ancien épisode. Ne lève jamais : l'écriture est faite.
 */
export async function refreshCachedProgress(media: { mediaId: number | null; malId: number | null }, results: readonly ServiceResult[], epochs: SessionEpochs): Promise<void> {
  try {
    for (const { service, outcome } of results) {
      const epoch = epochs[service];
      if (outcome.status === 'updated' && epoch !== undefined) await expireCachedWatching(service, epoch, { match: isSameSeries(media), progress: outcome.progress });
    }
  } catch (error: unknown) {
    log.warn('Liste « En cours » en cache non mise à jour :', error);
  }
}
