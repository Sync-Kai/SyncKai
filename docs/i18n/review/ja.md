# Japanese (`ja`) review log

Independent native-level review of `src/i18n/locales/ja.json` (878 keys: the 934 English keys with the `_other` form only) and `public/_locales/ja/messages.json`, 2026-10-14. Reference: `en.json`, with `fr.json` / `de.json` and the context note of every key (`docs/i18n/context.json`). Term sheet: `docs/i18n/glossary/ja.md` (updated, see below).

## Method

1. **Terminology audit**: every term-sheet decision checked against the shared glossary and the vocabulary of Japanese anime fans and trackers (Annict: 一時中断 / 視聴中止), Japanese Chrome (サイドパネル, 拡張機能), Firefox (`addon-manage-extensions-shortcuts` = 拡張機能のショートカットキーの管理, verified in mozilla-l10n) and Netflix Japan (「視聴履歴」, 「その他を表示」, verified on help.netflix.com/ja/node/101917). Then a concordance of every core concept over the whole catalog: series, season, episode, list, entry, sync, to check, to rate, score, comment, match, excluded, pending sync, credits, popup, side panel, Now playing, Schedule, On this page, preferred player, history import, backup, preview, rewatch, account / connect / session expired, release alerts, Settings and its categories, the six list statuses, Activity, Watching.
2. **Key-by-key review** of all 878 keys with their context notes (two full passes): meaning (back-translation against en / fr), grammar, register (です・ます sentences, short labels), naturalness, placeholders with realistic values, composed texts read in the code that assembles them (`shared/sync-feedback.ts`, `ui/feedback.ts`, `sidepanel/components/agenda.ts`, `content/ui/sync-toast.ts`, `content/lib/watch-session.ts`, `popup/components/onboarding.ts`, `popup/components/watching-screen.ts`, `ui/settings/page-data.ts`, `background/controls.ts`), cross-references (Settings › … paths, quoted tab and button names), length (CJK counted ≈ 2 Latin widths against the limits of the notes).
3. **Automated checks** (scratch scripts): half-width `( ) : ! ? ,` and `...` (none, except the URL `about:addons`), spaces between Japanese and Latin text or digits (only label / count separators and the English-format offset `+1 h` remain), final punctuation versus English, placeholder sets (identical to English in every key), あなた (none), だ / である (one, fixed), orthographic variants (すべて, すでに, または, ください: consistent; no full-width digits or Latin letters).
4. `npm run i18n:check -- ja`: 0 errors before and after; the 2 remaining warnings are justified below.

## Terminology audit

The term sheet is sound and was kept: 作品 (series), シーズン, 第N話 / N話 / 全N話, リスト, 作品ページ (entry), 視聴中 / 視聴完了 / 一時中断 / 視聴中止 / 視聴予定 / 再視聴中, 同期, 要確認 / 確認カード, 評価待ち, 評価, メモ (comment), 紐付け vs 〜に合わせる / 反映 (AniList ↔ MAL), 除外した作品 / 除外中, 保留中の同期, エンディング, ポップアップ, サイドパネル, 再生中, スケジュール, このページの作品, 優先配信サービス, 視聴履歴のインポート vs バックアップ (同期履歴), プレビュー, 再視聴, アカウント / 連携 / セッション切れ, 放送通知 vs 警告, 放送 vs 配信, 設定 and its categories, アクティビティ. Every concept uses one word across the catalog, and every quoted element matches its own key: 設定 › 再生と同期, 設定 › 除外した作品, 設定 › ヘルプ › 診断レポートをコピー, 「時刻を調整」, 「開く」, 「再生中」, 「視聴中」, 「視聴完了」, 「評価は？」, 「変更」 / 「割り当て」, 「要確認」, 「アクティビティ」, 「バックアップ」. The browser shortcut names in `messages.json` equal `settings.shortcuts.episode` / `settings.shortcuts.panel`.

Decisions added to the term sheet:

- **Reason lines** never end with a request (〜してください): the toast appends 「。SyncKaiのアイコンをクリックして作品ページを選んでください。」 after `{reason}`, so `match.specialSeason` asked the same thing twice. Use 〜が必要 (シーズンの確認が必要).
- **Progress that can be 0 is a count**: −1 from episode 1 showed 「第0話に戻しました」. Now 進捗を{progress}話に戻しました.
- **Naming a tab in a sentence**: ポップアップの「アクティビティ」タブで (not the calque ポップアップ（アクティビティ）), 設定で…連携してください (not …してください（設定）); open in a tab = 新しいタブで開く.
- **サービス is reserved** for AniList / MyAnimeList (and 配信サービス): the extension's own background is 拡張機能.
- **Credits** wording identical in the setting, its home summary and the live marker: エンディング開始時.
- **Spacing**: never a space before a particle (評価8.5/10を保存しました); a count followed by a verb belongs to its noun ({count}作品の進捗を変更).
- **Decorative kana labels** (ヨウコソ, ヒント…) sit next to some headings: the heading must not repeat them (explains SyncKaiへようこそ！ and 豆知識, kept).
- Netflix history rows counted with 件; reconnect button 「{service}と再連携する」 (same verb form as 「{service}と連携する」 on the same button); Matches card header N作品を紐付け済み; title fallback この作品.

## Changes

