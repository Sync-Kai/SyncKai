# Privacy practices — Chrome Web Store dashboard

Answers for the **Privacy practices** tab, for the permissions declared in `manifest.json`. Copy each block into the matching field.

`scripts/store-permissions.test.ts` (run by `npx vitest run`, so by CI and by `release.yml`) fails when an entry of `permissions`, `optional_permissions`, `host_permissions` or `optional_host_permissions` has no section or table row here, when a section has no matching permission, when the host block does not name a host, or when a block exceeds 1000 characters. Whenever this file changes, paste the changed blocks into the dashboard **before** pushing the next tag, otherwise the Chrome Web Store refuses the submission (see `docs/STORE.md` › 7).

## Single purpose

```
SyncKai automatically updates the user's anime list on AniList and/or MyAnimeList with the episode they are watching on Crunchyroll, ADN (Animation Digital Network) or, if the user turns them on, Netflix, Disney+ and Prime Video (anime only). All features (episode detection, list of series in progress and its dormant series, companion side panel with the episode's entry, its franchise's watch order and the week's releases, next-episode and sequel alerts, suggestions drawn from the user's list, statistics of their list and of the episodes SyncKai synced, the people they follow on AniList on a series card, ratings, Crunchyroll, ADN and Netflix history import, backup) serve this single purpose: keeping the user's anime tracking list in sync with what they watch.
```

## Permission justifications

### storage

```
Stores in chrome.storage.local, on the user's device: settings, learned matches of streaming series to AniList/MAL, excluded series, recent syncs, visited series page links, the last AniList/MAL comparison and import preview, the retry queue, sequels found and the last sequel check, the last and dismissed suggestions, series kept out of the dormant group and its last pause/drop run (for Undo), cached profile and list stats, per-day counts of synced episodes and minutes with the account ID (400 days, Stats screen), the last 50 technical errors (redacted, no tokens or account names; shared only if the user copies the diagnostic report), and OAuth tokens encrypted with AES-GCM (non-extractable key in the extension's IndexedDB, unreachable by content scripts). Short-lived caches (current page's entry, side panel data, watch orders for 24 h, streaming series recognized as not anime) stay in chrome.storage.session (in memory, cleared at browser close). Nothing is sent to the developer.
```

### identity

```
Used only for chrome.identity.launchWebAuthFlow to let the user sign in to AniList (OAuth2) and MyAnimeList (OAuth2 + PKCE, no client secret). The redirect URL is the extension's chromiumapp.org URL. No Google account data is accessed.
```

### alarms

```
Alarms run by the service worker: (1) an hourly alarm, only while release alerts are on (default) and an account is connected: it checks the AniList airing schedule of the series the user is watching, to notify new episodes and refresh the week's release schedule shown in the side panel and the popup; (2) a daily alarm, only while sequel alerts are on (default) and an account is connected: it reads the user's AniList/MyAnimeList lists and the AniList relations of their series to announce new sequels (retried 6 hours after a failure); (3) a retry alarm that re-sends syncs that failed for a transient reason (network, rate limit, server error), which only exists while the queue contains a pending item; (4) a resume alarm for a background task the user started (history import, list comparison, pausing, dropping or restoring dormant series), which only exists while that task is running, so it resumes if the browser stops the service worker.
```

### notifications

```
Shows a Chrome notification (1) when a new episode of a series the user is watching has aired ("Release alerts" in Settings › Notifications), with an "Open" button that opens the episode on the user's preferred platform; (2) when a sequel of a series they finished or are watching is announced ("Sequel alerts", same page). Both are on by default and can be turned off there. A sequel's notification has "+ Plan to watch", which adds the sequel to Plan to watch on the user's connected accounts, and "Open entry", which opens its AniList entry (no buttons when no connected account has an entry for it); several sequels found at once share one notification, whose button shows them in SyncKai.
```

### sidePanel

Chrome only: the Firefox build has no `sidePanel` permission (it declares a `sidebar_action` instead).

```
Shows SyncKai's companion side panel: the episode being watched on Crunchyroll, ADN and, if the user turned them on, Netflix, Disney+ or Prime Video, with its franchise's watch order and similar series, the week's release schedule, announced sequels and suggestions. The panel is available on any tab but never opens by itself: only when the user clicks "Open the side panel" in the popup, uses the keyboard shortcut or picks it in Chrome's side panel menu. On other sites it shows the schedule and the suggestions only. It reads no browsing data (no page content, no history); what it shows comes from AniList and MyAnimeList through the extension's service worker.
```

### scripting

