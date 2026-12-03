// Bilan d'un lot des séries en sommeil (tâche du service worker, shared/dormant-job.ts) tel que le popup l'affiche : texte du
// bandeau, « Annuler » / « Réessayer » proposés, séries à retirer de la liste affichée ou à y remettre (pur).
import { formatList, t, tp } from '../../i18n';
import { notDone, type DormantJob, type DormantJobItem } from '../../shared/dormant-job';
import { TRACKER_LABELS } from '../../shared/tracker.types';
import type { WatchingEntry } from '../../shared/watching.types';
import type { InlineFeedback } from '../../ui/state';

const DONE_ONE = { PAUSED: 'watching.dormant.paused', DROPPED: 'watching.dormant.dropped' } as const;

/** « Frieren mise en pause / abandonnée », « 3 séries mises en pause » ; « Annuler » : « remise(s) en cours » ; null sans écriture */
function doneText({ kind, written }: DormantJob): string | null {
  const single = written.length === 1 ? written[0] : undefined;
  if (written.length === 0) return null;
  if (kind === 'CURRENT') return single ? t('watching.dormant.restored', { title: single.entry.title }) : tp('watching.dormant.restoredMany', written.length);
  return single ? t(DONE_ONE[kind], { title: single.entry.title }) : tp('watching.dormant.pausedMany', written.length);
}

/**
 * Bandeau d'un lot : une série absente d'une liste ou déjà sortie de « en cours » ailleurs est inchangée (R8), jamais un
 * avertissement ; seul un échec réel en est un (partiel) ou une erreur (rien d'écrit). Une série refusée en entier ou jamais
 * traitée (lot arrêté) compte en échec : le nombre de séries en échec, jamais le seul « N séries mises en pause »
 */
function feedbackOf(done: string | null, failed: readonly DormantJobItem[], detail: string): InlineFeedback {
  const failedServices = [...new Set(failed.flatMap((item) => item.services ?? []))].map((service) => TRACKER_LABELS[service]);
  if (done === null) return failed.length > 0 ? { tone: 'error', text: t('inline.updateFailed'), detail } : { tone: 'info', text: t('inline.nothingChanged'), detail: t('inline.nothingChanged') };
  if (failed.some((item) => item.services === undefined)) return { tone: 'warning', text: tp('watching.dormant.partial', failed.length, { text: done }), detail };
  if (failed.length > 0) return { tone: 'warning', text: failedServices.length > 0 ? t('inline.partial', { text: done, services: formatList(failedServices) }) : done, detail };
  return { tone: 'success', text: done, detail: done };
}

export interface DormantJobView {
  feedback: InlineFeedback;
  /** « Annuler » : séries écrites par une pause ou un abandon, compte inchangé pendant le lot */
  undo: boolean;
  /** « Réessayer » : séries en échec ou jamais traitées, compte inchangé pendant le lot */
  retry: number;
  /** Séries (entryKey) sorties de « en cours » sur la liste affichée */
  remove: ReadonlySet<string>;
  /** « Annuler » : séries remises en cours sur la liste affichée, actives pour un seuil entier (leur fiche vient de changer) */
  restore: WatchingEntry[];
}

/** Bilan d'un lot terminé ; `items` : séries du lot (celles d'un lot arrêté au-delà du curseur comptent en échec) */
export function dormantJobView(job: DormantJob, items: readonly DormantJobItem[], now: number): DormantJobView {
  const failed = [...job.toRetry, ...notDone(job, items)];
  const restore = job.kind === 'CURRENT' ? job.written.filter((write) => write.services.includes(job.service)).map(({ entry }): WatchingEntry => ({ ...entry, listStatus: 'CURRENT', updatedAt: now })) : [];
  return {
    feedback: feedbackOf(doneText(job), failed, job.messages.join('\n')),
    undo: job.kind !== 'CURRENT' && job.written.length > 0 && !job.sessionChanged,
    retry: job.sessionChanged ? 0 : failed.length,
    remove: new Set(job.kind === 'CURRENT' ? [] : job.left),
    restore,
  };
}
