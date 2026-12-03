# Follow-ups for 2.5.1 from the fix reviews

The 2.5.0 audit fixes (plan `docs/superpowers/plans/2026-11-11-2.5.0-audit-fixes.md`, `676ce90..698849f`) were reviewed task by task, then as a whole branch. These are the points the reviewers raised that were deferred to 2.5.1. They complement the 2.5.1 plan in `0-synthese.md` › 3.4, which covers the audit findings themselves. Paths and lines are at `698849f`.

## Dormant series (with POP-03, POP-05, POP-06, POP-08)
- **Concurrent paced runs add up.** A new « Tout mettre en pause » started within the previous banner's 10 s, followed by that banner's « Annuler », can reach about 40 AniList requests a minute. A 429 then only stops the undo with « Réessayer ».
- **The last result wins.** A run's result banner replaces a newer banner shown during a paced run (`src/popup/controllers/dormant.ts` › `showResult`). During a bulk, only a +1 failure banner can appear.
- **`undoDormant` does not skip busy series**, unlike `run`. The first run to finish a shared series also clears the other run's busy mark.
- **The « Garder » skip in `writeAll` also applies to undo writes back to CURRENT.** It is unreachable from the UI. Fix: also require `status(item) !== 'CURRENT'`.
- **`undoable` is cleared implicitly** by the banner replacement during a pause retry. Clear it explicitly.
- **`writeAll` never reads `disposed`.** `dispose()` is not called in production.
- **Coverage gaps.** The account-change exit does not assert that unsent series are released. ~~There is no POP-04 boundary test for an airing series that has aired, unwatched episodes and a future-dated next one.~~ Tested in `df203e3` (`dormant.test.ts`).
- **`createDormantController` is at 198 lines**, just under the lint limit. Move `writeAll` out.
- ~~**A test for a throwing pass** would pin that the sequel keep-alive interval is cleared (`src/background/sequels/check.ts` › `withKeepAlive`). `finally` already guarantees it.~~ Tested in `df203e3` (`check.test.ts`).

## Recommendations
- ~~**`onUndo` is unguarded during the dice turn** (`src/ui/components/reco-card.tsx`). Likely benign: the held view is the dismissed card.~~ Guarded like *Add* and *Not interested* in `544e52f` (`bugfix/popup-followups`).
- **A reduced-motion test is missing:** « Autre », then « + À regarder », must act at once.
- **`onUndo` is unguarded during the dice turn** (`src/ui/components/reco-card.tsx`). Likely benign: the held view is the dismissed card.
- ~~**A reduced-motion test is missing:** « Autre », then « + À regarder », must act at once.~~ Tested in `df203e3` (`reco-card.test.tsx`).

## Watch order
- ~~**A round-capped graph skips `demoteRecaps`.** This only happens beyond 12 rounds; Gundam needs 9.~~ Fixed in `09c0964`.
- ~~**A stale `from`.** A recap declared by an entry that is itself demoted keeps a stale `from`. Two entries declaring each other could both leave main.~~ Fixed in `09c0964`: a declaration by an entry itself declared a recap does not count.
- ~~**`recaps` is persisted in the cached graph**, though it is only needed during the walk.~~ Fixed in `09c0964`.
- ~~**A request that joins a walk running from a recap film** gets that walk's graph. This is display only and never cached for other entries.~~ Accepted and documented in `568f14e` (watch-order spec › 5.1, `docs/memory/features.md`).
- ~~**Recap film pages miss the franchise cache**, about 9 background requests once per 24 h. Same class as ORD-04.~~ Fixed in `09c0964`: one request when the cached franchise lists the film as a SUMMARY extra.
- ~~**The specs still state the old rules.** The watch-order spec (`docs/superpowers/specs/2026-11-09-watch-order-design.md:47`, `:101`) and the sequel-alerts spec (`docs/superpowers/specs/2026-11-09-sequel-alerts-design.md:143`) predate ORD-03 (a) and TERMS-02 (a).~~ Fixed in `568f14e` (also the daily sequel alarm).

## Sequel alerts
- ~~**Restoring a 2.4.x backup with release alerts off leaves sequel alerts on.** TERMS-02's migration covers the update only.~~ Fixed in `889c6ca` (`normalizeSettings` applies the TERMS-02 rule to any settings without `sequelAlerts`).