```
Runs only SyncKai's own code, files of the extension package; no remote code is loaded. 1) When SyncKai is installed or updated, its Crunchyroll/ADN content scripts are run once with chrome.scripting.executeScript in Crunchyroll and ADN tabs that are already open, so the episode is still detected without reloading the tab. 2) Optional Netflix, Disney+ and Prime Video support, each only after the user turns it on in Settings and grants access to that site: the service worker registers SyncKai's two scripts for that site with chrome.scripting.registerContentScripts and runs them once in its open tabs (then and on update); turning it off or removing the access unregisters them. 3) Netflix history import, only when the user starts it: the import page runs one function of the package with executeScript in the user's Netflix tab (Viewing activity page) to read the rows, click that page's own "Show more" button until the end and get the playback positions of the anime found.
```

### Host permissions

Every site pattern (`host_permissions`, `optional_host_permissions`, content-script matches, `web_accessible_resources`) is `https://` only: SyncKai never runs on a plain http page (since 2.4.0; earlier versions also matched http). Checked by `scripts/store-permissions.test.ts` and, on the built packages, by `scripts/verify-build.ts`.

Declared in `host_permissions` (exactly as in manifest.json):

| Host pattern | Justification |
|---|---|
| `https://*.crunchyroll.com/*` | Content script on Crunchyroll episode pages. Also lets it fetch `static.crunchyroll.com/skip-events/production/…`, the public JSON that gives the credits start time (same source the Crunchyroll player uses), to detect the end of an episode. On explicit request only (Settings › My data › Import a watch history, then Crunchyroll on the import page), the content script running in the user's own Crunchyroll tab reads their watch history from Crunchyroll's API (same origin, the site's own session) so the user can bring AniList/MyAnimeList up to date after a preview. To do so, it requests a short-lived token from Crunchyroll's token endpoint (`/auth/v1/token`) with the public client ID of Crunchyroll's own website, exactly as the site does, using the user's existing session cookie (no password, no secret); the token never leaves the tab and is never stored. The reduced history is kept in `chrome.storage.local` only during the analysis and erased once the preview is built, or if the analysis is stopped or fails. |
| `https://animationdigitalnetwork.com/*` | ADN adapter (also a content-script match). The host permission lets the import page find the user's open ADN tab by its URL (`chrome.tabs.query`): without it, Chrome hides the URL of tabs the extension may only script, and the ADN history import could not locate the tab. No request is made with it from the extension pages; the ADN history import runs in the ADN tab (see the content-script matches below). |
| `https://*.animationdigitalnetwork.com/*` | Same as above (`www.` and subdomains). |
| `https://graphql.anilist.co/*` | AniList GraphQL API: find the matching entry (public catalog, also used when only MyAnimeList is connected), read the user's list, add a series to it, save progress, status, rating, rewatch and the entry's comment, remove an anime from the list when the user asks (confirmed in the popup or the side panel), read the airing schedule for new-episode alerts, read the user's profile with its list statistics (statuses, formats, top genres and studios, score distribution, release years) in the same request as the account menu. For sequel alerts, suggestions and the watch order: read relations and recommendations in the public catalog (for sequel alerts and suggestions, the user's MyAnimeList entries are first looked up by their MyAnimeList ID, without a token for a MyAnimeList-only user). On a series card: read which of the people the user follows have that series, with their status, progress and score. |
| `https://myanimelist.net/*` | MyAnimeList OAuth2 token endpoint (`/v1/oauth2/token`): exchange the authorization code and refresh the access token. |
| `https://api.myanimelist.net/*` | MyAnimeList REST API v2: read the user's list (in full for sequel alerts, suggestions and the watch order) and profile, add a series to the list, save progress, status, rating, rewatch status and the entry's comment, remove an anime from the list when the user asks (confirmed in the popup or the side panel). |

Declared in `optional_host_permissions` (requested at runtime, never at install):

