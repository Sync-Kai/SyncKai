import { t } from '../i18n';
import type { CrImportJob, CrImportPlan } from '../shared/cr-import';
import type { ReadProgress } from './sources/source';
import type { PaceSample, PageState, PhasePace, PlatformTab, ReadStep, Step } from './state';

// Règles d'affichage de la page d'import, sans DOM (testées) : écran montré selon l'état relu (tâche, aperçu, étape),
// étape de l'indicateur, état de chaque plateforme (tuiles, barre d'action), textes de lecture et d'analyse.

/** Lecture en cours (Crunchyroll / ADN ou Netflix) */
export type ReadingStep = Extract<Step, { tabId: number }>;

export type ImportScreen =
  /** Comptes, accès et tâche relus : ni tuiles ni bouton tant que ce n'est pas fini */
  | { kind: 'loading' }
  /** Étape 1 : plateforme, onglet, « Lire mon historique » */
  | { kind: 'choose' }
  /** Étape 2 : lecture dans l'onglet */
  | { kind: 'reading'; step: ReadingStep }
  /** Étape 3 : historique lu, analyse demandée au service worker */
  | { kind: 'starting' }
  | { kind: 'analyzing'; job: CrImportJob }
  /** Analyse arrêtée ou interrompue avant l'aperçu */
  | { kind: 'analyze-ended'; job: CrImportJob }
  /** Étapes 4 et 5 : aperçu, avec l'import en cours ou son bilan (`job` : tâche d'import seulement) */
  | { kind: 'preview'; plan: CrImportPlan; job: CrImportJob | null };

/** Écran affiché ; une analyse en cours l'emporte sur l'écran de connexion (page rouverte, autre onglet) */
export function importScreen(page: Pick<PageState, 'loaded' | 'job' | 'plan' | 'step'>): ImportScreen {
  const { job, plan, step } = page;
  if (!page.loaded) return { kind: 'loading' };
  if (job?.kind === 'cr-analyze' && job.status === 'running') return { kind: 'analyzing', job };
  if (plan) return { kind: 'preview', plan, job: job?.kind === 'cr-apply' ? job : null };
  if (job?.kind === 'cr-analyze' && job.status !== 'done') return { kind: 'analyze-ended', job };
  if (step.kind === 'reading' || step.kind === 'netflix') return { kind: 'reading', step };
  if (step.kind === 'starting') return { kind: 'starting' };
  return { kind: 'choose' };
}

/** Étapes de l'indicateur, dans l'ordre */
export const IMPORT_STEPS = ['platform', 'reading', 'analysis', 'preview', 'import'] as const;
export type ImportStepId = (typeof IMPORT_STEPS)[number];

/** Étape en cours, de 1 à 5 ; 6 : import terminé, toutes les étapes faites */
export function currentStep(screen: ImportScreen): number {
  switch (screen.kind) {
    case 'loading':
    case 'choose':
      return 1;
    case 'reading':
      return 2;
    case 'starting':
    case 'analyzing':
    case 'analyze-ended':
      return 3;
    case 'preview':
      // Import terminé : toutes les étapes faites ; arrêté ou interrompu : l'étape 5 reste en cours
      return screen.job === null ? 4 : screen.job.status === 'done' ? 6 : 5;
  }
}

export type PlatformStatus = { kind: 'access' } | { kind: 'ready'; tabId: number; title: string | null } | { kind: 'waiting' } | { kind: 'none' };

/**
 * État d'une plateforme (sa tuile, et la barre d'action quand elle est choisie) : accès à autoriser avant tout, puis onglet
 * prêt, en attente de l'onglet ouvert par « Ouvrir … » (`opening`), ou aucun onglet
 */
export function platformStatus(tab: PlatformTab, opening: boolean): PlatformStatus {
  if (tab.access === false) return { kind: 'access' };
  if (tab.tabId !== null) return { kind: 'ready', tabId: tab.tabId, title: tab.tabTitle };
  return opening ? { kind: 'waiting' } : { kind: 'none' };
}

const MINUTE_MS = 60_000;

/** Progression ajoutée à la dernière minute ; en tête, la dernière d'avant cette minute : base du rythme */
function addSample(samples: readonly PaceSample[], at: number, done: number): PaceSample[] {
  const kept = samples.slice(Math.max(0, samples.findLastIndex((sample) => sample.at <= at - MINUTE_MS)));
  const [base] = kept;
  return [...kept, { at, done, rate: base && at - base.at >= MINUTE_MS ? (done - base.done) / (at - base.at) : null }];
}

/**
 * Lecture en cours d'après la progression reçue (à l'heure `now`) ; Netflix garde les lignes chargées, les titres filtrés et
 * le rythme de la phase : même phase → rythme continué (second tour du filtre du fichier compris), sinon mesure reprise
 */
export function readStep(previous: Step, progress: ReadProgress, tabId: number, now: number): ReadingStep {
  if (progress.kind === 'reading') return { ...progress, tabId };
  const before = previous.kind === 'netflix' ? previous : null;
  const rows = progress.phase === 'rows' ? progress.done : (before?.rows ?? 0);
  const titles = progress.phase === 'titles' ? progress.total : (before?.titles ?? 0);
  const pace: PhasePace =
    before?.pace && before.phase === progress.phase
      ? { ...before.pace, updates: before.pace.updates + (progress.done > before.done ? 1 : 0), at: now }
      : { startAt: now, startDone: progress.done, updates: 0, at: now };
  if (progress.phase === 'titles') pace.samples = addSample(pace.samples ?? [], now, progress.done);
  return { ...progress, rows, titles, pace, tabId };
}

