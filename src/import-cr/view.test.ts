import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { startAnalyzeJob, startApplyJob, type CrImportJob, type CrImportPlan } from '../shared/cr-import';
import { reduceJob } from '../shared/job';
import { connectStep, type PlatformTab } from './state';
import { analyzeEnd, currentStep, formatEta, importScreen, jobProgress, netflixPhases, platformStatus, readingStatus, readStep, remainingMs, type ReadingStep } from './view';

// Page d'import : écran affiché, étape de l'indicateur, état de chaque plateforme, textes de lecture et d'analyse.

const PLAN: CrImportPlan = { builtAt: 1, services: ['anilist'], stats: { items: 0, pages: 0, partial: false }, seasonCount: 0, items: [], review: [], excluded: 0, failed: 0 };

const analyze = (patch: Partial<CrImportJob> = {}): CrImportJob => ({ ...startAnalyzeJob(4, 0).job, ...patch });
const apply = (patch: Partial<CrImportJob> = {}): CrImportJob => ({ ...startApplyJob(['m:1', 'm:2'], 0).job, ...patch });
const tab = (patch: Partial<PlatformTab> = {}): PlatformTab => ({ access: true, tabId: null, tabTitle: null, ...patch });

const reading: Extract<ReadingStep, { kind: 'reading' }> = { kind: 'reading', pages: 0, items: 0, lookups: 0, lookupsTotal: 0, tabId: 7 };
const netflix = (patch: Partial<Extract<ReadingStep, { kind: 'netflix' }>> = {}): Extract<ReadingStep, { kind: 'netflix' }> => ({ kind: 'netflix', phase: 'rows', done: 0, total: 0, rows: 0, titles: 0, tabId: 9, ...patch });

describe('page d’import : écran affiché', () => {
  const page = (patch: Partial<Parameters<typeof importScreen>[0]> = {}) => importScreen({ loaded: true, job: null, plan: null, step: connectStep(), ...patch });

  it('chargement, puis choix de la plateforme', () => {
    expect(page({ loaded: false }).kind).toBe('loading');
    // Tâche ou aperçu déjà relus pendant le chargement : rien n'est montré avant la fin
    expect(page({ loaded: false, plan: PLAN, job: analyze() }).kind).toBe('loading');
    expect(page().kind).toBe('choose');
  });

  it('lecture de l’historique (Crunchyroll / ADN, Netflix), puis démarrage de l’analyse', () => {
    expect(page({ step: reading })).toEqual({ kind: 'reading', step: reading });
    expect(page({ step: netflix() }).kind).toBe('reading');
    expect(page({ step: { kind: 'starting' } }).kind).toBe('starting');
  });

  it('analyse en cours : elle l’emporte sur l’écran de connexion (page rouverte, autre onglet)', () => {
    const job = analyze();
    expect(page({ job })).toEqual({ kind: 'analyzing', job });
    expect(page({ job, step: reading }).kind).toBe('analyzing');
  });

  it('analyse arrêtée ou interrompue sans aperçu : son bilan ; finie : retour au choix', () => {
    const stopped = analyze({ status: 'stopped', message: 'Session expirée' });
    expect(page({ job: stopped })).toEqual({ kind: 'analyze-ended', job: stopped });
    expect(page({ job: analyze({ status: 'cancelled' }) }).kind).toBe('analyze-ended');
    expect(page({ job: analyze({ status: 'done' }) }).kind).toBe('choose');
  });

  it('aperçu en attente : affiché tel quel, avec l’import en cours ou son bilan', () => {
    expect(page({ plan: PLAN })).toEqual({ kind: 'preview', plan: PLAN, job: null });
    const running = apply();
    expect(page({ plan: PLAN, job: running })).toEqual({ kind: 'preview', plan: PLAN, job: running });
    // Bilan de l'analyse qui a produit l'aperçu : pas un import
    expect(page({ plan: PLAN, job: analyze({ status: 'done' }) })).toEqual({ kind: 'preview', plan: PLAN, job: null });
  });
});