| Key | Before | After | Category | Reason |
|---|---|---|---|---|
| `compare.impact.progress_other` | 進捗 {count}件を変更 | {count}作品の進捗を変更 | grammar | “label + count + を変更” is broken; the count is the number of series whose progress changes |
| `compare.impact.score_other` | 評価 {count}件を変更 | {count}作品の評価を変更 | grammar | same |
| `compare.impact.status_other` | ステータス {count}件を変更 | {count}作品のステータスを変更 | grammar | same |
| `crImport.read.progressAria` | 履歴の読み取りの進捗 | 履歴読み取りの進捗 | style | double の |
| `crImport.netflix.keepTab` | Netflixのタブは「視聴履歴」ページを開いたままにしてください。… | Netflixのタブで「視聴履歴」ページを開いたままにしてください。… | grammar | は made the tab the thing to keep open “on” the page; the page stays open in the tab (で) |
| `inline.ratingSaved` | 評価 {stars}/10 を保存しました · {title} | 評価{stars}/10を保存しました · {title} | typography | spaces around a number and before a particle |
| `prompt.rating.saved` | 評価 {score} を保存しました | 評価{score}を保存しました | typography | same |
| `match.specialSeason` | 特別編 / OVA：作品ページを選んでください | 特別編 / OVA：作品ページの選択が必要 | style | in the toast “{reason}。SyncKaiのアイコンをクリックして作品ページを選んでください。” the request appeared twice; reasons are fragments like シーズンの確認が必要 |
| `match.singleLaterSeason` | シーズン{season}だが、AniList作品ページは1件のみ | シーズン{season}ですが、AniList作品ページは1件しか見つかりません | grammar | だが is plain written style, the only one in a polite UI |
| `match.titleOnlyAbsolute` | このタイトルを持つ唯一のAniList作品ページ（通し番号） | このタイトルのAniList作品ページは1件のみ（通し番号） | style | 〜を持つ唯一の is a calque of “only … with” |
| `match.titleOnlyTrusted` | このタイトルを持つ唯一のAniList作品ページ（シーズン1） | このタイトルのAniList作品ページは1件のみ（シーズン1） | style | same |
| `match.specialTitle` | このタイトルを持つ唯一の特別編の作品ページ（OVA、劇場版） | このタイトルの特別編（OVA、劇場版）の作品ページは1件のみ | style | same |
| `match.dedicatedSeries` | 作品名を持つ唯一のAniList作品ページ | 作品名が一致するAniList作品ページは1件のみ | style | same; 作品名を持つ says nothing |
| `onboarding.step3` | エンディングにはリストが最新に | エンディングまでにリストを更新 | grammar | dangling に; parallel to step 2 「SyncKaiが作品を認識」 |
| `page.platformOff` | …オンに戻すには：設定 › 再生と同期。 | …オンに戻すには「設定 › 再生と同期」を開いてください。 | style | 「〜には：path。」 is not a sentence; path quoted (term sheet) |
| `settings.shortcut.manualFirefox` | 変更するには：about:addons › 歯車アイコン › 拡張機能のショートカットキーの管理。 | 変更するには、about:addons › 歯車アイコン › 「拡張機能のショートカットキーの管理」を開いてください。 | style | same; Firefox's own label quoted |
| `panel.nowPlaying.notFoundHint` | …SyncKaiがポップアップ（「要確認」）でお尋ねします。 | …SyncKaiがポップアップの「要確認」で選択を求めます。 | style | humble お尋ねします breaks the register; quoted name inside parentheses is a calque |
| `review.noCandidates` | 候補の作品ページがありません。検索を使ってください。 | 候補の作品ページがありません。下の検索欄から探してください。 | style | 検索を使って is a calque of “use the search”; the field is below (note) |
| `settings.mappings.count_other` | {count}作品を記憶中 | {count}作品を紐付け済み | terminology | 記憶中 = “being memorized”; the card is about matches (紐付け) |
| `settings.mappings.resetConfirm` | すべての紐付けを解除しますか？ | 紐付けをすべて解除しますか？ | length | 15 CJK ≈ 30 widths for a ≤ 28 limit |
| `settings.airing.unavailable` | サービスを利用できません。もう一度お試しください | 拡張機能が応答しません。もう一度お試しください | meaning | サービス means AniList / MyAnimeList in this UI; what failed is the extension's background (note), as in popup.swTimeout |
| `common.reconnectService` | {service}と再連携 | {service}と再連携する | consistency | same welcome-screen button as 「{service}と連携する」 |
| `watching.badge.soon` | 次話は近日 | 次話は近日放送 | grammar | 近日 alone is an incomplete set phrase (近日放送 / 近日公開) |
| `watching.nextWatched` | 次のエピソードを視聴済みに | 次のエピソードを視聴済みにする | grammar | dangling に; same wording as watching.plusOneAria |
| `settings.notif.discreet.desc` | 画面の隅に小さな表示を3秒間。全画面表示中は… | 画面の隅に3秒間、小さく表示します。全画面表示中は… | style | noun-phrase “sentence” followed by a polite one; sibling cards are polite |
| `settings.notif.alertsOnly.desc` | 対応が必要なときだけ：要確認、エラー、再連携。 | 対応が必要なときだけ表示します（要確認、エラー、再連携）。 | consistency | same polite style as the two sibling level cards |
| `settings.help.reportTitle` | GitHubで入力済みの報告（Issue）を開きます | GitHubのIssue作成画面を入力済みの状態で開きます | style | 入力済みの報告 is unidiomatic; Issue is GitHub's own Japanese UI term |
| `settings.offsets.help` | 日本での放送から何分後か。スケジュール（サイドパネル）で使われます。… | 日本での放送から何分後に配信されるかを指定します。サイドパネルの「スケジュール」で使われます。… | style | noun clause + 。 followed by polite sentences; the tab is named as a tab |
| `agenda.adjust.help` | 日本での放送から何分後か（{min}〜{max}）。 | 日本での放送から何分後に配信されるかを指定します（{min}〜{max}）。 | consistency | same wording as settings.offsets.help; a noun clause ending in 。 |
| `crImport.read.error.network` | {platform}に接続できません。接続を確認して、… | {platform}に接続できません。ネットワーク接続を確認して、… | consistency | same advice as api.network; a bare 接続 right after 「{platform}に接続できません」 was ambiguous |
| `crImport.connect.openFailed` | …タブで{site}を開いてください。 | …新しいタブで{site}を開いてください。 | style | タブで is a calque of “in a tab” |
| `crImport.read.error.unavailable` | インポートできません：{platform}のサイトが変更されました。… | {platform}のサイトが変更されたため、インポートできません。… | style | polite sentence + colon + sentence; cause and effect read naturally in one sentence |
| `crImport.netflix.rule` | …ボタンで履歴を読み込み（ほかには何もクリックしません）、… | …ボタンだけを押して履歴を読み込み、… | style | a polite sentence in parentheses inside another sentence; だけを押して already says nothing else is clicked |
| `crImport.netflix.rows` | Netflixの視聴履歴を読み込み中：{rows}行… | Netflixの視聴履歴を読み込み中：{rows}件… | style | history entries are counted with 件; 行 = text lines |
| `crImport.review.help` | …ポップアップ（アクティビティ）で作品ページを選んでください。 | …ポップアップの「アクティビティ」タブで作品ページを選んでください。 | cross-reference | parenthesised tab name is a calque of “(Activity)”; tab quoted |
| `crImport.review.created_other` | …ポップアップ（アクティビティ）で作品ページを選んでください。 | …ポップアップの「アクティビティ」タブで作品ページを選んでください。 | cross-reference | same |
| `crImport.error.notConnected` | 視聴履歴をインポートするには、AniListかMyAnimeListと連携してください（設定）。 | 視聴履歴をインポートするには、設定でAniListかMyAnimeListと連携してください。 | style | trailing （設定） is a calque of “(Settings)” |
| `panel.live.pointCredits` | エンディングで同期 | エンディング開始時に同期 | consistency | same wording as the setting it reflects (settings.trigger.credits) |
| `settings.summary.credits` | エンディング時 | エンディング開始時 | consistency | same |
| `settings.summary.percentage` | {percent}時点 | {percent}視聴時 | consistency | parallel to エンディング開始時 in the same summary slot; says what reaches 85 % |
| `settings.backup.exportTabTitle` | 「バックアップ」ページをタブで開き、… | 「バックアップ」ページを新しいタブで開き、… | style | タブで開く is a calque |
| `settings.backup.importTitle` | 「バックアップ」ページをタブで開きます | 「バックアップ」ページを新しいタブで開きます | style | same |
| `settings.netflix.helpOff` | …。ブラウザがnetflix.comへのアクセス許可を求めます | …。オンにすると、ブラウザがnetflix.comへのアクセス許可を求めます | meaning | the present tense read as “the browser is asking now”; the prompt appears when the toggle is turned on (EN “will ask”) |
| `settings.disney.helpOff` | …。ブラウザがdisneyplus.comへのアクセス許可を求めます | …。オンにすると、ブラウザがdisneyplus.comへのアクセス許可を求めます | meaning | same |
| `sync.noServiceFollows` | 連携中のどのサービスでも、この作品を記録できません。 | 連携中のどのサービスにも、この作品に対応する作品ページがありません。 | meaning | the error means no connected service has an entry for the anime (note); same wording as sync.noEquivalent |
| `watching.empty.text` | …再生すると、次のエピソードの日付と一緒にここに表示されます。 | …再生すると、その作品が次のエピソードの日付と一緒にここに表示されます。 | meaning | without a subject the episode seemed to be what shows up; “it” is the series |
| `watching.empty.textPlatforms` | …再生すると、次のエピソードの日付と一緒にここに表示されます。 | …再生すると、その作品が次のエピソードの日付と一緒にここに表示されます。 | meaning | same |
| `import.replace.detail` | このデータを消去して置き換えます | 現在のデータを消去して、ファイルの内容に置き換えます | meaning | このデータ was vague and 置き換えます repeated the option title without saying by what |
| `popup.ignoreFailed` | スキップできませんでした。もう一度お試しください。 | 評価をスキップできませんでした。もう一度お試しください。 | meaning | what failed is skipping the rating (To rate card), not the series |
| `inline.backTo` | 第{progress}話に戻しました | 進捗を{progress}話に戻しました | meaning | progress is a count and can be 0 (−1 from episode 1): 第0話 is not an episode |
| `sync.seriesFallback` | 作品 | この作品 | style | inserted as {title} when the title is unknown: 「作品：一時中断」 → 「この作品：一時中断」 |

**51 changes**: style 21, meaning 9, grammar 8, consistency 7, typography 2, cross-reference 2, terminology 1, length 1. No placeholder error was found (every key has exactly the English placeholder set, checked automatically before and after). `public/_locales/ja/messages.json` needed no change: `extDescription` is natural and 52 characters long (≤ 132), and the two shortcut names are identical to the Settings rows.

## Debatable, left unchanged

| Key | Current text | Why it was kept |
|---|---|---|
| `onboarding.welcome` | SyncKaiへようこそ！ | i18n:check warning (13 vs 8). The decorative label ヨウコソ sits right above this heading, so a bare ようこそ！ would repeat it; 20 px heading in a 400 px popup, no overflow. |
| `watching.status.DROPPED` | 視聴中止にする | i18n:check warning (7 vs 4). Menu item and tooltip, not a fixed-width button; parallel to 視聴完了にする / 一時中断にする. The compact button is page.action.DROPPED (視聴中止). |
| `watching.tipTitle` | 豆知識 | Literally “trivia”. ヒント would duplicate the decorative label ヒント shown just before it; ワンポイント is the alternative. |
| `agenda.today` | 今週 | The button jumps back to the week containing today: 今週 is precise next to the week range; Google Calendar's Japanese button says 今日. The day badge (agenda.day.today) is 今日. |
| `feedback.queuedSuffix` | ` · まもなく自動で再試行します` | Deliberate departure from the English “. ”: the preceding error already ends with 。, and the suffix may follow either service. |
| `backup.fileName` | synckai-バックアップ-{date}.json | Japanese file names work everywhere, but an ASCII name is safer to share; kept because the note asks to translate the word. |
| `popup.excludeFailed`, `popup.includeFailed` | 除外に失敗。もう一度お試しください / 再開に失敗。… | ≈ 34 widths for a ~25-char truncated chip; FR (30) and DE (47) are as long; shortening would drop “try again”. |
| `settings.backup.exported` | エクスポート完了 | ≈ 16 widths for ≤ 14; transient green status shown 2 s next to the button. |
| `content.shortcut.alreadySynced` | このエピソードは同期済みです | ≈ 28 widths for ≈ 25, but the pill is never truncated. |
| `settings.section.about` | アプリ情報 | It is an extension: バージョン情報 or SyncKaiについて would be more exact; term-sheet decision. |
| `panel.nowPlaying.discussion` | ディスカッション | Katakana-heavy; 感想・話題 is the fan alternative (the Reddit chip already says エピソードの感想). |
| `import.summary.rewatchDeclined_other` | 見送った再視聴 | What was declined is the in-page question; 断った再視聴の確認 is clearer but long for a table row. |
| `prompt.rating.question` | 評価は？ | Terse but friendly under 「{title}」視聴完了！; quoted identically in settings.ratingPrompt.help. |
| `settings.percentage.fallbackLabel` | 予備の視聴割合 | “Fallback”: 代替の視聴割合 is equally possible. |
| `agenda.error`, `auth.failed`, `*.stopped` | 〜できません：{error} / 〜が中断されました：{message} | Polite statement + colon + error sentence; standard in Japanese software messages. |
| Reason fragments (`sync.*`, `controls.*`, `engagement.*`) | すでに最終話です, 対応する作品ページがありません… | Polite statements next to 体言止め results (第5話を記録) in the same `{service}：…` line; natural in Japanese UIs, documented in the term sheet. |
| `panel.live.minutesSeconds` | {min}分{sec}秒 | The code pads seconds (2分05秒), unusual in running text but common on timers. |

