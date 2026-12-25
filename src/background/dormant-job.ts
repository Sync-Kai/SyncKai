import { t } from '../i18n';
import { createLogger } from '../browser/logger';
import { getOpenSessions } from '../browser/storage/sessions';
import {
  DORMANT_JOB_ALARM,
  DORMANT_JOB_ITEMS_KEY,
  DORMANT_JOB_KEY,
  DORMANT_RESULT_TTL_MS,
  isDormantJob,
  isDormantJobItem,
  mergeWrites,
  notDone,
  startDormantJob,
  type DormantJob,
  type DormantJobItem,
  type DormantJobKind,
  type DormantFollowUpPayload,
  type DormantJobResult,
  type DormantWrite,
  type StartDormantPayload,
} from '../shared/dormant-job';
import { isJobStale } from '../shared/job';
import { sameSessions, type SessionEpochs } from '../shared/session-epochs';
import type { ServiceResult, SyncOutcome } from '../shared/sync.types';
import { TRACKER_IDS, TRACKER_LABELS, type TrackerId } from '../shared/tracker.types';
import { entryKey } from '../shared/watching';
import { setListStatus } from './controls';
import { isRetryableStatus, JOB_RETRY_STATUSES } from './errors';
import { createJobLoop, createJobStore, ensureResumeAlarm, reserveJob, RESUME_ALARM_PERIOD_MIN, type StepResult, type TransientKind } from './jobs/runner';
import { sleep } from './rate-limit';

// Séries en sommeil : « Pause », « Abandonner », « Tout mettre en pause » et leur « Annuler » (POP-05, option a de 2.6) :
// une série à la fois, au rythme du lot, par le chemin de SET_LIST_STATUS (controls.ts › setListStatus : `onlyFrom` relu sous le verrou de la
// fiche). Tâche reprenable (jobs/runner.ts) : popup fermé ou service worker arrêté, le lot continue (alarme de reprise),
// sans jamais réécrire une série (curseur ; une série déjà écrite ne vérifie plus `onlyFrom`). Le popup ne fait que lire
// la tâche (dormant:job) : progression, bilan, jeu d'annulation et séries à réessayer.

const log = createLogger('dormant');

/**
 * Attente entre deux séries d'un lot : deux requêtes AniList par série, au plus 20 par minute, sous la limite dégradée de
 * 30 (PERF-02). Objet mutable : les tests la raccourcissent
 */
export const dormantPace = { ms: 6_000 };

const store = createJobStore<DormantJob>({ key: DORMANT_JOB_KEY, itemsKey: DORMANT_JOB_ITEMS_KEY, isJob: isDormantJob, isItem: isDormantJobItem });

/** Erreur passagère d'un service (même classement que transientKind pour une erreur levée) */
function transientOf(results: readonly ServiceResult[]): TransientKind | null {
  for (const { outcome } of results) {
    if (outcome.status !== 'error') continue;
    if (outcome.code === 'RATE_LIMITED') return 'rate-limit';
    if (outcome.code === 'NETWORK') return 'network';
    if (outcome.httpStatus !== undefined && isRetryableStatus(outcome.httpStatus, JOB_RETRY_STATUSES)) return 'server';
  }
  return null;
}

/** Réponse de setListStatus ramenée à des résultats par service (refus global : erreur de chaque service visé) */
function resultsOf(outcome: SyncOutcome, services: readonly TrackerId[]): ServiceResult[] {
  if (outcome.status === 'synced') return outcome.results;
  // Aucun de ces services connecté : rien à écrire, rien d'échoué
  if (outcome.status !== 'error') return [];
  return services.map((service) => ({ service, outcome: { status: 'error', message: outcome.message, ...(outcome.code ? { code: outcome.code } : {}) } }));
}

/**
 * Sortie de « en cours » sur la liste affichée : écrite, déjà changée ailleurs (relue inchangée sans progression nouvelle :
 * statut posé ailleurs) ou absente ; une série reprise ailleurs (progression relue plus avancée) y reste
 */
function leftShown(result: ServiceResult | undefined, seen: number): boolean {
  const outcome = result?.outcome;
  return outcome?.status === 'updated' || (outcome?.status === 'up-to-date' && outcome.progress <= seen) || (outcome?.status === 'skipped' && outcome.code === 'not-in-list');
}

/** Services visés de la série que cette tâche a déjà écrits (essai précédent, service worker arrêté entre deux écritures) */
function alreadyWritten(job: DormantJob, { entry, services }: DormantJobItem): TrackerId[] {
  const key = entryKey(entry);
  const written = job.written.find((write) => entryKey(write.entry) === key)?.services ?? [];
  return written.filter((service) => services?.includes(service) ?? true);
}

const writtenIn = (results: readonly ServiceResult[]): TrackerId[] => results.filter((r) => r.outcome.status === 'updated').map((r) => r.service);