describe('page d’import : étape de l’indicateur', () => {
  it('1 plateforme, 2 lecture, 3 analyse, 4 aperçu, 5 import, 6 tout fait', () => {
    expect(currentStep({ kind: 'loading' })).toBe(1);
    expect(currentStep({ kind: 'choose' })).toBe(1);
    expect(currentStep({ kind: 'reading', step: reading })).toBe(2);
    expect(currentStep({ kind: 'starting' })).toBe(3);
    expect(currentStep({ kind: 'analyzing', job: analyze() })).toBe(3);
    expect(currentStep({ kind: 'analyze-ended', job: analyze({ status: 'stopped' }) })).toBe(3);
    expect(currentStep({ kind: 'preview', plan: PLAN, job: null })).toBe(4);
    expect(currentStep({ kind: 'preview', plan: PLAN, job: apply() })).toBe(5);
    expect(currentStep({ kind: 'preview', plan: PLAN, job: apply({ status: 'done' }) })).toBe(6);
    // Import arrêté ou interrompu : l'étape 5 reste en cours (bilan, séries pas encore écrites)
    expect(currentStep({ kind: 'preview', plan: PLAN, job: apply({ status: 'cancelled' }) })).toBe(5);
    expect(currentStep({ kind: 'preview', plan: PLAN, job: apply({ status: 'stopped', message: 'Session expirée' }) })).toBe(5);
  });
});

describe('page d’import : état d’une plateforme (tuile et barre d’action)', () => {
  it('accès refusé avant tout (Netflix optionnel, accès retiré sur Firefox)', () => {
    expect(platformStatus(tab({ access: false, tabId: 7 }), false)).toEqual({ kind: 'access' });
    expect(platformStatus(tab({ access: false }), true)).toEqual({ kind: 'access' });
  });

  it('onglet trouvé (avec son titre), en attente de l’onglet ouvert, aucun onglet', () => {
    expect(platformStatus(tab({ tabId: 7, tabTitle: 'Crunchyroll' }), false)).toEqual({ kind: 'ready', tabId: 7, title: 'Crunchyroll' });
    // Onglet trouvé pendant l'attente : prêt
    expect(platformStatus(tab({ tabId: 7 }), true)).toEqual({ kind: 'ready', tabId: 7, title: null });
    expect(platformStatus(tab(), true)).toEqual({ kind: 'waiting' });
    expect(platformStatus(tab(), false)).toEqual({ kind: 'none' });
    // Accès pas encore relu : comme accordé (le chargement ne montre aucune tuile)
    expect(platformStatus(tab({ access: null }), false)).toEqual({ kind: 'none' });
  });
});