## Residual doubts for a native human reviewer

- Status vocabulary: 視聴中 / 視聴完了 / 一時中断 / 視聴中止 / 視聴予定 / 再視聴中 is clear and consistent; Annict users may expect 見てる / 見た / 見たい. The term sheet's claim that these are “MyAnimeList's Japanese wording” could not be verified (no Japanese MAL interface found).
- `crImport.netflix.rule`, `crImport.netflix.keepTab`, `crImport.read.error.netflixLoggedOut`: 「視聴履歴」 and 「その他を表示」 come from Netflix's Japanese help center, not from a live Japanese profile page.
- Fit in the UI, to check on screen: the 3 status buttons (一時中断 · 視聴中止 · 視聴完了), the two bulk buttons side by side (すべてAniListに合わせる / すべてMALに合わせる), the footer (保留中の同期 2件 next to the avatars), the 3-option tab control (前回のタブ · 再生中 · スケジュール), the onboarding step columns (≈ 110 px).
- Schedule = スケジュール (放送予定 would be more idiomatic for an anime calendar, but would ripple through 通知とスケジュール and the Settings section).
- The debatable strings above, in priority: 豆知識, 今週, アプリ情報, ディスカッション.

## Code-side notes (not fixable in the catalog)

- `{services}` (`ui/feedback.ts`, `ui/media-actions.ts`) and `{titles}` of `airing.notification.group_other` are joined with `", "`: Japanese would use 、.
- `panel.offTargetPlatforms` + `panel.offTargetEnable`, and `panel.nowPlaying.detailsError` + the error sentence, are joined with a half-width space after 。.
- `formatOffset` (`shared/agenda.ts`) is not localized: `agenda.estimate.*` show 日本での放送 +1 h 30.
- `panel.nowPlaying.season.*`: the code appends ` {year}` (秋 2024); Japanese order is 2024年秋.
- The aria-label of the agenda estimate appends `". "` after `agenda.estimate` (`sidepanel/components/agenda.ts`).

## Final pass (2026-10-14)

Last changes before the release, made with the code fixes of the same pass.

| Key | Before | After | Reason |
|---|---|---|---|
| `panel.nowPlaying.season.WINTER` / `SPRING` / `SUMMER` / `FALL` | 冬 / 春 / 夏 / 秋 | {year}年冬 / {year}年春 / {year}年夏 / {year}年秋 | The code no longer appends “ {year}”: the year is a placeholder, placed where the language writes it |

Code fixes that change how this catalog is displayed:

- `{services}` and `{titles}` are joined with `Intl.ListFormat` (`formatList` in `src/i18n/core.ts`): AniList、MyAnimeList.
- `panel.offTargetPlatforms` + `panel.offTargetEnable`, `panel.nowPlaying.detailsError` + the error sentence, and the host-access banner are joined by `joinSentences`: no space after 。 in Japanese and Chinese.
- `formatOffset` is localized: 日本での放送 +1時間30分.
- `panel.nowPlaying.season.*` take a `{year}` placeholder: 2024年秋.
- The aria-label of the Schedule estimate joins its two sentences with 。 instead of “. ”.
- Netflix history import: the “その他を表示” button of a Netflix profile in this language is recognized (label checked by the reviewer on Netflix’s help article 101917 in this language): such an import no longer stops after the first rows as if the history were complete.

Layout (`npm run test:i18n-layout`): no finding in this language.

## 2026-10-14 · `sync.beyondEntry` becomes a plural key

The count of the entry's episodes now chooses the plural form (before: « 1 episodes » in English). No plural forms in this language: one `_other` variant with the same text, `{total}` renamed `{count}`.

| Key | Text |
|---|---|
| `sync.beyondEntry_other` | 第{progress}話が、作品ページの全{count}話を超えています |

## 2026-10-14 · Netflix import: unrecognized “Show more”

New key `crImport.netflix.moreUnrecognized` (import page, Netflix): shown instead of `crImport.read.partial` when no known “Show more” label was found on a full first page (Netflix profile in a language whose label is unknown); it suggests setting that profile to SyncKai's language. Button named as in this language's `crImport.netflix.rule`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.netflix.moreUnrecognized` | Netflixのプロフィールの言語では「その他を表示」ボタンを認識できなかったため、最近のエピソードのみ読み取りました。Netflixでそのプロフィールの言語をSyncKaiと同じにしてから、もう一度読み取ってください。 |

## 2026-10-14 · Prime Video (optional platform)

New keys `settings.prime.*` (Settings › Playback & sync, Prime Video toggle), modelled on the `settings.disney.*` keys of this catalog (helpOff: Prime Video’s anime filter; helpOn: SyncKai only reads what the page already receives); “Prime Video” untranslated. The two texts listing the optional platforms now include Prime Video. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.prime.section` | Prime Video（アニメのみ） |
| `settings.prime.label` | Prime Videoで同期 |
| `settings.prime.helpOff` | アニメのみ同期します（アニメジャンル、または日本語音声があるかAniListとタイトルが完全一致するアニメーション）。オンにすると、ブラウザがprimevideo.comへのアクセス許可を求めます |
| `settings.prime.helpOn` | SyncKaiが読み取るのは、Prime Videoのページがすでに受信している情報だけです。すでに開いているPrime Videoのタブでは、次のエピソードから記録を開始します |
| `settings.prime.denied` | primevideo.comへのアクセスが拒否されたため、Prime Videoはオフのままです |
| `settings.prime.disabled` | Prime Videoをオフにしました。完全に停止するには、開いているPrime Videoのタブを再読み込みしてください |
| `settings.prime.error` | Prime Videoへのアクセスを変更できませんでした。もう一度お試しください |

| Key | Text |
|---|---|
| `onboarding.intro` | CrunchyrollやADN（Netflix、Disney+、Prime Videoはオプション）でアニメを見るだけで、各エピソードの終わりにSyncKaiがリストを更新します。 |
| `watching.tip` | Netflix、Disney+、Prime Video（オプション）と優先配信サービスは{path}で設定できます。 |

## 2026-10-14 · Match signals (reason lines)

New keys `match.signalsAgree`, `match.signalsContradict`, `match.yearRemake` and the six `match.signal.*` labels (reasons shown in 'To check' cards, the history import and logs): the AniList entry is confirmed, or contradicted, by data read on the streaming platform (release year, episode count, episode length, format, country of origin, original title). The labels are joined by the language's list format inside `{signals}`, after a colon so that nothing agrees with the list; `{year}` is a four-digit year. Terms from this language's term sheet (entry, platform, episode). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `match.signalsAgree` | 配信サービスの情報と一致：{signals} |
| `match.signalsContradict` | 配信サービスの情報と不一致：{signals} |
| `match.yearRemake` | リメイク版を放送開始年（{year}年）で判別 |
| `match.signal.year` | 放送開始年 |
| `match.signal.episodes` | 話数 |
| `match.signal.duration` | 1話の長さ |
| `match.signal.format` | 形式（劇場版またはTVアニメ） |
| `match.signal.country` | 制作国 |
| `match.signal.originalTitle` | 原題 |

## 2026-10-14 · Saved match contradicted by the platform

New key `match.savedContradicted` (reason shown in 'To check' cards, the history import and logs): a match saved earlier for the season (season → AniList entry, possibly a choice of the user) is contradicted by data read on the streaming platform, so nothing is synced until the user confirms or picks the entry. Same structure as `match.signalsContradict` (colon before `{signals}`, no final period); terms from this language's term sheet (match, platform). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `match.savedContradicted` | 保存した紐付けが配信サービスの情報と不一致：{signals} |

## 2026-10-14 · Matching diagnostic (development builds only)

New keys `settings.matchDiag.*` (Settings › Help & about, section shown only in development builds, never in the published extension): the last 50 AniList matching decisions, a « Copy » button per row (one decision as JSON, for the test corpus) and a « Clear » button. `{count}` follows a label and a colon (no plural form); `JSON` is a format name. Terms from this language's term sheet (match, entry). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.matchDiag.title` | 紐付けの診断 |
| `settings.matchDiag.text` | 開発ビルドのみ：AniListとの照合で行われた直近50件の判定を新しい順に表示します。ブラウザを閉じるまで保持されます。1件をJSONとしてコピーすると、テスト用のコーパスに追加できます。 |
| `settings.matchDiag.empty` | 記録された判定はまだありません |
| `settings.matchDiag.copy` | コピー |
| `settings.matchDiag.copyTitle` | この判定をJSONとしてコピー |
| `settings.matchDiag.copied` | コピー済み |
| `settings.matchDiag.copyFailed` | 判定をコピーできませんでした。 |
| `settings.matchDiag.clear` | 消去 |
| `settings.matchDiag.candidates` | 候補：{count} |
| `settings.matchDiag.noEntry` | 作品ページなし |