| Host pattern | Justification |
|---|---|
| `https://*.netflix.com/*` | Optional Netflix support (anime only). Requested only when the user turns on the "Netflix" switch in Settings › Platforms, from that click; turning it off removes the access. On a Netflix player page, SyncKai reads the video being played (series title, season, episode number, credits start time) through Netflix's own episode metadata endpoint, same origin, from the user's own tab, plus the `<video>` element's playback position. No Netflix account or profile data is read or sent. Viewing history is read only when the user starts the Netflix history import (Settings › My data › Import a watch history, then Netflix on the import page), in their own tab on the Viewing activity page: SyncKai clicks that page's own "Show more" button until the end (never any other button) and keeps only each line's title and video ID, or the user picks the file of that page's own "Download all" button, read in the import page (titles only, never sent nor stored); it looks the titles up on AniList to keep anime only (other titles are only counted), then requests, with the same metadata endpoint, the series of the anime found with the user's last playback position on each episode. Only episode numbers, runtimes and positions leave the tab, never account data, tokens or viewing dates. If the tab is closed during this step, SyncKai reopens that page in a background tab, twice at most. Only series linked to Netflix on AniList are synced; any other title is ignored silently. |
| `https://*.disneyplus.com/*` | Optional Disney+ support (Japanese anime only). Requested only when the user turns on the "Disney+" switch in Settings › Platforms, from that click; turning it off removes the access. On a Disney+ player page, a small script in the page passively reads the response of the request the Disney+ player itself sends for the current video (`…/explore/v1.x/playerExperience/{id}`), keeping only the title, season and episode number, original language, runtime and the video's identifiers. It never sends a request of its own and never reads headers, tokens, stream URLs or account data. The playback position is read from the player's progress bar. Titles whose original language is not Japanese are ignored without being sent anywhere, unless Disney+ lists the series under Anime on its series page, seen in the same tab; only series linked to Disney+ on AniList are synced. |
| `https://*.primevideo.com/*` | Optional Prime Video support (anime only), on primevideo.com only (never the amazon.<tld> stores). Requested only when the user turns on the "Prime Video" switch in Settings › Platforms, from that click; turning it off removes the access. On a Prime Video title page and its player, SyncKai reads the title's data the page already received (title, season, episode list, genres, audio track names) and, through a small passive script in the page, the responses of the requests the Prime Video player itself sends for the video being played: its catalog data (series title, season, episode number) and, from its playback resources, only the end-credits start time and the total duration. It never sends a request of its own and never reads headers, cookies, tokens, stream URLs, licences or account and profile data. The playback position is read from the `<video>` element. Titles Prime Video does not list as animation are ignored without being sent anywhere; an animation title neither labelled anime by Prime Video nor offered with Japanese audio is synced only if an AniList anime has exactly the same title, otherwise it is ignored. |


The dashboard has a single "Host permission justification" field (1000 characters max), covering both `host_permissions` and `optional_host_permissions`: paste this block.

```
crunchyroll.com, animationdigitalnetwork.com: detect the episode played (page data, video element); Crunchyroll's public skip-events JSON gives the credits start. graphql.anilist.co: AniList API (match the series, read and update the user's list, airing schedule, sequels, watch order, suggestions, followed users' entries). myanimelist.net: MyAnimeList OAuth2 token endpoint. api.myanimelist.net: MyAnimeList API (read and update the user's list). netflix.com, disneyplus.com, primevideo.com (optional, requested when the user turns each on in Settings, removed when off): on a player page, read the video's title, season, episode and position (Netflix: same-origin metadata request; Disney+, Prime Video: only the player's own responses). Only when the user starts a history import (Crunchyroll, ADN, Netflix): read their watch history in their own tab, with the site's session or token (never stored). No streaming account data is read or sent. Only anime are synced. No other site is accessed.
```

### Content-script matches

| Pattern | Purpose |
|---|---|
| `https://*.crunchyroll.com/*` | Crunchyroll adapter (`src/content/crunchyroll/content-crunchyroll.iife.ts`), and a passive page script (`src/content/crunchyroll/page-bridge.iife.ts`, page world, `document_start`): it reads only the JSON bodies of four requests the Crunchyroll site already makes itself (series, its seasons, a season's episodes, the suggested next episode) and keeps the launch year, the episode count per season, the episodes' air years and runtimes and each season's audio language, to compare them with the AniList entries. It sends no request and never reads request headers (they carry the user's Crunchyroll token), cookies, account or profile data, watch progress or stream URLs. |
| `https://animationdigitalnetwork.com/*` | ADN adapter (`src/content/adn/content-adn.iife.ts`). On explicit request only (Settings › My data › Import a watch history, then ADN on the import page), the content script in the user's own ADN tab reads their watch history from ADN's API (`gw.api.animationdigitalnetwork.com/viewing/history`), with the access token the ADN site keeps in its own page storage, exactly like the site's request (no cookies, same headers); the token never leaves the tab and is never stored. Only the episodes go to the import page; the reduced history is kept in `chrome.storage.local` only during the analysis, as for Crunchyroll. |
| `https://*.animationdigitalnetwork.com/*` | ADN adapter (subdomains) |

