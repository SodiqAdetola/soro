# Soro screen layouts (reference mockups)

These describe the approved mockups, with notes on what is built. They are a **non-binding** layout reference (constitution Principle X; spec FR-078): a layout may change without a spec amendment, but must stay within the design system, and the change must update this file so it stays current. **Built** notes record how each screen is built today (Phase 3B, T222); **Not yet** notes record what waits for a later feature.

Follow the layout, hierarchy and states; take every colour, font, size and radius from `tokens.json` via the theme (never the hex values a mockup was drawn with). Copy comes from locale files; the wording here is the intended English copy. Yoruba examples are placeholders until native review.

Global rules for every screen:
- Phone frame 390×844 reference. Top content starts below the safe-area top inset; bottom controls sit above the home-indicator inset.
- Side margins `space-5`. One primary action per screen, full width at the bottom.
- Exercise screens share a lesson header: close button (48×48, `text-muted` X), progress track (flex 1, `size-progress`, `accent` fill on `surface-sunken`), and a text count ("3 of 12").
- Exercise screens share a bottom bar: hairline `border` on top, padding `space-4` sides, primary button 52 tall.
- Navigation (README "Navigation"): top-level screens (Course, Settings) show the `TabBar`; every pushed screen (Account and its sub-screens, Downloads, settings sub-pages) has a `ScreenHeader` with a back button; lessons are modal with only the close button.
- **Built** (T229, 2026-11-29): the Learn (course) and Settings tabs sit in a `(tabs)` group with the `TabBar` (Lucide book-open and settings icons with their labels; the active tab a `primary-subtle` pill), which pads the home-indicator inset, so tab screens leave their bottom edge to it. Downloads and the account screens are pushed over the tabs on the native stack, so the tab bar is hidden there, the iOS swipe-back gesture and the Android back button work, and each has a `ScreenHeader` with Back ("Back", `link`, chevron). The header shows the screen title (Downloads, Account) unless the page opens with its own `display-l` heading (the account method, email-code, sign-out and delete screens), so there are never two headings. A pushed screen opened with nothing beneath it goes back to the course. Lessons and the completion screen open as full-screen modals with no swipe gesture; closing returns to the course beneath (progress is saved after every answer, so nothing is lost). Every route file is classified in `src/navigation/routes.ts`, and a test checks that every pushed route renders a back control.
- **Built** (T204): an exercise that introduces a learning item, or the first one that practises an item the learner has not met, shows a `NewItem` card per item (the "New" chip, the form and its meaning) between the lesson header and the exercise.
- **Built**: every screen sits in `Screen`, which pads the safe-area insets. The lesson header and the bottom bar (`BottomBar`, primary button at `size-touch`, 48) are shared. The bottom bar and the feedback sheet run their ground under the home indicator and pad their content by the inset. Both themes are supported throughout.

