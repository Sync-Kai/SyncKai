# Changelog

All notable changes to SyncKai are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow [SemVer](https://semver.org/).

## [Unreleased]

### Fixed

- **MyAnimeList comments**: accents and symbols are shown as written (« Déjà vu » instead of « D&eacute;j&agrave; vu »), and editing such a comment no longer saves the codes in their place.

## [2.7.0] - 2026-12-27

### Changed

- **New icon**: Kai is now drawn by a single sync arrow, with two cyan eyes (toolbar icon, popup, side panel, on-page bubbles, notifications). Its 16 px version is drawn on the pixel grid, so it stays sharp in the toolbar.
- **The toolbar icon shows what SyncKai is doing**: Kai looks at the arrow while an episode is being saved, one eye turns into a check mark for a few seconds once it is saved (instead of the green ✓ badge), Kai sleeps while automatic sync is off, and frowns when a sync was given up or a session has expired.
- **On-page bubble**: once an episode is saved, Kai winks with the same check mark for an eye, instead of the small green ✓ in its corner.
- The short description of the extension, shown in the browser and first on its Chrome Web Store page, now names the five platforms (Crunchyroll, ADN, Netflix, Disney+, Prime Video) in the 21 languages.

### Fixed

- **Disney+**: going to the next episode during the end credits could save that episode as watched as soon as it started. SyncKai now waits until the player's progress bar shows the new episode.
- **Watching list**: after a +1 or a −1, reopening the popup within a minute and a half shows the new progress instead of the previous one. A series added to *Watching* or started again shows up at once too.

## [2.6.0] - 2026-12-25

### Added

- **Netflix history import from the file**: on your Netflix viewing history page, click « Download all », then choose that file on the import page (*From the file*, now the recommended way). A long history no longer takes minutes of « Show more »: SyncKai reads the titles of the file in the import page (the file is never sent or stored), keeps the anime found on AniList and reads their progress in your Netflix tab, as before. Series that AniList doesn't link to Netflix can't be found from the file alone: they are counted, and *Read the page* (the former way, still there) finds them.
- **Netflix history import**: the reading card now shows the time left for the AniList search and for reading your progress on Netflix (« ≈ 5 min left », shown after about a minute, from the pace of the last minute), and says from the start that AniList limits searches per minute, so a long history can take several minutes.
- **Netflix history import**: if the Netflix tab gets closed while SyncKai reads your progress, it reopens it in the background and carries on (twice at most) instead of stopping with an error.
- **Side panel**: a ✕ button next to the gear closes the panel. Thanks to David Dada for the contribution (#16).

### Changed

- **Netflix history import**: the anime search goes faster while you leave the popup and the side panel alone, using the share of AniList's per-minute limit they would otherwise keep free: about 8½ minutes instead of 10½ for 200 titles while AniList is limited to 30 requests per minute, about 2½ instead of 5 at its usual limit. A few requests per minute always stay free, so an episode you finish during an import is still saved right away.
- **History imports** (Crunchyroll, ADN, Netflix): SyncKai now counts each title of a grouped AniList search against AniList's per-minute limit, as AniList does. The analysis no longer goes over the limit and then waits a minute after AniList's refusal: it moves at a steady pace instead.
- **History imports** (Crunchyroll, ADN, Netflix): a series you dropped or put on hold is no longer checked in advance in the preview, and its status is shown (« On hold · 5 → 6 »). Importing it would put it back to *Watching*: check it if that is what you want.
- The extension package now includes `THIRD_PARTY_NOTICES.txt`, the licence notice of Preact, the interface library it bundles.
- **Privacy policy** updated: it describes the Netflix history file (read in the import page, never sent nor stored), the Netflix tab reopened during an import, the Disney+ series recognized from their series page, what the last *Pause* or *Drop* keeps for *Undo*, and the *Stats* activity history removed when you log out of a service.

### Fixed

- **Firefox**: the popup opens at its normal size again. Since 2.5.0 it showed only a thin vertical line under the toolbar button.
- **Disney+**: an anime recognized on its series page is now recognized during playback too when Disney+ does not give Japanese as its original language (« Go! Go! Loser Ranger! »), as long as its series page was opened in the same tab.
- **Disney+**: a series whose first season AniList links only to other platforms no longer has its seasons shifted by one. « Tokyo Revengers » season 1 was saved on the season 2 entry, and season 2 on the 2026 sequel. Disney+ matches learned before this version are worked out again at your next episode; the seasons you chose yourself are kept. Progress already saved on the wrong entry has to be corrected in your list.
- **History imports** (Crunchyroll, ADN, Netflix): the status bar (« Import ready · 1 series to confirm ») no longer counts the series that are already up to date.
- **AniList outage**: when AniList suspends its service, an episode you finish is now kept and sent again later, as when the network is down, instead of being dropped after an error message.
- **Schedule**: an episode SyncKai just synced is now ticked off in the side panel too, and series you added or dropped elsewhere show up: the Schedule reads your *Watching* list again when it is out of date, instead of keeping the one from the last time you opened the popup.
- **Release and sequel alerts**: clicking an alert now brings your browser window to the front, opens a new window when none is open, and closes the notification only once the page is open.
- **Netflix history import**: when Netflix stops answering while your series are read (signed out, too many requests, connection lost), SyncKai tries the same series again, then says why it stopped, instead of « No finished anime episode » or a series missing without a word.
- After AniList refuses a request for going over its limit, SyncKai waits as long as AniList asks (65 seconds at most) before sending again, and a background task (history import, list alignment) pauses at least 30 seconds before retrying the same series. A batch of searches refused or failed at the start of a history analysis is tried once more instead of leaving each season to search on its own.
- **Netflix history import** is much faster: Netflix's new history page adds only 6 rows per « Show more », and Chrome slows down a tab hidden behind the import page (1 410 rows in 53 minutes). Reading now puts the Netflix tab and the import page side by side, both visible, clicks every half second instead of every second, and warns « Netflix is in the background » with a *Show side by side* button when the Netflix tab gets hidden again. A history longer than 2 400 rows was also cut short and marked partial; it is now read up to 6 000 rows.
- **Netflix history import**: a live-action series that only shares its title with an anime (Alice in Borderland, Into the Night, Happiness) is now counted among the ignored titles (not anime) instead of a *To check* card, when what you watched clearly contradicts every AniList entry of that title: a series against a one-episode film, an episode number well past the entry's last episode, or episodes nearly twice as long. A title that fits (GTO, 43 episodes) is still offered for checking.
- **Remaining time with MyAnimeList**: the episode length now comes from AniList's catalogue (the same request SyncKai already makes for your MyAnimeList list), no longer from MyAnimeList; a series not found on AniList shows no remaining time, as when the length is unknown.
- Watching an episode with a decimal number (Crunchyroll « E48.5 ») no longer makes SyncKai forget the season it had matched, and validating its *To check* card no longer hides the season you had picked before.
- A *To check* card for an episode without a number (an ADN film or OVA) can now be validated: choosing episode 1 syncs it instead of answering « invalid episode ».
- A validated *To check* card is no longer asked again when its write to one service failed and is retried later: the retry writes it as you confirmed it.
- **Keyboard focus**: when an action removes the button you used (*Confirm* on a check card, *Drop* then *Yes* on a dormant series, *Show N more* or « N watched » in the watch order, *Add to Watching*), the focus now lands on the next useful control (*Close*, the series' *Pause*, the first revealed entry, the episode counter) instead of being lost, and no longer jumps to the tabs a minute later.
- **Rating with the arrow keys**: leaving the stars without pressing Enter no longer shows a score that was never saved; the saved score comes back. Enter or a click still saves it.
- **Sub-menus** (*Open entry ›*, *Search on… ›*): a click right after hovering no longer closes the sub-menu that the hover just opened.
- **Screen readers**: when the popup, the status bar or the settings showed several parts at once, some labels and descriptions pointed at another part's heading (in *Settings › Notifications*, the delay choice was announced as « Recent syncs »; the account menu's description too). Each one is now tied to its own text.
- **Screen readers**: the status bar of the popup and side panel no longer re-announces « Everything is synced · 7 min ago » every minute, nor an import or matching counter at every step: only a change of state is announced. In *Settings › Notifications*, the release and sequel check lines are announced when a check you start begins and ends, not each time « Last checked » ages.
- **Suggestions with MyAnimeList**: building suggestions from a long MyAnimeList list now takes 3 AniList requests instead of up to 22 for 1000 watched series, so « Analysing your tastes… » no longer stalls for about a minute.
- A series SyncKai writes to your MyAnimeList list while suggestions are being built is no longer suggested.
- « Because you rated … » now names the series with its AniList title, also for series from your MyAnimeList list.
- Adult series from your lists are never named in « Because you rated … » nor used to pick suggestions.
- *Discover* / *For you*: after *+ Plan to watch*, the card now says « not on MyAnimeList yet » when only AniList got the series, and « Already in your list » when it was already in one of your lists, instead of always « In Plan to watch ».
- *Discover*: a suggestion you turned down no longer shows up in *Earlier draws* when you click *Another* right away.
- *Discover* / *For you*: the card shows the format in your language (« TV short », « Movie ») instead of AniList's raw name, and the average score with your language's decimal separator (« 8,4 »); the *Turn on {platform}* chips of a platform without access are no longer faded (dashed border instead), so their text stays readable.
- Screen readers and voice control: the names of the *Not interested* and *Another* buttons of the suggestion card now contain their visible label, in every language.
- **Watch order**: *Watch* again uses the links SyncKai learned while you browsed or synced (an ADN season AniList does not list) and your last synced episode, as the related entries did before 2.5.0.
- **Watch order**: an entry with no state on the service you chose now shows the other service's state (« MyAnimeList: Watched ») instead of looking unwatched.
- **Watch order**: an entry AniList no longer returns costs one request instead of twelve before showing the error.
- **Watch order**: opening an OVA or a side story of a franchise already loaded no longer reads the whole franchise again.
- **Watch order** with MyAnimeList: the side panel no longer downloads your whole MyAnimeList list again for each episode (nor for a series with a single entry, where the section is not shown); it keeps your statuses while it stays open and reads them again on *Refresh*, after a list action, and for another franchise. After *Refresh*, or a status changed from the popup for the series shown, the watch order now shows your current state instead of an older one.
- *In the same spirit* no longer reads your lists again each time the same series is refreshed.
- **Prime Video films**: an anime film played on Prime Video is now synced (as episode 1 of its AniList film entry) and shown in *On this page* while it plays; before, the film was never matched to its own page. A film that is not an anime is still ignored.
- **Films with a localized title** (Prime Video in French: « Demon Slayer: Kimetsu no Yaiba La Forteresse infinie I »): when AniList finds nothing under the film's title, SyncKai now searches again with the title shortened by one word at a time (up to 3 more searches) and offers the one film of that year in a *To check* card (here « Infinity Castle »), during playback and on the film's page, instead of « No AniList entry found ». Several or no matching films still give no entry.
- **Prime Video**: an episode played again later from another page of the same tab (after an autoplay into the next season) is tracked again.
- Crunchyroll music videos and concerts are no longer treated as episodes: watching one no longer shows a false « Episode not identified » error.
- **Sequel alerts**: clicking the « N sequels announced » notification now brings your browser window to the front and opens *Activity* in the popup, also when another application had the focus (on Firefox before 149, it still opens the first sequel's AniList page).
- **Sequel alerts**: when *+ Plan to watch* fails on an announced sequel, screen readers now announce the error, and the button is named after its visible « Retry ».
- **Sequel alerts**: a storage read that fails at the start of the daily check is now recorded as a failed check (retried 6 hours later) instead of leaving the next check unscheduled.
- **Sequel alerts**: a sequel you hid no longer comes back when you have more than 200 sequels, nor after its series was paused then resumed.
- **Sequel alerts**: *+ Plan to watch* on a sequel already in your list now shows it in *Announced* with its real status (« Watching ») instead of « Plan to watch », and no longer adds a list row for a sequel you already finished or paused.
- **Watch order**: recap films stay out of the main chain also for franchises too long to read in full, and two entries that AniList declares as each other's recap no longer both leave it.
- **Watch order**: opening a recap film of a franchise already loaded no longer reads the whole franchise again.
- **Netflix history import**: it finds the Netflix tab and reads the history again on Netflix's new viewing history page, instead of stopping at « No Netflix tab open ».
- **Dormant series**: *Pause*, *Drop* and *Put all on hold* now run in the background: closing the popup no longer stops them, every series is changed, and reopening the popup shows the progress, then the result with *Undo* (for two minutes). A series you watched again elsewhere in the meantime is left as it is.
- **Dormant series**: *Pause*, *Drop* and *Put all on hold* now wait for your list to be read again when the popup opens, so a series you resumed on another device is no longer put on hold; if the list cannot be read, nothing is changed.
- **Dormant series**: a series you put on hold no longer shows up again as dormant when you reopen the popup right away, and a series brought back with *Undo* no longer misses from *My series* for a minute and a half.
- **Dormant series**: *Keep* on your MyAnimeList list now holds even when AniList does not answer, and *Put all on hold* running at the same time as an *Undo* no longer goes over AniList's request limit.
- **Friends on AniList**: when more than 50 of the people you follow have the series, the friends' average is no longer shown (it was computed on the first 50 only).
- **Side panel**: after reloading an episode page that was slow to load, the live progress no longer stays on « Reload the tab to follow playback. »: the panel tries again when the page is reloaded.
- **Schedule**: clicking ‹ or › while a week is loading no longer shows that week's answer (« No episodes this week… » or an error) for the newly chosen week.
- **Schedule**: a panel or popup left open now reads the week again once it is older than an hour (six hours for a coming week), so a delayed or newly scheduled episode shows its new day and time.
- **Backup**: importing an older backup with *Replace* no longer erases what that file doesn't contain (the suggestions you turned down and the *Stats* activity history, for a file made before 2.5.0); *File contents* says so.
- **Backup**: *Merge* no longer drops a correction (*Correct*) waiting on this device when the file holds newer *To check* cards.
- **AniList ↔ MyAnimeList differences**: *Match all to AniList* (or MAL) on more than 2000 series no longer fails with « Couldn't reach the extension »: it aligns the first 2000 (the confirmation counts them), and a second click aligns the rest.
- **History import**: *Create N reviews* with more than 200 seasons checked no longer fails with an unexpected error: it creates the reviews that fit.
- **History import**: a series you excluded after the analysis is no longer written by *Update*: it is skipped as « Series excluded from sync ».
- **Sequel alerts** with release alerts off no longer wake SyncKai every hour: the daily sequel check now has its own once-a-day alarm (6 hours later after a failed check), and the hourly alarm only runs while release alerts are on.
- **My series**: when the list is slow to load, *Refresh* works again as soon as the error shows, instead of doing nothing until the late answer arrives; its spinning icon is no longer greyed out.
- **Stats**: a popup left open past midnight moves the activity to the new day, and coming back from *Settings* reads the stats again.
- **For you**: a remembered genre that is no longer among the suggestions is forgotten for good instead of being dropped again at each opening; *Undo* clicked while the next card rolls in no longer acts.
- **Schedule**: in the popup it opens on *Week* at each visit, also when you had picked *Announced* last time; in the side panel, scrolling the week no longer leaves a 4 px strip above the sticky week bar.

### Security

- Signing in to AniList with another account after the previous one's session expired (*Reconnect*) no longer hands it the previous account's *To check* cards, turned-down suggestions, airing alerts state and learned links. Reconnecting with the same account keeps them.
- A list change waiting out an AniList rate limit is no longer sent when you sign out during the wait.
- Data read back from storage is checked more strictly: episode details carrying unknown fields are refused (a hostile page could fill the browser's storage with them), and links in *Discover*, in *My series* and to your AniList profile only ever lead to AniList or to the streaming platform they belong to. A damaged *Discover* batch is now rebuilt instead of breaking the tab for a day.
- A rating or a rewatch sent from a streaming page is now accepted only in answer to the prompt SyncKai just showed in that tab, for that series, once (*Retry* still works for an hour): a hostile page script can no longer overwrite your ratings or start rewatches across your list. Rating from the popup or the side panel is unchanged.
- **Stats**: after importing a backup while a session had expired, *Stats* no longer shows the activity of the account recorded in the file: only the activity of an account known on this device is shown, and the « since » date is no longer shown for another account's activity.
- **Backup**: restoring a 2.4.x backup made with release alerts off no longer turns sequel alerts on (and their daily list reads); they stay off, as after the 2.5.0 update.
- Logging out of one service now also removes its *Stats* activity history, even while the other service stays connected (it was kept until the last account logged out).

## [2.5.0] - 2026-11-12

### Added

- **Sequel alerts**: once a day, SyncKai checks on AniList whether a series you finished or are watching got a sequel, and tells you with a browser notification (« Sequel announced: … », with *Open entry* and *+ Plan to watch*) or, if you prefer, only in the popup's *Activity* tab. The side panel's *Schedule* gains an *Announced* view with the coming sequels, and the related entries of *Now playing* mark them. It is on by default, but stays off if you had turned release alerts off before this update. Turn it on or off in *Settings › Notifications › Sequel alerts*. Sequels already in one of your lists are never announced. *Announced* is a calendar of what is coming: next to the announced sequels, it shows the series of your list in *Plan to watch* that are not out yet or airing, and those in *Watching* that are not out yet, marked « In your list ». A sequel you add keeps its row and date there, and a sequel you remove from your list comes back as announced, without a new notification.
- **Watch order** in the side panel: *Now playing* shows the whole franchise in release order (seasons, films, OVAs, side stories), with what you watched on AniList or MyAnimeList ticked off, what comes next and a *Watch* button on your preferred player. Runs of watched entries fold into one line (« 4 watched »).
- **Recommendations**, read from AniList only: a new *Discover* tab in the side panel suggests series from what you rated highly (« Because you rated … ★ 9/10 ») or, without enough ratings, from what you watched, with their genres, *+ Plan to watch* and *Not interested*. *Now playing* adds an *In the same spirit* section, an empty *Schedule* week and an empty *Watching* list suggest a few series, and the suggestions you turned down can be restored from *Settings › My data*. A sequel is never suggested before the season you have not watched.
- **Refresh** in *My series*: a button re-reads your list right away after you change it on AniList or MyAnimeList.
- **Remaining time**: each series in *My series* shows the time left to catch up (« ≈ 50 min », episodes aired × their length), the list header the total (« ≈ 1 h to catch up · 2 series »), and two new sorts, *Time left* and *Episodes left*.
- **Dormant series**: *Watching* series with no episode watched for 30 days (60, 90 or never in *Settings › Display*) are grouped at the bottom of *My series*, with *Pause*, *Drop* or *Keep* for each and *Put all on hold* for the group, with an *Undo* right after.
- **Friends on AniList**: the series card shows the people you follow on AniList who have the series in their list, with their status and rating and their average. Only their public lists are read, and nothing is stored.
- **Airing status** of each series in *My series* (« Airing », « Finished »…), with an *Airing status* sort that groups them.
- **Three new popup sections**: *For you* brings the side panel's suggestions into the popup, with genre chips and an *All* / *Series* / *Movies* choice that filter them (remembered between openings, with *Remove the filter* when nothing is left); *Schedule* is the side panel's week of releases and its *Announced* view, with the week navigation and the same menu; *Stats* shows your AniList or MyAnimeList totals and statistics (statuses, mean score and score distribution, top genres, formats, top studios, decades; on MyAnimeList, only the statuses, rewatches and mean score) and the time left to catch up in *My series*, with an AniList / MyAnimeList switch when both are connected. The profile statistics come with the profile request SyncKai already made for the account menu.
- **Stats activity history**: SyncKai now keeps in your browser how many episodes it synced each day and their minutes, per account, for up to 400 days. *Stats* shows them over 7 days, 30 days, 12 months or everything, with a bar per day or per month, « since » the first recorded day (there is no history before 2.5.0). It is kept when a session expires, included in the backup and erased when you log out of the last account.

### Changed

- **Popup navigation moved to a left rail**: *Watching*, *Activity* (with a dot when a sequel is announced), *For you*, *Schedule* and *Stats* now sit in a narrow column on the left, with the side panel button and *Settings* closer together at the bottom, and the popup grows to 496 × 600 to give the lists more room. With the browser zoomed in, it keeps its layout: the status bar stays visible and the list scrolls.
- *More ideas* under the suggestion of an empty *My series* now opens *For you* in the popup instead of the side panel.
- Status changes from the popup and the side panel no longer read the AniList catalogue entry when they don't need it.
- **Privacy policy** updated: sequel alerts read your AniList and MyAnimeList lists once a day, and suggestions when they are shown, together with AniList's public catalogue (MyAnimeList entries missing from your AniList list are looked up there by their MyAnimeList ID, with no token if you only use MyAnimeList). The policy also describes the watch order, friends on AniList, the list statistics read with your AniList profile and what each feature keeps in your browser, including the Stats activity history (episodes synced per day and their minutes, with the account ID).

### Fixed

- New-episode alerts: when the browser blocks SyncKai's notifications, the hourly check stops and *Settings › Notifications* says so, with how to allow them, instead of failing silently.
- The series banner at the top of *Watching* stays while the pointer or the keyboard focus is inside it.

## [2.4.2] - 2026-11-08

First published version since 2.4.0: 2.4.1 was prepared but never tagged nor published, and its changes (below) ship with this version.

### Changed

- Every AniList API request now carries an `X-Client: SyncKai (+https://synckai.app)` header, as AniList's guidelines ask of third-party tools, so AniList can tell SyncKai's traffic apart, catalogue requests made without an account included.

### Security

- SyncKai no longer sends your anilist.co and myanimelist.net cookies (the sites' own analytics and advertising cookies included) with its API requests and the MyAnimeList sign-in exchange: your access token is all these APIs need.

## [2.4.1] - 2026-11-06

### Fixed

- Texts cut off in narrow layouts: the Russian « Synced this week » label of the account menu in the side panel at 320 px, the Japanese AniList ↔ MAL bulk buttons in the popup, and the Schedule's week button when a week spans two months (Latin American Spanish « 26 de oct – 1 de nov » at 320 px).

### Security

- Hardening found by code scanning, none of it exploitable in practice: the Disney+ reader now accepts the player's requests only from `bamgrid.com` itself or its subdomains (a look-alike domain ending in « bamgrid.com » no longer qualifies), and HTML tags are stripped from AniList synopses until none remain (a tag split around another one could survive a single pass).
- Security policy (`SECURITY.md`): how to report a vulnerability privately, through GitHub or security@synckai.app.

### Changed

- Preact 11.1.0 and updated build and test tooling.

## [2.4.0] - 2026-10-18

### Added

- **Account menu**: click an account logo at the bottom of the popup or the side panel to see your avatar, your profile statistics (anime, episodes, days watched), the episodes SyncKai synced to that account this week, a link to your profile and *Log out* (or *Reconnect* when the session expired).
- **Interface in 18 more languages**, 21 in all: Spanish (Spain), Latin American Spanish, Brazilian Portuguese, Italian, Dutch, Russian, Ukrainian, Polish, Czech, Romanian, Swedish, Turkish, Indonesian, Vietnamese, Simplified Chinese, Traditional Chinese, Korean and Japanese, besides English, French and German. The extension's description and the names of its shortcuts in the browser (`_locales`) follow the browser's language too. Each language was translated with a shared glossary and its own term sheet, then reviewed independently.
- *Automatic* language: the browser's language is matched to the closest one. An exact match wins (`pt-BR`, `es-419`, `zh-TW`…); Spanish from Spain or without a region → Spanish (Spain), any other Spanish (`es-MX`, `es-AR`, `es-US`…) → Latin American Spanish; any Portuguese, `pt-PT` included → Brazilian Portuguese; Chinese in Traditional script or from Taiwan, Hong Kong or Macao (`zh-HK`…) → Traditional Chinese, any other Chinese → Simplified Chinese; otherwise the base language (`fr-CA` → French), and English when the language isn't offered.
- *Settings › Display › Language*: with 21 languages, the picker now shows its search field (a language's own name or its name in the interface language, accents and case ignored, language codes too).
- **Prime Video support** (primevideo.com), optional and limited to anime: turn on *Prime Video* in *Settings › Platforms*, and the browser asks for access to primevideo.com (turning it off removes that access). SyncKai recognizes the episode being played, autoplay included, and syncs it at the start of the end credits when Prime Video provides them, otherwise at the usual percentage. Titles Prime Video labels anime, or animation offered with Japanese audio, are matched as usual; other animation is synced only when an AniList anime has exactly the same title, and everything else is ignored in the page without being sent anywhere. Title pages work in *On this page* and the side panel too. SyncKai sends no request to Prime Video: it only reads what the page and the player already receive, never your account, cookies, tokens or video streams.
- **Smarter AniList matching**: SyncKai now compares what the streaming platform says about the season with each AniList entry — release year, episode count, episode length, format (movie or series) and original title — instead of relying on the title alone. Remakes and sequels with the same title (« Berserk » 1997 and 2016) are told apart by their year, and a season split into several AniList entries (« Part 2 ») is found even when only one of them links to the platform. The data comes from Netflix, Prime Video, Disney+, ADN series pages and, through a new passive reader, Crunchyroll: like on the other platforms, it only reads what the Crunchyroll page already receives (series, seasons and episodes, original-language version rather than dubs), never your account, cookies or tokens.

### Changed

- **Popup « Watching » redesigned**: compact rows with the cover and a progress bar, the next-episode status as a coloured dot, discreet −/+ next to « Ep. x / y », the platform logo as the *Open* button (preferred player) and a « ⋯ » menu whose *Open entry ›* and *Search on… ›* choices open on hover; the menu opens upward near the bottom of the list. The AniList / MAL switch above the list is gone: the list follows *Settings › Accounts › Default entry page*. The *Resume* card (off streaming pages) and the comment editor follow the same design.
- **Popup « On this page » card and *Activity* tab redesigned**: the card shows the entry with its next episode, a « ⋯ » menu (status, entry links, stop syncing, remove from list) and a foldable *Details* section (season, 10 half-star rating, comment); *Activity* now splits *Failed* and *Pending* syncs, rates with 10 half stars, and shows the *To check* cards, recent syncs and the AniList ↔ MAL differences row in the new design.
- **Status bar**, now at the bottom of the popup AND of the side panel: the series and episode just synced stay shown (« 2 episodes synced » during autoplay) until you dismiss them or for 24 h, *Syncing…* while SyncKai writes, a running history import or list alignment with its progress, a greyed logo with a red dot when a session expired, and no logo for a service you never connected. The version moved to *Settings › Help & about*.
- **Side panel redesigned**: *Now playing* shows the entry with its banner and next episode, a *You're watching* card with the live progress and the credits marker, *Your list* with its « ⋯ » menu (status, entry links, stop syncing, remove from list) and foldable *Rating and comment*, *Synopsis*, related entries and *Discussions* sections. The *Schedule* lists the days of the week in order (« No episode » on empty days, scrolled to today), each episode as « 18:00 Crunchyroll · Japan 17:00 » with a seen mark, the platform logo as *Open* and a « ⋯ » menu (*Adjust time*, *Open entry ›*, *Search on… ›*); the week button opens a month calendar to jump to any week (arrow keys, Page Up / Page Down, Home, Enter), and weeks already shown come back without a new AniList request.
- **Settings redesigned**: home with the accounts summary and two quick switches, then *Accounts*, *Sync* (with *Remembered matches* and *Excluded series*), *Platforms* (optional platforms, preferred player, estimated release time per platform with −/+ by 15 min or typed), *Notifications* (illustrated styles, release alerts), *Display* (language, side panel, keyboard shortcuts), *My data* (one *Import a watch history* button, backup, *AniList ↔ MAL differences*, moved from *Activity*) and *Help & about*. In a narrow side panel (320 px) the row descriptions are hidden.
- **History import and Backup pages redesigned**: *Import a watch history* now starts on the platform choice (one tile per platform with the state of its tab), with a five-step indicator through reading, analysis, preview and import. The preview sums up what will change in tiles, lists the series to update with a checkbox and a chip per account, shows for each season *To check* the entry its check card will propose, and stays visible, locked, while the import runs; the result says what was written, with the reason of each failure, and the series not written yet stay checked for another try. The *Backup* page shows what the file contains (and never contains: your AniList / MyAnimeList sign-ins), the content of a chosen file, *Merge* or *Replace* side by side, and asks before erasing anything.
- *Settings › Display › Language*: the language picker is now a list of radio buttons instead of a segmented control. *Automatic* stays first, with the language it resolves to ("Browser language · Français"), then every language in its own name, sorted alphabetically (Deutsch, English, Français) with its name in the interface language below. Language names come from the browser, so new languages need no translated names. Ready for more languages: a search field (accents and case ignored, also matches language codes) appears from 8 languages, and a *Help translate SyncKai* link can be turned on. Arrow keys move the selection; the group is a single tab stop.
- Translations are loaded on demand: the popup, the side panel, the import pages and the service worker only embed English (the fallback) and read the chosen language from the extension package when needed, so the 21 languages don't slow them down (about 110 KB less code to load than with the three languages embedded before).
- The scripts SyncKai loads into Crunchyroll, ADN, Netflix and Disney+ pages only embed their own texts in English and get them in another language from the service worker: they are smaller (Crunchyroll / ADN 81.4 → 78.2 KB, Netflix 62.7 → 58.4 KB, Disney+ 69.8 → 65.5 KB), whatever the number of languages.
- The Crunchyroll / ADN script is now a single self-contained file instead of a loader and its 14 modules: it starts without fetching anything from the extension package and is about 10 KB smaller, and Crunchyroll and ADN pages can no longer read the extension's files to detect that SyncKai is installed.
- The scripts SyncKai loads into streaming pages no longer ship their debug messages, the sync bubble only embeds the one Kai face it shows, and they only read the settings they use; the Crunchyroll / ADN history readers are now loaded only when a history import starts. So they are smaller (Crunchyroll / ADN 73.2 → 58.3 KB, Netflix 60.5 → 56.5 KB, Disney+ 68.4 → 64.5 KB, Prime Video 72.2 → 68.3 KB).
- Crunchyroll and ADN pages now each load only their own script instead of one shared by both sites: 54.5 KB on Crunchyroll and 49.0 KB on ADN, instead of 58.3 KB on both.
- Smaller extension package: fonts only in the format every supported browser reads (WOFF2), and leftover build files that nothing loaded removed.
- Pages of streaming sites no longer wake the extension's background just to load the interface language: it is loaded when SyncKai first shows a message on the page (English needs nothing).
- The extension's background no longer wakes up on every settings or page write (it now reads the interface language when it needs it instead of following it), and the hourly new-episode check no longer reads all of SyncKai's stored data to tidy the *Schedule* cache.
- The Crunchyroll / ADN history analysis needs far fewer AniList requests: the searches of the next 30 seasons are sent together, ten per request, instead of one request each (a history of 120 series: about 37 requests instead of 228), so large histories are analysed several times faster. The budget SyncKai keeps for background work now follows AniList's current limit (45 requests a minute when AniList allows 90, still 20 while it is reduced to 30), and imports and list alignments always use it, never the share kept for the popup and the side panel.
- A match found by the title only (no AniList link to the platform) is synced automatically only when the platform's data confirms it (release year, episode count or original title) and nothing contradicts it; otherwise it goes to *To check*, with the reason (« Doesn’t match the platform: release year »).
- A season placed only because its episode count matches an AniList entry, while another entry was set aside for linking to an old page of another series on the platform, now goes to *To check*: a renamed season page can shift the seasons by one, and a shifted season of the same length would match too. A matching release year still places the season directly.
- A match found by the title only (no AniList link to the platform) is synced automatically only when the platform's data confirms it (release year, episode count or original title) and nothing contradicts it; otherwise it goes to *To check*, with the reason (« Doesn’t match the platform: release year »). On Crunchyroll and Prime Video, where this data comes from the page itself, it can confirm a match SyncKai would already have made without it, but never choose another entry on its own: the entry it points to is then proposed in *To check*.
- Matches saved before this version that the platform's data now contradicts are no longer synced automatically: they go to *To check*, with the entry that fits proposed first. They are never deleted, and a match you chose yourself (a validated *To check* card, a season picked in the selector) is never questioned.
- New-episode notifications now arrive at the time the side panel's *Schedule* shows for the episode: the delay set for the series with *Adjust time*, otherwise the delay of its platform in *Settings › Platforms › Estimated release time* (the Japanese broadcast when SyncKai knows neither). The *Extra delay* of *Settings › Notifications › New episodes* is added on top (none by default). Before, a series set to +3 days in the *Schedule* was still notified at the Japanese broadcast.
- Long imports and list alignments no longer rewrite their whole list of remaining items at every step: the list is stored once when the job starts, and the job itself (progress, pauses, sign of life) stays a few hundred bytes. A 2000-item job used to write about 36 MB to the browser storage in all. A job left running by the previous version is picked up where it was after the update.
- **On-page notifications redesigned** (over the video): top-right corner (closer to the top in a short window, inside full screen), Kai with a state badge, a title that says what happened (« Episode 6 saved », « Partial sync », « Failed on MyAnimeList ») with the series and episode below, and one line per service with its AniList / MyAnimeList logo, merged into one line when both services had the same result. A notification waiting for a click (*Retry*, the end-of-series rating) is never replaced by a plain information, and its delay pauses while the pointer or the keyboard focus is on it (2 px timer bar). The end-of-series rating keeps its 10 half stars.

### Fixed

- Settings that cannot load (popup or side panel opened before an update of the extension's files) now reload the page and reopen *Settings* instead of leaving the gear button silently doing nothing.
- An episode of a Crunchyroll season that brings together several AniList parts went to *To check* (« doesn't match the platform: number of episodes ») when Crunchyroll counts a few more episodes than the parts, recaps or specials included: *86 EIGHTY-SIX* season 1 (26 episodes on Crunchyroll, 11 + 12 on AniList), episode 11, is synced again. The episode-count margin now applies to each part; a single entry with clearly fewer episodes than the platform's season still goes to *To check*.
- A rating given in the end-of-series bubble on the player now shows in the popup's *On this page* card and in the side panel; they kept the score read before the rating.
- A Crunchyroll history import could update the wrong season of a series when Crunchyroll numbers its seasons differently from AniList, for example when it counts a special as a season: « Dr. STONE NEW WORLD » (season 4 on Crunchyroll, because of the « RYUSUI » special) was written to *Dr. STONE: SCIENCE FUTURE Part 2*. A season whose name matches an AniList entry is now placed by that name, its later parts included (*NEW WORLD Part 2*, episode 11), and when the name and the number disagree the season goes to *To check*. The import also no longer applies by itself a named season placed by its number alone: it goes to *To check* with the proposed entry.
- A wrong match saved once (by an earlier import or sync) was reused by every later sync and import: re-importing kept writing *SCIENCE FUTURE Part 2* for Dr. STONE NEW WORLD. A saved match whose season name points to another AniList season is now set aside (or sent to *To check* when SyncKai can't tell whether you chose it), and the history import checks every saved match against a fresh matching: a match SyncKai learned by itself that now points elsewhere is replaced when the import is applied. A match you chose yourself is never questioned.
- Seasons that Crunchyroll numbers from the first episode of the series (« Moi, quand je me réincarne en Slime » season 3: E49 to E72) were placed one season too far when AniList connects the first seasons only through an OVA: season 3 episode 72 updated season 4 (marked completed at 24 episodes), season 2 episode 48 updated season 3. SyncKai now follows the chain of earlier entries back to the first season before counting, and an absolute episode number that lands on an entry titled as a later season goes to *To check*.
- Alt+Shift+K on an episode SyncKai had already synced in that tab answered "Episode already synced" without checking: after a −1 in the side panel or the popup (or a change made on AniList, MyAnimeList or another device), the episode could not be validated again without reloading the page. The shortcut now always sends the episode; when your list is already up to date, it says so.
- Prime Video: on a title page that plays its trailer by itself, SyncKai followed the trailer instead of the episode until you pressed play, and a long trailer could have been synced as the first episode when Prime Video gave no end-credits time. Trailers are now never followed.
- Prime Video: Western animation offered with a Japanese dub (« Secret Level ») was treated like an anime, so *On this page* and the side panel showed "No AniList entry found for “Secret Level”" on its title page and while playing. Animation with Japanese audio is now matched only when an AniList entry links to it or carries its title; otherwise it is ignored silently, like other non-anime titles. Titles Prime Video labels anime still say when no AniList entry is found.
- Changing the season several times in a series page's menu with the side panel open no longer runs into "Too many requests to AniList": the card now reads every season of the series and your list entries for them in one AniList request, and a season already seen costs no request at all (Attack on Titan: 17 AniList requests for the first view and four season changes, now 5). The hourly new-episode check no longer uses the budget kept for the popup and the side panel.
- "Episode 2 exceeds the entry's 1 episodes": the message shown when a service's entry has fewer episodes now uses the singular for a one-episode entry, in every language.
- Popup and side panel: after switching the interface language, an error or "No AniList entry found" message shown on *On this page* stayed in the previous language; it is now requested again and shown in the new one.
- Anime with an accented localized title (Crunchyroll in French: « Moi, quand je me réincarne en Slime ») were not found on AniList, whose search misses accented alternative titles; on a series page the card could show the right entry, then "No AniList entry found" a second later, once the page's localized title was read. When nothing linked is found, SyncKai now also searches the title without accents, then the English title from the page address.
- Long translations with a wider system font (Linux, macOS without the display font): the *Settings* title is no longer cut in the side panel (Ukrainian, Swedish), the decorative « セッテイ » gives way first; in *Now playing*, a long live-sync message (Russian, 320 px panel) stays whole and the playback clock moves to the next line.
- *Settings › My data*: the Crunchyroll / ADN / Netflix import buttons wrap onto a new line in a narrow side panel instead of overflowing the card.
- Netflix history import with a Netflix profile in Italian, Spanish, Portuguese, Dutch, Swedish, Polish, Czech, Romanian, Russian, Ukrainian, Turkish, Indonesian, Vietnamese, Japanese, Traditional Chinese, Simplified Chinese or Korean: the page's *Show more* button is now recognized in that language. Before, only the first ~20 rows of the history were read and the import reported them as the whole history. For a profile in another language (whose label is still unknown), the import no longer reports the first page as the whole history: it says the button wasn't recognized and suggests setting that Netflix profile to SyncKai's language. Episode titles in the quotation marks of any language (« », „ “, 「 」…) are now recognized in the rows.
- Side panel, *Now playing*: the airing season and its year follow the order of the language (« 2024年秋 » in Japanese and Chinese, « 2024년 가을 » in Korean) instead of always putting the year last.
- *Schedule* tooltips: the delay after the Japanese broadcast uses the units and minus sign of the language (« +1 Std. 30 Min. », « +1時間30分 ») instead of English "h" and "min"; the range of the per-series delay editor is written in the language's number format (« -1,440 to 10,080 »).
- No more doubled punctuation (« .. », « 。。 ») when a sync failure is followed by *Retrying automatically soon*.
- Lists of names (services in sync messages, titles of a grouped new-episode notification) use the language's own separators and conjunction (« AniList and MyAnimeList », 、 in Japanese and Chinese) instead of commas, and two sentences shown together are no longer separated by a Latin space in Japanese and Chinese.
- The error shown when no connected account has an entry for the anime now says so (*No connected service has an entry for this series.*) instead of saying that no service tracks the series.
- Long translations: in *Activity › Pending syncs*, the buttons go below a long status instead of cutting it; in *To rate*, *Ignore* goes below the stars when they don't fit; in a narrow side panel, the *Hold* / *Drop* / *Done* buttons hide their icons so that their labels fit; in *Watching*, a next-episode chip that doesn't fit is cut, with its full text in a tooltip, instead of overlapping the progress.
- Side panel, *Now playing*: after a Crunchyroll autoplay, the card could keep the previous episode's number (« Episode 1180 » on episode 1181) until the page was reloaded or the next action, when Crunchyroll showed the new episode's details a moment after changing the address. It now waits for the new episode's details.
- Netflix, *Mushoku Tensei: Jobless Reincarnation* season 2: its second half was synced to the season 3 entry (« III »). The Netflix season is now matched by its release year and episode count to « II » and « II Part 2 », and a wrong match already saved goes to *To check* with « II Part 2 » proposed.
- Prime Video, « Berserk »: the 2016 series was proposed in *To check* with the 1997 entry (same title). The season's release year now proposes the right entry in *To check*, and each remake keeps its own saved match once you confirm it.
- Ratings on an AniList profile scored out of 10 (or with 3 smileys): a half point (8.5) is now rounded down on AniList as on MyAnimeList, so both get 8 and *Settings › My data › AniList ↔ MAL differences* no longer lists a score gap you never created.
- Backup imported before signing in: its *To rate* cards and recent syncs now apply to the accounts connected afterwards instead of answering *Session closed*.
- History import preview: when the sub and dub versions of a Crunchyroll season land on the same *To check* card, the card proposes the most advanced one, not the last played.
- Netflix history import: the *Percentage only* completion setting is honoured, as in live sync (the end marks are only used when the duration is unknown).
- A *To rate* card created from the MyAnimeList list is removed once the series is rated from a screen that knows its AniList entry.
- *Remove from list* now also drops the pending syncs of that series that were waiting to be retried, and its *To check* cards that propose it: before, a sync queued while offline could add the series back a few minutes after you removed it. A correction you opened with *Fix* is kept, and an episode watched after the removal still adds the series back, as before.
- Marking a rewatch *Completed* from the popup or the side panel no longer asks you to rate the series again, as when a rewatch ends through playback.
- Rating, rewatch, list comment and *Remove from list* from a screen that only knew the AniList entry now also reach MyAnimeList, through the AniList entry's MyAnimeList id, like +1 / −1 and status changes already did.
- A script running on a streaming page (an ad, a compromised site) can no longer push changes into your lists unnoticed: a sync that would jump straight to the last episode of a series from more than 12 episodes behind (counting from 0 when the series is not in your list yet), and episodes reported as finished in a burst (more than 5 within 10 minutes in one tab or for one series), now go to *To check* with the entry proposed, instead of being written. Watching episodes one after another, autoplay included, is unchanged.
- +1 / −1, status changes, *Add to list* and rewatch no longer write to an account that was signed out (or replaced by another one) while SyncKai was reading the entry, and a sync finished after signing out of every account no longer reappears in *Recent syncs*.
- *Settings*: a change no longer overwrites a setting saved at the same time elsewhere (a series delay from the *Schedule*, the preferred player reset after removing a platform's access).
- *On this page* / side panel: changing a status no longer fails when the entry's cover comes from an unexpected image host (the cover is left out of the *To rate* card).
- *On this page* / side panel, Netflix and Disney+ title pages: an AniList entry found by its title only, while another entry of the search links to the title (a TV series with the same name as a linked movie), was shown as certain, and its *Open* link was learned on that wrong entry. The title page now judges the entry like playback does: it is shown as a guess to confirm, and nothing is learned.
- A saved match that counts episodes within the season could be applied to the episode number shown on the page when the page did not say which episode of the season it was: on a season Crunchyroll numbers from the start of the series (Kaiju No. 8 season 2, shown as E23 for its 11th episode), 23 could be written to an entry still airing. Without the episode's place in its season, the saved match is now kept but not used, and the episode is matched again (or goes to *To check*).
- Firefox: SyncKai now also checks the page address every second, so moving to another episode inside a streaming site is noticed even if the browser does not report the site's own navigation to the extension.
- The sync result shown in a background tab no longer disappears before you come back to the tab: its delay starts once the tab is visible.
- Popup and side panel: after a few −1, status changes or syncs in a row (Alt+Shift+K), the card stopped following the page (a later episode, a season picked in the page) until *Refresh*; the updates that follow your own actions no longer count towards the limit of automatic re-reads.

### Security

- AniList sign-in now sends a random `state` and refuses a redirect that does not return it unchanged, as the MyAnimeList sign-in already did (AniList was seen echoing it on Chrome and Firefox).
- The diagnostic report (*Settings › Help & about › Copy the report*) is now built by the extension's background, the only part of SyncKai that decrypts sign-in tokens: the settings page only receives the finished report, with tokens and account names already masked.
- A list alignment (*Settings › My data › AniList ↔ MAL differences*) running while you sign out and sign in to another AniList or MyAnimeList account now stops instead of writing the previous account's values to the new one, and every write to your lists is refused before it leaves if its session was closed or replaced since SyncKai decided it.
- Signing in to MyAnimeList while a MyAnimeList session is already open (two windows, a double click) now closes the previous session first, as AniList already did, so nothing queued for the previous account is written to the new one. Saving a new sign-in token can no longer interleave with a sign-out or another storage write.
- Stricter Content Security Policy for SyncKai's own pages (popup, side panel, settings, import and backup pages) and its background: everything is closed by default, network requests may only reach the AniList and MyAnimeList APIs and the extension package itself, and the pages can no longer be embedded in another page, submit forms or change their base URL.
- SyncKai now runs only on `https://` pages of Crunchyroll, ADN, Netflix, Disney+ and Prime Video: its scripts, site permissions and exposed files no longer match plain `http://` pages, where someone on the same network could serve a fake episode page and have it synced. Access to Netflix, Disney+ or Prime Video already granted is kept after the update (on Firefox, turning it off also removes the access granted by earlier versions).
- The small scripts SyncKai runs inside Crunchyroll, Netflix, Disney+ and Prime Video pages to read what the site already loads now share one implementation: they no longer pile up in a tab left open across extension updates (each update used to wrap the site's requests once more), and they ignore values a page could slip in through JavaScript's shared object prototype.

## [2.3.1] - 2026-10-12

First published version of the 2.3 line: 2.3.0 was tagged but never published (the release workflow stopped at the tests, before any upload). Same extension code as 2.3.0.

### Fixed

- Popup controller tests now pin the French locale: they compared French texts and failed on an English machine (GitHub Actions), which blocked the 2.3.0 release.

## [2.3.0] - 2026-10-12

### Added

- **Keyboard shortcut** `Alt+Shift+1` (`Alt+Shift+&` on AZERTY, same key): opens or closes the side panel, on any page. On Firefox it shows or hides the SyncKai sidebar. Shown with its *Change* button in *Settings › Shortcuts*. Already installed: the browser doesn't assign new suggested shortcuts on update, set it in `chrome://extensions/shortcuts` (Firefox: `about:addons` › gear icon › *Manage Extension Shortcuts*).
- **Disney+ (optional, Japanese anime only)**: turn it on in *Settings › Playback & sync*; the browser then asks for access to disneyplus.com, and turning it off removes that access. Titles whose original language is not Japanese are ignored silently, in the page (nothing sent, no notification, neutral popup and panel). The English series title is matched against AniList and trusted only when that entry links to Disney+; a title-only match goes through *To check*. Per-season numbering, season 99 arcs (*Undead Unluck: Winter Arc*) matched to their own AniList entry, sync at the start of the end credits like on Netflix and Crunchyroll (the credits time comes from the response the player receives when an episode starts; without it, or with the percentage trigger, at the chosen percentage). SyncKai sends no request to Disney+: a small script reads the responses the player already receives, keeping only what it needs (never stream addresses or tokens), and the position comes from the player's progress bar. Side panel, page entry and live progress on Disney+ playback pages; Disney+ logo in the popup and the panel. In a Disney+ tab opened before turning it on or before an update, tracking starts with the next episode.
- *On this page* and the side panel's *Now playing* tab now also work on Netflix and Disney+ series pages (when turned on), not only on playback pages: on Netflix, a series page (`/title/…`) or the details window opened from the catalog or search; on Disney+, a series page (`/browse/entity-…`). The season shown is the one selected on the page when it can be read (Netflix: the only season, or the season menu of the details window; Disney+: the season menu, otherwise the season displayed on load), otherwise SyncKai picks it as on Crunchyroll. Same anime filter as playback: an AniList entry linked to that Netflix title or that Disney+ series page is certain; on Disney+, a series without the *Anime* genre is ignored silently unless AniList links to it; a title-only match is shown as a season to check. As for playback, SyncKai sends no request to Disney+ (it reads the page data the site already receives). On series pages (Crunchyroll included), the side panel follows the season chosen in the page's season menu by itself.
- Clicking an anime's title or cover opens its AniList or MyAnimeList entry in a new tab, wherever it appears: *On this page*, *Watching*, *Recent syncs*, *To rate*, *AniList ↔ MAL differences*, and in the side panel the *Now playing* entry, its sequels and prequels, and the *Schedule*. With a single account connected, it opens that service's entry; with both, the new *Default entry page* setting (*Settings › Accounts*, AniList by default) decides, and the other service takes over if the anime has no known entry there. *Open the entry* in the ⋯ menu of *Watching* follows the same rule and names the service.

- **Remove from list**: the ⋯ menu of *Watching* (popup) and a new ⋯ menu on the side panel's *Your progress* card remove an anime from your AniList and MyAnimeList lists, after an inline confirmation (*Remove from your list?*). It is removed from every connected account where it is listed; a service where it isn't is skipped, and a failure on one service is named. The match with the streaming series is kept: if you watch an episode later, the sync adds it back as usual.
- **Comment on an entry** (AniList notes, MyAnimeList comments): a *Comment* field in the side panel's *Your progress* card (collapsed to a one-line preview) and *Comment…* in the ⋯ menu of *Watching* open a small editor; nothing is sent while typing, only on *Save* (Ctrl+Enter), and Escape cancels. The comment is saved on every connected account where the anime is in the list (never added to a list just for a comment); the one shown is AniList's, or MyAnimeList's if the anime is only there. Up to 6,000 characters (AniList's limit).
- **ADN history import**: *Settings › My data › Import a watch history* now offers Crunchyroll and ADN (the import page also lets you switch). SyncKai reads your ADN watch history in your own ADN tab, with the same request as the ADN website and the session it keeps in that tab (the access token never leaves the tab and is never saved), then uses the same preview, analysis and review as the Crunchyroll import: one line per season, last finished episode, matched with the same rules as the live ADN sync. Only finished episodes count (marked as watched by ADN, or past your end-of-episode percentage); an episode you only started is never imported. Nothing is filtered by genre (ADN also has Chinese and Korean animation): an uncertain match is never written, it goes to *To check*. If ADN refuses the request (signed out or expired session), the page asks you to sign in on ADN and reload the page, then try again.
- **Netflix history import** (anime only): *Settings › My data › Import a watch history* now also offers Netflix (and the import page lets you switch to it). If Netflix isn't turned on yet, the import page asks for access to netflix.com, which also turns on syncing while you watch on Netflix (same access as *Settings › Playback & sync*). SyncKai reads the *Viewing activity* page of the profile open in your Netflix tab: it clicks that page's own *Show more* button until the end of the history (at most once per second, nothing else is ever clicked), then looks each distinct title up on AniList (10 titles per request) and keeps only the series an AniList entry links to Netflix, or with the same title. Only for those, it reads your last playback position on each episode: an episode counts as watched only if it was played to the end Netflix marks (or the credits), never one you only started; Netflix keeps only the last position of each episode, so the highest watched episode of each season sets the progress. Same numbering and matching as the live Netflix sync (absolute numbering of One Piece arcs, seasons linked to another Netflix title), then the usual preview: a title-only match goes to *To check*, other titles are only counted (*N titles skipped (not anime)*), never listed. Analysis progress is shown at each step and can be stopped.
- **Settings › Shortcuts**: a new settings category gathers the extension's keyboard shortcuts (*Mark the current episode as watched*, *Open or close the side panel*). Each one shows its current key, or *Not set*, with a *Change* / *Set* button that opens the browser's shortcuts page (if it can't open, the steps to follow are shown). The settings home shows both keys at a glance, in the popup and in the side panel; a key changed in the browser shows up as soon as you come back to an open side panel. The keys are no longer shown in *Playback & sync*, which links to the new category.

### Changed

- **Side panel on every page** (Chrome, Brave), like the Firefox sidebar: it is no longer limited to Crunchyroll, ADN, Netflix and Disney+ tabs. It still never opens by itself, only from the popup's *Open the side panel* button (now shown on any page), the `Alt+Shift+1` shortcut or Chrome's side panel menu. It is now one panel per window, shared by its tabs: it stays open when you switch tabs and follows the active one. On a streaming page it shows *Now playing* as before (or the tab set in *Tab on opening*); elsewhere it opens on *Schedule*, and *Now playing* lists the supported platforms with a button to turn Netflix or Disney+ on. When the active tab leaves a streaming page while *Now playing* is shown, the panel switches to *Schedule*, and back to *Now playing* on the next streaming page; a tab you picked yourself is kept.
- `PRIVACY.md`: the AniList catalog search that checks Netflix and Disney+ titles is no longer described as made “without your account”; it is read-only, but carries your AniList token when you are signed in, like every AniList request.
- ADN (`animationdigitalnetwork.com`) is now declared in `host_permissions`, like Crunchyroll, so the import page can find the open ADN tab. Same sites as before: no new install warning.
- **Default keyboard shortcuts** are now `Alt+Shift+K` (mark the current episode as watched) and `Alt+Shift+1` (side panel; `Alt+Shift+&` on AZERTY), the same on Chrome, Brave and Firefox: `Alt+Shift+S` and `Alt+Shift+P` opened Firefox menus (*History*, *Profiles*), and `Alt+Shift+P` is also Chrome's *New tab group* shortcut. Existing installs keep a key you changed yourself; a missing key can be set in *Settings › Shortcuts*. In French, the settings show `Alt+Maj+1 (touche &)`.
- On Crunchyroll and ADN, the script SyncKai loads into the page is almost half the size (15% smaller on Netflix): nothing changes in use.

### Fixed

- The side panel outside supported pages now also names the optional platforms that are still off (e.g. “Disney+: can be turned on in Settings › Playback & sync”), instead of listing only the active ones, with a button to turn each one on right away (same browser permission prompt as in Settings).
- Changing the language no longer makes the popup look zoomed in: it is re-translated in place instead of being reloaded, staying on the same screen.
- Crunchyroll series pages recognize named seasons (e.g. One Piece « HEROINES »), and a season that is a single movie/special never matches a TV season by its number.
- Crunchyroll One Piece series page: arcs shown with their episode range (*Elbaph (1156-current)*) now resolve to ONE PIECE with certainty, and MONSTERS (a 2024 one-shot AniList lists as a prequel, on Netflix only) is no longer offered as "Season 2". A prequel released after the series, or an entry available only on another platform, is never treated as one of its seasons.
- Netflix: on a One Piece arc page (the single AniList entry covering every arc), the entry is no longer marked *Season guessed*. *Season guessed: check it below* is now only shown when there is a season selector to check.
- Fewer AniList requests: the AniList catalog (search results, linked entries) is kept for 5 minutes, and a long series whose entry already covers the episode (One Piece) no longer looks up its related entries. Browsing One Piece arcs on Netflix with the side panel open no longer runs into *Too many requests to AniList*.
- Crunchyroll: on a series page showing a special season (*Special*, *OVA*, *Movie*…), *On this page* and the side panel now show that special's AniList entry instead of season 1 marked *Season guessed*.
- Choosing the season in *On this page* or in the side panel no longer makes the entry reload in a loop until AniList refuses requests (*Too many requests to AniList*). The popup and the panel now reload the entry by themselves at most once every 2 seconds and 5 times a minute, then wait for a page change or *Refresh*.
- Netflix: a series published in several seasons, whose first seasons AniList links to another Netflix title (Ranma1/2), no longer syncs season 1 episodes to the last season's entry. SyncKai now matches each Netflix season to the AniList entry of the same season of the franchise (sequels and prequels, checked against the number of episodes of each Netflix season). When this can't be confirmed, the match goes to *To check* instead of being written. Netflix matches pointing to a sequel are checked once on update and forgotten: they are recomputed at the next episode. Progress already written to the wrong entry has to be fixed by hand.
- Disney+: a series that Disney+ publishes separately from its prequel (BLEACH: Thousand-Year Blood War) is no longer matched to the prequel's entry (BLEACH) for its first season.
- Netflix: the player is found again when it appears without any visible playback event (*No video detected* in the panel, end of episode never synced); SyncKai now looks for it every second until it shows up.
- Matches saved before 2.2.0 that sent the progress of a sequel published separately on Crunchyroll or ADN to the previous series (Naruto Shippuden to Naruto, Bleach TYBW to Bleach…) are checked against AniList on update and forgotten: they are recomputed at the next episode. If AniList doesn't respond, the check is retried at the next browser startup. A match that SyncKai can't be certain is wrong is kept: if a sequel still receives the wrong series' progress, use *Settings › My data › Matches › Forget*. Progress already written to the wrong series has to be fixed by hand.
- An episode watched while a correction (*Correct*) awaits your decision is no longer lost: it is set aside on the card (*Episode N on hold, applied after your decision*), then synced as soon as you confirm or ignore the correction, without ever moving your progress backwards. No more manual +1. It only applies to the account that was connected when you watched it.
- After disconnecting an account, *On this page* and the *Now playing* panel no longer show that account's list status, even if the entry was still loading when you disconnected. After connecting an account, the entry is no longer taken from an earlier cache that lacked its list.
- After a SyncKai update, Netflix tabs that are already open (with access granted) are picked up automatically, in Chrome and Firefox, without reloading the page: previously, the current episode was no longer tracked there. In Firefox, Crunchyroll and ADN tabs already were.
- Side panel: an episode waiting for you to confirm its AniList entry (found by title only) is shown as *To check* in the live progress, with the reason and what to do, instead of *Sync failed* in red; with no account connected, it shows *No account connected*. A real failure still shows *Sync failed*.

## [2.2.1] - 2026-10-11

### Fixed

- Netflix: shows whose seasons are arcs numbered continuously (e.g. One Piece) no longer get the previous arcs' episodes added again (E1180 was synced as 1377). Shows whose seasons restart at episode 1 are numbered as before.

## [2.2.0] - 2026-10-11

Reliability release: after a full audit of the extension, your progress never goes backwards, each account keeps its own data, and sign-in tokens are encrypted.

### Added

- The season picked in the popup or panel selector, on a playback page, is remembered: the current episode and the following ones are synced to that entry. To go back to automatic selection: *Forget* in *Settings › My data*. If the episode doesn't exist in that season, the card says so and nothing is remembered.
- After a SyncKai update, Crunchyroll and ADN tabs that are already open are picked up automatically in Chrome, without reloading the page. Otherwise, the *Reload the page* warning shows as soon as the episode opens or playback starts, not only at the end.
- SyncKai unreachable at the end of an episode: the bubble offers *Retry* (sent only once, even after several clicks). The confirm shortcut (Alt+Shift+S) also resends an episode that wrote nothing, and always answers on screen: *No episode playing*, *Episode already synced*, *Auto sync paused* or *Series excluded from sync*.
- +1 / −1 succeeded on one service and failed on the other: a *Retry* button writes the same episode to the failed service only, instead of clicking +1 again and shifting the one that succeeded.
- Accessibility: after an action (*+1*, *Retry*, *Forget*, *Ignore*, *Close*…), keyboard focus stays on the button or moves to the neighboring element instead of jumping back to the top of the popup; a button whose action is in progress stays focusable and is announced as "unavailable"; error messages are read only once by screen readers (NVDA, VoiceOver, Narrator), and the per-series results of the import and of list alignment no longer are (the summary is).

### Changed

- Pending syncs, *To rate* cards, recent syncs and corrections are tied to the account connected when they were created and only apply to it: after disconnecting, even if you reconnect the same account, they are no longer written. On update, existing ones are attached to the connected account (for an imported backup, to the account connected at import time).
- AniList ↔ MAL differences: *Keep AniList*, *Keep MAL* and *Match all to…* re-read both lists right before writing. A series changed or synced since the analysis is marked *Changed since the analysis* and left as is, instead of being rewritten with old values: alignment no longer moves progress or status backwards.
- Writes to the same series run one after another (sync, pending syncs, +1/−1, status, rating, rewatch, import, alignment): two +1 clicked at the same time from the popup and the panel really count as two, and an old episode resent later no longer moves progress backwards.
- +1 / −1 no longer add the series at episode 1 on a service where it isn't in your list: that service is left as is and the feedback says so (*Ep. 8 watched · not in your MyAnimeList list*). Adding stays reserved for the *Add* buttons.
- Popup and panel share the same "On this page" entry: same states and same messages, the popup card updates when a sync rewrites the entry, and a failed refresh keeps the entry displayed with the error.
- Fewer requests and less background work: the profile is re-read at most every 6 hours and the *Watching* list is kept for 90 seconds (*Retry* and every sync still re-read it), the service worker is no longer woken up by the popup and panel caches, and the playback page scripts, up to three times lighter, no longer receive every write to SyncKai's data. A language change applies to on-page messages without reloading, at the latest at the next episode.
- Backup: the exported file is named in the interface language (*synckai-backup-…*, *synckai-sicherung-…*), and *Export* from the popup opens the *Backup* page, which starts the download: the *Save as* dialog no longer closes the popup mid-export.
- Text: Netflix is mentioned on the welcome screen, in *Nothing in progress yet* (with an *Open Netflix* button when it's enabled), in the empty Schedule and in the panel outside Crunchyroll / ADN; the *Nothing in progress yet* tip shows the real path *Settings › Playback & sync* and opens it in one click.
- Every release is verified before publishing: package rebuilt identically from source, permissions checked, code analysis and broader tests.

### Fixed

- End of episode detected again when the player replaces its video (autoplay on Crunchyroll or Netflix), when a trailer precedes the player, in a background tab, or when the player takes more than 30 seconds to appear (ad, content warning, slow connection). On Crunchyroll, with autoplay (One Piece E1180 then E1181), the new episode is no longer identified with the previous one's title and number.
- A prequel or sequel published as a separate series on the platform (Naruto for Naruto Shippuden, Bleach for Bleach TYBW…) is no longer counted as a season of the series being watched. **If you watch such a sequel on Crunchyroll, check in AniList and MAL that the previous series didn't receive your progress**, and use *Settings › My data › Matches › Forget* if a match is wrong.
- Accounts: nothing from an old account is written to a new one any more (pending syncs, *To rate* and *Correct* cards, Crunchyroll import in progress), nor saved again after disconnecting (profile, *Watching* list, AniList ↔ MAL comparison, schedule, release alerts). *Reconnect* AniList first clears the old account's data, and both the page entry and the side panel are emptied as soon as you disconnect.
- Access revoked while no other service is connected: your tracking data is cleared, as after disconnecting; conversely, disconnecting MyAnimeList while AniList has merely expired no longer clears it. Revoked access or a session that can't be renewed during a background sync shows *Session expired* with *Reconnect*, instead of *Not connected*.
- Connections: several rejected MyAnimeList requests renew the session only once (fewer unexpected sign-outs); gives up after 20 seconds if MyAnimeList doesn't respond; session kept when hitting the rate limit (429); no more ghost reconnection after disconnecting during a renewal, nor a reconnection wiped out by a late response; a rejected first MyAnimeList connection gives the cause and the expected redirect URL; a response that's too slow shows *timed out* instead of *unexpected response*, and background tasks retry.
- Crunchyroll history import: a network drop, a rate limit or a transient error no longer loses the reading (new attempt after a short wait, unreadable season moved to *To check*); an unexpected response to the access request shows *Import unavailable*; a series written to AniList while MyAnimeList was unavailable is no longer counted as failed (only MyAnimeList is retried).
- Crunchyroll import and AniList ↔ MAL alignment: a job running during an extension update resumes on its own; a large history is analyzed and applied much more lightly; the reduced history is no longer kept after the analysis is stopped or fails (one left by a previous version is cleared); the *Already up to date* and *To check* blocks stay expanded or collapsed; *Start over* no longer clears an analysis started from another tab.
- Rewatch: +1 on the last episode completes it the same way auto sync does (*Completed* with one more rewatch, MyAnimeList leaves *Re-watching*), and *Correct* keeps the series in rewatch. **Series left in *Re-watching* on MyAnimeList by the old behavior must be fixed by hand on MyAnimeList.**
- *Correct* is refused with a message if progress changed since the sync (a series completed in the meantime stays completed), and the next episode of the same season is flagged *To check* until the correction is confirmed or ignored. **Corrections imported from a backup become simple checks.**
- Cards: a *To rate* card stays in Activity until a service has saved the rating (or if the series is in none of your lists) and is no longer cleared by another series being completed; a *To check* card confirmed during a service outage puts the episode on hold instead of losing it. No more rating bubble if the series already has a rating, at the end of a rewatch, or when only the MyAnimeList entry gets completed.
- Matches: a season followed while airing is no longer stuck when AniList publishes the continuation as a *Part 2* entry; an entry that can't be found (deleted, merged, not on MyAnimeList) shows the error right away instead of being resent in a loop for 24 h; a match from another SyncKai version is no longer cleared. Those from an imported backup are rejected if they look suspicious and re-checked against AniList on first use, instead of sending wrong progress.
- Release alerts: the *Watching* list is reloaded every 12 hours even without opening the popup (series added elsewhere get alerts, completed or dropped series no longer do, an episode that was just synced is no longer announced); a notification that failed to show is retried; lowering the alert delay no longer skips episodes; recent releases are no longer lost with many daily series; an excluded series no longer appears in the schedule or in alerts.
- Schedule: a loading error stays displayed with *Retry* and the same week is no longer requested twice in a row; *Adjust time* with 200 delays already set keeps the new setting and removes the oldest one; *Enter* in an empty delay field no longer saves 0 minutes.
- *Now playing* panel: the entry no longer stays stuck loading or grayed out when the tab finishes loading during the lookup, and an action that finishes after switching tab or episode no longer shows on the new page.
- Netflix: a movie now takes priority over a TV series with the same title (an entry found by its title alone goes through *To check*), and matches saved by 2.1.0 are recomputed at the next episode. Netflix turned off (Settings, `chrome://extensions` or `about:addons`): a tab left open no longer syncs anything and shows *Netflix is turned off*, the preferred player switches back to Crunchyroll (also after importing a backup), and *Open*, the schedule and notifications no longer open Netflix.
- SyncKai no longer changes the language declared by Crunchyroll, ADN and Netflix pages: no more unwanted translation prompts, correct language for screen readers, and the Crunchyroll import gets titles in your Crunchyroll account's language.
- Interface: while an alignment or import is paused, only the countdown changes (hover and focus no longer jump); an account whose profile could never be loaded shows the error with *Retry* and *Disconnect* instead of loading forever; the *Backup* page no longer lets you pick another file during an import; on Firefox, *Change* next to the shortcut opens the shortcuts page (or shows the steps to follow); in English and German, no more space before colons.

### Security

- AniList and MyAnimeList sign-in tokens are encrypted (AES-GCM) with a non-exportable key that web pages and content scripts can't read. Tokens from previous versions are encrypted on update: you stay signed in. If the key is lost (extension data cleared), the account shows *Session expired* and you just need to reconnect.
- Images (covers, banners, avatars) are only loaded from AniList and MyAnimeList servers: any other address, for example from an imported backup, is replaced with the fallback poster and blocked by the extension pages' security policy.
- From Crunchyroll, ADN and Netflix pages, SyncKai now only accepts playback messages (end of episode, rating, rewatch, panel); everything else is reserved for the extension's own pages.

## [2.1.0] - 2026-10-10

Netflix joins Crunchyroll and ADN, as an option and for anime only.

### Added

- **Netflix (optional)**: turn it on in *Settings › Playback & sync*; the browser then asks for access to netflix.com, and Netflix tabs that are already open work without reloading. Turning Netflix off removes that access.
- Since Netflix doesn't tell anime apart, only series whose AniList entry contains a link to the Netflix title are synced; a series found by its title alone goes through a *To check* card, and other titles are silently ignored (no notification, no log, neutral popup and panel).
- Continuous episode numbering from one Netflix season to the next, sync at the start of the credits (percentage fallback, as on Crunchyroll).
- Side panel, page entry and live progress on Netflix playback pages; Netflix logo in the popup and the panel, Netflix offered as preferred player and in the schedule settings.

### Changed

- Fewer AniList requests on Netflix: a series identified as not being anime is remembered for 24 h.

### Fixed

- "Watching" list stuck loading: after 25 s, an error message and a *Retry* button appear; a late response is still displayed.
- Diagnostic report: local storage blocked for more than 10 s is now reported in recent errors.

## [2.0.0] - 2026-10-08

Side panel, Crunchyroll history import and redesigned settings.

### Added

- **Side panel** (Crunchyroll and ADN): *Now playing* tab with the full AniList entry (synopsis, genres, studio, sequels with a *Watch* button when they're on Crunchyroll / ADN), your progress and actions, and a link to the episode discussion.
- Live progress in the panel (position, sync at the credits in X min, synced); the entry updates after the sync.
- **Schedule** (side panel): this week's releases for the series you're watching, with the estimated time on Crunchyroll / ADN (adjustable) and the episodes already watched.
- **Crunchyroll history import** (Settings): reads your history in your browser and updates AniList / MyAnimeList (preview before importing, never goes backwards, review when in doubt).
- End-to-end popup tests in continuous integration (a failure blocks the release).
- Side panel settings: tab opened by default, live progress display.

### Changed

- **Reorganized settings**: home screen by category with a summary of each setting, quick toggles (sync, alerts), subpages and danger zones; also reachable from the side panel.
- Crunchyroll, ADN, AniList and MyAnimeList logos instead of the CR / ADN / AL / MAL text badges (popup, side panel), bundled with the extension.
- Firefox: minimum version 142 (removes the AMO validation warning about Firefox for Android).

### Fixed

- Page entry: popup and panel show the same entry for a tab, updated right after the sync; a playback page read before it has fully loaded no longer yields a season guessed from the title alone (e.g. *Black Butler -Public School Arc-* shown as *Kuroshitsuji* 2008).
- ADN preferred player: SyncKai remembers the ADN series pages you visit (AniList almost never lists them); otherwise "Open" stays on Crunchyroll and the ⋯ menu offers "Search on ADN".
- Season matching: special seasons (OVA, extras, season 0) are never confused with the Nth season (a single movie or OVA with the exact title is recognized, otherwise you pick the entry); the season number in the title ("Season 2") takes precedence; a Crunchyroll season split into a "Part 2" on AniList is recognized without a link; absolute numbering on a single entry (One Piece) is considered safe.
- AniList rate limit: background tasks (import, list comparison) limit themselves to ~20 requests/min and let the popup and sync go first; after a refusal, waits at least 5 s (no more "try again in 0 s").

## [1.9.0] - 2026-10-07

SyncKai comes to Firefox.

### Added

- **Firefox version** (Firefox 140 or later, desktop): same features as on Chrome, published on Firefox Add-ons (AMO).
- "Allow access" banner in the popup if access to Crunchyroll / ADN has been removed (Firefox).
- Automatic publishing to the Chrome Web Store and Firefox Add-ons for every release.

### Changed

- AniList / MyAnimeList sign-in configured per browser.
- Firefox: new episode notifications without buttons (a click opens the episode).

## [1.8.0] - 2026-10-05

### Added

- **Status from the popup**: *Put on hold*, *Drop* or *Mark as completed* a series from the "…" menu in *Watching*, on all connected services (confirmation for Drop and Completed; the end-of-series rating is offered after Completed).
- **On this page**: on a Crunchyroll / ADN series or episode page, the popup shows the matching AniList entry; add it to "Plan to watch" or "Watching" if it isn't in your list, otherwise edit its progress, status and rating.
- **Compare AniList ↔ MyAnimeList** (Activity): spots differences in progress, status and rating, and series missing on one side, then aligns one series or the whole list to the service of your choice (nothing is fixed automatically).
- **Diagnostic report** (Settings › Help): copies a technical report with no sensitive data (version, browser, settings, latest errors) and opens a prefilled GitHub issue. The last 50 errors are kept locally.

### Changed

- AniList / MyAnimeList requests capped at 20 s; transient MyAnimeList errors (502, 503, 504, timeout) retried automatically during an alignment.
- Refreshed Chrome Web Store visuals (page entry, statuses, comparison) and a 1400×560 promo tile.

### Fixed

- Seasons split into several AniList entries ("Part 2", "Cour 2"): the Crunchyroll season is matched to the right group of entries (page entry, and the sync fallback by season number).
- Special episode filed under a season of the series (e.g. *ONE PIECE HEROINES*, season 30 of One Piece on Crunchyroll): sync and the page entry find its dedicated AniList entry instead of counting episode 1 of the main series; the page entry's season picker no longer offers movies or specials.

## [1.7.3] - 2026-10-03

### Added

- Continuous integration (GitHub Actions) and automatic publishing to the Chrome Web Store on every version tag.

### Changed

- Quiet console in production: only warnings and errors are shown; detailed logs are reserved for development builds (`npm run build:dev`).

## [1.7.2] - 2026-10-01

### Fixed

- "To check" card: buttons wrap to the next line instead of overflowing (German interface).

### Changed

- "Source code" and "Report a problem" links point to the new repository [Sync-Kai/SyncKai](https://github.com/Sync-Kai/SyncKai).

## [1.7.1] - 2026-10-01

### Changed

- New identity: the mascot **Kai** replaces Mochi (extension icons, popup header, welcome screen, empty list, on-page bubbles, import tab).
- User-oriented README, MIT license and privacy policy (FR/EN/DE); groundwork for publishing on the Chrome Web Store.

## [1.7.0] - 2026-10-01

Backup and multilingual interface.

### Added

- **Export / import** (Settings › Backup): JSON file with settings, matches, excluded series, series to rate, declined rewatches, pending checks and history — never the AniList/MAL sign-ins. Import in a dedicated tab: full validation, preview, **Merge** mode (default) or **Replace** (with confirmation), "Also import settings" option.
- **Interface in French, English and German** (Settings › Language: Automatic, Français, English, Deutsch). Extension name and description translated (`_locales`). Localized plurals, dates and durations (`Intl`). English by default for other Chrome languages.

## [1.6.0] - 2026-10-01

Rating, rewatch and new episode alerts.

### Added

- **End-of-series rating**: when a series moves to Completed, a bubble offers a rating out of 10 (10 stars, half points). Converted to the AniList score format of your profile (out of 100, out of 10 with decimals, out of 10, out of 5, smileys); rounded down to a whole number for MyAnimeList. "Later" creates a card in Activity › To rate.
- **Rewatch**: an episode watched on an already completed series offers a rewatch (AniList REPEATING, MAL `is_rewatching`); the following episodes move progress forward and the rewatch count goes up at the end. "No": no more asking for 30 days. Not offered for the last episode alone.
- **New episode alerts**: hourly check (a single batched AniList request) and a Chrome notification with "Open" on the preferred player; adjustable delay (0, 1, 3, 6 h); status of the last check and a "Check now" button in Settings.

### Changed

- +1 / −1 keeps an ongoing rewatch.
- The icon badge also counts series to rate.

## [1.5.0] - 2026-10-01

Reliability and manual control.

### Added

- **Offline sync queue**: a sync that fails temporarily (network, rate limit, server error) is queued and retried automatically (1 min, 5 min, 15 min, 1 h, 6 h), and abandoned after ~24 h. "Pending syncs" section in Activity with "Retry" / "Abandon".
- **+1 / −1** on each series in "Watching", written to all connected services.
- **Keyboard shortcut** `Alt+Shift+S`: immediately marks the current episode as watched (can be changed in `chrome://extensions/shortcuts`).
- **Per-series exclusion** ("Stop syncing this series") from Watching, To check cards and recent syncs; managed in Settings › Excluded series.

### Changed

- Status bar: failed or pending syncs shown first.
- The icon badge also counts abandoned syncs.

## [1.4.0] - 2026-10-01

Complete popup redesign ("Yoru Mochi · Kotatsu" direction): everything is now managed from the popup.

### Added

- **Watching**: list of the anime you're watching (AniList or MyAnimeList, with a picker if both are connected), with a "Continue" card for the last synced series.
- **Next episode**: "Ep. 3 available", "Ep. 5 in 18 h", "Next episode soon" or "Series finished" (AniList catalog, MyAnimeList included).
- **Sorting** the list: next release (default), last updated, title, episodes left — choice remembered.
- **Open** each anime on its platform (Crunchyroll, ADN), with a **Preferred player** setting when it's available on both.
- **Status bar**: "Everything is synced · … ago", items to check, expired session with "Reconnect".
- **On-page notifications** with 3 levels: *Discreet* (default: small pill, nothing in fullscreen), *Detailed*, *Alerts only*. Alerts are always shown.
- Checkmark on the extension icon after each successful sync.
- First-launch and empty-list screens with the Mochi mascot.

### Changed

- The options page is removed: its settings are now in the popup's Settings tab (accounts, playback, sync, notifications, matches).
- New visual style: warm dark theme, bundled M PLUS Rounded 1c and Nunito fonts (Latin subsets), bubble-style toasts.
- The old "toasts on / off" setting is migrated to the equivalent notification level.

### Fixed

- The "Watching" list updates after a sync even while the popup is open.
- MyAnimeList: series rated for adults and lists of more than 100 series are included.
- A list's cache is cleared when the matching account is disconnected.

## [1.3.0] - 2026-09-30

### Added

- **MyAnimeList**: sign-in (OAuth2 + PKCE, no secret, automatic token renewal), account card in the popup, progress sync alongside AniList.
- Each account is optional: MyAnimeList works without an AniList account (public AniList catalog for matching, then `idMal`).
- Per-service result in the toast, and "Retry" limited to the services that failed.

### Changed

- Disconnect each service from its own card; checks and history are only cleared when the last account is disconnected.
- Tracking services behind a common interface (Adapter pattern, `src/background/trackers/`).

## [1.2.0] - 2026-09-30

### Added

- **ADN adapter** (animationdigitalnetwork.com): episode detection (JSON-LD, fallback to the video.js player), navigation between episodes without reloading, completion at the configured percentage (ADN doesn't provide the start of the credits).
- AniList matching via the ADN links on entries (`/video/{id}-{slug}`, old slug-based format).
- Automatic matching by title when a single AniList entry (series) has exactly that title and it's season 1; other cases without a platform link still need to be checked.

### Changed

- Playback helpers (JSON-LD, text, stale-data guard) shared between adapters.
- Explicit "to check" reason when the AniList entry was only found by its title (no link to the platform).

## [1.1.0] - 2026-09-30

### Added

- **Extension icons** (16 to 128 px), generated by `npm run icons`.
- **Options page** ("Options" link in the popup):
  - pause automatic sync;
  - trigger at the end credits or at an adjustable percentage (70–98%);
  - turn confirmation toasts on or off (alerts are still shown);
  - list of remembered matches, with "Forget" per season and a full reset.
- **"Retry" button** in the toast when a sync fails (network, AniList unavailable): the episode is no longer lost.

### Changed

- AniList rate limit (429): automatic retry if AniList asks for a short wait (≤ 20 s).
- Minimum Chrome version: 116.

### Fixed

- The next episode could be marked as watched as soon as you navigated to it (last moments of the previous episode were counted).
- A correction on the same AniList entry couldn't lower progress.
- A check arriving while a result was displayed only appeared when the popup was reopened.
- Concurrent storage writes (popup, options, sync) could overwrite each other.
- Alerts no longer appeared if the "Syncing…" toast had been closed.
- The Crunchyroll player didn't take priority over another `<video>` tag on the page.
- Silent errors: the service worker fallback response and failures to save settings or "Ignore" are now shown.

## [1.0.0] - 2026-09-30

First release: automatic Crunchyroll → AniList sync.

### Added

- **AniList sign-in** (OAuth2 Implicit Grant via `chrome.identity`), sign-out and profile display (avatar, username, link to the profile).
- **Crunchyroll adapter**: detection of playback pages (including SPA navigation), extraction of the anime, season and episode numbers (JSON-LD, DOM fallback with stale-data detection).
- **End-of-episode detection** at the start of the end credits (Crunchyroll "skip events" data), with a fallback at 85% of the video. Ads (videos under 2 min) are ignored.
- **AniList sync**:
  - entry lookup via the Crunchyroll links on AniList entries, then season order (sequels/prequels);
  - handling of absolute numbering (e.g. One Piece E1180) and per-season relative numbering, including seasons split into several entries;
  - update rules: never backwards, moves to "Watching" then "Completed", completed entries and rewatches left untouched;
  - matches remembered per season.
- **In-page toast** (works in fullscreen) showing the result of each sync.
- **Manual review** of uncertain matches from the popup (suggested entries, search, episode number), with a badge on the extension icon.
- **Recent syncs** in the popup, with after-the-fact correction of a match.

[2.7.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.7.0
[2.6.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.6.0
[2.5.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.5.0
[2.4.2]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.4.2
[2.4.1]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.4.1
[2.4.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.4.0
[2.3.1]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.3.1
[2.3.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.3.0
[2.2.1]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.2.1
[2.2.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.2.0
[2.1.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.1.0
[2.0.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v2.0.0
[1.9.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.9.0
[1.8.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.8.0
[1.7.3]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.7.3
[1.7.2]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.7.2
[1.7.1]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.7.1
[1.7.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.7.0
[1.6.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.6.0
[1.5.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.5.0
[1.4.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.4.0
[1.3.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.3.0
[1.2.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.2.0
[1.1.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.1.0
[1.0.0]: https://github.com/Sync-Kai/SyncKai/releases/tag/v1.0.0
