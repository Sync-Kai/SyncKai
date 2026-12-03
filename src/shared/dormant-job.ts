import { isRecord } from './guards';
import type { Result } from './result';
import { isJobOf, startJob, type Job, type JobStart } from './job';
import { STORAGE_KEYS } from '../protocol/storage-keys';
import { isSessionEpochs, type SessionEpochs } from './session-epochs';
import { isTrackerId, type TrackerId } from './tracker.types';
import { entryKey } from './watching';
import { isWatchingList, type WatchingEntry } from './watching.types';

// « Tout mettre en pause » des séries en sommeil et son « Annuler » (POP-05, option a de 2.6) : tâche de fond du service
// worker (background/dormant-job.ts, boucle de jobs/runner.ts), persistée dans chrome.storage.local (`dormant:job`, séries
// dans `dormant:job:items`). Le popup la lance par un message, n'en lit que l'état (« n / N », bandeau du bilan), même
// rouvert pendant le lot ; la tâche terminée garde ce que « Annuler » rétablit et ce que « Réessayer » reprend.

export const DORMANT_JOB_KEY = STORAGE_KEYS.dormantJob;
export const DORMANT_JOB_ITEMS_KEY = STORAGE_KEYS.dormantJobItems;
/** Alarme de reprise : relance la boucle si le service worker a été arrêté pendant le lot */
export const DORMANT_JOB_ALARM = 'synckai:dormant-job';
/**
 * Bilan d'un lot terminé (« Annuler », « Réessayer ») encore proposé à la réouverture du popup pendant ce délai ; le bandeau
 * masqué ou remplacé le retire aussitôt (le temps de rouvrir le popup, pas d'annuler une pause ancienne)
 */
export const DORMANT_RESULT_TTL_MS = 2 * 60_000;
/** Séries d'un lot au plus (garde du message) */
export const MAX_DORMANT_ITEMS = 500;

/**
 * Statut écrit : 'PAUSED' (« Pause », « Tout mettre en pause »), 'DROPPED' (« Abandonner », une série) ou 'CURRENT' (leur
 * « Annuler ») ; un « Réessayer » garde le statut du lot qu'il reprend
 */
export type DormantJobKind = 'PAUSED' | 'DROPPED' | 'CURRENT';

/** Série du lot : fiche de la liste affichée ; `services` : services visés (absent : tous les services connectés) */
export interface DormantJobItem {
  entry: WatchingEntry;
  services?: TrackerId[];
}

/** Services réellement écrits pour une série (seuls ceux-là sont rétablis par « Annuler ») */
export interface DormantWrite {
  entry: WatchingEntry;
  services: TrackerId[];
}

export interface DormantJob extends Job<DormantJobKind, DormantJobItem> {
  /** Service de la liste affichée au lancement : sa progression décide si la série est encore en sommeil */
  service: TrackerId;
  /** Sessions ouvertes au lancement : une session fermée ou remplacée arrête le lot, rien n'est plus écrit */
  epochs: SessionEpochs;
  /** Statut exigé à la relecture de chaque entrée : CURRENT pour une pause ou un abandon, le statut écrit pour « Annuler » */
  onlyFrom: DormantJobKind;
  /** Jeu d'annulation : séries écrites et leurs services (réunies avec celles du lot que ce « Réessayer » reprend) */
  written: DormantWrite[];
  /** Séries en échec (`services` : services en échec ; absent : la série entière), reprises par « Réessayer » */
  toRetry: DormantJobItem[];
  /** Séries (entryKey) sorties de « en cours » sur la liste affichée (écrites, déjà changées ailleurs, absentes) : retirées par le popup */
  left: string[];
  /** Compte changé pendant le lot : ni « Annuler » ni « Réessayer » (ils écriraient sur l'autre session) */
  sessionChanged: boolean;
}

/** START_DORMANT_JOB : séries à mettre en pause ou à abandonner (une seule), telles que la liste affichée (de `service`) les montre */
export interface StartDormantPayload {
  service: TrackerId;
  status: 'PAUSED' | 'DROPPED';
  entries: WatchingEntry[];
}

/** UNDO_DORMANT_JOB, RETRY_DORMANT_JOB : bilan visé (refusé s'il a été remplacé par un lot plus récent) */
export interface DormantFollowUpPayload {
  startedAt: number;
}