## Privacy texts and tooling
- ~~**The `PRIVACY.md` guard checks four hard-coded groups** (`scripts/store-permissions.test.ts`). Iterate the account-key groups instead, with an explicit exemption set (`status-bar`).~~ Fixed in `acc7c0a` (every group needs a term or an exemption with its reason; `dormant-job` named).
- ~~**`README.md:145`** « `alarms` (release alerts, retries) » misses sequel alerts.~~ Fixed in `7facffc`.
- ~~**Firefox `data_collection_permissions`** was not reassessed for the 2.5.0 flows.~~ Reassessed in `7facffc` (owner's decision C (a): unchanged, rationale in `docs/store/amo.md`).
- **15 ESLint `max-lines-per-function` warnings** remain in files the fixes did not touch.

## From the tester-feedback reviews (2026-11-11)

- ~~**The refresh flag stays stuck after the worker timeout.** After `popupTimeouts.watchingMs` (`src/popup/controllers/watching.ts`), the error shows with `refreshing: false`, but `refreshInFlight` stays `true` until the late answer arrives. « Actualiser » then looks active and does nothing. « Réessayer » still works.~~ The read ends at the timeout, the late answer still applies: `544e52f`.
- ~~**The busy icon is dimmed** by `aria-disabled:opacity-50` while it spins. `watching.refresh` also sits between `watching.sortMenu` and `watching.sortTrigger` in the catalogs, out of alphabetical order.~~ Not dimmed any more (`544e52f`); key moved in the 21 catalogs and `docs/i18n/context.json` (`b6e17a2`).
- **The announced-sequels check** (`src/background/sequels/listed.ts`):
  - ~~with both services connected, only AniList is checked, so a sequel added on MyAnimeList only stays until the daily pass;~~ kept and documented (owner's decision F of 2026-12-03) in `568f14e`;
  - the throttle key is not cleared at logout, which the session epochs make harmless;
  - ~~no assertion checks that the removed ids stay in `known`;~~ tested in `df203e3` (`listed.test.ts`);
  - ~~there is no unit test of the popup's `visible` wiring;~~ tested in `df203e3` (`activity-screen.test.tsx`, and the popup wiring in `popup.e2e.ts`);
  - the MAL memo lasts 5 min while the throttle lasts 10.
- ~~**No reduced-height e2e covers Activité** or the refresh button: only « Mes séries » is tested at 545 px.~~ `popup.e2e.ts` « 496 × 545 : « Actualiser » entier et cliquable, Activité défile jusqu’à sa fin » (`544e52f`).
  - ~~the MAL memo lasts 5 min while the throttle lasts 10.~~ Accepted and documented in `568f14e`.
- **No reduced-height e2e covers Activité** or the refresh button: only « Mes séries » is tested at 545 px.

## From the popup rail sections reviews (2026-11-11)

**Pour toi**
- ~~No test of a filter change during the dice turn.~~ Tested in `df203e3` (`reco-card.test.tsx`).
- The empty-list card and « Pour toi » can each show a card that the other has just added or dismissed. Nothing is written twice.
- ~~« vide » versus « filtré » when every card has been drawn.~~ Accepted: « vide » (owner's decision E of 2026-12-03), guard test in `reco-controller.test.ts`, noted in `docs/memory/architecture.md` (`544e52f`).
- ~~The genre fallback is not saved.~~ Saved through `saveFilter` (`544e52f`).
- ~~The e2e title still says « Plus d'idées dans le panneau » (`scripts/e2e/popup.e2e.ts`).~~ Renamed (`544e52f`).

**Popup Agenda**
- ~~« Annoncées » stays selected across visits, while the code comment says « Semaine » at each opening.~~ « Semaine » at each visit (owner's decision D of 2026-12-03, `544e52f`).
- ~~`agendaShownBefore` is misnamed: it also drives Stats. Rename it `lastShown`.~~ `lastShown` in `src/popup/shown-screen.ts` (`544e52f`).
- ~~The panel has a 4 px gap above its sticky nav; it existed before.~~ The tabpanel's `pt-1` showing above `top-0`: `-top-1` as in the popup, e2e in `sidepanel.e2e.ts` (`544e52f`).

**Stats**
- ~~After a Backup import made while the session had already expired and no viewer was cached, the `stats.ts` fallback can show another account's part. Either soften the PRIVACY sentence or use only the cached ids.~~ Fixed in `889c6ca` (owner's decision A (a): cached ids only).
- ~~« depuis le {today} » shows for a foreign part.~~ Fixed in `889c6ca` (`ActivitySummary.foreign`).
- Settings → back to Stats does not call `show()`.
- After a Backup import made while the session had already expired and no viewer was cached, the `stats.ts` fallback can show another account's part. Either soften the PRIVACY sentence or use only the cached ids.
- « depuis le {today} » shows for a foreign part.
- ~~Settings → back to Stats does not call `show()`.~~ Fixed in `544e52f` (`shown-screen.test.ts`).
- `ensureFresh` runs on every update (bounded by `checked`).
- ~~The day can be off by one past midnight while the popup stays open.~~ Rebuilt at local midnight (`544e52f`).

**Activity history**
- ~~Mixed last-session endings: the owner should confirm the behaviour.~~ Fixed in `889c6ca` (owner's decision B (b): a voluntary sign-out of a service drops its part).
- The `console.warn` spy restore in `viewer.test`.
- Settings → back to Stats does not call `show()`.
- `ensureFresh` runs on every update (bounded by `checked`). Accepted: cheap, bounded by `checked` (triage of 2026-12-03).
- The day can be off by one past midnight while the popup stays open.
- Mixed last-session endings: the owner should confirm the behaviour.
- ~~The `console.warn` spy restore in `viewer.test`.~~ Restored in `afterEach` in `be2ffb0`.
- No test for `endSessionIfUnreadable`.
- ~~`prefixesClearedOnLastSession` ignores `keepOnExpiry`.~~ Fixed in `889c6ca`.
- « Remplacer » with a pre-2.5.0 Backup erases the local history.

**Profile stats**
- ~~`ListStatus` is duplicated; add a type equality test.~~ `expectTypeOf` test in `be2ffb0`.
- ~~Round-trip all five fixtures through `isProfileStats`.~~ Done in `be2ffb0`.
- ~~`expect.anything` in `mal/client.test`.~~ Exact profile asserted in `be2ffb0`.

**Docs and store**
- ~~The CWS `storage` block is condensed (it drops « the last sequel check »).~~ Fixed in `7facffc` (block at 994 characters).
- ~~The PRIVACY › Backup paragraph could mention the 400-day prune and the foreign-part drop on import.~~ Fixed in `889c6ca` (EN, FR, DE).
- The store listings (`docs/store/listing-*.md`) need a 2.5.0 refresh at release.

## From the « Annoncées » calendar (2026-11-12)

- ~~**The 200-record cap.** A sequel that left a list comes back as `'seen'` with `firstSeenAt: 0`, and `capRecords` prunes it first. A dismissed sequel pruned by the cap in an earlier pass is known without a record, so it can come back as `'seen'` once the store drops below 200: the hide is lost. Only beyond 200 records.~~ Fixed in `f8ed465` (owner's decision G): bounded `ended` set of dismissed ids that left the store.
- ~~**« Déjà dans ta liste » is stored as PLANNING** (`'listed'`). The real status (CURRENT, PAUSED…) is only corrected by the next shown-sequels check or the daily pass.~~ Fixed in `f8ed465`.
- ~~**A listed entry that leaves the list** disappears at the next check, and comes back as a sequel only at the next daily pass (no source series kept in `listed`).~~ Accepted and documented in `568f14e`.
- **The new AniList fields** (full-list `release`, the MAL-only `idMal_in` + `status_in` query) were tested against fakes only; the owner's real account shows 18 listed entries (2026-11-12).

**Dead code**
- ~~The panel-tab request path no longer has a popup caller: `openPanelOn`, `takePanelTab` / `watchPanelTab`, `requestedTabState`, `PANEL_TAB_KEY`.~~ Removed in `bugfix/panel-follow-ups` (it also closes PNL-04).
