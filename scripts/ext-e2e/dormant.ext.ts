// Séries en sommeil sur l'extension construite (POP-05) : « Tout mettre en pause » tourne dans le service worker, le
// popup fermé pendant le lot ne l'arrête pas, et « Annuler » est encore proposé à sa réouverture. Faux services seulement.
// Lancement : npm run test:ext
import type { Page } from 'puppeteer';
import { describe, expect, it } from 'vitest';
import { waitFor } from './harness';
import { ANILIST_A, BOCCHI, DUNGEON_MESHI, FRIEREN, MAL_A, expectCleanRun, type SeriesFixture } from './seed';
import { clickOn, en, launch, openPopup, sel, type Scenario, type SeriesSeed } from './scenario';

/** Dernière activité il y a 60 jours (secondes AniList) : en sommeil au seuil par défaut (30 jours) */
const LONG_AGO = Math.floor((Date.now() - 60 * 86_400_000) / 1000);

/** Série vue jusqu'à l'épisode 3, en cours sur les deux listes, sans activité depuis 60 jours */
function dormant(fixture: SeriesFixture): SeriesSeed {
  return {
    anilist: { id: fixture.mediaId, idMal: fixture.malId, title: fixture.title, episodes: fixture.episodes },
    mal: { id: fixture.malId, title: fixture.title, numEpisodes: fixture.episodes },
    anilistEntry: { status: 'CURRENT', progress: 3, updatedAt: LONG_AGO },
    malEntry: { status: 'watching', num_episodes_watched: 3 },
  };
}

const SERIES = [dormant(FRIEREN), dormant(DUNGEON_MESHI), dormant(BOCCHI)];

/** Statuts des trois séries sur les deux faux services */
function statuses({ anilist, mal }: Scenario): { anilist: (string | undefined)[]; mal: (string | undefined)[] } {
  return {
    anilist: SERIES.map((s) => anilist.entry(ANILIST_A.token, s.anilist.id)?.status),
    mal: SERIES.map((s) => mal.entry(MAL_A.token, s.mal.id)?.status),
  };
}

async function openDormantGroup(popup: Page): Promise<void> {
  await clickOn(popup, sel('dormant-toggle'));
  await popup.waitForSelector('[data-dormant-body]:not([hidden])');
}

describe('Séries en sommeil', () => {
  it('« Tout mettre en pause », popup fermé pendant le lot : toutes les séries finissent en pause, « Annuler » proposé à la réouverture et rétablit les deux listes', async (context) => {
    const run = await launch(context, SERIES);
    const { h } = run;
    const popup = await openPopup(h);
    await popup.waitForSelector(sel('dormant-toggle'));
    await openDormantGroup(popup);
    await clickOn(popup, sel('dormant-pause-all'));
    await clickOn(popup, sel('confirm-yes-dormant-pause-all'));

    // Première série écrite (rythme du lot : une série toutes les 6 s), puis le popup se ferme
    await waitFor('première série en pause', async () => (statuses(run).anilist.filter((s) => s === 'PAUSED').length === 1 ? true : null), 10_000);
    await popup.close();
    await waitFor(
      'trois séries en pause sur les deux listes',
      async () => {
        const now = statuses(run);
        return [...now.anilist, ...now.mal].every((s) => s === 'PAUSED' || s === 'on_hold') ? now : null;
      },
      30_000,
    );
    expect(statuses(run)).toEqual({ anilist: ['PAUSED', 'PAUSED', 'PAUSED'], mal: ['on_hold', 'on_hold', 'on_hold'] });

    // Réouverture : bilan du lot et « Annuler »
    const again = await openPopup(h);
    await again.waitForSelector(sel('watching-undo'));
    expect(await again.$eval('[data-watching-notice]', (el) => (el as HTMLElement).innerText)).toContain(en('watching.dormant.pausedMany_other', { count: 3 }));
    await clickOn(again, sel('watching-undo'));
    await waitFor(
      'trois séries remises en cours sur les deux listes',
      async () => {
        const now = statuses(run);
        return [...now.anilist, ...now.mal].every((s) => s === 'CURRENT' || s === 'watching') ? now : null;
      },
      30_000,
    );
    await waitFor('bilan de l’annulation', async () => ((await again.$eval('[data-watching-notice]', (el) => (el as HTMLElement).innerText)).includes(en('watching.dormant.restoredMany_other', { count: 3 })) ? true : null), 10_000);
    expectCleanRun(h, run.anilist, run.mal);
  });

  it('« Pause » d’une série, popup fermé aussitôt : mise en pause, « Annuler » proposé à la réouverture et la remet en cours', async (context) => {
    const run = await launch(context, SERIES);
    const { h } = run;
    const popup = await openPopup(h);
    await openDormantGroup(popup);
    const key = `${BOCCHI.mediaId}:${BOCCHI.malId}`;
    await clickOn(popup, sel(`dormant-pause-${key}`));
    await popup.close();
    const status = (): [string | undefined, string | undefined] => [run.anilist.entry(ANILIST_A.token, BOCCHI.mediaId)?.status, run.mal.entry(MAL_A.token, BOCCHI.malId)?.status];
    await waitFor('série en pause sur les deux listes', async () => (status().join() === 'PAUSED,on_hold' ? true : null), 10_000);

    const again = await openPopup(h);
    await again.waitForSelector(sel('watching-undo'));
    expect(await again.$eval('[data-watching-notice]', (el) => (el as HTMLElement).innerText)).toContain(en('watching.dormant.paused', { title: BOCCHI.title }));
    await clickOn(again, sel('watching-undo'));
    await waitFor('série remise en cours sur les deux listes', async () => (status().join() === 'CURRENT,watching' ? true : null), 10_000);
    // Les deux autres séries n'ont jamais été touchées
    expect(statuses(run).anilist).toEqual(['CURRENT', 'CURRENT', 'CURRENT']);
    expectCleanRun(h, run.anilist, run.mal);
  });
});