## 2026-10-15 · Debug trace (development builds only)

New keys `settings.debugTrace.*` (Settings › Help & about, section shown only in development builds, never in the published extension, below the matching diagnostic): a timeline of what the extension did (pages, service worker, AniList and MyAnimeList requests), a verbose switch, a category filter (category names stay in English: technical identifiers), « Copy trace » (the whole trace as JSON) and the « Clear » button of the matching diagnostic (`settings.matchDiag.clear`, reused). `{count}` and `{max}` follow a label and a colon (no plural form) and arrive formatted for the language; `JSON` is a format name; `service worker` kept as the browser's technical term. New terms added to this language's term sheet (debug trace, event, verbose mode); other terms from it (account). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.debugTrace.title` | デバッグトレース |
| `settings.debugTrace.text` | 開発ビルドのみ：ページ、Service Worker、AniList・MyAnimeListとのやり取りでSyncKaiが行った処理を新しい順に記録します。ブラウザを閉じるまで保持されます。トークン、Cookie、アカウントIDは記録しません。問題を報告するときは、トレース全体をJSONとしてコピーして共有してください。 |
| `settings.debugTrace.empty` | 記録されたイベントはまだありません |
| `settings.debugTrace.copy` | トレースをコピー |
| `settings.debugTrace.copied` | コピー済み |
| `settings.debugTrace.copyFailed` | トレースをコピーできませんでした。 |
| `settings.debugTrace.verbose` | 詳細モード（すべてのログ行） |
| `settings.debugTrace.count` | イベント：{count} / {max} |
| `settings.debugTrace.allCategories` | すべてのカテゴリ |
| `settings.debugTrace.filterAria` | カテゴリでイベントを絞り込む |

## 2026-10-16 · Matching diagnostic: Copy all (development builds only)

New keys in the « Matching diagnostic » section (Settings › Help & about, development builds only, never in the published extension, now collapsed by default behind its title): « Copy all » copies every recorded decision as one JSON array, next to « Clear »; its label becomes « Copied » (`settings.matchDiag.copied`, reused) and a failure reuses `settings.matchDiag.copyFailed`. `JSON` is a format name. Same word for « decision » as `settings.matchDiag.copyTitle`, in the plural; other terms from this language's term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.matchDiag.copyAll` | すべてコピー |
| `settings.matchDiag.copyAllTitle` | すべての判定をJSONとしてコピー |

## 2026-10-16 · Episode guards (« To check » reasons)

New reasons on a « To check » card (`fix/episode-guards`, audit SEC-01): a sync that would jump straight to the last episode from far behind, and episodes reported as finished in a burst, now wait for the user instead of being written. Same « to check » term as `match.otherSeriesExcluded`, same episode wording as `sync.beyondEntry_*`; `{from}` and `{progress}` are episode numbers. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `sync.review.finaleJump` | 第{from}話から最終話（第{progress}話）へ直接移動：確認が必要 |
| `sync.review.burst` | 数分間に多くの話を視聴完了：確認が必要 |

## 2026-10-17 · Status bar (popup and side panel)

New texts of the status bar shown at the bottom of the popup and, now, of the side panel (`feature/ui-status-bar`): a synced episode or a count of synced episodes under the series title, shown until the user hides it (« Seen, hide », a × button label), and the history import running, ready to confirm and done. Same words as this language's term sheet: 同期済み (synced), 作品 (series, counter N作品), 第N話 for the numbered episode and N話 for the episode count, インポート (import, as `crImport.apply.done`); « to confirm » is 確定待ち (common.confirm 確定, label then count like 評価待ち 3作品), kept apart from 要確認 (to check); « Seen, hide » is 既読にして非表示 (mark as read and hide), not 確認済み, to stay clear of 要確認; ` · ` and ` / ` kept; `{platform}` is a brand name. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `footer.dismiss` | 既読にして非表示 |
| `footer.importDone_other` | インポート完了 · {count}作品を更新 |
| `footer.importProgress` | {platform}からインポート中 · {done} / {total} |
| `footer.importReady_other` | インポート準備完了 · 確定待ち {count}作品 |
| `footer.syncedEpisode` | 第{episode}話を同期済み |
| `footer.syncedEpisodes_other` | {count}話を同期済み |

## 2026-10-17 · Account menu (status bar)

New texts of the account menu that opens above the AniList / MyAnimeList logo of the status bar (popup and side panel): the logo button's label (also when the session expired), the connection status line, three stat tiles (anime count, episodes watched, days watched, each number shown above its short label), the « Synced this week » row with its tooltip and value, and « View my profile ». Following this language's term sheet, used アカウント, 連携済み (as `settings.account.connected`), セッション切れ (`common.sessionExpired`), 同期, エピソード for the stat label and N話 for the episode count (as `footer.syncedEpisodes_other`), 作品 as the anime counter (as the status bar); the days tile label is 視聴時間; « day » is 日, as `time.countdown.days`. ` · ` kept; `{service}` is a brand name, `{name}` the user's AniList / MyAnimeList user name. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `accountMenu.connected` | 連携済み |
| `accountMenu.connectedAs` | {name} · 連携済み |
| `accountMenu.label` | {service}アカウント |
| `accountMenu.labelExpired` | {service}アカウント、セッション切れ |
| `accountMenu.profile` | プロフィールを見る |
| `accountMenu.stats.anime_other` | 作品 |
| `accountMenu.stats.days_other` | 視聴時間 |
| `accountMenu.stats.daysValue` | {days}日 |
| `accountMenu.stats.episodes_other` | エピソード |
| `accountMenu.week.label` | 今週の同期 |
| `accountMenu.week.title` | 今週SyncKaiが同期したエピソード |
| `accountMenu.week.value_other` | {count}話 |

## 2026-10-17 · Settings redesign (Preact): new and changed keys

New texts of the redesigned Settings (Preact): the Platforms and Display categories, the screen-reader names of the back button and of the category card, the row summaries of the Settings home, the Keyboard section of Display, the two sections of Shortcuts, and the section titles and notes of Accounts. Changed: `settings.cat.notifications` (now the single word: the Schedule options moved to Platforms), `settings.summary.connected` (a word instead of ✓), `settings.summary.paused` (now a standalone, capitalised summary), `settings.summary.version` (a word instead of « v »), `settings.entry.help` (the « both accounts connected » condition moved to `settings.entry.unavailable`). Summaries are joined with ` · ` by the code; `settings.account.expiredHelp` and `settings.account.otherStillSynced` are joined as two sentences. The Display summary reuses `settings.section.language`, `settings.section.panel` and `settings.shortcuts.pointer`; the My data summary the history import and backup words; the player summary `settings.player.label`. Platform = **配信サービス** (term sheet), connect = **連携**. No space between バージョン and the number; the two Accounts sentences are joined without a space by `joinSentences`. Player summary « 優先：{player} ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.cat.notifications` | 通知 |
| `settings.cat.platforms` | 配信サービス |
| `settings.cat.display` | 表示 |
| `settings.backToAria` | 「{page}」に戻る |
| `settings.group.categories` | カテゴリ |
| `settings.summary.connected` | {service}連携済み |
| `settings.summary.notConnected` | {service}未連携 |
| `settings.summary.bothConnected` | AniList・MyAnimeList連携済み |
| `settings.summary.auto` | 自動 |
| `settings.summary.paused` | 一時停止中 |
| `settings.summary.platforms_other` | {total}件中{count}件がオン |
| `settings.summary.player` | 優先：{player} |
| `settings.summary.display` | 言語、サイドパネル、キーボードショートカット |
| `settings.summary.data` | 視聴履歴をインポート · バックアップ |
| `settings.summary.version` | バージョン{version} |
| `settings.summary.noErrors` | エラーなし |
| `settings.display.keyboard` | キーボード |
| `settings.display.shortcutsHelp` | エピソードの視聴済み登録やパネルを開くためのキー |
| `settings.shortcuts.duringPlayback` | 再生中 |
| `settings.shortcuts.navigation` | ナビゲーション |
| `settings.accounts.lists` | 同期するリスト |
| `settings.accounts.both` | 両方のアカウントと連携時 |
| `settings.accounts.privacy` | ログインはAniListまたはMyAnimeListのサイトで行うため、SyncKaiがパスワードを知ることはありません。 |
| `settings.account.expiredHelp` | 再連携するまで、エピソードは{service}に送信されません。 |
| `settings.account.otherStillSynced` | {service}は引き続き更新されます。 |
| `settings.entry.help` | アニメのタイトルやカバー画像をクリックすると開きます |
| `settings.entry.unavailable` | AniListとMyAnimeListの両方と連携すると利用できます。 |

## 2026-10-17 · Settings › Sync, Matches and Excluded series (Preact)

New texts of the redesigned Sync settings page and of its two sub-pages (Matches, Excluded series), moved out of My data: section titles « Automatic » / « Per series », the descriptions of the two « Episode counted as watched » cards, the « Per series » rows, the Matches intro, search, empty and no-result texts, « Show N more on {platform} », the four origin badges and their legend, the Excluded series section, note, empty hint and the « {year} series · excluded on {date} » fragments. Changed: `settings.trigger.legend` (« Episode counted as watched », where the old text was only « Episode watched »), `settings.trigger.credits` (« (recommended) » moved to `settings.trigger.creditsHelp`), and the paths of `popup.syncDisabledDetail` / `review.excludeTitle` (now nav.settings › settings.section.sync › settings.section.exclusions, built from this catalog's own titles). Removed: `settings.mappings.count_*`, `settings.mappings.help`, `settings.mappings.manage`. `{action}` is the « Re-enable » button (`settings.exclusions.help`) or the « Stop syncing this series » menu item (`settings.exclusions.emptyHelp`), so the quoted labels always match. The match / entry / excluded / re-enable words reuse this catalog's existing terms (`settings.section.mappings`, `settings.mappings.entryFallback`, `settings.section.exclusions`, `settings.exclusions.reactivate`). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.section.automatic` | 自動 |
| `settings.section.perSeries` | 作品ごと |
| `settings.trigger.credits` | エンディング開始時 |
| `settings.trigger.creditsHelp` | おすすめ：配信サービスが示す正確なタイミング |
| `settings.trigger.percentageHelp` | エンディングの位置が不明なときにも使用 |
| `settings.sync.mappingsRow` | 記憶した紐付け |
| `settings.sync.mappingsRowHelp` | 各作品で選ばれたAniListのシーズン |
| `settings.sync.exclusionsRowHelp` | 同期しない作品。ここで再開できます |
| `settings.mappings.intro_other` | {count}作品を紐付け済み（配信サービス別）：配信サービスのシーズン → SyncKaiが書き込むAniListの作品ページ。紐付けを解除すると、次のエピソードで改めて判定されます。 |
| `settings.mappings.search` | 作品または作品ページを検索 |
| `settings.mappings.noResult` | 「{query}」の紐付けはありません |
| `settings.mappings.noResultHelp` | 作品名またはAniListの作品ページ名で検索してください。 |
| `settings.mappings.emptyHelp` | 同期したシーズンごとに1件ずつ記憶されます。 |
| `settings.mappings.showMore_other` | {platform}の残り{count}件を表示 |
| `settings.mappings.origin.chosen` | 自分で選択 |
| `settings.mappings.origin.learned` | 自動判定 |
| `settings.mappings.origin.unmarked` | 旧形式 |
| `settings.mappings.origin.unverified` | インポート・再確認待ち |
| `settings.mappings.origin.chosenHelp` | 自分で確認または選択したもの。見直されることはありません。 |
| `settings.mappings.origin.learnedHelp` | SyncKaiが判定したもの。配信サービスの情報と矛盾すると判定し直します。 |
| `settings.mappings.origin.unmarkedHelp` | 2.4より前に保存されたもの。残りますが、矛盾があれば確認に回ります。 |
| `settings.mappings.origin.unverifiedHelp` | バックアップから復元したもの。初めて使うときに再確認します。 |
| `settings.mappings.originLegend` | 紐付けの由来 |
| `settings.exclusions.section` | 同期しない作品 |
| `settings.exclusions.help` | 除外した作品は、どのシーズンも二度と同期されません。「{action}」で次のエピソードから再び記録されます。 |
| `settings.exclusions.emptyHelp` | 作品の同期をやめるには、その作品の「⋯」メニューで「{action}」を選んでください。 |
| `settings.exclusions.seriesYear` | {year}年の作品 |
| `settings.exclusions.excludedOn` | {date}に除外 |
| `popup.syncDisabledDetail` | 「設定 › 同期 › 除外した作品」で再開できます |
| `review.excludeTitle` | 作品を同期から除外します（全シーズン）。「設定 › 同期 › 除外した作品」で再開できます |