/** Jeu d'annulation écrit aussitôt : ni une nouvelle tentative de la série, ni un arrêt du service worker ne le perd */
async function saveWrites({ entry }: DormantJobItem, services: TrackerId[], left: boolean): Promise<void> {
  if (services.length === 0 && !left) return;
  const key = entryKey(entry);
  await store.update((j) => j && { ...j, written: services.length > 0 ? mergeWrites(j.written, [{ entry, services }]) : j.written, left: left && !j.left.includes(key) ? [...j.left, key] : j.left });
}

/**
 * Pause, abandon : le service affiché d'abord (garde de progression), les autres seulement s'il l'a écrite, maintenant ou
 * lors d'un essai précédent (`done` : jamais réécrits, ils répondraient « déjà à jour » et arrêteraient la série là,
 * SYNC-01) ; « Annuler » : services écrits.
 */
async function writeItem(job: DormantJob, item: DormantJobItem, done: readonly TrackerId[]): Promise<ServiceResult[]> {
  const { entry } = item;
  const base = { mediaId: entry.mediaId, malId: entry.malId, coverUrl: null, status: job.kind, onlyFrom: job.onlyFrom };
  if (job.kind === 'CURRENT') {
    const services = item.services ?? [...TRACKER_IDS];
    const results = resultsOf(await setListStatus({ ...base, services }, { epochs: job.epochs }), services);
    await saveWrites(item, writtenIn(results), false);
    return results;
  }
  const wanted = (item.services ?? TRACKER_IDS).filter((s) => !done.includes(s));
  const shown = wanted.filter((s) => s === job.service);
  const others = wanted.filter((s) => s !== job.service);
  const first = shown.length > 0 ? resultsOf(await setListStatus({ ...base, services: shown }, { epochs: job.epochs, maxProgress: entry.progress }), shown) : [];
  const shownResult = first.find((r) => r.service === job.service);
  await saveWrites(item, writtenIn(first), leftShown(shownResult, entry.progress));
  // Série encore en sommeil sur la liste affichée (écrite là), ou service déjà écrit ou non visé (« Réessayer »)
  const proceed = shown.length === 0 || shownResult?.outcome.status === 'updated';
  if (!proceed || others.length === 0) return first;
  const rest = resultsOf(await setListStatus({ ...base, services: others }, { epochs: job.epochs }), others);
  await saveWrites(item, writtenIn(rest), false);
  return [...first, ...rest];
}

/** Traite UNE série. Ne lève jamais (setListStatus non plus) */
async function processItem(job: DormantJob, item: DormantJobItem, isLastAttempt: (reason: TransientKind) => boolean): Promise<StepResult> {
  const at = Date.now;
  // Rythme du lot : la première série part aussitôt
  if (job.cursor > 0 && dormantPace.ms > 0) await sleep(dormantPace.ms);
  if (!sameSessions(job.epochs, await getOpenSessions())) {
    log.warn('Compte déconnecté ou changé pendant le lot : arrêt');
    await store.update((j) => j && { ...j, sessionChanged: true });
    const message = t('sync.sessionClosed');
    return { kind: 'event', event: { type: 'stop', message, at: at() }, stop: message };
  }
  const before = job.kind === 'CURRENT' ? [] : alreadyWritten(job, item);
  const results = await writeItem(job, item, before);
  const written = [...before, ...writtenIn(results)];
  const errors = results.filter((r) => r.outcome.status === 'error');
  const detail = errors.map((r) => (r.outcome.status === 'error' ? t('common.serviceMessage', { service: TRACKER_LABELS[r.service], message: r.outcome.message }) : '')).join(' · ');
  const transient = transientOf(results);
  if (transient !== null && !isLastAttempt(transient)) return { kind: 'retry', reason: transient, service: null, error: detail };
  if (errors.length > 0) {
    const failing = errors.map((r) => r.service);
    const message = `${item.entry.title} · ${detail}`;
    // Rien d'écrit nulle part : la série entière est à reprendre
    const failed: DormantJobItem = written.length === 0 && !item.services ? { entry: item.entry } : { entry: item.entry, services: failing };
    await store.update((j) => j && { ...j, toRetry: [...j.toRetry, failed] });
    log.warn(`Lot en sommeil : échec pour ${item.entry.title} :`, detail);
    // Limite ou réseau encore en échec après les nouvelles tentatives : les séries suivantes échoueraient aussi
    const stop = transient === 'rate-limit' || transient === 'network' ? detail : null;
    return { kind: 'event', event: { type: 'item', outcome: written.length > 0 ? 'updated' : 'failed', message, at: at() }, stop };
  }
  return { kind: 'event', event: { type: 'item', outcome: written.length > 0 ? 'updated' : 'skipped', at: at() }, stop: null };
}

