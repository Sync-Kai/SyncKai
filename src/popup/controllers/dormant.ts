// Groupe « En sommeil » de « Mes séries » (spec 2.5.0 §5.3) : séries en cours sans activité depuis le seuil du réglage,
// hors de la série « Reprendre ». « Pause », « Abandonner », « Tout mettre en pause » et leur « Annuler » / « Réessayer »
// tournent dans le service worker (POP-05, background/dormant-job.ts : une série à la fois, `onlyFrom` relu juste avant
// l'écriture, « Annuler » sur les seuls services écrits) : le popup les lance par un message, une tâche à la fois, et n'en
// lit que l'état (browser/storage/dormant-job.ts) ; bilan dans le bandeau de l'écran, partagé avec la liste, aussi à la
// réouverture (dormant-result.ts). « Garder » mémorisé par service (browser/storage/dormant-keep.ts).
import { t } from '../../i18n';
import { createLogger } from '../../browser/logger';
import { keepDormant as storeKeepMark, readKeepMarks } from '../../browser/storage/dormant-keep';
import { dismissDormantJob, readDormantJob, readDormantJobItems, watchDormantJob } from '../../browser/storage/dormant-job';
import { getOpenSessions } from '../../browser/storage/sessions';
import { dormantEntries, dormantKey, type KeepMark } from '../../shared/dormant';
import { DORMANT_RESULT_TTL_MS, type DormantJob, type DormantJobResult } from '../../shared/dormant-job';
import { sameSessions } from '../../shared/session-epochs';
import type { DormantAfterDays } from '../../shared/settings';
import { TRACKER_IDS, type TrackerId } from '../../shared/tracker.types';
import { entryKey, pickHeroEntry } from '../../shared/watching';
import type { WatchingEntry } from '../../shared/watching.types';
import { createStore, withMember, type AccountState, type ReadonlyStore, type Store } from '../../ui/state';
import { callWorker } from '../../ui/worker-call';
import type { WatchingState } from '../state';
import { dormantJobView } from './dormant-result';
import type { NoticeBanner, WatchingNotice } from './notice';

const log = createLogger('popup');

/** Statuts écrits par le groupe (jamais d'abandon groupé) */
export type DormantStatus = 'PAUSED' | 'DROPPED';

export interface DormantState {
  /** Séries en sommeil (hors « Reprendre »), la plus longtemps inactive d'abord ; vide sans groupe à afficher */
  entries: WatchingEntry[];
  /** Seuil du réglage (jours) ; null : « Jamais » ou réglages pas encore lus */
  thresholdDays: DormantAfterDays;
  /** Séries (entryKey) dont une écriture est demandée, en cours ou attend la fin du lot précédent */
  busy: ReadonlySet<string>;
  /** Lot de plusieurs séries en cours (« Tout mettre en pause », son « Réessayer » ou « Annuler ») : tout le groupe attend */
  bulk: boolean;
  /**
   * « Tout mettre en pause » en cours : séries traitées sur le total, lues dans la tâche (aussi popup rouvert pendant le
   * lot) ; « Réessayer », « Annuler » lancés du bandeau : sur le bandeau ; null sinon
   */
  progress: { done: number; total: number } | null;
}

export interface DormantControllerDeps {
  watching: { store: Store<WatchingState>; banner: NoticeBanner; scheduleRevalidation(): void };
  /** Réglage « Séries en sommeil » ; undefined tant que les réglages ne sont pas lus (aucun groupe) */
  threshold: ReadonlyStore<DormantAfterDays | undefined>;
  /** Comptes : une connexion ou une déconnexion retire « Annuler » (il écrirait sur une autre session) */
  accounts: { store(service: TrackerId): ReadonlyStore<AccountState<unknown>> };
  /** « Annuler » du bandeau porté par l'hôte (qui appelle `undoDormant` puis place le focus) ; absent : appel direct */
  onUndo?: () => void;
  now?: () => number;
}

