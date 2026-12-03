import { ENGAGEMENT_PROMPTS_KEY } from '../protocol/storage-keys';
import type { MediaRef, SyncPrompts } from '../shared/engagement.types';
import { isRecord } from '../shared/guards';
import type { SyncOutcome } from '../shared/sync.types';
import { createLogger } from '../browser/logger';

// Invites de fin d'épisode (SEC-04) : un script de la page (renderer compromis) pourrait envoyer RATE_MEDIA ou
// START_REWATCH pour toutes les séries de l'utilisateur. Le service worker note chaque invite renvoyée à un onglet
// (EPISODE_COMPLETED) ; un message d'un script de contenu n'est accepté que pour une invite en cours de CET onglet, du
// même genre et pour la même série, consommée par la réussite (gardée après un échec : « Réessayer »).
// chrome.storage.session : survit à la mise en veille du service worker, jamais écrit sur disque.

const log = createLogger('engagement');

/** Couvre la bulle, « Réessayer » et un onglet laissé puis repris : la protection vient du lien à l'onglet et de l'usage unique */
export const PROMPT_TTL_MS = 60 * 60_000;
/** Invites gardées au plus (les plus récentes) */
export const MAX_PROMPTS = 20;
const LOCK = 'synckai:engagement-prompts';

type PromptKind = keyof SyncPrompts;
interface OutstandingPrompt {
  tabId: number;
  kind: PromptKind;
  mediaId: number | null;
  malId: number | null;
  at: number;
}

const isPrompt = (v: unknown): v is OutstandingPrompt =>
  isRecord(v) &&
  typeof v.tabId === 'number' &&
  (v.kind === 'rate' || v.kind === 'rewatch') &&
  (v.mediaId === null || typeof v.mediaId === 'number') &&
  (v.malId === null || typeof v.malId === 'number') &&
  typeof v.at === 'number';

// Les deux identifiants comptent : la note MAL est écrite sur `malId`
const matches = (p: OutstandingPrompt, tabId: number, kind: PromptKind, media: Pick<MediaRef, 'mediaId' | 'malId'>): boolean =>
  p.tabId === tabId && p.kind === kind && p.mediaId === media.mediaId && p.malId === media.malId;

/** Lit les invites encore valables, applique `change` et réécrit (bornées à MAX_PROMPTS), sous verrou */
function update<T>(change: (prompts: OutstandingPrompt[]) => { next: OutstandingPrompt[]; result: T }): Promise<T> {
  return navigator.locks.request(LOCK, async () => {
    const now = Date.now();
    const stored: unknown = (await chrome.storage.session.get(ENGAGEMENT_PROMPTS_KEY))[ENGAGEMENT_PROMPTS_KEY];
    const prompts = (Array.isArray(stored) ? stored.filter(isPrompt) : []).filter((p) => now - p.at < PROMPT_TTL_MS && p.at <= now);
    const { next, result } = change(prompts);
    await chrome.storage.session.set({ [ENGAGEMENT_PROMPTS_KEY]: next.slice(-MAX_PROMPTS) });
    return result;
  });
}

/** Invites renvoyées à l'onglet `tabId` par une synchro ; une invite identique déjà notée est remplacée */
export async function recordPrompts(tabId: number, prompts: SyncPrompts): Promise<void> {
  const at = Date.now();
  const added = (['rate', 'rewatch'] as const).flatMap((kind): OutstandingPrompt[] => {
    const media = prompts[kind];
    return media ? [{ tabId, kind, mediaId: media.mediaId, malId: media.malId, at }] : [];
  });
  try {
    await update((list) => ({ next: [...list.filter((p) => !added.some((a) => matches(p, a.tabId, a.kind, a))), ...added], result: undefined }));
  } catch (error: unknown) {
    log.warn('Invite non enregistrée :', error);
  }
}

/**
 * Exécute `run` seulement si l'onglet a une invite en cours de ce genre pour cette série, sinon `refused` sans rien
 * écrire. L'invite est retirée avant l'écriture (deux messages simultanés n'en écrivent qu'un) et remise si l'écriture
 * n'a pas abouti partout. Stockage illisible : refusé (la note reste possible depuis la carte « À noter »).
 */
export async function withPrompt(tabId: number | undefined, kind: PromptKind, media: MediaRef, run: () => Promise<SyncOutcome>, refused: string): Promise<SyncOutcome> {
  const claimed =
    tabId === undefined
      ? null
      : await update((list) => {
          const found = list.find((p) => matches(p, tabId, kind, media)) ?? null;
          return { next: list.filter((p) => p !== found), result: found };
        }).catch((error: unknown) => {
          log.warn('Invites illisibles :', error);
          return null;
        });
  if (claimed === null) {
    log.warn(`${kind} refusé : aucune invite en cours pour cet onglet et cette série`, media.title);
    return { status: 'error', message: refused };
  }
  let done = false;
  try {
    const outcome = await run();
    done = outcome.status === 'synced' && !outcome.results.some((r) => r.outcome.status === 'error');
    return outcome;
  } finally {
    if (!done) await update((list) => ({ next: [...list, claimed], result: undefined })).catch((error: unknown) => log.warn('Invite non remise :', error));
  }
}
