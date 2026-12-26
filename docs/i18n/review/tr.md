# Review log — Turkish, `tr`

Independent review of `src/i18n/locales/tr.json` (934 keys, `_one` / `_other`) and `public/_locales/tr/messages.json`, against `en.json`, the reviewed `fr.json` / `de.json`, the context notes (`docs/i18n/context.json`), the shared glossary and the term sheet (`docs/i18n/glossary/tr.md`).

## Method

1. Terminology audit of the term sheet, then a catalog-wide search of every core term (series, season, episode, list, entry, sync, to check, to rate, score, comment, match, excluded, pending sync, credits, popup, side panel, Now playing, Schedule, On this page, preferred player, history import, backup, preview, rewatch, account / connect / session expired, release alerts, Settings and its categories, the six list statuses, Activity, Watching) for stray variants. Found: "eklenti" (4 keys) next to the "Uzantı" quoted from Firefox for the same concept; bare "sayfa" where it can be read as the streaming web page.
2. Key-by-key reading of all 934 keys with their context notes, then a second read of the Turkish alone for naturalness.
3. Composed texts checked once assembled: `{service}: {message}` fragments, `Son denetim: {relative} · …`, `{reason}. … SyncKai simgesine tıkla.`, `Tamamlandı: {relative}`, `Son analiz: {relative}`, `Sonraki deneme: {when}`, `{title}: tamamlandı · Etkinlik sekmesinden puanla.`, `{time} sonra eşitleme` with each `panel.live.*` value, the settings home summaries, settings paths `Ayarlar › …`.
4. Suffix audit: every apostrophe form (AniList'te / 'ten / 'e / 'i / 'in, MyAnimeList'…, MAL'da, Netflix'te / 'e, GitHub'da, Japonya'da, Ayarlar'dan) is correct for the usual pronunciation; no case suffix is attached to a placeholder except `{service}'e` / `{service}'i` (4 keys), where the code only passes "AniList" or "MyAnimeList" (`TRACKER_LABELS`), which take the same suffixes. Ordinal dots ("{episode}. bölüm") only follow numbers.
5. Register: "sen" everywhere (no "siz" form found); "Lütfen yeniden giriş yap" is the only "lütfen".
6. Mechanical checks (script): `...`, straight or foreign quotes, double spaces, space before punctuation, final punctuation parity with English, plural pairs, TDK colon rule (capital after a colon only for a full sentence): two violations, fixed.
7. Length audit: every key whose note gives a limit measured (placeholders as 2 characters); layout checked in code for `common.excluded` (`shrink-0` chip) and `watching.resume` (label column next to the platform pill).
8. External names verified at the source:
   - Netflix Turkish Help Center, help.netflix.com/tr/node/101917, steps 3 and 4: « İzleme etkinliği öğesini açın », « Daha Fazla Göster düğmesini kullanın »: `crImport.netflix.rule`, `crImport.netflix.keepTab` and `crImport.read.error.netflixLoggedOut` are correct.
   - Firefox tr, `addon-manage-extensions-shortcuts` = « Uzantı kısayollarını yönet », `addon-category-extension` = « Uzantılar » (mozilla-l10n `firefox-l10n/tr/toolkit/toolkit/about/aboutAddons.ftl`): `settings.shortcut.manualFirefox` is correct, and "uzantı" is the browser term for an extension.
9. `npm run i18n:check -- tr`: 0 errors; 23 informative length warnings (20 before), each compared with the limit of its context note.

## Changes

| Key | Before | After | Category | Reason |
|---|---|---|---|---|
| `compare.keepTitle` | {source} değerlerini {target} üzerine yazar | {source} değerlerini {target} listene yazar | meaning | "X üzerine yazmak" also means "to write about X" |
| `compare.keepAria` | {title}: {source} kalsın ({target} üzerine yazar) | {title}: {source} kalsın ({target} listene yazılır) | meaning | Same ambiguity |
| `review.episodeOnEntry` | Sayfadaki bölüm | AniList'teki bölüm | meaning | "Sayfadaki" reads as the streaming page's number, the opposite of what the field holds (the episode on the AniList entry) |
| `panel.nowPlaying.relation.SEQUEL` | Devam | Devamı | meaning | "DEVAM" alone reads as the button "Continue"; "Devamı" = its sequel |
| `watching.resume` | Devam et | İzlemeye devam | meaning | Heading of the Continue card, not a button (context note); "Devam et" reads as a command; usual streaming wording "İzlemeye devam (et)" |
| `compare.skip.missingSource` | {service} listende yok: Kopyalanacak bir şey yok (kayıtlar asla silinmez). | {service} listende yok: Kopyalanacak bir şey yok (listeden hiçbir şey silinmez). | terminology | "kayıt" is excluded by the term sheet; now says plainly that nothing leaves the list |
| `panel.nowPlaying.notFoundHint` | Sayfayı seçmek için bölümü bitir: SyncKai sana açılır pencerede soracak (“Doğrulanacak”). | Doğru AniList sayfasını seçmek için bölümü bitir: SyncKai sana açılır pencerede soracak (“Doğrulanacak”). | terminology | Bare "sayfa" next to a streaming page reads as the web page |
| `feedback.review.message` | {reason}. Doğru sayfayı seçmek için SyncKai simgesine tıkla. | {reason}. Doğru AniList sayfasını seçmek için SyncKai simgesine tıkla. | terminology | Toast shown on the streaming page itself |
| `panel.live.reviewHint` | Doğru sayfayı seçmek için SyncKai simgesine tıkla. | Doğru AniList sayfasını seçmek için SyncKai simgesine tıkla. | terminology | Same, side panel next to the page |
| `sync.beyondEntry` | Bölüm {progress}, sayfadaki {total} bölümü aşıyor | Bölüm {progress}, anime sayfasındaki {total} bölümü aşıyor | terminology | In-page toast: "sayfadaki" read as "on this page" |
| `popup.swTimeout` | Eklenti yanıt vermiyor. Birazdan tekrar dene. | Uzantı yanıt vermiyor. Birazdan tekrar dene. | terminology | Browser term (Chrome / Firefox / Edge TR "Uzantılar") |
| `popup.swUnreachable` | Eklentiye ulaşılamadı. Tekrar dene. | Uzantıya ulaşılamadı. Tekrar dene. | terminology | Same |
| `settings.notif.discreet.desc` | …; eklenti simgesinde onay işareti görünür. | …; uzantı simgesinde onay işareti görünür. | terminology | Same |
| `settings.shortcuts.help` | … başka bir eklenti tarafından kullanılıyorsa … | … başka bir uzantı tarafından kullanılıyorsa … | terminology | Same; the catalog quotes Firefox's "Uzantı kısayollarını yönet" |
| `compare.impact.addWarning` | Eksik seriler, {source} üzerindeki durum, ilerleme ve puanla {target} listene eklenecek. | Eksik seriler, {source} üzerindeki durum, ilerleme ve puan bilgileriyle {target} listene eklenecek. | grammar | "puanla" (with the score) is spelled like the imperative "puanla" (rate) |
| `panel.live.minutesSeconds` | {min} dk {sec} | {min} dk {sec} sn | grammar | Inserted into "{time} sonra eşitleme": "2 dk 05 sonra" does not parse, "2 dk 05 sn sonra" does (only used there) |
| `review.previousNote` | … (orada bölüm {progress} kaydedildi). | … (oraya bölüm {progress} kaydedildi). | grammar | "kaydetmek" takes the dative for the destination |
| `page.action.COMPLETED` | Bitti | Tamamla | consistency | Its siblings are imperatives ("Beklet", "Bırak"); "Bitti" echoes the airing status "Yayını bitti" shown in the same card |
| `panel.nowPlaying.relations` | Devam ve ilgili yapımlar | Devamı ve ilgili yapımlar | consistency | Aligned with the Sequel label |
| `match.specialSeason` | Özel bölüm / OVA: Sayfayı seç | Özel bölüm / OVA: Sayfa seçilmeli | consistency | Other reasons say "Sezon doğrulanmalı"; avoids two imperatives in a row in "{reason}. Doğru AniList sayfasını seçmek için … tıkla." |
| `settings.autoSync.helpOff` | Kapalı: hiçbir bölüm gönderilmiyor | Kapalı: Hiçbir bölüm gönderilmiyor | typography | Full sentence after a colon: capital (TDK, term-sheet rule) |
| `sync.correctionReason` | Düzeltme: şu an “{title}” ile eşitleniyor | Düzeltme: Şu an “{title}” ile eşitleniyor | typography | Same rule |
| `prompt.rating.later` | Sonra | Daha sonra | style | Usual Turkish postpone button (10 characters, limit ≈ 12) |
| `extDescription` (`messages.json`) | Animelerini (Crunchyroll, ADN) otomatik olarak AniList ve MyAnimeList ile eşitler. | Crunchyroll ve ADN üzerinde izlediğin animeleri AniList ve MyAnimeList ile otomatik olarak eşitler. | style | The parenthesis calques the English and reads oddly; 99 characters (≤ 132) |