## 1. Course path (home)
- Top bar: course switcher pill on the left ("Yorùbá" + chevron, `surface`, `border-strong`, pill radius), "Soro" wordmark in `display` centred, downloads icon button on the right.
- Unit card: `brand-field` ground, `radius-l`, padding `space-5`. Adire dot pattern (`brand-pattern` discs) bleeding off the top-right corner. Eyebrow "Unit 1 · Lesson 2 of 6" (`label`, `on-brand-muted`), title "Greetings" (`display-l`, light text), subtitle (`body-s`, `on-brand-muted`), then a thin progress bar (brass fill) with "1 of 6 done".
- Path: lesson nodes centred, zig-zagging (offsets up to ±110). Completed = `celebrate` with check; current = `primary`, 72px, double ring, with a "Start" speech bubble above it (`surface`, `border-strong`, `link` text); locked = `surface-sunken` with lock icon; the unit's last node is a review trophy (locked until the unit is done).
- Bottom tab bar: Learn (active: `primary-subtle` pill) and Settings. `surface` ground, hairline top border.
- **Built**: a top bar with the screen title (`display-l`) and a Downloads icon button (T081) that pushes the downloads screen; Settings is the second tab (T229). One unit card per unit on `brand-field`, with "Unit N" (`display-l`, `on-brand`) and "N of M done" (`body-s`, `on-brand-muted`). Lesson nodes (`size-node`, 64) zig-zag by stepping to the end, centre and start (logical margins, so the path mirrors in RTL). States: completed (`celebrate`, check), current (`primary`, ring), available (`surface`), locked or not downloaded (`surface-sunken`, lock). Each node has its caption "Lesson N" and says its state in words to screen readers.
- **Built** (T205): sections appear in order, each under a `SectionHeader` (level chip such as "A1" and the level name, from locale keys). Unit numbers run across the course. The unit card's subtitle is the unit's can-do goal (base-language content, read in the base language; hidden if withdrawn), then "N of M done", then a Tips action (lightbulb and "Tips") when the unit has Tips. With no lesson of the unit downloaded, the action is disabled and reads "Download a lesson to read the Tips". It opens the Tip sheet (screen 10).
- **Built** (decided 2026-11-29): a completed lesson whose download was deleted keeps the completed node (`celebrate` with a check) and gets a small "Not downloaded" badge under its caption: a `surface-sunken` pill with a download icon and the words in `label`, `text-muted`. Screen readers hear "Lesson 1, Completed, not downloaded" (the badge itself is hidden from them). It stays pressable and opens the lesson's "needs download" screen, which leads to Downloads. A lesson that was never completed and is not downloaded keeps the locked look ("Lesson 2, Not downloaded").
- **Built** (T229): the bottom tab bar, with Learn active.
- **Not yet**: the course switcher, the adire dot pattern on the unit card, the eyebrow copy, the brass progress bar, the "Start" bubble and the review trophy node.

## 2. Exercise: word bank (base → target)
- Title "Write this in Yorùbá" (`title`).
- Prompt row: a 56px circular `brand-field` badge with the dot motif (no mascot), beside a speech bubble (`surface`, `border`, corner radius 4/18/18/18) holding the English prompt.
- Answer area: two ruled lines (`border` hairlines, 60 tall). Placed tiles sit on the first line; the most recently placed tile shows the selected state.
- Word bank below, centred, wrapping, gap 8. Used tiles leave a same-size `surface-sunken` ghost.
- Bottom bar: Check (disabled until at least one tile is placed).
- **Built**: the instruction in `title`, the prompt (target text in `target-l`, base-language text in `title`), one ruled answer line (64 tall), and the bank with ghosts. The most recently placed tile shows the selected state.
- **Not yet**: the brand badge and speech bubble around the prompt, and the second ruled line.

## 3. Exercise: multiple choice
- Optional "New word" chip (`accent-subtle` ground, `accent-text`), then the question in `title` ("Which one means “friend”?").
- Three stacked options, 72 tall, each with a number key box, target text in `target-tile` (20px). The chosen one shows the selected state before Check.
- Bottom bar: Check.
- **Built**: options are `ChoiceOption`s (64 tall, number key, `target-tile` text at 18; base-language options in `body`). Choose translation, select the missing word, match a picture (the picture replaces the text) and match pairs all use them.
- **Built** (T204): items met for the first time are marked by a `NewItem` card above the exercise (global rules), in place of the "New word" chip.