export interface DormantController {
  readonly store: ReadonlyStore<DormantState>;
  start(): void;
  /** « Pause » : sans confirmation, tâche d'une série, bandeau avec « Annuler » à son bilan */
  pauseDormant(entry: WatchingEntry): Promise<void>;
  /** « Abandonner », après la confirmation en ligne (tâche d'une série) */
  dropDormant(entry: WatchingEntry): Promise<void>;
  /** « Garder » : marque enregistrée, la série quitte le groupe pour un seuil */
  keepDormant(entry: WatchingEntry): Promise<void>;
  /** « Tout mettre en pause », après la confirmation : lot du service worker, résolu à son bilan (popup encore ouvert) */
  pauseAllDormant(): Promise<void>;
  /**
   * « Annuler » du bandeau : tâche inverse du service worker (CURRENT sur les seuls services écrits, `onlyFrom` = le statut
   * écrit) ; renvoie, à son bilan, les séries (entryKey) remises en cours sur le service affiché (focus de l'hôte)
   */
  undoDormant(): Promise<string[]>;
  dispose(): void;
}

/** État de session d'un compte (connecté, déconnecté, expiré), sans le profil qui se recharge seul */
function accountSession(accounts: DormantControllerDeps['accounts'], service: TrackerId): string {
  const account = accounts.store(service).get();
  return account.status === 'logged-out' ? `logged-out:${account.expired}` : account.status;
}

/** Liste affichée modifiée sans relecture : séries retirées (`remove`), séries rétablies ajoutées (`restore`) */
function patchList(watching: Store<WatchingState>, remove: ReadonlySet<string>, restore: readonly WatchingEntry[] = []): void {
  const shown = watching.get();
  if (shown.status !== 'ready' || (remove.size === 0 && restore.length === 0)) return;
  const restoredKeys = new Set(restore.map(entryKey));
  const kept = shown.list.entries.filter((e) => !remove.has(entryKey(e)) && !restoredKeys.has(entryKey(e)));
  watching.set({ ...shown, list: { ...shown.list, entries: [...kept, ...restore] } });
}

/**
 * Séries choisies encore en sommeil, sous leur fiche relue (`dormant` : le groupe). Liste affichée en cours de relecture :
 * la liste relue décide ; relecture en échec : rien n'est écrit (bandeau d'échec, POP-03)
 */
async function stillDormant(watching: DormantControllerDeps['watching'], dormant: () => readonly WatchingEntry[], picked: readonly WatchingEntry[]): Promise<WatchingEntry[]> {
  let unsubscribe = (): void => undefined;
  const shown = await new Promise<WatchingState>((resolve) => {
    unsubscribe = watching.store.subscribe((state) => {
      if (state.status !== 'ready' || !state.refreshing) resolve(state);
    });
  });
  unsubscribe();
  if (shown.status !== 'ready' || shown.error !== null) {
    if (shown.status === 'ready') watching.banner.show({ tone: 'error', text: t('inline.updateFailed'), detail: shown.error ?? t('inline.updateFailed') });
    return [];
  }
  const fresh = new Map(dormant().map((entry) => [entryKey(entry), entry]));
  return picked.flatMap((entry) => fresh.get(entryKey(entry)) ?? []);
}

/** Marques « Garder » du service affiché */
interface KeepMarks {
  /** null tant qu'elles ne sont pas lues (aucun groupe en attendant) */
  get(): { service: TrackerId; marks: Record<string, KeepMark> } | null;
  /** Relues à chaque changement du service affiché */
  sync(): void;
  /** « Garder » : affichée tout de suite, la série retourne dans la liste principale ; retirée si son écriture échoue */
  keep(entry: WatchingEntry, at: number): Promise<void>;
}