Netflix history import: no extra script is registered. Only when the user starts it, the import page runs one self-contained function of the package (`netflixTabOp`, `src/platforms/netflix/tab-op.ts`) with `chrome.scripting.executeScript` in the user's Netflix tab, in the extension's isolated world: it reads the Viewing activity rows (title and video ID), clicks that page's own "Show more" button, and asks the Netflix content script for a series' playback positions. With the "Download all" file, the titles come from the file (read in the import page) and the function only asks for the playback positions. If the tab is closed meanwhile, the import page reopens it in the background, twice at most (`chrome.tabs.create`, no permission).

Netflix is **not** in `content_scripts`: its two scripts are registered at runtime (`chrome.scripting.registerContentScripts`, `https://*.netflix.com/*`) only once the user has granted the optional access:

| Script | World | Purpose |
|---|---|---|
| `src/content/netflix/content-netflix.iife.ts` | isolated | Netflix adapter: detects the episode and the end of the credits, shows on-page notifications. For the history import only, answers the import page's request for a series' playback positions (through the bridge below) |
| `src/content/netflix/page-bridge.iife.ts` | `MAIN` | Short bridge with no `chrome.*` API: fetches Netflix's metadata for the current video (`/nq/website/memberapi/release/metadata`, same origin) and returns only title, seasons, episode numbers and credits timing to the isolated script; for a history-import request only, also each episode's last playback position and Netflix's "watched to the end" mark (never the viewing date) |

Disney+ is **not** in `content_scripts` either: its two scripts are registered the same way (`https://*.disneyplus.com/*`) only once the user has granted that optional access:

| Script | World | Purpose |
|---|---|---|
| `src/content/disney/content-disney.iife.ts` | isolated | Disney+ adapter: identifies the episode (Japanese originals, or series Disney+ lists under Anime), reads the playback position from the player's progress bar, shows on-page notifications |
| `src/content/disney/page-bridge.iife.ts` | `MAIN` | Passive observer with no `chrome.*` API, registered at `document_start`: reads the response of the Disney+ player's own `playerExperience` request (XMLHttpRequest) and passes only title, season/episode, original language, runtime and the video's identifiers to the isolated script. It sends no request and reads no header, token or stream URL |

Prime Video is **not** in `content_scripts` either: its two scripts are registered the same way (`https://*.primevideo.com/*`) only once the user has granted that optional access:

| Script | World | Purpose |
|---|---|---|
| `src/content/prime/content-prime.iife.ts` | isolated | Prime Video adapter: reads the title's data embedded in the page (title, season, episode list, genres, audio track names), keeps anime only, identifies the episode being played, reads the playback position from the `<video>` element, shows on-page notifications |
| `src/content/prime/page-bridge.iife.ts` | `MAIN` | Passive observer with no `chrome.*` API, registered at `document_start`: reads the responses of the Prime Video site's own requests (title page data, the player's catalog data, and from its playback resources only the end-credits start time and the total duration) and passes only titles, season/episode numbers, genres, audio track names, durations and the video's identifiers to the isolated script. It sends no request and reads no header, cookie, token, stream URL or licence |

`web_accessible_resources` has three entries in the built manifest (`dist/manifest.json`, `dist-firefox/manifest.json`), each limited to the sites where SyncKai runs a content script:

| Matches | Resources | Origin |
|---|---|---|
| `https://*.netflix.com/*` | the two Netflix scripts above (`src/content/netflix/*.iife.js`) | `manifest.json` (`<dynamic_resource>`, filled in at build time, then split per platform by `vite.config.ts`) |
| `https://*.disneyplus.com/*` | the two Disney+ scripts above (`src/content/disney/*.iife.js`) | same |
| `https://*.primevideo.com/*` | the two Prime Video scripts above (`src/content/prime/*.iife.js`) | same |

All entries expose only the extension's own code, never user data. In the Chrome build they use a fixed URL (`use_dynamic_url: false`): a page on those sites can request one of these files at `chrome-extension://khokcmigioggannjoojambdgioigdceb/…` and so tell that SyncKai is installed. Firefox serves them from a `moz-extension://` UUID drawn at random for each installation.

The content script runs on these sites only. It reads the current episode page (series title, season, episode number and title, platform episode/series ID from the URL and JSON-LD) and listens to the `<video>` element's playback progress to detect the end of the episode. On Crunchyroll, the passive page script declared for `https://*.crunchyroll.com/*` (page world) reads the series, season and episode data the site already receives (no request, no headers or tokens) and passes the content script only the matching signals of the season shown (year, episode count, runtime). It also displays SyncKai's on-page notifications. It does not read anything else on the page and does not run on any other site.