## 4. Exercise: listen and repeat (speaking)
- Title "Say this phrase".
- Card (`surface`, `radius-l`, `shadow-raised` in light): play and slow-play buttons (slow shows its rate, "0.65×" at the default audio speed), the phrase in `target-hero`, the gloss in `body-s` muted, and a live status line ("2 of 4 words heard" with a check icon in `correct`).
- Per-word state inside the phrase: recognised words in `correct` with a thick underline; not-yet-heard words in `text`; upcoming words in `text-muted`. Never colour alone: the underline and the status line carry it too.
- Centre: a 112px microphone button. Idle = `primary`; listening = `accent` with a soft double ring and the label "Listening…".
- Bottom bar: text button "Can’t speak now" (`link`), no primary button (the attempt is judged automatically).
- **Built** (T118; differs from the mockup): the instruction in `title` ("Say this phrase"), the listen card (play and slow play), the phrase in `target-hero`, then the `MicButton` centred below it with its state in words ("Tap to speak", "Listening… tap to stop", "Checking…"). Tap to start, tap again to stop. There is **no live per-word status while speaking**: the speech sources return a result only when the attempt is checked, so per-word states appear afterwards, in the feedback sheet's WordResults ("3 of 4 words recognised", then one row per word). Bottom bar: "Can't listen now" and "Can't speak now" ghost buttons, no Check. Read aloud ("Read this aloud"), say the translation ("Say the translation") and reply ("Reply out loud") share the layout; only listen and repeat and reply have the listen card.