## 2026-10-17 · Settings › Platforms and Notifications (Preact)

Texts of the redesigned Platforms page (list of sites with « Included » / « Access missing » or a switch, preferred player dropdown, estimated release time per platform with − / + buttons, moved there from the Schedule card) and Notifications page (« On the playback page » style cards and « New episodes »). New: `settings.platforms.where`, `settings.platforms.allAnime`, `settings.platforms.included`, `settings.platforms.accessMissing`, `settings.platforms.note`, `settings.player.openOn`, `settings.player.enableFirst`, `settings.offsets.earlier`, `settings.offsets.later`, `settings.notif.legend`. Changed: `settings.player.help`, `settings.offsets.title`, `settings.offsets.help`, `page.platformOff`, `settings.section.notifications`, `settings.notif.discreet.desc`, `settings.notif.detailed.desc`, `settings.notif.alertsOnly.desc`, `settings.notif.alertsAlways`, `settings.delay.title`, `settings.airing.enableFirst` (the notification descriptions now describe the pill and the bubble, « Extra delay » replaces « Delay », the release-time help says the alerts use it too, « Turn on alerts… » is now visible text). `page.platformOff` keeps its sentence; only the path changed, from « Settings › Playback & sync » to nav.settings › settings.cat.platforms of this catalog. Removed: `settings.section.playback`, `settings.netflix.section`, `settings.netflix.label`, `settings.disney.section`, `settings.disney.label`, `settings.prime.section`, `settings.prime.label`, `settings.airing.label`, `settings.airing.help`, `settings.section.agenda`. The Schedule word, « Open », the release-alert name and the minute unit reuse this catalog's `panel.tab.agenda`, `common.open`, `settings.quick.airing.label` and `settings.offsets.unit`. Descriptions without a final period are 体言止め (…を表示); `settings.platforms.where` names the services (配信サービス) rather than a literal « where ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.platforms.where` | SyncKaiが視聴を記録する配信サービス |
| `settings.platforms.allAnime` | すべてのアニメ |
| `settings.platforms.included` | 標準対応 |
| `settings.platforms.accessMissing` | アクセス権なし |
| `settings.platforms.note` | 配信サービスをオンにすると、そのサイトへのアクセス許可を求めます。読み取るのは再生ページと作品ページだけです。 |
| `settings.player.openOn` | エピソードを開くサービス |
| `settings.player.enableFirst` | 先にオンにする |
| `settings.player.help` | オンにした複数の配信サービスにアニメがあるとき、「開く」で使われます。 |
| `settings.offsets.title` | 予想配信時刻 |
| `settings.offsets.help` | 日本での放送からの時間です。「スケジュール」と放送通知で使われます。作品ごとの調整は、スケジュールの各行から行えます。 |
| `settings.offsets.earlier` | {minutes}分早く |
| `settings.offsets.later` | {minutes}分遅く |
| `page.platformOff` | {platform}はオフになっているため、ここでは何も記録しません。オンに戻すには「設定 › 配信サービス」を開いてください。 |
| `settings.section.notifications` | 再生ページでの表示 |
| `settings.notif.legend` | ページ内通知のスタイル |
| `settings.notif.discreet.desc` | 動画の隅に小さなラベルを数秒間表示 |
| `settings.notif.detailed.desc` | エピソードとAniList・MyAnimeListの結果を吹き出しで表示 |
| `settings.notif.alertsOnly.desc` | 問題がなければ何も表示せず、エラーや要確認のエピソードのときだけ吹き出しを表示 |
| `settings.notif.alertsAlways` | エラーや要確認の作品は、スタイルに関係なく常に表示されます。 |
| `settings.delay.title` | 追加の遅延 |
| `settings.airing.enableFirst` | 放送の確認には放送通知をオンにしてください |

## 2026-10-17 · Settings › My data, AniList ↔ MAL differences, Help & about (Preact)

Texts of the redesigned My data page (one « Import a watch history » card, Backup card, « Compare » row opening the AniList ↔ MyAnimeList differences page, which moved there from the popup's Activity screen) and Help & about page (diagnostic report row, error log that unfolds, About card with What's new / Privacy / Source code links). New: `settings.import.title`, `settings.section.compare`, `settings.compare.title`, `settings.compare.help`, `settings.data.perSeries`, `compare.align`, `compare.bulk.help`, `compare.job.background`, `settings.help.diagnostic`, `settings.help.diagnosticHelp`, `settings.help.journalNote`, `settings.about.whatsNew`, `settings.about.privacy`. Changed: `settings.crImport.help`, `settings.backup.help`, `settings.backup.import`, `settings.help.copy`, `settings.about.source` (import help in two sentences, backup help « in one file », « Import » without ellipsis, « Copy the report » next to the new « Diagnostic report » title, « Source code » with « GitHub » on the right). `help.issue.body` keeps its text; only its last-line path changed, to nav.settings › settings.cat.help › settings.help.copy of this catalog. The compare.* texts are unchanged: their context notes now point to Settings › My data. Removed: `settings.section.import`, `settings.backup.crImportTitle`, `settings.crImport.openAria`, `settings.help.text`, `settings.help.copyTitle`, `settings.help.clearHelp`, `settings.help.reportTitle`. The version line reuses `settings.summary.version`, the « Clear » button `settings.matchDiag.clear`. `settings.help.copy` is just « コピー »: the row title « 診断レポート » sits next to it. `settings.import.title` paraphrases « catch up » as « 見た作品をまとめて反映 ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.import.title` | 見た作品をまとめて反映 |
| `settings.crImport.help` | Crunchyroll、ADN、Netflixに対応。書き込む前にプレビューで確認できます。 |
| `settings.backup.help` | 設定、紐付け、除外した作品、履歴を1つのファイルに。AniListやMyAnimeListのログイン情報は含まれません。 |
| `settings.backup.import` | インポート |
| `settings.section.compare` | 比較 |
| `settings.compare.title` | AniList ↔ MyAnimeListの差異 |
| `settings.compare.help` | 2つのリストを比較し、選んだ方向に合わせます |
| `settings.data.perSeries` | 紐付けと除外した作品は「{path}」で管理します。 |
| `compare.align` | 合わせる |
| `compare.bulk.help` | 「{action}」はAniListの内容をMyAnimeListに反映します。実行前に変更内容を確認できます。 |
| `compare.job.background` | このページを閉じても続きます。 |
| `settings.help.diagnostic` | 診断レポート |
| `settings.help.diagnosticHelp` | バグ報告に貼り付けるための情報：バージョン、ブラウザ、設定、最近のエラー。トークンやアカウントは含みません。 |
| `settings.help.copy` | コピー |
| `settings.help.journalNote` | 最新の50件まで、新しい順。トークンはマスク済みです。 |
| `settings.about.whatsNew` | 新機能 |
| `settings.about.privacy` | プライバシー |
| `settings.about.source` | ソースコード |

## 2026-10-17 · Popup « My series » row menu (Preact)

The row « … » menu of the popup's « My series » list and of the « Continue » card now groups the entry links and the platform searches in two sub-menus. New: `watching.menu.openEntry` (sub-menu entry, its items are the bare AniList / MyAnimeList names; wording taken from `page.openOn` without « on {service} »), `watching.menu.searchOn` (sub-menu entry, its items are the bare platform names; wording taken from `watching.searchOn`, ending with « … »). Changed: `settings.entry.help`, which now also says that « Default entry page » picks the list shown in « My series » (quoted with the exact `watching.mySeries` of this catalog). The « −1 episode » item left the menu (the row has its own −), `watching.minusOne` stays for the « On this page » card. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.menu.openEntry` | 作品ページを開く |
| `watching.menu.searchOn` | 配信サービスで検索… |
| `settings.entry.help` | アニメのタイトルやカバー画像をクリックすると開きます。「作品一覧」に表示するリストも決まります |