Totals: 24 changes (23 in `tr.json`, 1 in `messages.json`): meaning 5, terminology 9, grammar 3, consistency 3, typography 2, style 2.

Term sheet updated: entry ("AniList sayfası" / "anime sayfası" wherever bare "sayfa" could be the web page), compact Completed button "Tamamla", "{target} listene yazar", new rows for extension ("uzantı"), Continue ("İzlemeye devam"), AniList relations, Later ("Daha sonra"); colon rule exception for "{service}: …" fragments; "2 dk 05 sn"; Netflix names confirmed.

## Debatable, left unchanged

- **sync = "eşitleme"**: Mozilla and Microsoft TR use it ("Şimdi eşitle"); Google TR and many fans say "senkronizasyon / senkronize et". Kept: shorter (chips, footer) and used consistently in 65 strings.
- **Preferred player = "Favori platform"**: literally "favorite"; "Tercih edilen platform" exceeds the 20-character limit, "Varsayılan platform" (19) would be closer to the actual behaviour ("default"). Kept per the term sheet.
- **Comment = "yorum"**: usually a public comment, but it matches MAL's "Comments" field; "not" is excluded (school grade = score).
- **Discreet = "Sade"** ("plain"): acceptable as a level name next to "Ayrıntılı" / "Yalnızca uyarılar".
- **New-episode check = "denetle / denetim"** (Microsoft TR, "Şimdi denetle"), while other checks use "kontrol et": "Şimdi kontrol et" exceeds the 14-character limit; the airing group is consistent within itself.
- **`common.stopSync*` "Artık eşitleme"**: negative imperative on the model of "Bir daha gösterme"; a hurried reader may parse "eşitleme" as the noun.
- **`compare.bulk.*` "Tümünde AniList kalsın" / "Filtrede AniList kalsın"**: terse but idiomatic; the confirmation box ("… değerleri kalsın mı?") makes the action explicit.
- **Label form "Bölüm 5"** rather than "5. bölüm" in chips and badges (term sheet): natural in UI labels.
- **`airing.notification.message`**: telegraphic, without a verb ("… genelde birkaç saat sonra"), acceptable in a system notification; 74 characters for ≈ 70.
- **`feedback.review.title` "SyncKai ile doğrula"** ("verify with SyncKai"): "SyncKai'de" is avoided because the suffix depends on an uncertain reading of the name.
- **`settings.loadError`, `settings.status.failedTitle`**: "bu ekranı kapatıp yeniden aç" instead of naming SyncKai (avoids "SyncKai'yi").
- **`watching.confirm.COMPLETED` "Tamamlandı mı?"** next to `DROPPED` "Bırakılsın mı?": different moods, both natural as Yes / No prompts.
- **`engagement.lastEpisode`, `engagement.notCompleted`**: lowercase sentence after the second colon, in the lowercase fragment style of per-service lines.
- **Slight length overruns, natural wording kept**: `common.excluded` 13 / ~12 (chip is `shrink-0`), `compare.job.stopping` 13 / ≤ 12, `crImport.review.done` 21 / ≤ 20, `import.importing` 16 / ≤ 15, `popup.hostAccessAllow` 16 / ~14, `prompt.rewatch.yes` 22 / ≈ 18, `recent.pending` 14 / ≈ 12, `page.addCurrent` / `page.addPlanning` 21 / ~20.
- **`nav.sections` "Sekmeler"** (screen readers only): "sekme" is also the browser tab.

## Issues outside the catalogs (code, not changed)

1. `src/shared/agenda.ts` › `formatOffset` hard-codes English units ("+1 h", "+45 min", "+1 h 30"): the Turkish tooltips `agenda.estimate.title` / `agenda.estimate.custom` show "Japonya yayını +1 h". Turkish units are "sa" and "dk".
2. `src/platforms/netflix/tab-op.ts` › `netflixTabOp` › `labels` has no Turkish entry: add `daha fazla göster` (Netflix TR "Daha Fazla Göster"), otherwise the Netflix import stops after the first rows on a Turkish profile.
3. The Netflix viewing-activity row parser splits titles on FR/EN/DE quote styles; the Turkish row format is unverified.
4. `compare.pause.network` / `.server` / `.rate-limit` with an empty fallback service (popup compare section) would render "'e ulaşılamıyor…" in Turkish; the job runner always sets a service for these reasons (only `resume` uses none), so the apostrophe form was kept.

## Final pass (2026-10-14)

Last changes before the release, made with the code fixes of the same pass.

| Key | Before | After | Reason |
|---|---|---|---|
| `panel.nowPlaying.season.WINTER` / `SPRING` / `SUMMER` / `FALL` | Kış / İlkbahar / Yaz / Sonbahar | Kış {year} / İlkbahar {year} / Yaz {year} / Sonbahar {year} | The code no longer appends “ {year}”: the year is a placeholder, placed where the language writes it |
| `sync.noServiceFollows` | Bağlı hiçbir servis bu seriyi takip etmiyor. | Bağlı hiçbir serviste bu serinin sayfası yok. | Meaning: shown when no connected service has an entry for the anime (no AniList / MyAnimeList ID), not when none “tracks” it; English, French and German fixed the same way. Term sheet: entry = *sayfa* |

Code fixes that change how this catalog is displayed:

- `formatOffset` is localized: “Japonya yayını +1 sa 30 dk”.
- Netflix history import: the “Daha Fazla Göster” button is recognized.
- The Netflix row parser accepts every quote style (« » „ “ ” ‚ ‘ ’ " 「 」 『 』 ‹ ›); the Turkish row format itself is still unverified.
- Lists of names in `{services}` and `{titles}` use the language’s own conjunction (`Intl.ListFormat`) instead of “, ”.

Layout (`npm run test:i18n-layout`): `queue.nextAttempt` (Activity › pending syncs) is fixed in the component (the buttons go below the status when it is long). `watching.badge.upcoming` is now truncated with its full text in a tooltip instead of overlapping the progress: only « Bölüm 1123: 4 gün sonra » next to « bölüm 1122 » (One Piece, 4-digit episode, no total) is cut. No shorter natural wording exists (no abbreviation for « bölüm », « gün » kept in full), so this case is allowlisted in `scripts/e2e/i18n-layout.allowlist.json`.

## 2026-10-14 · `sync.beyondEntry` becomes a plural key

The count of the entry's episodes now chooses the plural form (before: « 1 episodes » in English). The singular `_one` names the entry's only episode.

| Key | Text |
|---|---|
| `sync.beyondEntry_one` | Bölüm {progress}, anime sayfasındaki tek bölümü aşıyor |
| `sync.beyondEntry_other` | Bölüm {progress}, anime sayfasındaki {count} bölümü aşıyor |

## 2026-10-14 · Netflix import: unrecognized “Show more”

New key `crImport.netflix.moreUnrecognized` (import page, Netflix): shown instead of `crImport.read.partial` when no known “Show more” label was found on a full first page (Netflix profile in a language whose label is unknown); it suggests setting that profile to SyncKai's language. Button named as in this language's `crImport.netflix.rule`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.netflix.moreUnrecognized` | “Daha Fazla Göster” düğmesi Netflix profilinin dilinde tanınmadı: Yalnızca en son bölümler okundu. Netflix'te bu profili SyncKai ile aynı dile ayarla, sonra tekrar oku. |

## 2026-10-14 · Prime Video (optional platform)

New keys `settings.prime.*` (Settings › Playback & sync, Prime Video toggle), modelled on the `settings.disney.*` keys of this catalog (helpOff: Prime Video’s anime filter; helpOn: SyncKai only reads what the page already receives); “Prime Video” untranslated. The two texts listing the optional platforms now include Prime Video. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.prime.section` | Prime Video (yalnızca anime) |
| `settings.prime.label` | Prime Video üzerinde eşitle |
| `settings.prime.helpOff` | Yalnızca animeler eşitlenir (anime türü ya da Japonca sesli veya AniList'teki başlıkla birebir aynı animasyon). Tarayıcın primevideo.com için erişim izni isteyecek |
| `settings.prime.helpOn` | SyncKai yalnızca Prime Video sayfasının zaten aldığı verileri okur. Zaten açık bir Prime Video sekmesinde takip sonraki bölümle başlar |
| `settings.prime.denied` | primevideo.com erişimi reddedildi: Prime Video kapalı kalıyor |
| `settings.prime.disabled` | Prime Video kapatıldı: Tamamen durdurmak için açık Prime Video sekmelerini yenile |
| `settings.prime.error` | Prime Video erişimi değiştirilemedi, tekrar dene |

| Key | Text |
|---|---|
| `onboarding.intro` | Animelerini Crunchyroll veya ADN üzerinde izle (Netflix, Disney+ ve Prime Video isteğe bağlı): SyncKai her bölümün sonunda listeni günceller. |
| `watching.tip` | Netflix, Disney+, Prime Video (isteğe bağlı) ve favori platformun şuradan ayarlanır: {path}. |

## 2026-10-14 · Match signals (reason lines)

New keys `match.signalsAgree`, `match.signalsContradict`, `match.yearRemake` and the six `match.signal.*` labels (reasons shown in 'To check' cards, the history import and logs): the AniList entry is confirmed, or contradicted, by data read on the streaming platform (release year, episode count, episode length, format, country of origin, original title). The labels are joined by the language's list format inside `{signals}`, after a colon so that nothing agrees with the list; `{year}` is a four-digit year. Terms from this language's term sheet (entry, platform, episode). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `match.signalsAgree` | Platformla eşleşiyor: {signals} |
| `match.signalsContradict` | Platformla eşleşmiyor: {signals} |
| `match.yearRemake` | Yeniden yapım, yayın yılından ayırt edildi ({year}) |
| `match.signal.year` | yayın yılı |
| `match.signal.episodes` | bölüm sayısı |
| `match.signal.duration` | bölüm süresi |
| `match.signal.format` | format (film veya dizi) |
| `match.signal.country` | yapım ülkesi |
| `match.signal.originalTitle` | orijinal ad |

## 2026-10-14 · Saved match contradicted by the platform

New key `match.savedContradicted` (reason shown in 'To check' cards, the history import and logs): a match saved earlier for the season (season → AniList entry, possibly a choice of the user) is contradicted by data read on the streaming platform, so nothing is synced until the user confirms or picks the entry. Same structure as `match.signalsContradict` (colon before `{signals}`, no final period); terms from this language's term sheet (match, platform). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `match.savedContradicted` | Kayıtlı eşleşme platformla uyuşmuyor: {signals} |

## 2026-10-14 · Matching diagnostic (development builds only)

New keys `settings.matchDiag.*` (Settings › Help & about, section shown only in development builds, never in the published extension): the last 50 AniList matching decisions, a « Copy » button per row (one decision as JSON, for the test corpus) and a « Clear » button. `{count}` follows a label and a colon (no plural form); `JSON` is a format name. Terms from this language's term sheet (match, entry). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.matchDiag.title` | Eşleşme tanılaması |
| `settings.matchDiag.text` | Yalnızca geliştirme sürümlerinde: AniList eşleştirmesinin son 50 kararı, en yenisi önce, tarayıcı kapanana kadar tutulur. Birini JSON olarak kopyalayıp test derlemine ekleyebilirsin. |
| `settings.matchDiag.empty` | Henüz kaydedilmiş karar yok |
| `settings.matchDiag.copy` | Kopyala |
| `settings.matchDiag.copyTitle` | Bu kararı JSON olarak kopyala |
| `settings.matchDiag.copied` | Kopyalandı |
| `settings.matchDiag.copyFailed` | Karar kopyalanamadı. |
| `settings.matchDiag.clear` | Temizle |
| `settings.matchDiag.candidates` | Adaylar: {count} |
| `settings.matchDiag.noEntry` | Sayfa yok |

## 2026-10-15 · Debug trace (development builds only)

New keys `settings.debugTrace.*` (Settings › Help & about, section shown only in development builds, never in the published extension, below the matching diagnostic): a timeline of what the extension did (pages, service worker, AniList and MyAnimeList requests), a verbose switch, a category filter (category names stay in English: technical identifiers), « Copy trace » (the whole trace as JSON) and the « Clear » button of the matching diagnostic (`settings.matchDiag.clear`, reused). `{count}` and `{max}` follow a label and a colon (no plural form) and arrive formatted for the language; `JSON` is a format name; `service worker` kept as the browser's technical term. New terms added to this language's term sheet (debug trace, event, verbose mode); other terms from it (account). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.debugTrace.title` | Hata ayıklama izi |
| `settings.debugTrace.text` | Yalnızca geliştirme sürümlerinde: SyncKai'nin sayfalarda, service worker'da ve AniList ile MyAnimeList'te yaptıklarının zaman çizelgesi, en yenisi önce, tarayıcı kapanana kadar tutulur. Hiçbir token, çerez veya hesap kimliği kaydedilmez. Bir sorunu bildirirken paylaşmak için izin tamamını JSON olarak kopyala. |
| `settings.debugTrace.empty` | Henüz kaydedilmiş olay yok |
| `settings.debugTrace.copy` | İzi kopyala |
| `settings.debugTrace.copied` | Kopyalandı |
| `settings.debugTrace.copyFailed` | İz kopyalanamadı. |
| `settings.debugTrace.verbose` | Ayrıntılı mod (tüm günlük satırları) |
| `settings.debugTrace.count` | Olaylar: {count} / {max} |
| `settings.debugTrace.allCategories` | Tüm kategoriler |
| `settings.debugTrace.filterAria` | Olayları kategoriye göre filtrele |

## 2026-10-16 · Matching diagnostic: Copy all (development builds only)

New keys in the « Matching diagnostic » section (Settings › Help & about, development builds only, never in the published extension, now collapsed by default behind its title): « Copy all » copies every recorded decision as one JSON array, next to « Clear »; its label becomes « Copied » (`settings.matchDiag.copied`, reused) and a failure reuses `settings.matchDiag.copyFailed`. `JSON` is a format name. Same word for « decision » as `settings.matchDiag.copyTitle`, in the plural; other terms from this language's term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.matchDiag.copyAll` | Tümünü kopyala |
| `settings.matchDiag.copyAllTitle` | Tüm kararları JSON olarak kopyala |

## 2026-10-16 · Episode guards (« To check » reasons)

New reasons on a « To check » card (`fix/episode-guards`, audit SEC-01): a sync that would jump straight to the last episode from far behind, and episodes reported as finished in a burst, now wait for the user instead of being written. Same « to check » term as `match.otherSeriesExcluded`, same episode wording as `sync.beyondEntry_*`; `{from}` and `{progress}` are episode numbers. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `sync.review.finaleJump` | {from}. bölümden doğrudan son bölüme ({progress}): Doğrulanmalı |
| `sync.review.burst` | Birkaç dakikada çok sayıda bölüm bitirildi: Doğrulanmalı |

## 2026-10-17 · Status bar (popup and side panel)

New texts of the status bar shown at the bottom of the popup and, now, of the side panel (`feature/ui-status-bar`): a synced episode or a count of synced episodes under the series title, shown until the user hides it (« Seen, hide », a × button label), and the history import running, ready to confirm and done. Same words as this language's term sheet: *eşitlendi* (synced), *seri* (series, singular after a number), *Bölüm* (episode, label form), *içe aktarma* (import), *güncellendi* (updated), *onaylanacak* (to confirm, same pattern as *doğrulanacak* / *güncellenecek*) and *gizle* (hide); no suffix on `{platform}` or `{count}` (*{platform} içe aktarması*). ` · ` and ` / ` kept; `{platform}` is a brand name. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `footer.dismiss` | Gördüm, gizle |
| `footer.importDone_one` | İçe aktarma bitti · {count} seri güncellendi |
| `footer.importDone_other` | İçe aktarma bitti · {count} seri güncellendi |
| `footer.importProgress` | {platform} içe aktarması · {done} / {total} |
| `footer.importReady_one` | İçe aktarma hazır · {count} seri onaylanacak |
| `footer.importReady_other` | İçe aktarma hazır · {count} seri onaylanacak |
| `footer.syncedEpisode` | Bölüm {episode} eşitlendi |
| `footer.syncedEpisodes_one` | {count} bölüm eşitlendi |
| `footer.syncedEpisodes_other` | {count} bölüm eşitlendi |

## 2026-10-17 · Account menu (status bar)

New texts of the account menu that opens above the AniList / MyAnimeList logo of the status bar (popup and side panel): the logo button's label (also when the session expired), the connection status line, three stat tiles (anime count, episodes watched, days watched, each number shown above its short label), the « Synced this week » row with its tooltip and value, and « View my profile ». Following this language's term sheet, used **hesap**, **bağlı** (as `settings.account.connected`), **oturum sona erdi** (`common.sessionExpired`), **eşitleme / eşitlendi**, **bölüm**; Turkish uses the singular after numbers, so both plural forms are identical; the days tile label is the noun **izleme**; « day » stays the full word **gün**, as `time.countdown.days`. ` · ` kept; `{service}` is a brand name, `{name}` the user's AniList / MyAnimeList user name. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `accountMenu.connected` | Bağlı |
| `accountMenu.connectedAs` | {name} · bağlı |
| `accountMenu.label` | {service} hesabı |
| `accountMenu.labelExpired` | {service} hesabı, oturum sona erdi |
| `accountMenu.profile` | Profilimi görüntüle |
| `accountMenu.stats.anime_one` | anime |
| `accountMenu.stats.anime_other` | anime |
| `accountMenu.stats.days_one` | izleme |
| `accountMenu.stats.days_other` | izleme |
| `accountMenu.stats.daysValue` | {days} gün |
| `accountMenu.stats.episodes_one` | bölüm |
| `accountMenu.stats.episodes_other` | bölüm |
| `accountMenu.week.label` | Bu hafta eşitlenen |
| `accountMenu.week.title` | SyncKai'nin bu hafta eşitlediği bölümler |
| `accountMenu.week.value_one` | {count} bölüm |
| `accountMenu.week.value_other` | {count} bölüm |

## 2026-10-17 · Settings redesign (Preact): new and changed keys

New texts of the redesigned Settings (Preact): the Platforms and Display categories, the screen-reader names of the back button and of the category card, the row summaries of the Settings home, the Keyboard section of Display, the two sections of Shortcuts, and the section titles and notes of Accounts. Changed: `settings.cat.notifications` (now the single word: the Schedule options moved to Platforms), `settings.summary.connected` (a word instead of ✓), `settings.summary.paused` (now a standalone, capitalised summary), `settings.summary.version` (a word instead of « v »), `settings.entry.help` (the « both accounts connected » condition moved to `settings.entry.unavailable`). Summaries are joined with ` · ` by the code; `settings.account.expiredHelp` and `settings.account.otherStillSynced` are joined as two sentences. The Display summary reuses `settings.section.language`, `settings.section.panel` and `settings.shortcuts.pointer`; the My data summary the history import and backup words; the player summary `settings.player.label`. No case suffix on placeholders: « {page} sayfasına dön », « {service} hesabına ». Platform count « Açık: {count}/{total} » and **Kapalı** for the paused sync (as `settings.autoSync.helpOff`), so the Sync row reads « Otomatik · jenerikte » / « Kapalı ». Player summary « favori: {player} ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.cat.notifications` | Bildirimler |
| `settings.cat.platforms` | Platformlar |
| `settings.cat.display` | Görünüm |
| `settings.backToAria` | {page} sayfasına dön |
| `settings.group.categories` | Kategoriler |
| `settings.summary.connected` | {service} bağlı |
| `settings.summary.notConnected` | {service} bağlı değil |
| `settings.summary.bothConnected` | AniList ve MyAnimeList bağlı |
| `settings.summary.auto` | Otomatik |
| `settings.summary.paused` | Kapalı |
| `settings.summary.platforms_one` | Açık: {count}/{total} |
| `settings.summary.platforms_other` | Açık: {count}/{total} |
| `settings.summary.player` | favori: {player} |
| `settings.summary.display` | Dil, yan panel, klavye kısayolları |
| `settings.summary.data` | İzleme geçmişini içe aktar · yedekleme |
| `settings.summary.version` | Sürüm {version} |
| `settings.summary.noErrors` | hata yok |
| `settings.display.keyboard` | Klavye |
| `settings.display.shortcutsHelp` | Bölüm işaretleme ve paneli açma tuşları |
| `settings.shortcuts.duringPlayback` | Oynatma sırasında |
| `settings.shortcuts.navigation` | Gezinme |
| `settings.accounts.lists` | Eşitlenen listeler |
| `settings.accounts.both` | İki hesap bağlıyken |
| `settings.accounts.privacy` | Girişi AniList veya MyAnimeList sitesinde yaparsın: SyncKai şifreni asla görmez. |
| `settings.account.expiredHelp` | Yeniden bağlanana kadar bölümlerin {service} hesabına gönderilmez. |
| `settings.account.otherStillSynced` | {service} güncellenmeye devam ediyor. |
| `settings.entry.help` | Bir animenin başlığına veya kapağına tıklayınca açılır |
| `settings.entry.unavailable` | AniList ve MyAnimeList ikisi de bağlıyken kullanılabilir. |

## 2026-10-17 · Settings › Sync, Matches and Excluded series (Preact)

New texts of the redesigned Sync settings page and of its two sub-pages (Matches, Excluded series), moved out of My data: section titles « Automatic » / « Per series », the descriptions of the two « Episode counted as watched » cards, the « Per series » rows, the Matches intro, search, empty and no-result texts, « Show N more on {platform} », the four origin badges and their legend, the Excluded series section, note, empty hint and the « {year} series · excluded on {date} » fragments. Changed: `settings.trigger.legend` (« Episode counted as watched », where the old text was only « Episode watched »), `settings.trigger.credits` (« (recommended) » moved to `settings.trigger.creditsHelp`), and the paths of `popup.syncDisabledDetail` / `review.excludeTitle` (now nav.settings › settings.section.sync › settings.section.exclusions, built from this catalog's own titles). Removed: `settings.mappings.count_*`, `settings.mappings.help`, `settings.mappings.manage`. `{action}` is the « Re-enable » button (`settings.exclusions.help`) or the « Stop syncing this series » menu item (`settings.exclusions.emptyHelp`), so the quoted labels always match. The match / entry / excluded / re-enable words reuse this catalog's existing terms (`settings.section.mappings`, `settings.mappings.entryFallback`, `settings.section.exclusions`, `settings.exclusions.reactivate`). No case suffix on placeholders: « Kayıtlı seri: {count} », « {platform} üzerinde ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.section.automatic` | Otomatik |
| `settings.section.perSeries` | Seri bazında |
| `settings.trigger.credits` | Bitiş jeneriği başlayınca |
| `settings.trigger.creditsHelp` | Önerilen: platformun bildirdiği tam an |
| `settings.trigger.percentageHelp` | Jenerik bilinmediğinde de kullanılır |
| `settings.sync.mappingsRow` | Kayıtlı eşleşmeler |
| `settings.sync.mappingsRowHelp` | Her seri için seçilen AniList sezonu |
| `settings.sync.exclusionsRowHelp` | Hiç eşitlenmez, buradan yeniden dahil edilebilir |
| `settings.mappings.intro_one` | Kayıtlı seri: {count}, platforma göre: platformdaki sezon → SyncKai’ın yazdığı AniList sayfası. Bir eşleşmeyi unutursan bir sonraki bölümde yeniden hesaplanır. |
| `settings.mappings.intro_other` | Kayıtlı seri: {count}, platforma göre: platformdaki sezon → SyncKai’ın yazdığı AniList sayfası. Bir eşleşmeyi unutursan bir sonraki bölümde yeniden hesaplanır. |
| `settings.mappings.search` | Seri veya sayfa ara |
| `settings.mappings.noResult` | “{query}” için eşleşme yok |
| `settings.mappings.noResultHelp` | Seri adına veya AniList sayfasının adına göre ara. |
| `settings.mappings.emptyHelp` | SyncKai eşitlenen her sezon için bir tane kaydeder. |
| `settings.mappings.showMore_one` | {platform} üzerinde {count} tane daha göster |
| `settings.mappings.showMore_other` | {platform} üzerinde {count} tane daha göster |
| `settings.mappings.origin.chosen` | Senin seçtiğin |
| `settings.mappings.origin.learned` | Öğrenilen |
| `settings.mappings.origin.unmarked` | Eski |
| `settings.mappings.origin.unverified` | İçe aktarıldı · yeniden kontrol |
| `settings.mappings.origin.chosenHelp` | Senin onayladığın veya seçtiğin: hiç sorgulanmaz. |
| `settings.mappings.origin.learnedHelp` | SyncKai’ın bulduğu: platform çelişirse yeniden hesaplanır. |
| `settings.mappings.origin.unmarkedHelp` | 2.4’ten önce kaydedilen: korunur, çelişirse kontrole düşer. |
| `settings.mappings.origin.unverifiedHelp` | Bir yedekten gelen: ilk kullanımda yeniden kontrol edilir. |
| `settings.mappings.originLegend` | Eşleşmelerin kaynağı |
| `settings.exclusions.section` | Hiç eşitlenmeyenler |
| `settings.exclusions.help` | Hariç tutulan bir seri, hangi sezon olursa olsun bir daha asla eşitlenmez. “{action}” seriyi bir sonraki bölümden itibaren yeniden takip eder. |
| `settings.exclusions.emptyHelp` | Bir seriyi artık eşitlememek için “⋯” menüsünden “{action}” seçeneğini seç. |
| `settings.exclusions.seriesYear` | {year} serisi |
| `settings.exclusions.excludedOn` | hariç tutulma: {date} |
| `popup.syncDisabledDetail` | Yeniden dahil etmek için: Ayarlar › Eşitleme › Hariç tutulan seriler |
| `review.excludeTitle` | Seriyi hariç tutar (tüm sezonlar). Yeniden dahil etmek için: Ayarlar › Eşitleme › Hariç tutulan seriler |

## 2026-10-17 · Settings › Platforms and Notifications (Preact)

Texts of the redesigned Platforms page (list of sites with « Included » / « Access missing » or a switch, preferred player dropdown, estimated release time per platform with − / + buttons, moved there from the Schedule card) and Notifications page (« On the playback page » style cards and « New episodes »). New: `settings.platforms.where`, `settings.platforms.allAnime`, `settings.platforms.included`, `settings.platforms.accessMissing`, `settings.platforms.note`, `settings.player.openOn`, `settings.player.enableFirst`, `settings.offsets.earlier`, `settings.offsets.later`, `settings.notif.legend`. Changed: `settings.player.help`, `settings.offsets.title`, `settings.offsets.help`, `page.platformOff`, `settings.section.notifications`, `settings.notif.discreet.desc`, `settings.notif.detailed.desc`, `settings.notif.alertsOnly.desc`, `settings.notif.alertsAlways`, `settings.delay.title`, `settings.airing.enableFirst` (the notification descriptions now describe the pill and the bubble, « Extra delay » replaces « Delay », the release-time help says the alerts use it too, « Turn on alerts… » is now visible text). `page.platformOff` keeps its sentence; only the path changed, from « Settings › Playback & sync » to nav.settings › settings.cat.platforms of this catalog. Removed: `settings.section.playback`, `settings.netflix.section`, `settings.netflix.label`, `settings.disney.section`, `settings.disney.label`, `settings.prime.section`, `settings.prime.label`, `settings.airing.label`, `settings.airing.help`, `settings.section.agenda`. The Schedule word, « Open », the release-alert name and the minute unit reuse this catalog's `panel.tab.agenda`, `common.open`, `settings.quick.airing.label` and `settings.offsets.unit`. No case suffix on placeholders; `settings.platforms.where` rephrased « Bölümlerinin takip edildiği yerler » (34 chars). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.platforms.where` | Bölümlerinin takip edildiği yerler |
| `settings.platforms.allAnime` | Tüm animeler |
| `settings.platforms.included` | Dahil |
| `settings.platforms.accessMissing` | Erişim yok |
| `settings.platforms.note` | Bir platformu açmak, sitesi için erişim izni ister. Yalnızca oynatma ve seri sayfaları okunur. |
| `settings.player.openOn` | Bölümleri şurada aç |
| `settings.player.enableFirst` | Önce aç |
| `settings.player.help` | Anime birden fazla etkin platformdayken “Aç” bunu kullanır. |
| `settings.offsets.title` | Tahmini çıkış saati |
| `settings.offsets.help` | Japonya yayınından sonra. Takvim ve bildirimler bunu kullanır; bir seri, Takvim'deki kendi satırından ayarlanır. |
| `settings.offsets.earlier` | {minutes} dk daha erken |
| `settings.offsets.later` | {minutes} dk daha geç |
| `page.platformOff` | {platform} kapalı: SyncKai burada hiçbir şeyi takip etmiyor. Yeniden açmak için: Ayarlar › Platformlar. |
| `settings.section.notifications` | Oynatma sayfasında |
| `settings.notif.legend` | Sayfa içi bildirim stili |
| `settings.notif.discreet.desc` | Videonun bir köşesinde birkaç saniyelik küçük bir etiket |
| `settings.notif.detailed.desc` | Bölümü ve AniList ile MyAnimeList sonucunu gösteren bir balon |
| `settings.notif.alertsOnly.desc` | Her şey yolundayken hiçbir şey; yalnızca hata ya da doğrulanacak bir bölüm olunca balon |
| `settings.notif.alertsAlways` | Hata ya da doğrulanacak bir seri, stil ne olursa olsun her zaman gösterilir. |
| `settings.delay.title` | Ek gecikme |
| `settings.airing.enableFirst` | Yeni bölümleri denetlemek için bildirimleri aç |

## 2026-10-17 · Settings › My data, AniList ↔ MAL differences, Help & about (Preact)

Texts of the redesigned My data page (one « Import a watch history » card, Backup card, « Compare » row opening the AniList ↔ MyAnimeList differences page, which moved there from the popup's Activity screen) and Help & about page (diagnostic report row, error log that unfolds, About card with What's new / Privacy / Source code links). New: `settings.import.title`, `settings.section.compare`, `settings.compare.title`, `settings.compare.help`, `settings.data.perSeries`, `compare.align`, `compare.bulk.help`, `compare.job.background`, `settings.help.diagnostic`, `settings.help.diagnosticHelp`, `settings.help.journalNote`, `settings.about.whatsNew`, `settings.about.privacy`. Changed: `settings.crImport.help`, `settings.backup.help`, `settings.backup.import`, `settings.help.copy`, `settings.about.source` (import help in two sentences, backup help « in one file », « Import » without ellipsis, « Copy the report » next to the new « Diagnostic report » title, « Source code » with « GitHub » on the right). `help.issue.body` keeps its text; only its last-line path changed, to nav.settings › settings.cat.help › settings.help.copy of this catalog. The compare.* texts are unchanged: their context notes now point to Settings › My data. Removed: `settings.section.import`, `settings.backup.crImportTitle`, `settings.crImport.openAria`, `settings.help.text`, `settings.help.copyTitle`, `settings.help.clearHelp`, `settings.help.reportTitle`. The version line reuses `settings.summary.version`, the « Clear » button `settings.matchDiag.clear`. `compare.align` reuses the catalog's « Aktar » family (« Aktarım tamamlandı »), not a literal « hizala ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.import.title` | Daha önce izlediklerini tamamla |
| `settings.crImport.help` | Crunchyroll, ADN veya Netflix. Bir şey yazılmadan önce önizlemeyi görürsün. |
| `settings.backup.help` | Ayarlar, eşleşmeler, hariç tutulan seriler ve geçmiş tek bir dosyada. AniList veya MyAnimeList oturum bilgilerin asla dahil edilmez. |
| `settings.backup.import` | İçe aktar |
| `settings.section.compare` | Karşılaştır |
| `settings.compare.title` | AniList ↔ MyAnimeList farkları |
| `settings.compare.help` | İki listeni karşılaştırır ve seçtiğin yönde eşitler |
| `settings.data.perSeries` | Eşleşmeler ve hariç tutulan seriler {path} bölümünden yönetilir. |
| `compare.align` | Aktar |
| `compare.bulk.help` | “{action}”, AniList’i MyAnimeList’e aktarır; önce bir onay değişiklikleri listeler. |
| `compare.job.background` | Bu sayfayı kapatsan da devam eder. |
| `settings.help.diagnostic` | Tanılama raporu |
| `settings.help.diagnosticHelp` | Hata bildirimine yapıştırmak için: sürüm, tarayıcı, ayarlar, son hatalar. Token yok, hesap yok. |
| `settings.help.copy` | Raporu kopyala |
| `settings.help.journalNote` | En fazla son 50, en yeni önce; token’lar zaten gizlendi. |
| `settings.about.whatsNew` | Yenilikler |
| `settings.about.privacy` | Gizlilik |
| `settings.about.source` | Kaynak kodu |

## 2026-10-17 · Popup « My series » row menu (Preact)

The row « … » menu of the popup's « My series » list and of the « Continue » card now groups the entry links and the platform searches in two sub-menus. New: `watching.menu.openEntry` (sub-menu entry, its items are the bare AniList / MyAnimeList names; wording taken from `page.openOn` without « on {service} »), `watching.menu.searchOn` (sub-menu entry, its items are the bare platform names; wording taken from `watching.searchOn`, ending with « … »). Changed: `settings.entry.help`, which now also says that « Default entry page » picks the list shown in « My series » (quoted with the exact `watching.mySeries` of this catalog). The « −1 episode » item left the menu (the row has its own −), `watching.minusOne` stays for the « On this page » card. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.menu.openEntry` | Anime sayfasını aç |
| `watching.menu.searchOn` | Platformda ara… |
| `settings.entry.help` | Bir animenin başlığına veya kapağına tıklayınca açılır; “Serilerim” listesini de belirler |



## 2026-10-17 · Popup « On this page » card (Preact)

The popup's « On this page » card was redesigned: the Hold / Drop / Done row and the AniList / MAL links moved to the card's « … » menu (shared with « My series »), and the season dropdown, the star rating and the comment moved to a foldable « Details » section. New: `page.currentStatus` (grey mention at the end of the menu item of the series' current status), `page.details` (foldable button listing what the section holds, same nouns as `page.seasonPicker`, the rating words of `rating.*` and `notes.title`), `page.seasonOnAniList` (title above the season dropdown), `page.seasonHelp` (help under it on an episode page; the match word is the one of `settings.section.mappings`), `page.yourRating` (title above the stars). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `page.currentStatus` | Mevcut durum |
| `page.details` | Ayrıntılar: sezon, puan, yorum |
| `page.seasonOnAniList` | AniList'teki sezon |
| `page.seasonHelp` | Sezonu değiştirmek sonraki bölümlerin eşleşmesini düzeltir. |
| `page.yourRating` | Puanın |


## 2026-10-17 · Popup « Activity » tab (Preact)

The popup's Activity tab was redesigned: failed and pending syncs are now two sections, and every section heading is an uppercase label followed by « · {count} » added by the code. New: `queue.failedHeading` (same failure word as `queue.failed`), `queue.pendingHeading` (syncs waiting for a retry, wording of the former `queue.sectionTitle`), `ratings.heading` (the former `ratings.sectionTitle` without its count). The « To check » heading now reuses `inline.toCheck`. Removed: `queue.section`, `queue.sectionTitle`, `ratings.section`, `ratings.sectionTitle`, `review.title`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `queue.failedHeading` | Başarısız |
| `queue.pendingHeading` | Bekleyen |
| `ratings.heading` | Puanlanacak |


## 2026-10-17 · Side panel « Now playing » (Preact)

The side panel's « Now playing » tab was redesigned as cards: « You're watching » (live playback: bar, credits marker, countdown, sync state with an icon), « Your list » (status chip, « Progress » and the stepper, one line per account, the series « … » menu shared with the popup: Hold / Drop / Done moved there), then foldable sections « Rating and comment », Synopsis, related entries and Discussions. New: `panel.nowPlaying.watching` (heading of the live card, addresses the user), `panel.nowPlaying.list` (heading of the list card, same « your list » words as `page.notInList`), `panel.nowPlaying.ratingNotes` (section title, same nouns as `page.yourRating` and `notes.title`), `panel.live.creditsAt` and `panel.live.creditsUnknown` (legend of the yellow marker under the bar, credits word of `settings.trigger.credits`), `panel.live.countdownCredits` and `panel.live.countdownRatio` (countdown line, wording of the former `panel.live.countdown` plus what the sync waits for, as in `settings.trigger.credits` / `settings.summary.percentage`). Changed: `panel.live.synced` lost its trailing « ✓ » (a check icon now precedes it). The « Progress » label reuses `compare.filter.progress`. Removed: `page.action.COMPLETED`, `page.action.DROPPED`, `page.action.PAUSED` (the status button row is gone), `panel.live.countdown`, `panel.nowPlaying.progress`, `watching.nextWatched`. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `panel.nowPlaying.watching` | İzliyorsun |
| `panel.nowPlaying.list` | Listen |
| `panel.nowPlaying.ratingNotes` | Puan ve yorum |
| `panel.live.creditsAt` | Jenerik: {time} |
| `panel.live.creditsUnknown` | Jenerik bilinmiyor · eşitleme noktası: %{percent} |
| `panel.live.countdownCredits` | {time} sonra eşitleme · bitiş jeneriği başlayınca |
| `panel.live.countdownRatio` | {time} sonra eşitleme · %{percent} izlenince |
| `panel.live.synced` | Eşitlendi |


## 2026-10-17 · Side panel Schedule (Preact) and week picker

The Schedule tab of the side panel was redesigned: days in order with « No episode » on empty days, episode lines « 18:00 Crunchyroll · Japan 17:00 » (the platform time first, the Japanese broadcast last and cut first), a « ⋯ » menu with « Adjust time » (its second line gives the time and whether the delay is the series' own or the default), « Open the entry › » and « Search on… › », and a week button that opens a month calendar. New: `agenda.adjust.custom` and `agenda.adjust.default` (second line of « Adjust time », lower case after « · »), `agenda.adjust.platform` (first sentence of `agenda.estimate.title`, shown in the delay editor), `agenda.picker.label`, `agenda.picker.prevMonth`, `agenda.picker.nextMonth`, `agenda.picker.thisWeek`, `agenda.picker.hint` (month calendar; the hint names the arrow keys and the Enter key). Changed: `agenda.jp` writes the country name instead of « JP » (unchanged where it already did: ja, ko, zh-CN, zh-TW). Removed: `watching.searchOn` (the search entries are now the platform names of the « Search on… › » sub-menu). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `agenda.jp` | Japonya {time} |
| `agenda.adjust.custom` | bu seri için ayarlandı |
| `agenda.adjust.default` | varsayılan gecikme |
| `agenda.adjust.platform` | {platform} üzerinde tahmini yayın: Japonya yayını {offset}. |
| `agenda.picker.label` | Hafta seç |
| `agenda.picker.prevMonth` | Önceki ay |
| `agenda.picker.nextMonth` | Sonraki ay |
| `agenda.picker.thisWeek` | Bu hafta |
| `agenda.picker.hint` | Haftayı değiştirmek için ↑ ↓, göstermek için Enter. |

## 2026-10-18 · History import page, steps 1 to 3 (Preact)

The history import page (steps 1 to 3) was redesigned: a 5-step indicator under the title (Platform, Reading, Analysis, Preview, Import), one tile per platform with the state of its tab (ready, no tab open, waiting for the tab, access to grant), the rules in a « How it works » card (its title reuses `onboarding.howItWorks`), and the Netflix reading card listing its three steps (done with a check, current with a bar, next ones greyed). New: `crImport.steps` (screen readers only), `crImport.step.*` (one word each: the five steps share one line at 576 px), `crImport.tile.*` (status line of a tile, no platform name), `crImport.netflix.heading`, `crImport.netflix.rowsDone` (step done: same wording as `crImport.netflix.rows` without the ellipsis), `crImport.netflix.titlesNext` and `crImport.netflix.showsNext` (steps not started yet: same wording as `crImport.netflix.titles` / `.shows` without the counts). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.steps` | Adımlar |
| `crImport.step.platform` | Platform |
| `crImport.step.reading` | Okuma |
| `crImport.step.analysis` | Analiz |
| `crImport.step.preview` | Önizleme |
| `crImport.step.import` | İçe aktarma |
| `crImport.tile.ready` | Sekme hazır |
| `crImport.tile.none` | Açık sekme yok |
| `crImport.tile.access` | Erişim izni gerekli |
| `crImport.tile.waiting` | Sekme bekleniyor… |
| `crImport.netflix.heading` | Netflix geçmişin okunuyor |
| `crImport.netflix.rowsDone` | Netflix geçmişi yüklendi: {rows} satır |
| `crImport.netflix.titlesNext` | AniList'te anime arama |
| `crImport.netflix.showsNext` | Netflix ilerlemeni okuma (tutulan seriler) |

## 2026-10-18 · History import page, steps 4 and 5, and Backup page (Preact)

Steps 4 and 5 of the history import page and the Backup page were redesigned. The preview summary is now a row of tiles, each with its number above a label: `crImport.summary.*` are those labels without the number (they replace `crImport.preview.toUpdate`, `.review`, `.upToDate`, `.excluded`, `.ignored` and `.failed`, removed; same wording without `{count}`). The « Update N series » button has a muted hint on its left (`crImport.preview.hint.*`: a line left unchecked, none checked, locked during the import, what stays checked after a stopped or failed import). Each « To check » season shows the entry its check card will propose (`crImport.review.proposed`, a small badge) and the other entries to choose from (`crImport.review.alternatives`, `{titles}` = a localized list). The Backup page's Export card lists what the file contains and never contains (`import.included`, `import.neverIncluded`, `import.includes.*`, reusing the words of `import.summary.*` and `import.intro`); the Import card titles the file table (`import.fileContents`) and shows the export date under the file name (`import.exportedAt`, replaces `import.exportedOn`, removed: same text without the leading ` · `). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `crImport.summary.toUpdate_one` | seri güncellenecek |
| `crImport.summary.toUpdate_other` | seri güncellenecek |
| `crImport.summary.review_one` | doğrulanacak |
| `crImport.summary.review_other` | doğrulanacak |
| `crImport.summary.upToDate_one` | zaten güncel |
| `crImport.summary.upToDate_other` | zaten güncel |
| `crImport.summary.excluded_one` | hariç tutuldu |
| `crImport.summary.excluded_other` | hariç tutuldu |
| `crImport.summary.ignored_one` | başlık atlandı (anime değil) |
| `crImport.summary.ignored_other` | başlık atlandı (anime değil) |
| `crImport.summary.failed_one` | bulunamadı (hata) |
| `crImport.summary.failed_other` | bulunamadı (hata) |
| `crImport.preview.hint.unchecked` | İşareti kaldırılan satır yazılmaz. |
| `crImport.preview.hint.none` | En az bir seri seç. |
| `crImport.preview.hint.locked` | İçe aktarma bitene kadar kutular ve düğmeler kilitli. |
| `crImport.preview.hint.stopped` | Henüz yazılmamış seriler işaretli kalır. |
| `crImport.preview.hint.failed` | Başarısız seriler işaretli kalır. |
| `crImport.review.proposed` | önerilen |
| `crImport.review.alternatives` | Diğer seçenekler: {titles} |
| `import.included` | Dahil |
| `import.neverIncluded` | Asla dahil değil |
| `import.includes.settings` | Ayarlar |
| `import.includes.matches` | Eşleşmeler ve hariç tutulan seriler |
| `import.includes.history` | Geçmiş: son eşitlemeler, doğrulanacak bölümler, puanlanacak seriler, reddedilen tekrar izlemeler |
| `import.includes.signIns` | AniList / MyAnimeList oturum bilgilerin |
| `import.fileContents` | Dosya içeriği |
| `import.exportedAt` | {date} tarihinde dışa aktarıldı (v{version}) |

## 2026-10-18 · In-page toasts redesigned

The in-page toasts on the player were redesigned (top-right corner, Kai with a state badge, title = what happened, subtitle = series · episode, one line per service, identical results merged). New titles `toast.title.*` (saved, series completed, partial sync, failed on a service, not saved, excluded), per-service results `toast.line.completed` / `toast.line.upToDate`, partial results of a rating or a rewatch (`prompt.rating.partial`, `prompt.rewatch.partial`) and the explanation under the rewatch question (`prompt.rewatch.message`). Two services with the same result share one line, labelled `toast.line.both`. The end-of-series rating bubble title `prompt.rating.title` is now « Series completed! Your rating? » (`toast.title.completed` and the former question joined; the series title moved to the subtitle): `prompt.rating.question` was removed. `content.episodeShort` is now the bubbles' subtitle and uses the short form of « episode » before the number where the language has one. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `toast.title.saved` | Bölüm {episode} kaydedildi |
| `toast.title.completed` | Seri tamamlandı! |
| `toast.title.partial` | Kısmen eşitlendi |
| `toast.title.failedOn` | {service} üzerinde başarısız |
| `toast.title.notSaved` | Bölüm kaydedilmedi |
| `toast.title.excluded` | Seri hariç tutuldu, hiçbir şey gönderilmedi |
| `toast.line.completed` | durum: Tamamlandı |
| `toast.line.upToDate` | zaten güncel |
| `prompt.rating.partial` | Puan kısmen kaydedildi |
| `prompt.rewatch.partial` | Tekrar izleme kısmen kaydedildi |
| `prompt.rewatch.message` | Listende zaten tamamlandı: ilerlemen {progress}. bölümden yeniden başlıyor. |
| `toast.line.both` | AniList ve MyAnimeList |
| `prompt.rating.title` | Seri tamamlandı! Puanın kaç? |

## 2026-11-08 · Remaining time per series

New value at the end of each « My series » row: the approximate time left to watch the released episodes (`watching.remaining.short`, units from `time.countdown.*`), its screen-reader sentence (`watching.remaining.spoken`, unit written in full by the browser) and the tooltip detail, finished series (`watching.remaining.detail_*`) or airing series counting released episodes only (`watching.remaining.detailAiring_*`). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.remaining.detailAiring_one` | İzlenecek {count} yayınlanmış bölüm × {duration} |
| `watching.remaining.detailAiring_other` | İzlenecek {count} yayınlanmış bölüm × {duration} |
| `watching.remaining.detail_one` | {count} bölüm × {duration} |
| `watching.remaining.detail_other` | {count} bölüm × {duration} |
| `watching.remaining.short` | ≈ {duration} |
| `watching.remaining.spoken` | Bitirmek için yaklaşık {duration} |

## 2026-11-08 · Time-left sort

New « My series » sort option ordering by the time left to catch up (`watching.sort.time`, its screen-reader fragment `watching.sortAria.time`), next to « Episodes left ». Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.sort.time` | Kalan süre |
| `watching.sortAria.time` | kalan süreye göre |

## 2026-11-08 · Remaining time total

New line under the « My series » heading: the total time left to catch up on the series that show a remaining-time value, and how many they are (`watching.remaining.total_*`, plural on the count). `{duration}` already carries the « about » prefix of `watching.remaining.short`, so the sentence adds none. « Yetişmek için » (to catch up) before the duration; no plural after a number (« 5 seri »). Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.remaining.total_one` | Yetişmek için {duration} · {count} seri |
| `watching.remaining.total_other` | Yetişmek için {duration} · {count} seri |

## 2026-11-08 · Dormant series setting

New Settings › Display row (`settings.dormant.*`): the threshold after which a « Watching » series with no episode watched is grouped at the bottom of My series. The help quotes this language's `page.status.CURRENT` and `watching.mySeries`; `{days}` is always 30, 60 or 90. The label doubles as the name of the future « dormant » group. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `settings.dormant.label` | Uyuyan seriler |
| `settings.dormant.help` | “İzleniyor” durumundaki ve bu süredir hiç bölüm izlenmemiş seriler Serilerim’in en altında toplanır. |
| `settings.dormant.days` | {days} gün |
| `settings.dormant.never` | Asla |

## 2026-11-08 · Dormant group in My series

New « Dormant » group at the bottom of popup › My series (`watching.dormant.*`): its header subtitle, the second line of a dormant row (`{ago}` comes from `Intl.RelativeTimeFormat`), the Pause / Drop / Keep buttons and their screen-reader labels, « Put all on hold » with its inline confirmation, the result banners and their Undo button, and the threshold link. The group name reuses `settings.dormant.label`; the confirmations reuse `watching.confirm.*`. Terms follow this language's term sheet and its `watching.status.*`, `inline.status.*`, `page.status.CURRENT` and `watching.mySeries`; `{days}` is always 30, 60 or 90. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.dormant.drop` | Bırak |
| `watching.dormant.dropAria` | Bırak: {title} |
| `watching.dormant.dropped` | {title}: bırakıldı |
| `watching.dormant.keep` | Tut |
| `watching.dormant.keepAria` | Serilerim’de tut: {title} |
| `watching.dormant.pause` | Beklet |
| `watching.dormant.pauseAll` | Tümünü beklet |
| `watching.dormant.pauseAllConfirm_one` | {count} seri beklemeye alınsın mı? |
| `watching.dormant.pauseAllConfirm_other` | {count} seri beklemeye alınsın mı? |
| `watching.dormant.pauseAllDetail` | {services} üzerinde. Hemen ardından geri alabilirsin. |
| `watching.dormant.pauseAria` | Beklemeye al: {title} |
| `watching.dormant.paused` | {title}: beklemeye alındı |
| `watching.dormant.pausedMany_one` | {count} seri beklemeye alındı |
| `watching.dormant.pausedMany_other` | {count} seri beklemeye alındı |
| `watching.dormant.restored` | {title}: yeniden “İzleniyor” |
| `watching.dormant.restoredMany_one` | {count} seri yeniden “İzleniyor” |
| `watching.dormant.restoredMany_other` | {count} seri yeniden “İzleniyor” |
| `watching.dormant.seen` | {ago} izlendi |
| `watching.dormant.subtitle` | {days} günden uzun süredir izlenmedi |
| `watching.dormant.threshold` | Eşik: {days} gün |
| `watching.dormant.undo` | Geri al |

## 2026-11-08 · Friends on AniList

New « Friends on AniList » block of the popup › On this page card and the side panel › Now playing (`friends.*`): the summary button of Your list (« 7 friends · ★ 8.6 »), the section title, the comparison band (friends’ average, your rating), the third-person statuses of a friend’s row, « Show N more », « See all on AniList », the privacy line, « Unavailable » (with `common.retry`) and the screen-reader labels. The progress reuses `watching.heroProgress`, the new-tab suffix `panel.nowPlaying.newTab`. Statuses take the third-person past / present of the verb (*İzliyor*, *İzleyecek*, *Tamamladı*, *Bıraktı*, *Tekrar izliyor*) instead of the passive list names of `page.status.*`; On hold keeps *Beklemede*. Terms recorded in this language’s term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `friends.allOnAniList` | Tümünü AniList’te gör |
| `friends.average` | Arkadaş ortalaması |
| `friends.averageAria` | Arkadaş ortalaması: 10 üzerinden {score} |
| `friends.listAria` | Bu seriyi listesine ekleyen arkadaşlar |
| `friends.loading` | Arkadaşlar yükleniyor |
| `friends.more_one` | {count} tane daha göster |
| `friends.more_other` | {count} tane daha göster |
| `friends.noScore` | Puan yok |
| `friends.privacy` | Takip ettiğin kişilerin herkese açık listeleri. Hiçbir şey saklanmaz. |
| `friends.profileAria` | {name} adlı kullanıcının AniList profili |
| `friends.scoreAria` | Puan: 10 üzerinden {score} |
| `friends.status.COMPLETED` | Tamamladı |
| `friends.status.CURRENT` | İzliyor |
| `friends.status.DROPPED` | Bıraktı |
| `friends.status.PAUSED` | Beklemede |
| `friends.status.PLANNING` | İzleyecek |
| `friends.status.REPEATING` | Tekrar izliyor |
| `friends.summary_one` | {count} arkadaş |
| `friends.summary_other` | {count} arkadaş |
| `friends.title` | AniList’teki arkadaşlar |
| `friends.unavailable` | Kullanılamıyor |
| `friends.yourScore` | Puanın |

## 2026-11-09 · Airing status sort

New « My series » sort option grouping the series by the airing status of the anime (`watching.sort.status`, its screen-reader fragment `watching.sortAria.status`), with one heading per group, shown in capitals and followed by « · N » (`watching.statusGroup.*`: airing, upcoming, finished, on hiatus or cancelled, unknown status). The headings reuse the airing-status words of `page.airing.*`. Terms recorded in this language’s term sheet. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.sort.status` | Yayın durumu |
| `watching.sortAria.status` | yayın durumuna göre |
| `watching.statusGroup.airing` | Yayında |
| `watching.statusGroup.upcoming` | Yakında |
| `watching.statusGroup.finished` | Yayını bitti |
| `watching.statusGroup.stopped` | Ara verildi veya iptal edildi |
| `watching.statusGroup.unknown` | Durum bilinmiyor |

## 2026-11-09 · Friends in the details button

The « Details » button of the popup › On this page card now also names the friends section it opens (owner’s request): « arkadaşlar » added at the end of the list, the word of `friends.title`, same separators as before. Too long for the card, the label truncates with « … » and shows its full text in a tooltip. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `page.details` | Ayrıntılar: sezon, puan, yorum, arkadaşlar |

## 2026-11-09 · Dormant series: failed series counted

New suffix of the result banner after « Put all on hold » / « Undo » when a series failed as a whole or was not sent (rate limit reached, account changed): « {text} · N failed », instead of showing only the done part in a warning tone. **seri** (as in `pausedMany`) + *başarısız*, the word of `inline.partial`; ` · ` separator as in `inline.partial`; neutral wording, the same text follows a pause and an undo. Not yet reviewed by a native speaker.

| Key | Text |
|---|---|
| `watching.dormant.partial_one` | {text} · {count} seri başarısız |
| `watching.dormant.partial_other` | {text} · {count} seri başarısız |

- 2026-11-09, `bugfix/blocked-notifications`: added `airing.skip.blocked` « bildirimler tarayıcı tarafından engellendi — tarayıcı ayarlarından SyncKai'ye izin ver » (term sheet wording for notifications kept).
- 2026-11-09, feature/sequel-alerts: added the sequel alert texts (sequel.*, agenda.view.*, agenda.announced.empty, settings.section.sequels, settings.sequels.*, nav.activityNewSequels).
- 2026-11-09, feature/watch-order: added the watch order texts (panel.order.*).
- 2026-11-09, feature/recommendations: added the recommendation texts (reco.*, panel.tab.discover, panel.similar.*, settings.reco.*) and the AniList genres (genre.*).
- 2026-11-10, feature/recommendations: added `reco.becauseWatched`, `reco.announceWatched` and `reco.announceCold` (suggestion drawn from a completed but unscored series; cold-start announcement), wording and register as `reco.because` / `reco.announce`.
- 2026-11-11, feature/watching-refresh: added `watching.refresh` « Listeyi yenile » (verb of `panel.nowPlaying.refresh` + the term sheet's word for « list »).
- 2026-11-11, feature/rail-sections: added `nav.stats` « İstatistikler » (short for « statistics »; rail label and screen title, ≤ 14 characters).
- 2026-11-11, feature/rail-sections: added the « For you » popup texts: `reco.basedOnScores` « Puanlarına göre » (subtitle, register of `reco.because`), `reco.more` « Daha fazla fikir » (replaces `reco.morePanel`, removed), `reco.filter.format` « Format » (group name, distinct from the genres group), `reco.filter.series` « Diziler » / `reco.filter.movies` « Filmler » (format words of `match.signal.format`, `review.format.movie`), `reco.filter.clear` « Filtreyi kaldır » (same word for « filter » as `compare.filter.aria`).
- 2026-11-11, feature/rail-sections: added the popup Stats screen texts: `stats.activity` « SyncKai etkinliği » (activity word of `nav.activity`), `stats.period.*` « 7 g » / « 30 g » / « 12 ay » (day unit of `accountMenu.stats.daysValue`; the « All » option reuses `compare.filter.all`), `stats.since` « {date} tarihinden beri », `stats.activity.empty` « Bu dönemde eşitlenen bölüm yok », `stats.allTime` « Başından beri », `stats.statuses` « Durumlar », `stats.meanScore` « Ortalama puan » / `stats.scores` « Puanlar » (the term sheet's word for « score »), `stats.formats` « Formatlar », `stats.studios` « Stüdyolar », `stats.decades` « On yıllar », `stats.decade` « {decade}’ler », `stats.rewatched` « {count} tekrar izleme » (the term sheet's word for « rewatch »), and the accessible names `stats.period` « Dönem », `stats.service` « Gösterilen hizmet ».
- 2026-11-11, feature/rail-sections: split the « All » of `compare.filter.all` (agreed with « differences ») in two keys: `reco.filter.all` « Tümü » (genre chip and format choice of the For you screen, agrees with genres / formats) and `stats.period.all` « Tümü » (whole-history option of the Stats period control, a period of time); `compare.filter.all` is unchanged.
- 2026-11-11, feature/announced-calendar: added `sequel.listedAs` « Listende · {status} » (Agenda › Announced, a series of the user's list; « your list » worded as in `sequel.inList`, status from `page.status.*`).
- 2026-11-12, bugfix/reco-card: label in name (WCAG 2.5.3): `reco.dismissAria` « İlgilenmiyorum: {title} » now starts with the visible `reco.dismiss`, then the title after the colon.
- 2026-11-13, hotfix/netflix-history-page: reworded `crImport.netflix.rule`, `crImport.netflix.keepTab` and `crImport.read.error.netflixLoggedOut`: Netflix moved its history page (/viewingactivity → /settings/viewed, new title), so the page is now described generically (« izleme geçmişi sayfası ») instead of quoting Netflix's former page name; the « Show more » label is unchanged.
- 2026-11-13, bugfix/backup-and-import: added `import.keptMissing` « Dosyada olmayan veriler (eski sürüm) olduğu gibi kalır. » (Backup page note: sections missing from an older file are kept; « data » and « file » worded as in `import.failed` and `import.includeSettingsMissing`).
- 2026-11-13, chore/audit-2026-11-tooling: removed seven keys no screen used any more (`panel.nowPlaying.relation.*`, `sequel.source`, `watching.minusOne`); nothing shown changes, and `src/i18n/unused-keys.test.ts` now fails on any key the code no longer cites.
- 2026-12-08, bugfix/netflix-import-visible: reworded `crImport.netflix.keepTab` (tab open AND visible, both windows side by side); added `crImport.netflix.hidden` « Netflix arka planda: Okuma yavaşladı. » (notice while the hidden Netflix tab slows the reading down) and its button `crImport.netflix.sideBySide` « Yan yana göster »; terms added to the term sheet.
- 2026-12-08, feature/netflix-csv-import: added the Netflix history file choice: `crImport.netflix.fromFile` « Dosyadan » (recommended option) and `crImport.netflix.fromPage` « Sayfayı oku », `crImport.netflix.fileHelp` « Netflix'teki izleme geçmişi sayfasında “Tümünü indir” düğmesine tıkla, ardından dosyayı burada seç. » (Netflix's « Tümünü indir » label from its Help Center), `crImport.netflix.chooseFile` « Dosyayı seç », `crImport.netflix.wrongFile` « Bu, Netflix izleme geçmişi dosyası (NetflixViewingHistory.csv) değil. » and `crImport.netflix.unlinked_*` (other: « AniList'te Netflix bağlantısı olmayan {count} seri var: “Sayfayı oku” onları bulur. »); terms added to the term sheet.
- 2026-12-08, feature/import-optimization: added `crImport.netflix.eta` « {duration} kaldı » (muted estimated time left after the Netflix titles / series progress line; {duration} is « ≈ 5 min » from `watching.remaining.short` and `time.countdown.minutes`, or « < 1 min »).
- 2026-12-10, feature/import-rate-note: added `crImport.netflix.rateNote` « AniList dakikadaki arama sayısını sınırlar: Uzun bir geçmiş birkaç dakika sürebilir. » (muted hint at the bottom of the Netflix reading card, every phase, page and file paths: AniList limits searches per minute, so a long history can take several minutes).
- 2026-12-26, bugfix/patch-2.6.1: `extDescription` (`messages.json`) now names the five platforms, « Crunchyroll, ADN, Netflix, Disney+ ve Prime Video üzerinde izlediğin animeleri AniList ve MyAnimeList ile otomatik olarak eşitler. » (130 characters, limit 132); it is the first line of the Chrome Web Store page.