## 5. Feedback: accepted with differences (typed answer)
- The exercise stays visible above (prompt bubble, the learner's answer in the field).
- Bottom sheet, `correct-subtle`, top corners `radius-l`: verdict "Correct" with the check icon (`correct`); the gentle note "Written with its marks:" (T293; an accepted answer is never shown as a mistake); the correct form in `target-hero` with each differing character underlined; a list with one line per dimension ("Underdot: missing under the 1st and 2nd vowels", "Tone: missing low tone on the 2nd vowel"); Continue in `primary`.
- Correct uses the same sheet in `correct-subtle` with just the verdict and Continue (in `correct`). Incorrect is screen 9.
- **Built**: one sheet for all three outcomes (`correct-subtle`, `accepted-subtle`, `incorrect-subtle`; top corners `radius-l`). It shows the verdict with its icon in `title` ("Correct", "Not quite"; an answer accepted with mark differences is "Correct" on the `correct-subtle` sheet with the label "Written with its marks:", T293; only a base-language typo says "Correct, but check the spelling" on `accepted-subtle`), the label "Correct answer", the correct form in `target-l` (not `target-hero`, matching bundle.css `.so-feedback__form`), affected words underlined with a triangle and affected characters double-underlined, one heading per dimension with a line per difference (`body-s`), and Continue (`correct` fill when correct or accepted with mark differences, `primary` for a typo, `incorrect` when not). Typed answers use `AnswerField`.

## 6. Lesson complete
- Centred medallion: a `brand-field` disc ringed with dots, a `celebrate` brass centre with a check.
- "Lesson complete" (`display-xl`), the lesson's phrase in Yoruba (`accent-text`), and a one-line outcome ("You can now greet someone in the morning.").
- Two stat cards side by side: Accuracy ("11 of 12", `correct`) and New words ("4", `accent-text`). No XP, streaks or hearts.
- An unlock notice (`primary-subtle`): "Lesson 3 unlocked: Ẹ ṣé (thank you)".
- Bottom: Continue (returns to the course path).
- **Built**: the medallion (`brand-field` disc with a dotted `brand-pattern` ring and a `celebrate` centre with a check), easing in over `motion-celebrate` with no bounce, skipped with Reduce Motion; "Lesson complete" in `display-xl`; the exercise count and whether the next lesson unlocked. At the bottom: next lesson (primary, when it is downloaded), replay (secondary) and back to the course (ghost).
- **Built** (T232, decided 2026-11-29): when the learner is invited to create an account (T096), the invitation is an `InfoCard` on `surface` (`title`, `text-muted` body, the "at risk" line in `text` where a reinstall would lose progress) with a `primary` "Create an account" button and a "Not now" text button, the same as the settings call to action. The medallion is the only `brand-field` element on this screen.
- **Not yet**: the phrase, the outcome line, the stat cards and the unlock notice.

## 7. Settings
- Title "Settings" (`display-l`).
- Appearance: a segmented control System / Light / Dark (`surface-sunken` track, selected segment `surface` with a light shadow).
- Lessons: one grouped card with switches for Listening exercises ("Type or tap what you hear"), Speaking exercises ("Uses your microphone") and Download on Wi-Fi only ("Saves your mobile data").
- Account: a `SettingsGroup` on `surface` (not `brand-field`). For anonymous learners it holds the call to action "Keep your progress safe" / "Create an account to learn on any device." with a `primary` Create account button, and below the groups a destructive text button "Delete my data" in `incorrect`. For signed-in learners, a row with their email that opens the Account screen (Sign out, Delete account); they are never shown "Delete my data", and "Delete account" on the Account screen is their only way to delete.
- Lessons group: rows with chevrons for Downloads, and switches for Listening, Speaking and Download on Wi-Fi only. Each pushed screen has a `ScreenHeader` with Back.
- Bottom tab bar with Settings active.
- **Built** (T230, 2026-11-29): the Settings tab. The title in `display-l`, then one `SettingsGroup` per section, `space-6` apart: a `label` title in `text-muted` over a `surface` card (`radius-l`, `border` hairline) with hairlines between rows. Rows are at least 64 tall, with the label in `body` and a subtitle in `body-s` `text-muted`; a row that pushes a screen is one button ending in a chevron, and a switch row lets the switch carry the label for screen readers.
  - Appearance: the System / Light / Dark `SegmentedControl`.
  - Lessons: a Downloads row ("Lessons saved on this phone", chevron) that pushes the downloads screen, and the "Download on Wi-Fi only" switch ("Saves your mobile data", off by default).
  - Account, anonymous: a call to action on `surface` with the invitation wording (`invite.teen.*` for 13–17s), a `primary` "Create an account" button and an "I already have an account" ghost button. Below all the groups, "Delete my data" as a destructive text button (`incorrect`, transparent).
  - Account, signed in: a row "Signed in as …" with a chevron that pushes the Account screen: a `ScreenHeader` titled "Account", a group with the email and a Sign out row (chevron, pushes the confirmation), then "Delete account" as a destructive text button. Settings shows a signed-in learner no "Delete my data" (decided 2026-11-29): "Delete account" on the Account screen is the only deletion action they see.
  - The account sub-screens (`app/account/`: methods, email code, sign out, delete) have a `ScreenHeader` with Back and keep the age screen's page layout: a `display-l` title, `text-muted` body, `TextField`s and full-width buttons. Finishing sign-up or sign-in returns to Settings; signing out returns to the course.
- **Built** (T109): the "Listening exercises" switch ("Type or tap what you hear", on by default) and the "I can't use audio" switch ("Shows a text version of listening exercises", off by default; decided 2026-11-29) in the Lessons group, between Downloads and "Download on Wi-Fi only".
- **Built** (T118): the "Speaking exercises" switch ("Say your answers out loud", on by default) after "I can't use audio". While microphone consent is given, a "Microphone consent" row follows it ("Given. Withdraw it and we'll ask again before your next speaking exercise.") with a ghost "Withdraw microphone consent" button; withdrawing is announced and the row goes. Consent is never granted from Settings: only the consent card before a speaking exercise grants it (FR-024).

## 8. Course path (dark)
Same as screen 1 in the dark theme: the page is a deep slate with a faint indigo cast (`night-900`), `brand-field` becomes the deepest indigo, nodes and surfaces step up from `night-900`, locked nodes use a visible `night-800` fill, and the current node's fill lightens with dark text on it.

## 9. Feedback: not quite (dark, word bank)
- Above: the prompt and the learner's tiles; the wrong tile is outlined in `incorrect`.
- Sheet in `incorrect-subtle`: verdict "Not quite" with an X icon, label "Correct answer", the correct form in `target-hero` with the differing word underlined, then the explanation ("Word: you chose “ọmọ”, which means “child”."), and a "Got it" button in `incorrect` fill with dark text.

## 10. Tip sheet (Phase 3A, T206; not from a mockup)
- A bottom sheet (`TipSheet`) on `surface` with `radius-l` top corners, rising like the feedback sheet (cross-fade with Reduce Motion). Header: "Tips" (`title`) and a close button at the end. Each Tip: its title (`body-strong`), explanation paragraphs (`body`), and examples in `surface-sunken` cards in `target-body`. "Got it" (primary, full width) at the bottom; its ground runs under the home indicator.
- **Built**: shown before the first exercise the first time any lesson of a unit with a unit-start Tip is started (then recorded in `tips_seen`), from the lesson header's Tips button (lightbulb, next to the progress bar), and from the course screen's Tips action. Tips with a withdrawn item are hidden; with none left, the Tips button and action are not shown. It is dismissed in place, never pushed.
- **Built** (decided 2026-11-29): an example with audio has a play button (`play` icon in `link`, "Play the example") at its end, in the lesson and from the course screen. It plays through the audio service, one clip at a time, from the start on every press.

## 11. Downloads (Phase 4, T081; not from a mockup)
- A pushed screen: a `ScreenHeader` with Back and the title "Downloads" (T229), then a `text-muted` line saying downloaded lessons work offline and deleting keeps progress. Reached from the course's Downloads button and from the Downloads row in Settings.
- One card per lesson on `surface` (`radius-l`, raised shadow), in course order: "Unit N · Lesson M" (`body-strong`) and the size (`text-muted`, "1.3 MB").
  - Downloaded: a check-circle icon and "Available offline" in `correct` (words, never colour alone), then a secondary "Delete download" button with a trash icon.
  - Not downloaded, online: a primary "Download (1.3 MB)" button with a download icon; while it runs, a `ProgressBar`.
  - Not downloaded, offline or no backend yet: "Connect to the internet to download this lesson." in `text-muted`.
  - A failed or blocked download: an alert icon and the reason in words (Wi-Fi only, offline, storage, verification, stopped); announced politely.
- **Settings**: the "Download on Wi-Fi only" switch is in the Lessons group (off by default).
- **Not yet**: downloading a whole unit at once, and storage totals.

- **Built** (T296): deleting a lesson of a completed unit asks first, in place on its card: "Reviews use this lesson. If you delete it, they leave it out until you download it again.", then a `secondary` "Delete anyway" and a ghost "Keep it". Other lessons delete at once, as before. The app never deletes a download by itself; missing packs of completed units come back quietly in the background, never ones the learner deleted.

## 12. Listening exercises (Phase 6, T108; not from a mockup)
- Type, choose and build what you hear share one layout: the instruction in `title` ("Type what you hear", "Choose what you hear", "Build what you hear from the words below"), the listen card (screens.md 4's play and slow-play buttons, "0.65×" at the default audio speed, on a `surface` card), then the answer: an `AnswerField`, `ChoiceOption`s, or the word bank's answer line and tiles.
- Below the answer, the accessible alternative as a ghost button (FR-032): "Skip this exercise" skips it without penalty. Only while a screen reader is running, or with "I can't use audio" on, an exercise whose alternative is a text version shows "Show as text" instead, which reveals a `surface-sunken` "Text version" card (decided 2026-11-29: the text version is not offered to everyone, so it cannot be used to bypass listening practice).
- Bottom bar: "Can't listen now" (full-width ghost, `link`) above Check. It skips the rest of the lesson's listening (FR-027).
- **Autoplay (Phase 7A, T238; amended 2026-11-30)**: the listen card plays its clip once as the exercise opens, unless a screen reader is running (so it is never talked over), "Autoplay audio" is off, "I can't use audio" is on, or listening is off or skipped. It waits for a Tip sheet over the exercise to close. Play and slow play work as before.


## 13. "Missed earlier" marker (T235; not from a mockup)
- An exercise shown again after an incorrect answer (FR-021) carries a `RetryMarker` at the top of the lesson body, above any NewItem cards and the exercise: a `surface-sunken` pill with a rotate-back icon and "Missed earlier" in `label`, `text-muted`, inset `space-5` like the exercise.
- It is neutral rather than `incorrect` red, and is read by screen readers before the exercise. A first showing has no marker.

## 14. Speaking: consent, speak instead and word results (T118; not from a mockup)
- **Consent**: before the first recording, the speaking exercise's place holds an InfoCard: "Before you speak", what the microphone is for, that the recording is used only to check that answer and is then deleted, never played back, kept or shared, and that consent can be withdrawn in Settings. A `primary` "Allow and continue" and a `secondary` "Not now" (which is "Can't speak now" for the rest of the lesson). The microphone permission is asked for only after "Allow and continue".
- **Speak instead** (FR-009; decided 2026-11-29): typed exercises whose answer is in the target language show a ghost "Speak instead" button (microphone icon) below the answer field whenever the course has a usable speech source and speaking is on, whether or not consent has been given. Tapping it is the learner's own request: without consent, the consent card takes the exercise's place ("Not now" returns to the typed exercise and keeps the button; "Allow and continue" goes on); then the microphone permission is checked, and the `MicButton` opens in the button's place. A denied permission or an unavailable source hides the button for the rest of the lesson, and the learner keeps typing. It is never shown with no speech source, speaking off or skipped, or for base-language answers (the speech source is the target language's).
- **Word results**: the feedback sheet for a spoken answer shows the verdict and the correct form as usual (unrecognised words underlined with the triangle mark), then WordResults: a `bodyStrong` summary ("3 of 4 words recognised") and one row per expected word: check icon or open circle, the word in `target-tile` (a thick `correct` underline when recognised), and "Recognised" or "Not recognised" in `label`. There is no per-dimension text: tone is never scored.

## 15. Audio on every exercise screen (Phase 7A, T238 to T242; not from a mockup)
- **Prompt play control**: every exercise whose prompt is target-language text with a clip shows a normal SpeakerButton ("Play", `primary`, `size-touch`) at the start of the prompt, `space-3` from the text. It applies to choose the translation, match the picture, type the translation, word bank and read aloud prompts in Yorùbá. A sentence with a blank (select or type the missing word) has no clip and no play control. Listening and listen-and-repeat exercises keep their listen card (12, 4) instead.
- **Autoplay**: the prompt plays once as the exercise opens, under the same rules as the listen card (12): never with a screen reader running, "Autoplay audio" off, "I can't use audio" on, or listening off or skipped, and never under a Tip sheet. It stops when the exercise changes or the lesson closes.
- **Tiles and options**: Yorùbá word-bank tiles and answer options show a small speaker icon after the word (16px, `text-muted`). The tap that places, removes or selects them also plays them; one clip plays at a time. With "I can't use audio" on there is no icon and nothing plays.
- **Word hints**: in a Yorùbá prompt sentence, each word that is a learning item of the lesson has a dotted `border-strong` underline. Tapping it plays the word and opens a WordHint under the sentence, its pointer towards the word, with the meaning and a close button. Tapping another word moves it; tapping anywhere else, or close, dismisses it. A word whose meaning or form is the answer being tested has no hint. Screen readers read each hinted word as a button, "word, meaning".
- **Settings → Lessons**: "Autoplay audio" (on by default, synced) sits after "Listening exercises" (7).
- **Audio speed** (T304; FR-107): directly after "Autoplay audio", the label "Audio speed", "How fast words and sentences play" in `body-s` `text-muted`, and a SegmentedControl: "0.75×", "0.9×" (default), "1×". Screen readers hear "0.75 times, slower", "0.9 times, slightly slower" and "1 times, as recorded". Every clip plays at the chosen speed with its pitch unchanged; the slow-play button shows its own rate: 0.55×, 0.65× or 0.7×. Hidden, like "Listening exercises", when no installed course has audio.

## 16. Course path: unit header, review nodes and score (Phase 8e, T274; not from a mockup)
- Top bar: the title, then the `ScoreChip` ("Score 25 · A1") under it at the start; the Downloads button stays at the end. The chip opens a short explanation sheet.
- Each unit card: "Unit N", the can-do goal, the scenario (map-pin icon), "N of M done" (counting core lessons and the review node), then **Guidebook** (or Tips for a unit with Tips but no key phrases).
- Each unit's path ends with its **review node** ("Unit review", rotate-ccw icon); it unlocks after the unit's last lesson.
- After the section's last unit, a hairline and the **section review node** ("Section review", layers icon, 72px), centred. Completing it unlocks the next section.
- Every section after the first opens with the **jump-ahead entry** card under its level header, while an earlier unit is incomplete.

- **Built** (T276): each unit's last node is its review node ("Unit review", rotate icon; lesson numbers count core lessons only), and after the section's last unit a hairline and the 72px section review node ("Section review", layers icon). The completion screen of either is titled "Review complete". Not yet: the score chip (T285) and the jump-ahead entry (T287).

## 17. Guidebook sheet (T274; not from a mockup)
- The Tip sheet's frame: close button, "Unit N" eyebrow, "Guidebook" title.
- "Key phrases": one row per phrase: play button, form (`target-body`), meaning (`text-muted`). Then "Tips": each Tip as in screen 10. "Got it" at the bottom. Scrolls when long; the button stays above the home indicator.
- **Built** (T275): the guidebook is the Tip sheet with a "Unit N" eyebrow, the "Guidebook" title and the key phrases first. It opens from the unit card's Guidebook action and from the lesson header's button (book icon, "Guidebook") in any lesson of a unit with key phrases; a unit-start Tip still opens by itself as a plain Tip. A unit with Tips but no key phrases keeps the Tips action. The unit card shows the scenario under the can-do goal, after a map-pin icon.

## 18. Review and section review lessons (T274; not from a mockup)
- The usual lesson screen. Exercises from earlier units look like any other; "Missed earlier" works as in a lesson. The header count is "3 of 10" (or "of 20" for a section review).
- Completion: the lesson-complete screen, titled "Review complete". After a section review node, the **milestone card** sits under the medallion in place of the unlock notice, then "Continue".

## 19. Jump-ahead test and result (T274; not from a mockup)
- The lesson screen, with "Jump-ahead test" in the header where Tips would be, no hints or markers. Questions answered wrong move on.
- Result (`.so-result`): icon disc, `display-l` title, body, then the list of units marked complete (passed only), then the buttons, as in README "Jump-ahead test and result". No medallion, no milestone cards.

## 20. Report a problem (T274; not from a mockup)
- "Report a problem" (flag icon and words, a ghost button) sits at the end of the feedback panel after every answer, on every exercise (decided 2026-12-05). It is not in the lesson header.
- The sheet: title, the four reasons, "What will be sent", the note that a report can't be linked to the learner, "Send report" and "Cancel". At the daily limit: a single InfoCard with Close.
- **Built** (T280): the ghost "Report a problem" (flag icon) sits under Continue in the feedback panel; once a report is saved it is replaced by the `body-s` notice "Report saved. It's sent when you're online." The sheet's reasons are `ChoiceOption`s in interface text; "What will be sent" names the reason, the lesson ID and "Exercise N of M", and the typed answer in `target-body`. Reports are sent by the background sync; the attempt is unchanged.
- **Built** (T285): the `ScoreChip` ("Score 10" and the band chip) sits under the course title, from completions and the outline's spine points and bands, offline; it opens a short explanation sheet. After a section review node the completion screen shows the milestone card (`InfoCard`: "Section complete", the level name, "You can now:" and each unit's can-do goal with a `correct` check, then the score) in place of the unlock notice, once per section (`milestones_seen`); "Continue" dismisses it.
- **Built** (T287): the jump-ahead entry card (dashed `border-strong`, "Already know this?", the question count from the spine, a `secondary` "Take the test") sits under each later section's level header while an earlier unit is incomplete, even when the section is locked. The test runs in the lesson screen with "Jump-ahead test" in the header in place of Tips or Guidebook, no word hints, no "New" or "Missed earlier" markers; a wrong answer moves on. Its result is a modal screen (`lesson/jump-result`): an icon disc, a `display-l` title, the units marked complete on a pass with "Start the section", or the neutral not-passed or no-result text with "Try again" and "Back to the course".