/** Progressions à attendre depuis le début de la phase avant d'estimer (titres : après le second paquet) */
const ETA_MIN_UPDATES = 2;

/**
 * Titres par ms : AniList limite les recherches par minute, elles partent donc par rafales (la minute entière en quelques
 * secondes, puis une minute d'attente) et la rafale en cours paraît lente. Tant qu'elle n'est pas finie, le rythme mesuré à la
 * fin de la précédente (la base) sert ; première minute (aucun rythme avant elle) : rien avant d'avoir égalé ses titres.
 */
function titlesRate({ startDone }: PhasePace, samples: readonly PaceSample[]): number | null {
  const base = samples[0];
  const last = samples.at(-1);
  if (!base || !last || last.rate === null) return null;
  if (base.rate !== null) return Math.max(base.rate, last.rate);
  return last.done - base.done >= base.done - startDone ? last.rate : null;
}

/** Temps restant estimé (ms) au rythme de la dernière minute (titres) ou depuis le début de la phase ; null : trop tôt, ou tout est lu */
export function remainingMs(pace: PhasePace, done: number, total: number): number | null {
  if (done >= total || pace.updates < ETA_MIN_UPDATES || done <= pace.startDone) return null;
  if (pace.samples) {
    const rate = titlesRate(pace, pace.samples);
    return rate ? (total - done) / rate : null;
  }
  return ((total - done) * (pace.at - pace.startAt)) / (done - pace.startDone);
}

/** Temps restant affiché : « < 1 min », sinon « ≈ N min » (minutes entières arrondies au-dessus), unités des comptes à rebours */
export function formatEta(ms: number): string {
  const duration = ms < MINUTE_MS ? t('time.countdown.minutes', { count: '< 1' }) : t('watching.remaining.short', { duration: t('time.countdown.minutes', { count: Math.ceil(ms / MINUTE_MS) }) });
  return t('crImport.netflix.eta', { duration });
}

export interface Progress {
  done: number;
  total: number;
}

/** Lecture Crunchyroll / ADN : connexion, pages lues (total inconnu, sans barre), puis vérification de la numérotation */
export function readingStatus(step: Extract<ReadStep, { kind: 'reading' }>, platform: string): { text: string; progress: Progress | null } {
  if (step.lookupsTotal > 0) return { text: t('crImport.read.lookups', { done: step.lookups, total: step.lookupsTotal }), progress: { done: step.lookups, total: step.lookupsTotal } };
  if (step.pages > 0) return { text: t('crImport.read.progress', { pages: step.pages, items: step.items }), progress: null };
  return { text: t('crImport.read.starting', { platform }), progress: null };
}

export interface NetflixPhase {
  id: Extract<ReadStep, { kind: 'netflix' }>['phase'];
  state: 'done' | 'current' | 'pending';
  text: string;
  progress: Progress | null;
  /** Temps restant estimé (titres et séries en cours seulement) */
  eta: string | null;
}

const PHASES = ['rows', 'titles', 'shows'] as const;

/** Lecture Netflix en trois temps : lignes (« Voir plus »), titres filtrés sur AniList, progression des séries gardées */
export function netflixPhases(step: Extract<ReadStep, { kind: 'netflix' }>): NetflixPhase[] {
  const current = PHASES.indexOf(step.phase);
  return PHASES.map((id, index): NetflixPhase => {
    const state = index < current ? 'done' : index === current ? 'current' : 'pending';
    const progress = state === 'current' && id !== 'rows' ? { done: step.done, total: step.total } : null;
    const remaining = progress && step.pace ? remainingMs(step.pace, step.done, step.total) : null;
    const eta = remaining === null ? null : formatEta(remaining);
    switch (id) {
      case 'rows':
        if (state === 'done') return { id, state, text: t('crImport.netflix.rowsDone', { rows: step.rows }), progress, eta };
        return { id, state, text: step.done > 0 ? t('crImport.netflix.rows', { rows: step.done }) : t('crImport.read.starting', { platform: 'Netflix' }), progress, eta };
      case 'titles':
        if (state === 'done') return { id, state, text: t('crImport.netflix.titles', { done: step.titles, total: step.titles }), progress, eta };
        return { id, state, text: state === 'current' ? t('crImport.netflix.titles', { done: step.done, total: step.total }) : t('crImport.netflix.titlesNext'), progress, eta };
      case 'shows':
        return { id, state, text: state === 'current' ? t('crImport.netflix.shows', { done: step.done, total: step.total }) : t('crImport.netflix.showsNext'), progress, eta };
    }
  });
}

/** Progression d'une tâche de fond : l'analyse ne montre pas son étape finale (lecture des listes) comme une saison */
export function jobProgress(job: CrImportJob): { analyzing: boolean; done: number; total: number; finalizing: boolean; text: string } {
  const analyzing = job.kind === 'cr-analyze';
  const total = analyzing ? Math.max(0, job.total - 1) : job.total;
  const done = Math.min(job.done, total);
  const finalizing = analyzing && job.done >= total;
  const text = analyzing ? (finalizing ? t('crImport.analyze.finalizing') : t('crImport.analyze.running', { done, total })) : t('crImport.apply.running', { done, total });
  return { analyzing, done, total, finalizing, text };
}

/** Bilan d'une analyse sans aperçu : interrompue (session expirée, compte changé…) ou arrêtée par l'utilisateur */
export function analyzeEnd(job: CrImportJob): { tone: 'error' | 'warn'; text: string } {
  return job.status === 'stopped' ? { tone: 'error', text: t('crImport.analyze.stopped', { message: job.message ?? '' }) } : { tone: 'warn', text: t('crImport.analyze.cancelled') };
}
