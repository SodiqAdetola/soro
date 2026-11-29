# Soro screen layouts (reference mockups)

These describe the approved mockups, with notes on what is built. They are a **non-binding** layout reference (constitution Principle X; spec FR-078): a layout may change without a spec amendment, but must stay within the design system, and the change must update this file so it stays current. **Built** notes record how each screen is built today (Phase 3B, T222); **Not yet** notes record what waits for a later feature.

Follow the layout, hierarchy and states; take every colour, font, size and radius from `tokens.json` via the theme (never the hex values a mockup was drawn with). Copy comes from locale files; the wording here is the intended English copy. Yoruba examples are placeholders until native review.

Global rules for every screen:
- Phone frame 390×844 reference. Top content starts below the safe-area top inset; bottom controls sit above the home-indicator inset.
- Side margins `space-5`. One primary action per screen, full width at the bottom.
- Exercise screens share a lesson header: close button (48×48, `text-muted` X), progress track (flex 1, `size-progress`, `accent` fill on `surface-sunken`), and a text count ("3 of 12").
- Exercise screens share a bottom bar: hairline `border` on top, padding `space-4` sides, primary button 52 tall.
- **Built** (T204): an exercise that introduces a learning item, or the first one that practises an item the learner has not met, shows a `NewItem` card per item (the "New" chip, the form and its meaning) between the lesson header and the exercise.
- **Built**: every screen sits in `Screen`, which pads the safe-area insets. The lesson header and the bottom bar (`BottomBar`, primary button at `size-touch`, 48) are shared. The bottom bar and the feedback sheet run their ground under the home indicator and pad their content by the inset. Both themes are supported throughout.

## 1. Course path (home)
- Top bar: course switcher pill on the left ("Yorùbá" + chevron, `surface`, `border-strong`, pill radius), "Soro" wordmark in `display` centred, downloads icon button on the right.
- Unit card: `brand-field` ground, `radius-l`, padding `space-5`. Adire dot pattern (`brand-pattern` discs) bleeding off the top-right corner. Eyebrow "Unit 1 · Lesson 2 of 6" (`label`, `on-brand-muted`), title "Greetings" (`display-l`, light text), subtitle (`body-s`, `on-brand-muted`), then a thin progress bar (brass fill) with "1 of 6 done".
- Path: lesson nodes centred, zig-zagging (offsets up to ±110). Completed = `celebrate` with check; current = `primary`, 72px, double ring, with a "Start" speech bubble above it (`surface`, `border-strong`, `link` text); locked = `surface-sunken` with lock icon; the unit's last node is a review trophy (locked until the unit is done).
- Bottom tab bar: Learn (active: `primary-subtle` pill) and Settings. `surface` ground, hairline top border.
- **Built**: a top bar with the screen title (`display-l`) and a Settings icon button. One unit card per unit on `brand-field`, with "Unit N" (`display-l`, `on-brand`) and "N of M done" (`body-s`, `on-brand-muted`). Lesson nodes (`size-node`, 64) zig-zag by stepping to the end, centre and start (logical margins, so the path mirrors in RTL). States: completed (`celebrate`, check), current (`primary`, ring), available (`surface`), locked or not downloaded (`surface-sunken`, lock). Each node has its caption "Lesson N" and says its state in words to screen readers.
- **Built** (T205): sections appear in order, each under a `SectionHeader` (level chip such as "A1" and the level name, from locale keys). Unit numbers run across the course. The unit card's subtitle is the unit's can-do goal (base-language content, read in the base language; hidden if withdrawn), then "N of M done", then a Tips action (lightbulb and "Tips") when the unit has Tips. With no lesson of the unit downloaded, the action is disabled and reads "Download a lesson to read the Tips". It opens the Tip sheet (below).
- **Built** (T081): a Downloads icon button beside Settings in the top bar opens the downloads screen.
- **Built** (decided 2026-11-29): a completed lesson whose download was deleted keeps the completed node (`celebrate` with a check) and gets a small "Not downloaded" badge under its caption: a `surface-sunken` pill with a download icon and the words in `label`, `text-muted`. Screen readers hear "Lesson 1, Completed, not downloaded" (the badge itself is hidden from them). It stays pressable and opens the lesson's "needs download" screen, which leads to Downloads. A lesson that was never completed and is not downloaded keeps the locked look ("Lesson 2, Not downloaded").
- **Not yet**: the course switcher, the adire dot pattern on the unit card, the eyebrow copy, the brass progress bar, the "Start" bubble, the review trophy node and the tab bar.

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
- **Not yet**: the "New word" chip (Phase 3A, T204).

