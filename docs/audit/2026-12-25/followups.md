# Follow-up of the 14 fixes for 2.6.0

Branch `bugfix/audit-2.6.0`, from `develop` at `330b1b1`. Every code fix had a test that failed before it and passes after it. The other findings of `findings.md` stay open with their target (2.7 or later).

| Finding | Commit subject | Also replayed |
|---|---|---|
| SYNC-01 | fix(dormant): write MyAnimeList again after a passing error when AniList was already paused | built extension, Chromium 158: MyAnimeList cut then back, both lists on hold, nothing skipped |
| TRK-01 | fix(anilist): keep 6 requests a minute free while an import runs | built extension, Chromium 158: episode saved in 0.2 s during an import, no 429 |
| TRK-02 | fix(anilist): treat the 403 outage answer as a network failure | no |
| LIFE-02 | fix(firefox): keep the event page alive until a long message is answered | built extension, Firefox 162: 40 titles of 40 (28 before) |
| IMP-01, IMP-02 | fix(netflix-import): import a series returned under another id and report failed reads | no: real import page and bridge client, simulated Netflix |
| IMP-03 | fix(netflix-import): keep a film with a colon in its title when it was seen twice or with its series | no |
| IMP-04 | fix(netflix-import): estimate the time left from the pace of the last minute | no: simulated paces at limits 30 and 90 |
| POP-02 | fix(schedule): read the Watching list again when it is out of date, then: ask for the Watching list only while the Schedule is shown | `test:ext` (request count with the panel open) |
| PNL-02 | fix(alerts): bring the browser forward when an alert is clicked | no: needs a real desktop |
| SEC-01 | docs(store): describe the dormant series job, the Netflix file import and the reopened tab | - |
| SEC-02 | docs(privacy): mention the reopened Netflix tab and the session markers | no test; effective date to set on the release day |
| ARCH-04 | test(e2e): keep the excluded series dates in the past on 1 January | e2e with the page clock on 2027-01-01, red then green |
| ARCH-05 | docs(readme): fix the four broken screenshots and describe the 2.5 features | - |

AniList, MyAnimeList and Netflix were simulated in every replay.

## Added after the owner's decision

- **IMP-06** (feat(import): leave dropped and paused series unchecked and show their status): unchecked as soon as ONE of the services to write has the series dropped or on hold, where the finding proposed « only updates »: with AniList dropped and MyAnimeList watching, importing would still have put it back to Watching on AniList. *Check all* takes it. The import itself is unchanged.

## Fixed in 2.6.1

Branch `bugfix/patch-2.6.1`, each with a test that failed before. Both replayed on the built extension in Chromium and in Firefox 162, before and after the fix, with a simulated Disney+ page and a simulated AniList: before, episode 2 was saved while the bar still showed episode 1, and the reopened popup showed 3/28 instead of 4/28.

- **CNT-01** (Disney+ next episode during the credits). Wider than the proposed rule: a frozen old bar, a seek in the credits after episode A was counted, and full-screen autoplay where the bar keeps A's value during the whole of B are covered too. The rule only applies in the second half of the episode, otherwise an episode started right after another one barely opened would never have been counted. Owner's pass on the real site on 2026-12-27: episode 1 saved at the credits, then episode 2 opened and not counted at its start.
- **POP-01** (+1 / −1 not in the cached list), with the *Yes* to a rewatch (same gap, noted by the second reader) and an addition to Watching. The written progress is also put in the cached list, so the popup shows it before the list is read again.

## Differences from the proposed fixes

- **IMP-02**: a series that alone keeps answering 5xx is counted as ignored and the reading goes on; two in a row, or no season read at all, end it with the network message.
- **IMP-04**: a plain 60 s window is wrong at the start of each burst (the cycle lasts about 65 s at limit 30, 75 s at limit 90): the pace measured at the end of the previous burst is used while it is higher, and nothing is shown before the first minute's titles are equalled.
- **POP-02**: the first version also read the list again while the panel showed « Now playing », two more AniList requests per synced episode. Only `test:ext` caught it: run it for any change that can send a request.

## Left open by these fixes

- **IMP-03**: a film title with two « : » in the Netflix file is still read as series + season + episode. A film matched by title only, when its series has a Netflix link, is not counted as unlinked.
- **POP-02**: *Retry* in the Schedule does not bypass the 60 s delay between two reads of the list (POP-04).

## Owner

- Real sites: whole Netflix import (page, then file) on Chrome and Firefox, an episode finished during an import, the Netflix tab closed while reading, the ✕ button of the panel, a click on a release alert with the browser minimised (Windows), Disney+ (CNT-01).
- `main` has no protection rule on GitHub (*Settings › Rules*).
- Chrome Web Store › Privacy: paste the `alarms` and `storage` blocks of `docs/store/permissions.md` before the tag.