function createKeepMarks(watching: DormantControllerDeps['watching'], changed: () => void, disposed: () => boolean): KeepMarks {
  let marks: { service: TrackerId; marks: Record<string, KeepMark> } | null = null;
  /** Lecture des marques après une attente (sans le rétrécissement de type d'avant l'`await`) */
  const currentMarks = (): typeof marks => marks;
  return {
    get: () => marks,
    sync() {
      const shown = watching.store.get();
      if (shown.status !== 'ready' || marks?.service === shown.service) return;
      const service = shown.service;
      marks = null;
      readKeepMarks(service).then(
        (read) => {
          const current = watching.store.get();
          if (disposed() || current.status !== 'ready' || current.service !== service) return;
          marks = { service, marks: read };
          changed();
        },
        (error: unknown) => log.warn('Séries gardées illisibles :', error),
      );
    },
    async keep(entry, at) {
      const shown = watching.store.get();
      if (shown.status !== 'ready' || marks?.service !== shown.service) return;
      const key = dormantKey(entry, shown.service);
      const previous = marks.marks[key];
      marks = { service: shown.service, marks: { ...marks.marks, [key]: { keptAt: at } } };
      changed();
      try {
        await storeKeepMark(shown.service, key, at);
      } catch (error: unknown) {
        log.error('Série non gardée :', error);
        // Relues pendant l'écriture (service affiché changé) : `sync` a pu les remettre à null
        const latest = currentMarks();
        if (latest?.service === shown.service) {
          const rest = { ...latest.marks };
          if (previous) rest[key] = previous;
          else delete rest[key];
          marks = { service: shown.service, marks: rest };
          changed();
        }
        watching.banner.show({ tone: 'error', text: t('inline.updateFailed'), detail: t('inline.updateFailed') });
      }
    },
  };
}

const jobFailure = (message: string): DormantJobResult => ({ ok: false, code: 'API_ERROR', message });

