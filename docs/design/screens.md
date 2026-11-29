# Soro screen layouts (reference mockups)

These describe the approved mockups. Follow the layout, hierarchy and states; take every colour, font, size and radius from `tokens.json` via the theme (never the hex values a mockup was drawn with). Copy comes from locale files; the wording here is the intended English copy. Yoruba examples are placeholders until native review.

Global rules for every screen:
- Phone frame 390×844 reference. Top content starts below the safe-area top inset; bottom controls sit above the home-indicator inset.
- Side margins `space-5`. One primary action per screen, full width at the bottom.
- Exercise screens share a lesson header: close button (48×48, `text-muted` X), progress track (flex 1, `size-progress`, `accent` fill on `surface-sunken`), and a text count ("3 of 12").
- Exercise screens share a bottom bar: hairline `border` on top, padding `space-4` sides, primary button 52 tall.

## 1. Course path (home)
- Top bar: course switcher pill on the left ("Yorùbá" + chevron, `surface`, `border-strong`, pill radius), "Soro" wordmark in `display` centred, downloads icon button on the right.
- Unit card: `brand-field` ground, `radius-l`, padding `space-5`. Adire dot pattern (`brand-pattern` discs) bleeding off the top-right corner. Eyebrow "Unit 1 · Lesson 2 of 6" (`label`, `indigo-200`), title "Greetings" (`display-l`, light text), subtitle (`body-s`, `indigo-200`), then a thin progress bar (brass fill) with "1 of 6 done".
- Path: lesson nodes centred, zig-zagging (offsets up to ±110). Completed = `celebrate` with check; current = `primary`, 72px, double ring, with a "Start" speech bubble above it (`surface`, `border-strong`, `link` text); locked = `surface-sunken` with lock icon; the unit's last node is a review trophy (locked until the unit is done).
- Bottom tab bar: Learn (active: `primary-subtle` pill) and Settings. `surface` ground, hairline top border.

## 2. Exercise: word bank (base → target)
- Title "Write this in Yorùbá" (`title`).
- Prompt row: a 56px circular `brand-field` badge with the dot motif (no mascot), beside a speech bubble (`surface`, `border`, corner radius 4/18/18/18) holding the English prompt.
- Answer area: two ruled lines (`border` hairlines, 60 tall). Placed tiles sit on the first line; the most recently placed tile shows the selected state.
- Word bank below, centred, wrapping, gap 8. Used tiles leave a same-size `surface-sunken` ghost.
- Bottom bar: Check (disabled until at least one tile is placed).

## 3. Exercise: multiple choice
- Optional "New word" chip (`accent-subtle` ground, `accent-text`), then the question in `title` ("Which one means “friend”?").
- Three stacked options, 72 tall, each with a number key box, target text in `target-tile` (20px). The chosen one shows the selected state before Check.
- Bottom bar: Check.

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

## 6. Lesson complete
- Centred medallion: a `brand-field` disc ringed with dots, a `celebrate` brass centre with a check.
- "Lesson complete" (`display-xl`), the lesson's phrase in Yoruba (`accent-text`), and a one-line outcome ("You can now greet someone in the morning.").
- Two stat cards side by side: Accuracy ("11 of 12", `correct`) and New words ("4", `accent-text`). No XP, streaks or hearts.
- An unlock notice (`primary-subtle`): "Lesson 3 unlocked: Ẹ ṣé (thank you)".
- Bottom: Continue (returns to the course path).

## 7. Settings
- Title "Settings" (`display-l`).
- Appearance: a segmented control System / Light / Dark (`surface-sunken` track, selected segment `surface` with a light shadow).
- Lessons: one grouped card with switches for Listening exercises ("Type or tap what you hear"), Speaking exercises ("Uses your microphone") and Download on Wi-Fi only ("Saves your mobile data").
- Account: for anonymous learners, a `brand-field` card "Keep your progress safe" / "Create an account to learn on any device." with a Create account button; below it a destructive text button "Delete my data" in `incorrect`. (Signed-in learners see their email, Sign out and Delete account instead.)
- Bottom tab bar with Settings active.

## 8. Course path (dark)
Same as screen 1 in the dark theme: `brand-field` becomes the deepest indigo, nodes and surfaces step up from `night-900`, locked nodes use a visible `night-800` fill, and the current node's fill lightens with dark text on it.

## 9. Feedback: not quite (dark, word bank)
- Above: the prompt and the learner's tiles; the wrong tile is outlined in `incorrect`.
- Sheet in `incorrect-subtle`: verdict "Not quite" with an X icon, label "Correct answer", the correct form in `target-hero` with the differing word underlined, then the explanation ("Word: you chose “ọmọ”, which means “child”."), and a "Got it" button in `incorrect` fill with dark text.