describe('page d’import : lecture de l’historique', () => {
  it('Crunchyroll / ADN : connexion, pages lues (sans total), puis vérification de la numérotation (avec barre)', () => {
    expect(readingStatus(reading, 'Crunchyroll')).toEqual({ text: t('crImport.read.starting', { platform: 'Crunchyroll' }), progress: null });
    const pages: typeof reading = { ...reading, pages: 14, items: 1236 };
    expect(readingStatus(pages, 'Crunchyroll')).toEqual({ text: t('crImport.read.progress', { pages: 14, items: 1236 }), progress: null });
    const lookups: typeof reading = { ...reading, pages: 14, items: 1236, lookups: 38, lookupsTotal: 52 };
    expect(readingStatus(lookups, 'Crunchyroll')).toEqual({ text: t('crImport.read.lookups', { done: 38, total: 52 }), progress: { done: 38, total: 52 } });
  });

  it('Netflix en trois temps : lignes, titres sur AniList, progression des séries gardées', () => {
    expect(netflixPhases(netflix())).toEqual([
      { id: 'rows', state: 'current', text: t('crImport.read.starting', { platform: 'Netflix' }), progress: null, eta: null },
      { id: 'titles', state: 'pending', text: t('crImport.netflix.titlesNext'), progress: null, eta: null },
      { id: 'shows', state: 'pending', text: t('crImport.netflix.showsNext'), progress: null, eta: null },
    ]);
    expect(netflixPhases(netflix({ done: 214, rows: 214 }))[0]).toEqual({ id: 'rows', state: 'current', text: t('crImport.netflix.rows', { rows: 214 }), progress: null, eta: null });
    expect(netflixPhases(netflix({ phase: 'titles', done: 40, total: 96, rows: 214, titles: 96 }))).toEqual([
      { id: 'rows', state: 'done', text: t('crImport.netflix.rowsDone', { rows: 214 }), progress: null, eta: null },
      { id: 'titles', state: 'current', text: t('crImport.netflix.titles', { done: 40, total: 96 }), progress: { done: 40, total: 96 }, eta: null },
      { id: 'shows', state: 'pending', text: t('crImport.netflix.showsNext'), progress: null, eta: null },
    ]);
    expect(netflixPhases(netflix({ phase: 'shows', done: 3, total: 5, rows: 214, titles: 96 })).map((phase) => [phase.id, phase.state])).toEqual([
      ['rows', 'done'],
      ['titles', 'done'],
      ['shows', 'current'],
    ]);
    // Titres tous lus : leur compte reste affiché
    expect(netflixPhases(netflix({ phase: 'shows', done: 0, total: 5, rows: 214, titles: 96 }))[1]?.text).toBe(t('crImport.netflix.titles', { done: 96, total: 96 }));
  });

  it('progression Netflix : lignes chargées et titres filtrés gardés pour les étapes suivantes', () => {
    let step = readStep(connectStep(), { kind: 'netflix', phase: 'rows', done: 0, total: 0 }, 9, 0);
    expect(step).toMatchObject({ kind: 'netflix', phase: 'rows', done: 0, total: 0, rows: 0, titles: 0, tabId: 9 });
    step = readStep(step, { kind: 'netflix', phase: 'rows', done: 45, total: 0 }, 9, 0);
    step = readStep(step, { kind: 'netflix', phase: 'titles', done: 0, total: 41 }, 9, 0);
    expect(step).toMatchObject({ kind: 'netflix', phase: 'titles', done: 0, total: 41, rows: 45, titles: 41, tabId: 9 });
    expect(readStep(step, { kind: 'netflix', phase: 'shows', done: 1, total: 3 }, 9, 0)).toMatchObject({ phase: 'shows', rows: 45, titles: 41 });
    // Onglet Netflix en arrière-plan pendant les lignes : relayé à l'écran (avertissement), effacé une fois visible
    expect(readStep(connectStep(), { kind: 'netflix', phase: 'rows', done: 60, total: 0, hidden: true }, 9, 0)).toMatchObject({ hidden: true, rows: 60 });
    expect(readStep(step, { kind: 'netflix', phase: 'rows', done: 66, total: 0, hidden: false }, 9, 0)).toMatchObject({ hidden: false, rows: 66 });
    // Crunchyroll / ADN : progression telle quelle
    expect(readStep(connectStep(), { kind: 'reading', pages: 1, items: 100, lookups: 0, lookupsTotal: 0 }, 7, 0)).toEqual({ kind: 'reading', pages: 1, items: 100, lookups: 0, lookupsTotal: 0, tabId: 7 });
  });
});