/** Lancement d'un lot : la tâche créée, ou BUSY (un lot tourne), NOT_FOUND (rien à annuler ou reprendre), NOT_CONNECTED */
export type DormantJobResult = Result<DormantJob, 'BUSY' | 'NOT_FOUND' | 'NOT_CONNECTED' | 'API_ERROR'>;

export function startDormantJob(
  kind: DormantJobKind,
  items: readonly DormantJobItem[],
  service: TrackerId,
  epochs: SessionEpochs,
  now: number,
  { written = [], onlyFrom = kind === 'CURRENT' ? 'PAUSED' : 'CURRENT' }: { written?: DormantWrite[]; onlyFrom?: DormantJobKind } = {},
): JobStart<DormantJob> {
  const { job, items: list } = startJob(kind, items, now);
  return { job: { ...job, service, epochs, onlyFrom, written, toRetry: [], left: [], sessionChanged: false }, items: list };
}

/** Écritures réunies par série (un essai et son « Réessayer ») : un seul « Annuler » par série, services cumulés */
export function mergeWrites(previous: readonly DormantWrite[], next: readonly DormantWrite[]): DormantWrite[] {
  const merged = new Map<string, DormantWrite>();
  for (const write of [...previous, ...next]) {
    const known = merged.get(entryKey(write.entry));
    merged.set(entryKey(write.entry), known ? { ...known, services: [...new Set([...known.services, ...write.services])] } : write);
  }
  return [...merged.values()];
}

/** Séries jamais traitées d'un lot arrêté (erreur bloquante, compte changé), comptées en échec */
export function notDone(job: DormantJob, items: readonly DormantJobItem[]): DormantJobItem[] {
  return job.status === 'stopped' ? items.slice(job.cursor, job.itemCount) : [];
}

const isId = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 1);
const isServices = (v: unknown): v is TrackerId[] => Array.isArray(v) && v.length > 0 && v.length <= 2 && v.every(isTrackerId);

/** Fiche de la liste « En cours » (liens revalidés comme la liste en cache, SEC-04) avec au moins un identifiant */
export function isDormantEntry(value: unknown): value is WatchingEntry {
  return isRecord(value) && isId(value.mediaId) && isId(value.malId) && (value.mediaId !== null || value.malId !== null) && (value.coverUrl === null || typeof value.coverUrl === 'string') && isWatchingList({ service: 'anilist', fetchedAt: 0, entries: [value] });
}

export const isDormantJobItem = (value: unknown): value is DormantJobItem => isRecord(value) && isDormantEntry(value.entry) && (value.services === undefined || isServices(value.services));
const isWrite = (value: unknown): value is DormantWrite => isRecord(value) && isDormantEntry(value.entry) && isServices(value.services);
/** Payload de START_DORMANT_JOB (page de l'extension) : au moins une série, au plus MAX_DORMANT_ITEMS, sans doublon */
export const isStartDormantPayload = (p: unknown): p is StartDormantPayload =>
  isRecord(p) &&
  isTrackerId(p.service) &&
  (p.status === 'PAUSED' || p.status === 'DROPPED') &&
  Array.isArray(p.entries) &&
  p.entries.length > 0 &&
  // Jamais d'abandon groupé
  p.entries.length <= (p.status === 'DROPPED' ? 1 : MAX_DORMANT_ITEMS) &&
  p.entries.every(isDormantEntry) &&
  new Set(p.entries.map(entryKey)).size === p.entries.length;
export const isDormantFollowUpPayload = (p: unknown): p is DormantFollowUpPayload => isRecord(p) && typeof p.startedAt === 'number' && Number.isFinite(p.startedAt);
const isKind = (v: unknown): v is DormantJobKind => v === 'PAUSED' || v === 'DROPPED' || v === 'CURRENT';

export function isDormantJob(value: unknown): value is DormantJob {
  return (
    isRecord(value) &&
    isTrackerId(value.service) &&
    isSessionEpochs(value.epochs) &&
    Array.isArray(value.written) &&
    value.written.every(isWrite) &&
    Array.isArray(value.toRetry) &&
    value.toRetry.every(isDormantJobItem) &&
    isKind(value.onlyFrom) &&
    Array.isArray(value.left) &&
    value.left.every((key) => typeof key === 'string') &&
    typeof value.sessionChanged === 'boolean' &&
    isJobOf(value, isKind, isDormantJobItem)
  );
}