const loop = createJobLoop<DormantJob>({
  label: 'séries en sommeil',
  log,
  store,
  alarm: DORMANT_JOB_ALARM,
  accepts: () => true,
  itemKey: ({ entry }) => `${entry.mediaId ?? ''}:${entry.malId ?? ''}`,
  process: processItem,
  onEnd: (job) => log.info(`Lot en sommeil (${job.kind}) ${job.status} : ${job.updated} écrites, ${job.skipped} inchangées, ${job.failed} échecs`),
});

const failure = (code: 'BUSY' | 'NOT_FOUND' | 'NOT_CONNECTED' | 'API_ERROR'): DormantJobResult => ({ ok: false, code, message: t('inline.updateFailed') });

/** Réserve la tâche (une seule à la fois) et lance la boucle */
async function launch(kind: DormantJobKind, items: readonly DormantJobItem[], service: TrackerId, epochs: SessionEpochs, options?: { written?: DormantWrite[]; onlyFrom?: DormantJobKind }): Promise<DormantJobResult> {
  if (items.length === 0) return failure('NOT_FOUND');
  const started = await reserveJob(store, () => startDormantJob(kind, items, service, epochs, Date.now(), options));
  if (started === null) return failure('BUSY');
  await chrome.alarms.create(DORMANT_JOB_ALARM, { periodInMinutes: RESUME_ALARM_PERIOD_MIN });
  log.info(`Lot en sommeil (${kind}) : ${items.length} séries`);
  loop.ensure();
  return { ok: true, data: started };
}

/**
 * Bilan `startedAt` terminé dont « Annuler » / « Réessayer » valent encore : toujours le dernier lot, mêmes sessions qu'au
 * lancement, compte inchangé pendant le lot
 */
async function finishedJob(startedAt: number): Promise<{ job: DormantJob; epochs: SessionEpochs } | null> {
  const job = await store.read();
  if (!job || job.startedAt !== startedAt || job.status === 'running' || job.sessionChanged) return null;
  const epochs = await getOpenSessions();
  return sameSessions(job.epochs, epochs) ? { job, epochs } : null;
}

async function guarded(run: () => Promise<DormantJobResult>): Promise<DormantJobResult> {
  try {
    return await run();
  } catch (error: unknown) {
    log.error('Erreur inattendue (séries en sommeil) :', error);
    return failure('API_ERROR');
  }
}

/** START_DORMANT_JOB : « Pause », « Abandonner » (une série) ou « Tout mettre en pause » des séries affichées en sommeil */
export function startDormantBulk({ service, status, entries }: StartDormantPayload): Promise<DormantJobResult> {
  return guarded(async () => {
    const epochs = await getOpenSessions();
    if (epochs[service] === undefined) return failure('NOT_CONNECTED');
    return launch(status, entries.map((entry) => ({ entry })), service, epochs);
  });
}

/** UNDO_DORMANT_JOB : remet en cours les séries (et services) que ce lot a écrites, depuis le statut qu'il a écrit */
export function undoDormantJob({ startedAt }: DormantFollowUpPayload): Promise<DormantJobResult> {
  return guarded(async () => {
    const found = await finishedJob(startedAt);
    if (found === null || found.job.kind === 'CURRENT') return failure('NOT_FOUND');
    const { job, epochs } = found;
    return launch('CURRENT', job.written.map(({ entry, services }) => ({ entry, services })), job.service, epochs, { onlyFrom: job.kind });
  });
}

/** RETRY_DORMANT_JOB : séries en échec du dernier lot (et celles jamais traitées d'un lot arrêté), écritures précédentes gardées */
export function retryDormantJob({ startedAt }: DormantFollowUpPayload): Promise<DormantJobResult> {
  return guarded(async () => {
    const found = await finishedJob(startedAt);
    if (found === null) return failure('NOT_FOUND');
    const { job, epochs } = found;
    const items = [...job.toRetry, ...notDone(job, await store.readItems())];
    return launch(job.kind, items, job.service, epochs, { written: job.written, onlyFrom: job.onlyFrom });
  });
}

/**
 * Alarme de reprise, démarrage du navigateur, mise à jour : relance un lot interrompu (alarme recréée si elle a disparu) ;
 * un bilan terminé plus ancien que son délai est retiré (plus rien ne le propose).
 */
export async function resumeDormantJob(): Promise<void> {
  const job = await store.read();
  if (job?.status === 'running') {
    if (isJobStale(job, Date.now())) log.info('Reprise du lot en sommeil');
    await ensureResumeAlarm(DORMANT_JOB_ALARM);
    loop.ensure();
    return;
  }
  if (job && Date.now() - job.updatedAt > DORMANT_RESULT_TTL_MS) await store.update((j) => (j && j.status !== 'running' && j.startedAt === job.startedAt ? null : j));
  await chrome.alarms.clear(DORMANT_JOB_ALARM);
}