describe('page d’import : tâche de fond (analyse, import)', () => {
  it('analyse : saisons analysées, sans l’étape finale (lecture des listes) dans le total', () => {
    const job = reduceJob(analyze(), { type: 'item', outcome: 'updated', at: 1 });
    expect(jobProgress(job)).toEqual({ analyzing: true, done: 1, total: 4, finalizing: false, text: t('crImport.analyze.running', { done: 1, total: 4 }) });
  });

  it('analyse : dernière étape, barre pleine qui n’avance plus', () => {
    expect(jobProgress(analyze({ done: 4 }))).toEqual({ analyzing: true, done: 4, total: 4, finalizing: true, text: t('crImport.analyze.finalizing') });
  });

  it('import : séries écrites', () => {
    expect(jobProgress(apply({ done: 1 }))).toEqual({ analyzing: false, done: 1, total: 2, finalizing: false, text: t('crImport.apply.running', { done: 1, total: 2 }) });
  });

  it('bilan d’une analyse sans aperçu : interrompue (erreur, raison) ou arrêtée (attention)', () => {
    expect(analyzeEnd(analyze({ status: 'stopped', message: 'Session AniList expirée.' }))).toEqual({ tone: 'error', text: t('crImport.analyze.stopped', { message: 'Session AniList expirée.' }) });
    expect(analyzeEnd(analyze({ status: 'cancelled' }))).toEqual({ tone: 'warn', text: t('crImport.analyze.cancelled') });
  });

  // Temps restant : rythme de la dernière minute pour les titres (quota AniList par minute), depuis le début de la phase pour les séries
  const netflixRead = (events: [phase: 'rows' | 'titles' | 'shows', done: number, total: number, at: number][]): Extract<ReadingStep, { kind: 'netflix' }> => {
    let step = readStep(connectStep(), { kind: 'netflix', phase: 'rows', done: 0, total: 0 }, 9, 0);
    for (const [phase, done, total, at] of events) step = readStep(step, { kind: 'netflix', phase, done, total }, 9, at);
    if (step.kind !== 'netflix') throw new Error('netflix attendu');
    return step;
  };
  const eta = (step: Extract<ReadingStep, { kind: 'netflix' }>): number | null => (step.pace ? remainingMs(step.pace, step.done, step.total) : null);

  it('temps restant : rien avant deux progressions depuis le début de la phase, puis le rythme mesuré', () => {
    expect(eta(netflixRead([['titles', 0, 100, 1_000]]))).toBeNull();
    // Premier paquet seul : pas encore de chiffre (évite une première estimation farfelue)
    expect(eta(netflixRead([['titles', 0, 100, 1_000], ['titles', 10, 100, 31_000]]))).toBeNull();
    // Deux paquets de 10 en 60 s : 80 titres restants → 240 s
    expect(eta(netflixRead([['titles', 0, 100, 1_000], ['titles', 10, 100, 31_000], ['titles', 20, 100, 61_000]]))).toBe(240_000);
    // Séries : une toutes les ~0,7 s
    expect(eta(netflixRead([['titles', 0, 10, 0], ['shows', 0, 50, 10_000], ['shows', 1, 50, 10_700], ['shows', 2, 50, 11_400]]))).toBeCloseTo(33_600);
  });

  it('temps restant : aucun une fois tout lu, ni sans progression depuis le début de la phase', () => {
    expect(eta(netflixRead([['titles', 0, 20, 0], ['titles', 10, 20, 30_000], ['titles', 20, 20, 60_000]]))).toBeNull();
    expect(remainingMs({ startAt: 0, startDone: 30, updates: 3, at: 90_000 }, 30, 100)).toBeNull();
  });

  it('temps restant : le second tour du filtre (fichier) continue la même phase, total agrandi', () => {
    // Tour 1 : 40 titres en 120 s ; tour 2 : total porté à 60, `done` inchangé → 20 titres au même rythme
    const round2 = netflixRead([['titles', 0, 40, 0], ['titles', 10, 40, 30_000], ['titles', 20, 40, 60_000], ['titles', 30, 40, 90_000], ['titles', 40, 40, 120_000], ['titles', 40, 60, 121_000]]);
    expect(eta(round2)).toBeCloseTo(60_000);
    expect(round2.pace).toMatchObject({ startAt: 0, startDone: 0 });
  });

  /**
   * Titres filtrés au rythme réel d'AniList : paquets de 4 en `batchMs`, `quota` titres d'affilée, puis plus rien jusqu'à
   * `pauseMs` après le dernier (relevé avec RequestBudget : la minute repart de la dernière réponse) ; [done, heure] de chaque paquet
   */
  const quotaPace = (total: number, quota: number, batchMs: number, pauseMs: number): [done: number, at: number][] => {
    const events: [number, number][] = [];
    for (let done = 4, at = batchMs; done <= total; done += 4) {
      events.push([done, at]);
      at += batchMs + (done % quota === 0 ? pauseMs : 0);
    }
    return events;
  };
  const etas = (total: number, events: [done: number, at: number][]): { at: number; shown: number | null; left: number }[] => {
    const end = events.at(-1)?.[1] ?? 0;
    return events.map(([, at], i) => ({ at, left: end - at, shown: eta(netflixRead([['titles', 0, total, 0], ...events.slice(0, i + 1).map(([done, time]): ['titles', number, number, number] => ['titles', done, total, time])])) }));
  };

  it('temps restant des titres : rafales du quota AniList (24 titres en 4 s, puis une minute d’attente) : rien avant une minute, puis à 25 % près', () => {
    // Limite 30 (208 titres, 700 ou 400 ms par paquet ; rafale à chaque minute pleine), limite 90 (400 titres)
    for (const [total, quota, batchMs, pauseMs] of [[208, 24, 700, 60_000], [208, 24, 400, 60_000], [208, 24, 700, 55_800], [400, 88, 700, 60_000]] as const) {
      const label = `${total} titres, ${quota} par minute, ${batchMs} ms`;
      const points = etas(total, quotaPace(total, quota, batchMs, pauseMs));
      expect(points.filter(({ at, shown }) => at < 60_000 && shown !== null), label).toEqual([]);
      // Affiché au plus tard à la fin de la 2e rafale, puis à chaque paquet ; dernière minute : « < 1 min » ou « 1 min », sans précision
      const secondPause = 2 * (quota / 4) * batchMs + pauseMs;
      const measured = points.filter(({ at, left }) => at >= secondPause && left > 90_000);
      expect(measured.length, label).toBeGreaterThan(10);
      const wrong = points.filter(({ at, shown, left }) => left > 90_000 && (shown === null ? at >= secondPause : Math.abs(shown - left) > left / 4));
      expect(wrong, label).toEqual([]);
    }
  });

  it('temps restant des titres : longue attente du quota : jamais infini, négatif ni démesuré ; titres déjà en cache (lecture relancée) : hors du rythme', () => {
    const burst = (from: number, at: number): [number, number][] => Array.from({ length: 6 }, (_, i) => [from + 4 * (i + 1), at + 700 * (i + 1)]);
    // Deux rafales, trois minutes sans réponse, puis la suite : 208 titres, au plus ~8 min annoncées
    const long = etas(208, [...burst(0, 0), ...burst(24, 64_200), ...burst(48, 250_000), ...burst(72, 315_000)]);
    for (const { shown } of long.slice(12)) expect(shown).toSatisfy((ms) => typeof ms === 'number' && ms > 0 && ms < 20 * 60_000);
    // 120 titres servis par le cache du service worker en 1 s, puis le quota : rien pendant deux rafales, puis leur rythme (24 titres en 64,2 s)
    const cached = Array.from({ length: 30 }, (_, i): [number, number] => [4 * (i + 1), 33 * (i + 1)]);
    const restarted = etas(208, [...cached, ...burst(120, 1_000), ...burst(144, 65_200), [172, 130_100]]);
    expect(restarted.slice(0, -1).filter(({ shown }) => shown !== null)).toEqual([]);
    expect(restarted.at(-1)?.shown).toBeCloseTo((36 * 64_200) / 24);
    // Second tour annoncé après une minute sans progression : pas de chiffre plutôt qu'une division par zéro
    expect(eta(netflixRead([['titles', 0, 20, 0], ['titles', 4, 20, 1_000], ['titles', 8, 20, 2_000], ['titles', 8, 40, 70_000]]))).toBeNull();
  });

  it('temps restant affiché : « < 1 min », sinon minutes entières arrondies au-dessus', () => {
    const lessThanMinute = t('time.countdown.minutes', { count: '< 1' });
    expect(formatEta(45_000)).toBe(t('crImport.netflix.eta', { duration: lessThanMinute }));
    expect(formatEta(60_000)).toBe(t('crImport.netflix.eta', { duration: t('watching.remaining.short', { duration: t('time.countdown.minutes', { count: 1 }) }) }));
    expect(formatEta(241_000)).toBe(t('crImport.netflix.eta', { duration: t('watching.remaining.short', { duration: t('time.countdown.minutes', { count: 5 }) }) }));
    expect(formatEta(241_000)).toBe('≈ 5 min left');
  });

  it('phases Netflix : temps restant sur les titres et les séries seulement', () => {
    const titles = netflixRead([['rows', 214, 0, 0], ['titles', 0, 100, 1_000], ['titles', 10, 100, 31_000], ['titles', 20, 100, 61_000]]);
    expect(netflixPhases(titles).map((phase) => phase.eta)).toEqual([null, formatEta(240_000), null]);
    const shows = netflixRead([['titles', 0, 10, 0], ['shows', 0, 50, 10_000], ['shows', 1, 50, 10_700], ['shows', 2, 50, 11_400]]);
    expect(netflixPhases(shows).map((phase) => phase.eta)).toEqual([null, null, formatEta(33_600)]);
    // Lignes : total inconnu, jamais d'estimation
    expect(netflixPhases(netflixRead([['rows', 10, 0, 1_000], ['rows', 20, 0, 2_000], ['rows', 30, 0, 3_000]])).map((phase) => phase.eta)).toEqual([null, null, null]);
  });
});
