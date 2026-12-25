# Audit of 2026-12-25

Read-only audit of `develop` at `330b1b1`, before the 2.6.0 release (last published version: 2.5.0).

- `0-synthese.md`: priorities and decisions, in French, for the owner.
- `findings.md`: every finding with its evidence, the second reader's verdict and the corrected fix.

## Method

1. Ten areas, one auditor each: sync, API clients, service worker life, imports, content scripts, popup, side panel, shared UI, security, architecture and tooling. Each worked in its own detached worktree and had to prove its findings (throwaway failing test, measurement, traced path or official documentation).
2. One second reader per area, told to refute every finding, set the final severity and correct the fix.
3. The main session measured the built extension (2.5.0 against `develop`), then replayed the findings proposed for 2.6.0 (« Main session » lines of `findings.md`).

No throwaway test was kept. AniList, MyAnimeList and the streaming sites were never contacted: all their answers were simulated. No token, cookie, header or account id was read.

## Severity

| Level | Meaning |
|---|---|
| High | Wrong data written or main feature broken for many users |
| Medium | Visible defect, silent loss, or text required by a store |
| Low | Rare, cosmetic, or repaired by the next action |

## Triage rule agreed with the owner

Critical and high: 2.6.0. Medium: 2.6.0 when the fix is small and safe, else 2.7. Low: 2.7 or later. Exceptions, each explained in the synthesis: IMP-02 (medium effort, headline feature of 2.6.0), and SEC-02, ARCH-04 and ARCH-05 (low, but they touch the release itself).

## Not covered

- Real streaming sites, real accounts, real AniList and MyAnimeList limits and error answers.
- Firefox sign-in and sync; Brave and Edge.
- A real screen reader, browser zoom at 200 % and 400 %.
- What the Chrome Web Store and AMO dashboards contain today.
- Meaning of the texts in cs, es-419, id, ko, pl, ro, sv, tr, uk, vi and zh-TW (automatic checks only).
- Items « added by the second reader »: no second check.