## 4. Exercise: listen and repeat (speaking)
- Title "Say this phrase".
- Card (`surface`, `radius-l`, `shadow-raised` in light): play and slow-play buttons (slow shows "0.7×"), the phrase in `target-hero`, the gloss in `body-s` muted, and a live status line ("2 of 4 words heard" with a check icon in `correct`).
- Per-word state inside the phrase: recognised words in `correct` with a thick underline; not-yet-heard words in `text`; upcoming words in `text-muted`. Never colour alone: the underline and the status line carry it too.
- Centre: a 112px microphone button. Idle = `primary`; listening = `accent` with a soft double ring and the label "Listening…".
- Bottom bar: text button "Can’t speak now" (`link`), no primary button (the attempt is judged automatically).

## 5. Feedback: accepted with differences (typed answer)
- The exercise stays visible above (prompt bubble, the learner's answer in the field).
- Bottom sheet, `accepted-subtle`, top corners `radius-l`: verdict "Correct, but check the marks" with an alert icon (`accepted`); label "Full spelling"; the correct form in `target-hero` with each differing character underlined; a list with one line per dimension ("Underdot: missing under the 1st and 2nd vowels", "Tone: missing low tone on the 2nd vowel"); Continue in `primary`.
- Correct uses the same sheet in `correct-subtle` with just the verdict and Continue (in `correct`). Incorrect is screen 9.
- **Built**: one sheet for all three outcomes (`correct-subtle`, `accepted-subtle`, `incorrect-subtle`; top corners `radius-l`). It shows the verdict with its icon in `title` ("Correct", "Correct, but check the marks", "Not quite"), the label "Correct answer", the correct form in `target-l` (not `target-hero`, matching bundle.css `.so-feedback__form`), affected words underlined with a triangle and affected characters double-underlined, one heading per dimension with a line per difference (`body-s`), and Continue (`correct` fill when correct, `primary` when accepted, `incorrect` when not). Typed answers use `AnswerField`.

## 6. Lesson complete
- Centred medallion: a `brand-field` disc ringed with dots, a `celebrate` brass centre with a check.
- "Lesson complete" (`display-xl`), the lesson's phrase in Yoruba (`accent-text`), and a one-line outcome ("You can now greet someone in the morning.").
- Two stat cards side by side: Accuracy ("11 of 12", `correct`) and New words ("4", `accent-text`). No XP, streaks or hearts.
- An unlock notice (`primary-subtle`): "Lesson 3 unlocked: Ẹ ṣé (thank you)".
- Bottom: Continue (returns to the course path).
- **Built**: the medallion (`brand-field` disc with a dotted `brand-pattern` ring and a `celebrate` centre with a check), easing in over `motion-celebrate` with no bounce, skipped with Reduce Motion; "Lesson complete" in `display-xl`; the exercise count and whether the next lesson unlocked. At the bottom: next lesson (primary, when it is downloaded), replay (secondary) and back to the course (ghost).
- **Not yet**: the phrase, the outcome line, the stat cards and the unlock notice.

## 7. Settings
- Title "Settings" (`display-l`).
- Appearance: a segmented control System / Light / Dark (`surface-sunken` track, selected segment `surface` with a light shadow).
- Lessons: one grouped card with switches for Listening exercises ("Type or tap what you hear"), Speaking exercises ("Uses your microphone") and Download on Wi-Fi only ("Saves your mobile data").
- Account: for anonymous learners, a `brand-field` card "Keep your progress safe" / "Create an account to learn on any device." with a Create account button; below it a destructive text button "Delete my data" in `incorrect`. (Signed-in learners see their email, Sign out and Delete account instead.)
- Bottom tab bar with Settings active.
- **Built**: the title in `display-l`, and each section as a `title` heading over a `surface` card (`radius-l`, `shadow-raised` in light). Appearance (System / Light / Dark, `SegmentedControl`) is the first section.
- **Built** (T097, 2026-11-29): the Account section, after Downloads. Anonymous: the `brand-field` InfoCard with the invitation wording (`invite.teen.*` for 13–17s), Create an account and "I already have an account" buttons, then "Delete my data" as a ghost button in `incorrect`. Signed in: "Signed in as …", a secondary Sign out button and "Delete account" in `incorrect`. The account screens (`app/account/`: methods, email code, sign out, delete) use the same page layout as the age screen: a `display-l` title, `text-muted` body, `TextField`s and full-width buttons.
- **Not yet**: the Lessons switches (T081, T109, T118) and the tab bar.

## 8. Course path (dark)
Same as screen 1 in the dark theme: `brand-field` becomes the deepest indigo, nodes and surfaces step up from `night-900`, locked nodes use a visible `night-800` fill, and the current node's fill lightens with dark text on it.

## 9. Feedback: not quite (dark, word bank)
- Above: the prompt and the learner's tiles; the wrong tile is outlined in `incorrect`.
- Sheet in `incorrect-subtle`: verdict "Not quite" with an X icon, label "Correct answer", the correct form in `target-hero` with the differing word underlined, then the explanation ("Word: you chose “ọmọ”, which means “child”."), and a "Got it" button in `incorrect` fill with dark text.

## 10. Tip sheet (Phase 3A, T206; not from a mockup)
- A bottom sheet (`TipSheet`) on `surface` with `radius-l` top corners, rising like the feedback sheet (cross-fade with Reduce Motion). Header: "Tips" (`title`) and a close button at the end. Each Tip: its title (`body-strong`), explanation paragraphs (`body`), and examples in `surface-sunken` cards in `target-body`. "Got it" (primary, full width) at the bottom; its ground runs under the home indicator.
- **Built**: shown before the first exercise the first time any lesson of a unit with a unit-start Tip is started (then recorded in `tips_seen`), from the lesson header's Tips button (lightbulb, next to the progress bar), and from the course screen's Tips action. Tips with a withdrawn item are hidden; with none left, the Tips button and action are not shown.
- **Not yet**: the example play button, which appears once the audio service exists (US2, T107).


## 11. Downloads (Phase 4, T081; not from a mockup)
- Top bar: back button and "Downloads" (`display-l`), then a `text-muted` line saying downloaded lessons work offline and deleting keeps progress.
- One card per lesson on `surface` (`radius-l`, raised shadow), in course order: "Unit N · Lesson M" (`body-strong`) and the size (`text-muted`, "1.3 MB").
  - Downloaded: a check-circle icon and "Available offline" in `correct` (words, never colour alone), then a secondary "Delete download" button with a trash icon.
  - Not downloaded, online: a primary "Download (1.3 MB)" button with a download icon; while it runs, a `ProgressBar`.
  - Not downloaded, offline or no backend yet: "Connect to the internet to download this lesson." in `text-muted`.
  - A failed or blocked download: an alert icon and the reason in words (Wi-Fi only, offline, storage, verification, stopped); announced politely.
- **Settings**: a Downloads section with the "Download on Wi-Fi only" switch (off by default).
- **Not yet**: downloading a whole unit at once, and storage totals.