## 2026-10-17 · Popup « On this page » card (Preact)

The popup's « On this page » card was redesigned: the Hold / Drop / Done row and the AniList / MAL links moved to the card's « … » menu (shared with « My series »), and the season dropdown, the star rating and the comment moved to a foldable « Details » section. New: `page.currentStatus` (grey mention at the end of the menu item of the series' current status), `page.details` (foldable button listing what the section holds, same nouns as `page.seasonPicker`, the rating words of `rating.*` and `notes.title`), `page.seasonOnAniList` (title above the season dropdown), `page.seasonHelp` (help under it on an episode page; the match word is the one of `settings.section.mappings`), `page.yourRating` (title above the stars). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `page.currentStatus` | 現在のステータス |
| `page.details` | 詳細：シーズン・評価・メモ |
| `page.seasonOnAniList` | AniListのシーズン |
| `page.seasonHelp` | シーズンを変えると、次のエピソード以降の紐付けが修正されます。 |
| `page.yourRating` | 評価 |


## 2026-10-17 · Popup « Activity » tab (Preact)

The popup's Activity tab was redesigned: failed and pending syncs are now two sections, and every section heading is an uppercase label followed by « · {count} » added by the code. New: `queue.failedHeading` (same failure word as `queue.failed`), `queue.pendingHeading` (syncs waiting for a retry, wording of the former `queue.sectionTitle`), `ratings.heading` (the former `ratings.sectionTitle` without its count). The « To check » heading now reuses `inline.toCheck`. Removed: `queue.section`, `queue.sectionTitle`, `ratings.section`, `ratings.sectionTitle`, `review.title`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `queue.failedHeading` | 失敗 |
| `queue.pendingHeading` | 保留中 |
| `ratings.heading` | 評価待ち |


## 2026-10-17 · Side panel « Now playing » (Preact)

The side panel's « Now playing » tab was redesigned as cards: « You're watching » (live playback: bar, credits marker, countdown, sync state with an icon), « Your list » (status chip, « Progress » and the stepper, one line per account, the series « … » menu shared with the popup: Hold / Drop / Done moved there), then foldable sections « Rating and comment », Synopsis, related entries and Discussions. New: `panel.nowPlaying.watching` (heading of the live card, addresses the user), `panel.nowPlaying.list` (heading of the list card, same « your list » words as `page.notInList`), `panel.nowPlaying.ratingNotes` (section title, same nouns as `page.yourRating` and `notes.title`), `panel.live.creditsAt` and `panel.live.creditsUnknown` (legend of the yellow marker under the bar, credits word of `settings.trigger.credits`), `panel.live.countdownCredits` and `panel.live.countdownRatio` (countdown line, wording of the former `panel.live.countdown` plus what the sync waits for, as in `settings.trigger.credits` / `settings.summary.percentage`). Changed: `panel.live.synced` lost its trailing « ✓ » (a check icon now precedes it). The « Progress » label reuses `compare.filter.progress`. Removed: `page.action.COMPLETED`, `page.action.DROPPED`, `page.action.PAUSED` (the status button row is gone), `panel.live.countdown`, `panel.nowPlaying.progress`, `watching.nextWatched`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `panel.nowPlaying.watching` | 視聴中 |
| `panel.nowPlaying.list` | リスト |
| `panel.nowPlaying.ratingNotes` | 評価とメモ |
| `panel.live.creditsAt` | エンディング開始 {time} |
| `panel.live.creditsUnknown` | エンディング不明 · {percent}%で同期 |
| `panel.live.countdownCredits` | {time}後に同期 · エンディング開始時 |
| `panel.live.countdownRatio` | {time}後に同期 · {percent}%視聴時 |
| `panel.live.synced` | 同期済み |


## 2026-10-17 · Side panel Schedule (Preact) and week picker

The Schedule tab of the side panel was redesigned: days in order with « No episode » on empty days, episode lines « 18:00 Crunchyroll · Japan 17:00 » (the platform time first, the Japanese broadcast last and cut first), a « ⋯ » menu with « Adjust time » (its second line gives the time and whether the delay is the series' own or the default), « Open the entry › » and « Search on… › », and a week button that opens a month calendar. New: `agenda.adjust.custom` and `agenda.adjust.default` (second line of « Adjust time », lower case after « · »), `agenda.adjust.platform` (first sentence of `agenda.estimate.title`, shown in the delay editor), `agenda.picker.label`, `agenda.picker.prevMonth`, `agenda.picker.nextMonth`, `agenda.picker.thisWeek`, `agenda.picker.hint` (month calendar; the hint names the arrow keys and the Enter key). Changed: `agenda.jp` writes the country name instead of « JP » (unchanged where it already did: ja, ko, zh-CN, zh-TW). Removed: `watching.searchOn` (the search entries are now the platform names of the « Search on… › » sub-menu). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `agenda.adjust.custom` | この作品の設定 |
| `agenda.adjust.default` | 既定の遅延 |
| `agenda.adjust.platform` | {platform}での配信予想：日本での放送 {offset}。 |
| `agenda.picker.label` | 週を選ぶ |
| `agenda.picker.prevMonth` | 前の月 |
| `agenda.picker.nextMonth` | 次の月 |
| `agenda.picker.thisWeek` | 今週 |
| `agenda.picker.hint` | ↑ ↓ で週を切り替え、Enter で表示します。 |

## 2026-10-18 · History import page, steps 1 to 3 (Preact)

The history import page (steps 1 to 3) was redesigned: a 5-step indicator under the title (Platform, Reading, Analysis, Preview, Import), one tile per platform with the state of its tab (ready, no tab open, waiting for the tab, access to grant), the rules in a « How it works » card (its title reuses `onboarding.howItWorks`), and the Netflix reading card listing its three steps (done with a check, current with a bar, next ones greyed). New: `crImport.steps` (screen readers only), `crImport.step.*` (one word each: the five steps share one line at 576 px), `crImport.tile.*` (status line of a tile, no platform name), `crImport.netflix.heading`, `crImport.netflix.rowsDone` (step done: same wording as `crImport.netflix.rows` without the ellipsis), `crImport.netflix.titlesNext` and `crImport.netflix.showsNext` (steps not started yet: same wording as `crImport.netflix.titles` / `.shows` without the counts). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.steps` | 手順 |
| `crImport.step.platform` | 配信サービス |
| `crImport.step.reading` | 読み取り |
| `crImport.step.analysis` | 分析 |
| `crImport.step.preview` | プレビュー |
| `crImport.step.import` | インポート |
| `crImport.tile.ready` | タブ準備完了 |
| `crImport.tile.none` | タブが開いていません |
| `crImport.tile.access` | アクセス許可が必要 |
| `crImport.tile.waiting` | タブを待っています… |
| `crImport.netflix.heading` | Netflixの視聴履歴を読み取り中 |
| `crImport.netflix.rowsDone` | Netflixの視聴履歴を読み込み済み：{rows}件 |
| `crImport.netflix.titlesNext` | AniListでアニメを検索 |
| `crImport.netflix.showsNext` | Netflixの視聴進捗を読み取り（残した作品） |

## 2026-10-18 · History import page, steps 4 and 5, and Backup page (Preact)

Steps 4 and 5 of the history import page and the Backup page were redesigned. The preview summary is now a row of tiles, each with its number above a label: `crImport.summary.*` are those labels without the number (they replace `crImport.preview.toUpdate`, `.review`, `.upToDate`, `.excluded`, `.ignored` and `.failed`, removed; same wording without `{count}`). The « Update N series » button has a muted hint on its left (`crImport.preview.hint.*`: a line left unchecked, none checked, locked during the import, what stays checked after a stopped or failed import). Each « To check » season shows the entry its check card will propose (`crImport.review.proposed`, a small badge) and the other entries to choose from (`crImport.review.alternatives`, `{titles}` = a localized list). The Backup page's Export card lists what the file contains and never contains (`import.included`, `import.neverIncluded`, `import.includes.*`, reusing the words of `import.summary.*` and `import.intro`); the Import card titles the file table (`import.fileContents`) and shows the export date under the file name (`import.exportedAt`, replaces `import.exportedOn`, removed: same text without the leading ` · `). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.summary.toUpdate_other` | 更新する作品 |
| `crImport.summary.review_other` | 要確認 |
| `crImport.summary.upToDate_other` | 更新不要 |
| `crImport.summary.excluded_other` | 除外 |
| `crImport.summary.ignored_other` | スキップしたタイトル（アニメ以外） |
| `crImport.summary.failed_other` | 未検出（エラー） |
| `crImport.preview.hint.unchecked` | チェックを外した行は書き込みません。 |
| `crImport.preview.hint.none` | 作品を1つ以上選択してください。 |
| `crImport.preview.hint.locked` | インポートが終わるまで、チェックボックスとボタンは操作できません。 |
| `crImport.preview.hint.stopped` | まだ書き込んでいない作品は選択したままです。 |
| `crImport.preview.hint.failed` | 失敗した作品は選択したままです。 |
| `crImport.review.proposed` | 提案 |
| `crImport.review.alternatives` | ほかの候補：{titles} |
| `import.included` | 含まれるもの |
| `import.neverIncluded` | 含まれないもの |
| `import.includes.settings` | 設定 |
| `import.includes.matches` | 紐付けと除外した作品 |
| `import.includes.history` | 履歴：最近の同期、要確認のエピソード、評価待ちの作品、見送った再視聴 |
| `import.includes.signIns` | AniList / MyAnimeListのログイン情報 |
| `import.fileContents` | ファイルの内容 |
| `import.exportedAt` | {date}にエクスポート（v{version}） |

## 2026-10-18 · In-page toasts redesigned

The in-page toasts on the player were redesigned (top-right corner, Kai with a state badge, title = what happened, subtitle = series · episode, one line per service, identical results merged). New titles `toast.title.*` (saved, series completed, partial sync, failed on a service, not saved, excluded), per-service results `toast.line.completed` / `toast.line.upToDate`, partial results of a rating or a rewatch (`prompt.rating.partial`, `prompt.rewatch.partial`) and the explanation under the rewatch question (`prompt.rewatch.message`). Two services with the same result share one line, labelled `toast.line.both`. The end-of-series rating bubble title `prompt.rating.title` is now « Series completed! Your rating? » (`toast.title.completed` and the former question joined; the series title moved to the subtitle): `prompt.rating.question` was removed. `content.episodeShort` is now the bubbles' subtitle and uses the short form of « episode » before the number where the language has one. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `toast.title.saved` | 第{episode}話を記録しました |
| `toast.title.completed` | 視聴完了！ |
| `toast.title.partial` | 一部のみ同期しました |
| `toast.title.failedOn` | {service}で失敗 |
| `toast.title.notSaved` | エピソードを記録できませんでした |
| `toast.title.excluded` | 除外中の作品のため送信しません |
| `toast.line.completed` | ステータス：視聴完了 |
| `toast.line.upToDate` | すでに最新 |
| `prompt.rating.partial` | 評価を一部のみ保存しました |
| `prompt.rewatch.partial` | 再視聴を一部のみ記録しました |
| `prompt.rewatch.message` | リストではすでに視聴完了です。進捗は第{progress}話からやり直しになります。 |
| `toast.line.both` | AniListとMyAnimeList |
| `prompt.rating.title` | 視聴完了！評価は？ |

## 2026-11-06 · Layout fix: AniList ↔ MAL bulk buttons

`npm run test:i18n-layout` found « すべてAniListに合わせる » truncated by 1.6 px in the popup (two buttons side by side). すべて is dropped from both bulk buttons: with the filter « all », the button already acts on every listed series, and the filtered buttons keep 表示中を… to tell them apart. Glossary row updated.

| Key | Text |
|---|---|
| `compare.bulk.anilist` | AniListに合わせる |
| `compare.bulk.mal` | MALに合わせる |

## 2026-11-08 · Remaining time per series

New value at the end of each « My series » row: the approximate time left to watch the released episodes (`watching.remaining.short`, units from `time.countdown.*`), its screen-reader sentence (`watching.remaining.spoken`, unit written in full by the browser) and the tooltip detail, finished series (`watching.remaining.detail_*`) or airing series counting released episodes only (`watching.remaining.detailAiring_*`). 約 replaces ≈ (no space: 約6.5時間), the count uses the 話 counter. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.remaining.detailAiring_other` | 配信済みの未視聴{count}話 × {duration} |
| `watching.remaining.detail_other` | {count}話 × {duration} |
| `watching.remaining.short` | 約{duration} |
| `watching.remaining.spoken` | 見終わるまで約{duration} |

## 2026-11-08 · Time-left sort

New « My series » sort option ordering by the time left to catch up (`watching.sort.time`, its screen-reader fragment `watching.sortAria.time`), next to « Episodes left ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.sort.time` | 残り時間順 |
| `watching.sortAria.time` | 残り時間順 |

## 2026-11-08 · Remaining time total

New line under the « My series » heading: the total time left to catch up on the series that show a remaining-time value, and how many they are (`watching.remaining.total_*`, plural on the count). `{duration}` already carries the « about » prefix of `watching.remaining.short`, so the sentence adds none. 追いつくまで (until caught up) before the duration, which already carries 約: no second 約. Count with the 作品 counter. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.remaining.total_other` | 追いつくまで{duration} · {count}作品 |

## 2026-11-08 · Dormant series setting

New Settings › Display row (`settings.dormant.*`): the threshold after which a « Watching » series with no episode watched is grouped at the bottom of My series. The help quotes this language's `page.status.CURRENT` and `watching.mySeries`; `{days}` is always 30, 60 or 90. The label doubles as the name of the future « dormant » group. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.dormant.label` | 休眠中の作品 |
| `settings.dormant.help` | 「視聴中」の作品のうち、この期間エピソードを視聴していないものは「作品一覧」の末尾にまとめて表示 |
| `settings.dormant.days` | {days}日 |
| `settings.dormant.never` | しない |

## 2026-11-08 · Dormant group in My series

New « Dormant » group at the bottom of popup › My series (`watching.dormant.*`): its header subtitle, the second line of a dormant row (`{ago}` comes from `Intl.RelativeTimeFormat`), the Pause / Drop / Keep buttons and their screen-reader labels, « Put all on hold » with its inline confirmation, the result banners and their Undo button, and the threshold link. The group name reuses `settings.dormant.label`; the confirmations reuse `watching.confirm.*`. Terms follow this language's term sheet and its `watching.status.*`, `inline.status.*`, `page.status.CURRENT` and `watching.mySeries`; `{days}` is always 30, 60 or 90. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.dormant.drop` | 視聴中止 |
| `watching.dormant.dropAria` | 視聴中止にする：{title} |
| `watching.dormant.dropped` | {title}：視聴中止にしました |
| `watching.dormant.keep` | そのまま |
| `watching.dormant.keepAria` | 作品一覧に残す：{title} |
| `watching.dormant.pause` | 一時中断 |
| `watching.dormant.pauseAll` | すべて一時中断 |
| `watching.dormant.pauseAllConfirm_other` | {count}作品を一時中断にしますか？ |
| `watching.dormant.pauseAllDetail` | {services}に反映されます。直後に元に戻せます。 |
| `watching.dormant.pauseAria` | 一時中断にする：{title} |
| `watching.dormant.paused` | {title}：一時中断にしました |
| `watching.dormant.pausedMany_other` | {count}作品を一時中断にしました |
| `watching.dormant.restored` | {title}：「視聴中」に戻しました |
| `watching.dormant.restoredMany_other` | {count}作品を「視聴中」に戻しました |
| `watching.dormant.seen` | {ago}に視聴 |
| `watching.dormant.subtitle` | {days}日以上視聴なし |
| `watching.dormant.threshold` | しきい値：{days}日 |
| `watching.dormant.undo` | 元に戻す |

## 2026-11-08 · Friends on AniList

New « Friends on AniList » block of the popup › On this page card and the side panel › Now playing (`friends.*`): the summary button of Your list (« 7 friends · ★ 8.6 »), the section title, the comparison band (friends’ average, your rating), the third-person statuses of a friend’s row, « Show N more », « See all on AniList », the privacy line, « Unavailable » (with `common.retry`) and the screen-reader labels. The progress reuses `watching.heroProgress`, the new-tab suffix `panel.nowPlaying.newTab`. Japanese statuses are personless list names, so they equal `page.status.*`. Terms recorded in this language’s term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `friends.allOnAniList` | AniListですべて見る |
| `friends.average` | フレンドの平均 |
| `friends.averageAria` | フレンドの平均：{score}点（10点満点） |
| `friends.listAria` | この作品をリストに入れているフレンド |
| `friends.loading` | フレンドを読み込み中 |
| `friends.more_other` | 残り{count}人を表示 |
| `friends.noScore` | 未評価 |
| `friends.privacy` | フォロー中のユーザーの公開リストです。何も保存されません。 |
| `friends.profileAria` | {name}のAniListプロフィール |
| `friends.scoreAria` | 評価：{score}点（10点満点） |
| `friends.status.COMPLETED` | 視聴完了 |
| `friends.status.CURRENT` | 視聴中 |
| `friends.status.DROPPED` | 視聴中止 |
| `friends.status.PAUSED` | 一時中断 |
| `friends.status.PLANNING` | 視聴予定 |
| `friends.status.REPEATING` | 再視聴中 |
| `friends.summary_other` | フレンド{count}人 |
| `friends.title` | AniListのフレンド |
| `friends.unavailable` | 利用できません |
| `friends.yourScore` | 自分の評価 |

## 2026-11-09 · Airing status sort

New « My series » sort option grouping the series by the airing status of the anime (`watching.sort.status`, its screen-reader fragment `watching.sortAria.status`), with one heading per group, shown in capitals and followed by « · N » (`watching.statusGroup.*`: airing, upcoming, finished, on hiatus or cancelled, unknown status). The headings reuse the airing-status words of `page.airing.*`. Sort label ends in 順 like the other sort options; the stopped group joins the two airing statuses with ・. Terms recorded in this language’s term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.sort.status` | 放送状況順 |
| `watching.sortAria.status` | 放送状況順 |
| `watching.statusGroup.airing` | 放送中 |
| `watching.statusGroup.upcoming` | 放送前 |
| `watching.statusGroup.finished` | 放送終了 |
| `watching.statusGroup.stopped` | 休止中・放送中止 |
| `watching.statusGroup.unknown` | 状況不明 |

## 2026-11-09 · Friends in the details button

The « Details » button of the popup › On this page card now also names the friends section it opens (owner’s request): « フレンド » added at the end of the list, the word of `friends.title`, same separators as before. Too long for the card, the label truncates with « … » and shows its full text in a tooltip. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `page.details` | 詳細：シーズン・評価・メモ・フレンド |

## 2026-11-09 · Dormant series: failed series counted

New suffix of the result banner after « Put all on hold » / « Undo » when a series failed as a whole or was not sent (rate limit reached, account changed): « {text} · N failed », instead of showing only the done part in a warning tone. counter **作品** (term sheet) + *で失敗*, as in `inline.partial`; ` · ` separator as in `inline.partial`; neutral wording, the same text follows a pause and an undo. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.dormant.partial_other` | {text} · {count}作品で失敗 |

- 2026-11-09, `bugfix/blocked-notifications`: added `airing.skip.blocked` « ブラウザが通知をブロック中 — ブラウザの設定でSyncKaiの通知を許可してください » (term sheet wording for notifications kept).
- 2026-11-09, feature/sequel-alerts: added the sequel alert texts (sequel.*, agenda.view.*, agenda.announced.empty, settings.section.sequels, settings.sequels.*, nav.activityNewSequels).
- 2026-11-09, feature/watch-order: added the watch order texts (panel.order.*).
- 2026-11-09, feature/recommendations: added the recommendation texts (reco.*, panel.tab.discover, panel.similar.*, settings.reco.*) and the AniList genres (genre.*).
- 2026-11-09, feature/recommendations: `reco.title` « 今日のおすすめ » (term sheet: never あなた).
- 2026-11-10, feature/recommendations: added `reco.becauseWatched`, `reco.announceWatched` and `reco.announceCold` (suggestion drawn from a completed but unscored series; cold-start announcement), wording and register as `reco.because` / `reco.announce`.
- 2026-11-11, feature/watching-refresh: added `watching.refresh` « リストを再読み込み » (verb of `panel.nowPlaying.refresh` + the term sheet's word for « list »).
- 2026-11-11, feature/rail-sections: added `nav.stats` « 統計 » (short for « statistics »; rail label and screen title, ≤ 14 characters).
- 2026-11-11, feature/rail-sections: added the « For you » popup texts: `reco.basedOnScores` « つけた評価をもとに » (subtitle, register of `reco.because`), `reco.more` « さらにおすすめ » (replaces `reco.morePanel`, removed), `reco.filter.format` « 形式 » (group name, distinct from the genres group), `reco.filter.series` « TVアニメ » / `reco.filter.movies` « 劇場版 » (format words of `match.signal.format`, `review.format.movie`), `reco.filter.clear` « 絞り込みを解除 » (same word for « filter » as `compare.filter.aria`).
- 2026-11-11, feature/rail-sections: added the popup Stats screen texts: `stats.activity` « SyncKaiのアクティビティ » (activity word of `nav.activity`), `stats.period.*` « 7日 » / « 30日 » / « 12か月 » (day unit of `accountMenu.stats.daysValue`; the « All » option reuses `compare.filter.all`), `stats.since` « {date}から », `stats.activity.empty` « この期間に同期したエピソードはありません », `stats.allTime` « 全期間 », `stats.statuses` « ステータス », `stats.meanScore` « 平均評価 » / `stats.scores` « 評価 » (the term sheet's word for « score »), `stats.formats` « 形式 », `stats.studios` « スタジオ », `stats.decades` « 年代 », `stats.decade` « {decade}年代 », `stats.rewatched` « 再視聴{count}回 » (the term sheet's word for « rewatch »), and the accessible names `stats.period` « 期間 », `stats.service` « 表示するサービス ».
- 2026-11-11, feature/rail-sections: split the « All » of `compare.filter.all` (agreed with « differences ») in two keys: `reco.filter.all` « すべて » (genre chip and format choice of the For you screen, agrees with genres / formats) and `stats.period.all` « 全期間 » (whole-history option of the Stats period control, a period of time); `compare.filter.all` is unchanged.
- 2026-11-11, feature/announced-calendar: added `sequel.listedAs` « リスト登録済み · {status} » (Agenda › Announced, a series of the user's list; « your list » worded as in `sequel.inList`, status from `page.status.*`).
- 2026-11-12, bugfix/reco-card: label in name (WCAG 2.5.3): `reco.dismissAria` « 興味なし：{title} » now starts with the visible `reco.dismiss`, then the title after the colon; `reco.anotherAria` « 別の作品を引く » now contains the visible `reco.another` (term sheet's word for « series » where one is needed).
- 2026-11-13, hotfix/netflix-history-page: reworded `crImport.netflix.rule`, `crImport.netflix.keepTab` and `crImport.read.error.netflixLoggedOut`: Netflix moved its history page (/viewingactivity → /settings/viewed, new title), so the page is now described generically (« 視聴履歴ページ ») instead of quoting Netflix's former page name; the « Show more » label is unchanged.
- 2026-11-13, bugfix/backup-and-import: added `import.keptMissing` « ファイルに含まれていないデータ（以前のバージョン）はそのまま残ります。 » (Backup page note: sections missing from an older file are kept; « data » and « file » worded as in `import.failed` and `import.includeSettingsMissing`).
- 2026-11-13, chore/audit-2026-11-tooling: removed seven keys no screen used any more (`panel.nowPlaying.relation.*`, `sequel.source`, `watching.minusOne`); nothing shown changes, and `src/i18n/unused-keys.test.ts` now fails on any key the code no longer cites.
- 2026-12-08, bugfix/netflix-import-visible: reworded `crImport.netflix.keepTab` (tab open AND visible, both windows side by side); added `crImport.netflix.hidden` « Netflixがバックグラウンドにあるため、読み取りが遅くなっています。 » (notice while the hidden Netflix tab slows the reading down) and its button `crImport.netflix.sideBySide` « 並べて表示 »; terms added to the term sheet.
- 2026-12-08, feature/netflix-csv-import: added the Netflix history file choice: `crImport.netflix.fromFile` « ファイルから » (recommended option) and `crImport.netflix.fromPage` « ページを読み取る », `crImport.netflix.fileHelp` « Netflixの視聴履歴ページで「すべてダウンロード」をクリックし、ここでそのファイルを選択してください。 » (Netflix's « すべてダウンロード » label from its Help Center), `crImport.netflix.chooseFile` « ファイルを選択 », `crImport.netflix.wrongFile` « Netflixの視聴履歴ファイル（NetflixViewingHistory.csv）ではありません。 » and `crImport.netflix.unlinked_*` (other: « AniListにNetflixのリンクがない作品が{count}作品あります。「ページを読み取る」で見つかります。 »); terms added to the term sheet.
- 2026-12-08, feature/import-optimization: added `crImport.netflix.eta` « 残り{duration} » (muted estimated time left after the Netflix titles / series progress line; {duration} is « ≈ 5 min » from `watching.remaining.short` and `time.countdown.minutes`, or « < 1 min »).
- 2026-12-10, feature/import-rate-note: added `crImport.netflix.rateNote` « AniListでは1分あたりの検索回数が制限されています。視聴履歴が長いと数分かかることがあります。 » (muted hint at the bottom of the Netflix reading card, every phase, page and file paths: AniList limits searches per minute, so a long history can take several minutes).
- 2026-12-26, bugfix/patch-2.6.1: `extDescription` (`messages.json`) now names the five platforms, « Crunchyroll、ADN、Netflix、Disney+、Prime Videoで見たアニメを、AniListとMyAnimeListに自動で同期します。 » (80 characters, limit 132); it is the first line of the Chrome Web Store page.