## Remote code

**Are you using remote code? → No**

```
No. All JavaScript is bundled in the extension package. The extension only fetches JSON data (AniList GraphQL, MyAnimeList REST, Crunchyroll skip-events, the user's Crunchyroll or ADN watch history only when they start a history import, Netflix episode metadata when the user has turned Netflix on, and, for a Netflix history import they start, the rows of their Viewing activity page loaded by that page's own "Show more" button, or the CSV file they downloaded from it, read locally); on Disney+ and Prime Video, when turned on, it only reads the responses of the player's own requests, without sending any. It never loads or evaluates remote scripts. The optional Netflix, Disney+ and Prime Video scripts are files of the package, registered with chrome.scripting.
```

## Data usage disclosure

"What user data do you plan to collect from users now or in the future?"

| Category | Check? | Details |
|---|---|---|
| **Personally identifiable information** | **Yes (conservative)** | No name, email, address or ID is requested from the user. The username and avatar of the signed-in AniList/MAL account (with its user ID), returned by those services, are cached locally (`chrome.storage.local`) to display the connected account; the user ID is also kept with the Stats activity history and included in the backup file, so another account's activity is never shown. On a series card, the names and avatars of the people the user follows on AniList who have that series are read from AniList, held in memory only and reused for 10 minutes at most; never stored. Checked because usernames count as personally identifiable information. |
| Health information | No | — |
| Financial and payment information | No | — |
| **Authentication information** | **Yes** | AniList and MyAnimeList OAuth access tokens (and MAL refresh token), obtained via `chrome.identity`, stored encrypted (AES-GCM) in `chrome.storage.local` on the device and sent only to AniList / MyAnimeList to authorize API calls. No password is ever seen by the extension. |
| Personal communications | No | — |
| Location | No | — |
| **Web history** | **Yes (conservative)** | Not browsing history: the extension never reads history or pages outside Crunchyroll/ADN (and Netflix, Disney+ or Prime Video player pages, only if the user turns that platform on). It keeps a local list of recently synced episodes (title, episode, platform link) and, for the Stats screen, the number of episodes synced per day and service with their minutes (400 days at most, no titles) and sends the watched episode's progress to the user's own AniList/MAL list. Only when the user starts a history import, it reads their Crunchyroll, ADN or Netflix watch history in their own tab of that site (Netflix: or from the file downloaded there) to update their lists (Netflix: anime only, other titles are only counted) (the reduced history is kept only until the analysis ends; afterwards only the import preview is kept). Checked so the disclosure covers these records of watched episodes. |
| User activity | No | Only the video's playback position on the episode page is checked to detect the credits; no clicks, keystrokes or scroll are recorded. |
| **Website content** | **Yes** | Reads the current episode page on Crunchyroll/ADN only (series title, season, episode number and title from JSON-LD / page heading; on Crunchyroll also the season's year, episode count and runtime from the site's own responses), and on Netflix, Disney+ or Prime Video only if the user turns them on (title, season and episode number of the video being played; Prime Video: also the title page's genres and audio track names, to keep anime only). On explicit request (history import), the user's Crunchyroll, ADN or Netflix watch history, read in their own tab (Netflix: Viewing activity page, or the file downloaded from it, and the playback positions of the anime found). |

Suggested justification text (if a free-text field is shown):

```
SyncKai reads the current episode page on Crunchyroll or ADN, and on Netflix, Disney+ or Prime Video only if the user turns them on (series title, season, episode number), and sends the watched episode to the user's own AniList and/or MyAnimeList list (and, only when the user starts a history import, reads their Crunchyroll, ADN or Netflix watch history in their own tab to bring those lists up to date), using OAuth tokens the user grants via chrome.identity. It also reads those lists and AniList's catalog (MyAnimeList entries looked up by their ID) to announce sequels (once a day, on by default), show a franchise's watch order and suggest series, and shows on a series card the AniList entries of the people the user follows (kept in memory only). Tokens, settings and history are stored only in chrome.storage.local on the user's device. SyncKai has no server: no data is sent to the developer or to any third party other than AniList and MyAnimeList.
```

### Certifications (check all three)

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases. — Data only goes to AniList / MyAnimeList: for the sync, and for the reads behind the features built on the user's lists (sequel alerts, watch order, suggestions, friends on AniList), all serving the extension's single purpose.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Privacy policy URL

Required because user data is disclosed. `https://github.com/Sync-Kai/SyncKai/blob/main/PRIVACY.md` (English reference with French and German translations, kept in sync with this file).