export function createDormantController(deps: DormantControllerDeps): DormantController {
  const { watching } = deps;
  const now = deps.now ?? Date.now;
  const store = createStore<DormantState>({ entries: [], thresholdDays: null, busy: new Set(), bulk: false, progress: null });
  const unsubscribers: (() => void)[] = [];
  let disposed = false;
  const keepMarks = createKeepMarks(watching, () => recompute(), () => disposed);
  /** Dernière tâche lue (stockage ou réponse du service worker) */
  let job: DormantJob | null = null;
  /** Lot dont le bilan est affiché ou écarté (jamais deux fois), et dernière fin d'attente (séries remises en cours) */
  let shownJob: number | null = null;
  let lastEnd: { startedAt: number; keys: string[] } | null = null;
  /** Fins attendues (demande suivante de la file, focus de l'hôte) */
  const waiters = new Map<number, ((keys: string[]) => void)[]>();
  /** Lot lancé depuis le bandeau : progression sur le bouton cliqué ; `startedAt` connu à la réponse */
  let tracking: { startedAt: number | null; update: (done: number) => void } | null = null;
  /** Bandeau du bilan (masqué ou remplacé : le bilan est retiré du stockage), son « Annuler » et la liste où il vaut */
  let jobNotice: { notice: WatchingNotice | null; startedAt: number } | null = null;
  let jobUndo = false;
  let jobUndoCount = 0;
  let undoService: TrackerId | null = null;
  /** Une tâche à la fois : chaque demande attend la fin de la précédente (et d'un lot lancé avant la réouverture) */
  let chain: Promise<unknown> = Promise.resolve();

  function recompute(): void {
    const shown = watching.store.get();
    const threshold = deps.threshold.get() ?? null;
    const marks = keepMarks.get();
    const ready = shown.status === 'ready' && marks !== null && marks.service === shown.service;
    const entries =
      ready && threshold !== null ? dormantEntries(shown.list.entries, { now: now(), thresholdDays: threshold, marks: marks?.marks ?? {}, hero: pickHeroEntry(shown.list.entries), service: shown.service }) : [];
    const current = store.get();
    const same = current.thresholdDays === threshold && current.entries.length === entries.length && current.entries.every((entry, index) => entry === entries[index]);
    if (!same) store.set({ ...current, entries, thresholdDays: threshold });
  }

  const patch = (next: Partial<DormantState>): void => store.set({ ...store.get(), ...next });
  /** Séries marquées occupées, ou libérées */
  const setBusy = (entries: readonly WatchingEntry[], busy: boolean): void => patch({ busy: entries.reduce((set, entry) => withMember(set, entryKey(entry), busy), store.get().busy) });
  const sessionOf = (service: TrackerId): string => accountSession(deps.accounts, service);

  /** Sessions ou liste affichée changées : « Annuler » écrirait ailleurs que là où l'écriture a été faite */
  function dropUndo(): void {
    if (!jobUndo) return;
    jobUndo = false;
    watching.banner.dropUndo();
  }

  const waitEnd = (startedAt: number): Promise<string[]> =>
    lastEnd?.startedAt === startedAt ? Promise.resolve(lastEnd.keys) : new Promise((resolve) => waiters.set(startedAt, [...(waiters.get(startedAt) ?? []), resolve]));
  function ended(startedAt: number, keys: string[]): void {
    lastEnd = { startedAt, keys };
    for (const resolve of waiters.get(startedAt) ?? []) resolve(keys);
    waiters.delete(startedAt);
  }

  function enqueue(task: () => Promise<string[]>): Promise<string[]> {
    const run = chain.then(() => (job?.status === 'running' ? waitEnd(job.startedAt) : null)).then(task);
    chain = run.catch(() => undefined);
    return run;
  }

  /** Tâche lue : « n / N » pendant un lot, bilan à la fin (une fois) */
  function onJob(next: DormantJob | null): void {
    const live = job !== null && next !== null && job.startedAt === next.startedAt && job.status === 'running';
    job = next;
    if (next?.status !== 'running') {
      patch({ bulk: false, progress: null });
      if (next) void showJobResult(next, live);
      return;
    }
    // Un lot plus récent remplace le bilan affiché : son « Annuler » ne vaut plus
    if (jobNotice !== null && jobNotice.startedAt !== next.startedAt) dropUndo();
    if (tracking !== null && (tracking.startedAt ?? next.startedAt) === next.startedAt) {
      tracking.startedAt = next.startedAt;
      tracking.update(next.done);
      return void patch({ bulk: next.total > 1, progress: null });
    }
    patch({ bulk: next.total > 1, progress: next.kind === 'PAUSED' && next.total > 1 ? { done: next.done, total: next.total } : null });
  }

  /**
   * Bilan d'un lot terminé, sur la liste du service où il a été lancé : à sa fin (popup ouvert), ou à la réouverture dans
   * DORMANT_RESULT_TTL_MS sous les mêmes sessions ; plus ancien ou d'une autre session : retiré du stockage
   */
  async function showJobResult(done: DormantJob, live: boolean): Promise<void> {
    const shown = watching.store.get();
    // Liste pas encore affichée : proposé quand elle l'est
    if (shownJob === done.startedAt || shown.status !== 'ready') return;
    shownJob = done.startedAt;
    const [sessions, items] = await Promise.all([getOpenSessions(), done.status === 'stopped' ? readDormantJobItems() : Promise.resolve([])]);
    const valid = now() - done.updatedAt <= DORMANT_RESULT_TTL_MS && sameSessions(done.epochs, sessions);
    if (!valid) void dismissDormantJob(done.startedAt);
    if (!valid || disposed || shown.service !== done.service) return ended(done.startedAt, []);
    const view = dormantJobView(done, items, now());
    patchList(watching.store, view.remove, view.restore);
    tracking = null;
    const undo = view.undo ? (deps.onUndo ?? (() => void controller.undoDormant())) : null;
    watching.banner.show(view.feedback, { undo, retry: view.retry > 0 ? () => void fromBanner('RETRY_DORMANT_JOB', 'retry', view.retry) : null });
    jobNotice = { notice: watching.banner.store.get(), startedAt: done.startedAt };
    jobUndo = view.undo;
    jobUndoCount = done.written.length;
    undoService = done.service;
    if (live) watching.scheduleRevalidation();
    ended(done.startedAt, view.restore.map(entryKey));
  }

  /** Lot lancé : affiché tout de suite (le stockage suit), résolu à son bilan ; refusé : bandeau d'échec */
  async function launched(result: DormantJobResult): Promise<string[]> {
    if (!result.ok) {
      tracking = null;
      patch({ bulk: false, progress: null });
      watching.banner.show({ tone: 'error', text: t('inline.updateFailed'), detail: result.message });
      return [];
    }
    if (tracking !== null) tracking.startedAt = result.data.startedAt;
    if (job?.startedAt !== result.data.startedAt) onJob(result.data);
    return waitEnd(result.data.startedAt);
  }

  /** Pause ou abandon de séries du groupe (après la fin du lot en cours), sur la liste relue (POP-03) */
  function startJob(entries: readonly WatchingEntry[], status: DormantStatus): Promise<string[]> {
    const picked = entries.filter((entry) => !store.get().busy.has(entryKey(entry)));
    if (picked.length === 0) return Promise.resolve([]);
    const many = picked.length > 1;
    setBusy(picked, true);
    if (many) patch({ bulk: true, progress: { done: 0, total: picked.length } });
    return enqueue(async () => {
      const fresh = await stillDormant(watching, () => store.get().entries, picked);
      const shown = watching.store.get();
      if (fresh.length === 0 || shown.status !== 'ready' || disposed) return [];
      if (many) patch({ progress: { done: 0, total: fresh.length } });
      return launched(await callWorker('START_DORMANT_JOB', { service: shown.service, status, entries: fresh }, jobFailure));
    }).finally(() => {
      setBusy(picked, false);
      if (job?.status !== 'running') patch({ bulk: false, progress: null });
    });
  }

  /** « Annuler » ou « Réessayer » du bilan affiché : le bandeau reste, ses boutons inactifs, la progression sur le bouton cliqué */
  function fromBanner(type: 'UNDO_DORMANT_JOB' | 'RETRY_DORMANT_JOB', button: 'undo' | 'retry', total: number): Promise<string[]> {
    if (jobNotice === null) return Promise.resolve([]);
    const { startedAt } = jobNotice;
    // Avant `track` (qui remplace le bandeau) : le bilan reste dans le stockage, le service worker le relit
    jobNotice = null;
    jobUndo = false;
    const update = watching.banner.track(button, total);
    update(0);
    tracking = { startedAt: null, update };
    return enqueue(async () => launched(await callWorker(type, { startedAt }, jobFailure)));
  }

  const controller: DormantController = {
    store,

    start() {
      if (unsubscribers.length > 0) return;
      const sessions = new Map(TRACKER_IDS.map((service) => [service, sessionOf(service)]));
      unsubscribers.push(
        watching.store.subscribe((shown) => {
          keepMarks.sync();
          recompute();
          if (undoService !== null && (shown.status !== 'ready' || shown.service !== undoService)) dropUndo();
          // Bilan lu avant la liste : proposé dès qu'elle est affichée
          if (job !== null && job.status !== 'running') void showJobResult(job, false);
        }),
        ...TRACKER_IDS.map((service) =>
          deps.accounts.store(service).subscribe(() => {
            const next = sessionOf(service);
            if (next === sessions.get(service)) return;
            sessions.set(service, next);
            dropUndo();
          }),
        ),
        deps.threshold.subscribe(recompute),
        // Bandeau du bilan masqué ou remplacé : bilan retiré (son « Annuler » avec)
        watching.banner.store.subscribe((notice) => {
          if (jobNotice === null || notice === jobNotice.notice) return;
          const { startedAt } = jobNotice;
          jobNotice = null;
          jobUndo = false;
          void dismissDormantJob(startedAt).catch((error: unknown) => log.warn('Bilan du lot non retiré :', error));
        }),
        watchDormantJob(onJob),
      );
      keepMarks.sync();
      recompute();
      readDormantJob().then(
        (read) => {
          if (!disposed && job === null) onJob(read);
        },
        (error: unknown) => log.warn('Lot en sommeil illisible :', error),
      );
    },

    pauseDormant: (entry) => startJob([entry], 'PAUSED').then(() => undefined),
    dropDormant: (entry) => startJob([entry], 'DROPPED').then(() => undefined),
    pauseAllDormant: () => (store.get().bulk ? Promise.resolve() : startJob(store.get().entries, 'PAUSED').then(() => undefined)),

    keepDormant: (entry) => keepMarks.keep(entry, now()),

    undoDormant: () => (jobUndo ? fromBanner('UNDO_DORMANT_JOB', 'undo', jobUndoCount) : Promise.resolve([])),

    dispose() {
      disposed = true;
      for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
      for (const resolvers of waiters.values()) for (const resolve of resolvers) resolve([]);
      waiters.clear();
    },
  };

  return controller;
}
