Soro teaches Yoruba (and, later, other languages) to people who grew up hearing it. The interface borrows the proven shape of game-like language apps: tactile buttons, a word bank, a winding lesson path and a feedback sheet that rises after every answer. It dresses that shape in Soro's own identity: adire indigo, laterite clay and Ife brass on warm bone or deep night. It should feel modern, warm and quietly premium, never like a textbook or an NGO leaflet.

## Principles

- **The language is the hero.** Yoruba text is the largest, most carefully set thing on any screen, with every tone mark and underdot intact.
- **Teach strictly, accept leniently.** Feedback is generous with credit and never hides the fully marked correct form.
- **Tactile and calm.** Controls feel pressable (solid bottom edges that compress), but screens stay uncluttered: one primary action, generous space.
- **Identity without cliché.** Draw on Yoruba craft (adire indigo dye, laterite earth, Ife bronze) through colour and simple geometry. No kente-print wallpaper, no map silhouettes, no "Africa" stock imagery.

## Content and voice

- Write UI copy in sentence case, in plain second person: "Tap the words in order", "You wrote 'ọmọ'".
- Be warm and brief. Verdicts are "Correct" and "Not quite". An answer accepted with mark differences is "Correct", with the marked form under "Written with its marks:" (a teaching note, never a warning). No exclamation marks, no emoji, no scolding.
- Every user-facing string comes from locale files. Never hardcode copy, including in previews.
- Yoruba always appears fully marked and NFC-normalised: "Ẹ káàárọ̀" (good morning), "ọ̀rẹ́ mi" (my friend), "Ẹ ṣé" (thank you). These examples are placeholders until the native-speaker review of the Yoruba profile (T159).
- Use Yoruba in interface chrome only where it is approved content (a greeting on the home screen), never for instructions.

## Colour

Colour comes in two layers, and components only ever use the second.

1. **Primitives** (`indigo-*`, `clay-*`, `brass-*`, `teal-*`, `red-*`, and the neutrals `bone-100`, `sand-200`, `stone-*`, `umber-600`, `ink-900` and `paper` (warm, for the light theme), and `night-*` and `cream-100` (cool slate, for the dark theme)) are fixed values that never change between themes.
2. **Semantic tokens** (`bg`, `surface`, `text`, `primary`, `correct` and so on) point at a primitive per theme. This is the layer screens and components use.

Rules:
- Paint every screen on `bg`; cards, sheets and tiles on `surface`; inputs, tracks and empty slots on `surface-sunken`.
- Set text in `text`; secondary text in `text-muted`. Both meet 4.5:1 on `bg`, `surface` and `surface-sunken` in both themes.
- Use `primary` (adire indigo) for the one main action and the current lesson. Text on it is `on-primary`.
- Use `accent` (laterite clay) sparingly: lesson progress, small brand moments. Accent-coloured text is `accent-text`.
- Use `celebrate` (Ife brass) only for achievement: completed lessons and the lesson-complete moment. Text on it is `on-celebrate`.
- Feedback uses `correct` (teal), `accepted` (brass) and `incorrect` (clay red), each with a `-subtle` ground. Correct leans to teal rather than green, so it is distinguishable from incorrect for red–green colour-blind learners. Every status still carries an icon and words.
- Use `border-strong` for anything that outlines a control (it meets 3:1); `border` only for decorative hairlines.
- Focus: a 2px solid `focus` ring, offset 2px, on every interactive element. It meets 3:1 on every surface.
- Large brand areas use `brand-field` with the `brand-pattern` dot motif: unit cards on the course path, the splash screen, onboarding and the lesson-complete medallion. Never use `brand-field` inside settings, lists or forms.
- Calls to action never use `brand-field`, on any screen: they sit on `surface` like everything else, with a `primary` button (the account invitation in Settings and on the lesson-complete screen alike).
- Text on `brand-field` is `on-brand`; eyebrows and subtitles there are `on-brand-muted`. The solid edge under a `celebrate` fill (completed lesson nodes) is `celebrate-edge`.

## Navigation

- The app has two top-level destinations, **Learn** and **Settings**, shown in a bottom `TabBar` on top-level screens only. The tab bar sits on `surface` with a `border` hairline above it and pads by the home-indicator inset. The active tab is a `primary-subtle` pill with `on-primary-subtle` icon and label; inactive tabs use `text-muted`. Every tab shows an icon and a label.
- Every screen pushed from a tab (Account, Downloads, a settings sub-page, Tips opened from the course) gets a `ScreenHeader`: a back button at the start (chevron icon plus the word "Back" or the previous screen's title, `link`, at least `size-touch`), the screen title in `title`, and optionally one action at the end. The iOS swipe-back gesture and the Android back button always work.
- Lessons are full-screen and modal: no tab bar, no back button. They keep the close button in the lesson header, which asks before leaving if progress would be lost. The Tip sheet and the feedback sheet are dismissed in place.
- Never leave a screen without a way back. Never stack two headers.

## Theming: light, dark and beyond

Soro ships Light and Dark, and the system is built so more can be added without touching components.

- Follow the device setting by default, and let learners override it in Settings: System, Light or Dark. (This needs a small spec addition: a theme preference in learner settings, stored on the device and synced with other settings.)
- To add a theme (for example High contrast), add its id under `color.themes` and give each semantic token a value for it. Primitives and components don't change.
- In the app, generate a typed theme object from `tokens.json` at build time (semantic tokens only), provide it through a ThemeProvider, and read it through a `useTheme()` hook. Never import a primitive or a hex value in a screen.
- Dark is not an inverted light theme, and not pitch black: the page is a deep slate with a faint indigo cast (`night-900`), so it sits naturally with adire indigo. Keep dark neutrals cool; warm or brown greys make the dark theme look muddy. Warmth comes from the accents (clay, brass), not the background. Surfaces step up in lightness (`night-950` sunken → `night-900` page → `night-850` raised) instead of using shadows, `shadow-raised` is `none`, and fills like `primary` lighten with dark text on them.

## Typography

Three families, all free under the Open Font License and hosted on Google Fonts:

- **Noto Serif Display** (`display`): screen titles and big moments (`display-xl`, `display-l`), and the taught phrase (`target-hero`). The editorial serif is what makes Soro feel premium.
- **Instrument Sans** (`sans`): all interface copy (`title`, `body`, `body-strong`, `body-s`, `label`, `caption`).
- **Noto Sans** (`target`): Yoruba tiles, options, answers and passages (`target-l`, `target-tile`, `target-body`). Chosen for its reliable stacking of combining marks.

Rules:
- Set interface copy in `body`; instructions above an exercise in `title`; button labels and verdicts in `body-strong`.
- Set every piece of target-language text in a `target-*` style, never an interface style, and tag it with its language (`lang="yo"`) so screen readers switch voice.
- Never shrink target line heights: the tall leading keeps a tone mark and an underdot on the same letter (ọ̀, ẹ́) clear of the next line.
- Support Dynamic Type: scale every style with the learner's text-size setting, and let layouts wrap rather than truncate.
- Bundle the font files in the app (they're free), so offline lessons render identically. Check stacked marks on real iOS and Android devices before launch.

## Spacing, layout and shape

- Spacing follows a 4-point grid: `space-1` to `space-12`. Screen side margins are `space-5`; gaps between sections are `space-6`. In React Native, read px as points.
- **Every screen respects the safe area.** Nothing may sit under the status bar, Dynamic Island or home indicator. Bottom sheets and bottom buttons extend under the home indicator but pad their content by the inset.
- Every tappable control is at least `size-touch` (48) tall.
- Radii: `radius-s` for chips, `radius-m` for buttons, tiles, options and inputs, `radius-l` for cards and sheet corners, `radius-pill` for progress, nodes and toggles.
- Tactile controls (buttons, tiles, options, nodes) have a solid 3–4px bottom edge (`tile-edge`, `primary-pressed`) rather than a blurred shadow. On press they move down by the edge height.
- Cards in the light theme may use `shadow-raised`; in dark, rely on surface steps.

## Motion

- Keep motion short and purposeful: 120ms for presses (`motion-press`), 250ms for the feedback sheet and progress fill (`motion-sheet`), 400ms for the lesson-complete moment (`motion-celebrate`).
- Use ease-out for things arriving and ease-in for things leaving. No bouncing on errors.
- With Reduce Motion on, replace movement with a cross-fade or an instant change.

## Iconography

- No icon set has been chosen yet. The previews use simple 24px line icons with a 2px stroke and rounded joins (`size-icon`). Lucide (ISC licence) matches this style and is free; adopt it and flag any substitutions.
- Icons sit beside words, never instead of them, for status and actions.
- No emoji in the interface.

## Logo

There is no logo yet. Until one is designed, set the name "Soro" in `display-l` (Noto Serif Display) in `text`, or in `paper` on `brand-field`.

## Components

Button, WordTile, ChoiceOption, AnswerField, FeedbackPanel, ProgressBar, LessonPath, TargetText, ScreenHeader, TabBar and SettingsGroup each have a live preview and guidelines. Their styles in `components/bundle.css` use tokens only. They are a visual reference for the React Native components in `frontend/src/ui/`, which must match them and take every value from the generated theme.

### Added in the repository

These were added in the repository from existing tokens only (no new colours or sizes), and are styled in `bundle.css` below the exported styles. Re-exporting from the design tool may replace these notes as long as the components keep the same meaning.

- **NewItem** (`.so-new`, Phase 3A): marks a learning item met for the first time, above the exercise. A `primary-subtle` card (`radius-m`, padding `space-3` × `space-4`) with a "New" chip (sparkles icon beside the word, `label` in `on-primary-subtle`), the target form in `target-body` and its meaning in `body` (`text-muted`). It says "New" in words, never only by colour. Screen readers read "New word: form, meaning". Several new items stack with `space-2` between them.
- **TipSheet** (`.so-tip-sheet`, Phase 3A): a short explanation that rises like the feedback sheet, on `surface` with `radius-l` top corners and padding `space-6` × `space-5`. A close button (48×48) sits at the top end; the title is `title`; explanations are `body`; each example is a `surface-sunken` card (`radius-m`) with the target text in `target-body`, and a speaker button when it has audio. One primary "Got it" button at the bottom dismisses it. It never covers an exercise in progress: it opens before the first exercise or from the header's Tips button.
- **SectionHeader** (`.so-section`, Phase 3A): a course section's level above its units: a level chip (`label`, `accent-text` on `accent-subtle`, `radius-pill`) such as "A1" beside the level name in `title`. The level label comes from locale keys (`course.level.A1`), never from content.
- **Unit card can-do line and Tips action** (Phase 3A): the unit card's subtitle (`.so-unit__sub`, `body-s`, `on-brand-muted`) carries the unit's can-do goal. A Tips action (`.so-unit__action`: lightbulb icon and label in `on-brand`, a 2px `on-brand-muted` border, `radius-m`, at least `size-touch` tall) opens the unit's Tips; when none of the unit's lessons is downloaded it says the Tips need downloading.
- **RetryMarker** (`.so-retry`, T235): marks an exercise shown again after an incorrect answer, above the exercise. A small `surface-sunken` pill (`radius-pill`, padding 2px × `space-2`) with a rotate-back icon beside "Missed earlier" in `label`, `text-muted`. It is neutral, not the `incorrect` colour: the learner is being given another go, not told off. It says "Missed earlier" in words, never by colour alone, and screen readers read it before the exercise.
- **MicButton** (`.so-mic`, Phase 7, T118): the speaking exercises' microphone button, a `size-mic` (112px, a token added for it) circle. Idle is `primary` with the microphone icon in `on-primary`; listening is `accent` with a soft double ring (`accent-subtle`, then `surface-sunken`) and the stop icon. The state is always said in words below it (`.so-mic__label`: "Tap to speak", "Listening… tap to stop", "Checking…"), and the button's spoken label says the same, never colour alone. There is no replay control: recordings are never played back.
- **WordResults** (`.so-words`, Phase 7, T118): in the feedback sheet for a spoken answer, one row per expected word: an icon (check for recognised, an open circle for not recognised), the word in `target-tile` (recognised words also get a thick `correct` underline), and its state in words (`label`, `text-muted`). Each row is read as "word: Recognised". A summary line above ("3 of 4 words recognised") is read first.
- **Microphone consent** (Phase 7, T118): an InfoCard in place of the exercise before the first recording (FR-024): the title, what the microphone is used for, that the recording is deleted after checking and never played back, kept or shared, and where to withdraw consent; a `primary` "Allow and continue" and a `secondary` "Not now". It is not a modal and never appears without a speaking exercise or "Speak instead" behind it.
- **Lesson node badge** (`.so-node__badge`, Phase 4): a completed lesson whose download was deleted: a `surface-sunken` pill with a download icon and "Not downloaded" in `label`, `text-muted`.
- **TextField** (`.so-input`, Phase 5): a single-line interface-language field (email address, a code, a date part), unlike AnswerField, which takes target-language answers. At least `size-touch` tall, `body` text on `surface-sunken`, a 2px `border-strong` outline that turns `focus` while editing, `radius-m`. Its visible label (`.so-input-label`, `label` style) sits above it and is also its accessibility label. An error (`.so-input-error`) is `body-s` in `incorrect`, below the field, said in words, and announced.
- **InfoCard** (`.so-card`, Phase 5): a `surface` card (`radius-l`, padding `space-4`, `shadow-raised` in light) holding a title (`title`), body text (`text-muted`) and actions, the main one a `primary` button. It holds the account invitation on the lesson-complete screen; in Settings the invitation is a `SettingsGroup` call to action. It has no `brand-field` variant: calls to action never use `brand-field` (see "Colour"). It is never a modal and always has a way to dismiss or move on.

- **SpeakerButton** (`.so-speaker`, `.so-speaker--slow`, exported styles; Phase 6): plays an audio clip. Normal is a `primary` `size-touch` square with the speaker icon (Lucide `volume-2`) in `on-primary`; slow is a `surface` square with a 2px `border-strong` outline whose face shows the rate ("0.7×", `body-strong` in `link`). Both have the solid bottom edge. The face is an icon or a number, so the spoken label ("Play", "Play slowly") is required. Replay is unlimited; it stays usable while feedback shows.
- **Listen card** (`.so-listen`, Phase 6): the audio prompt of a listening exercise: the two SpeakerButtons side by side (`space-3` apart) on a `surface` card (`radius-l`, padding `space-4`, `shadow-raised` in light), as in screens.md 4.
- **Accessible alternative** (`.so-alt`, Phase 6): below a listening exercise, a ghost button (FR-032). "Skip this exercise" skips it without penalty and is what most learners see. "Show as text" appears instead only while a screen reader is running or when the learner has turned on "I can't use audio" in Settings, because the text version would otherwise let learners bypass listening practice (decided 2026-11-29). The text version is a `surface-sunken` card (`radius-m`, padding `space-3`) with a `label` "Text version" in `text-muted` over the text.
- **"Can't listen now"** (Phase 6): on audio-dependent exercises, a full-width ghost button (`link`) in the bottom bar above Check (FR-027).
- **Audible WordTile and ChoiceOption** (Phase 7A, T239; FR-080): a target-language tile or option that has a clip shows a small speaker icon (Lucide `volume-2`, 16px, `text-muted`; `on-primary-subtle` when selected) after its text, `space-1` from it. There is no separate control: the tap that places, removes or selects the tile or option also plays its clip from the start, and a new tap stops the previous clip. The icon is hidden from screen readers, which hear the label and action as before ("Add ọmọ"); the clip plays on activation. With "I can't use audio" on there is no icon and nothing plays.
- **Prompt play control** (Phase 7A, T238; FR-079): a target-language prompt with a clip has a normal SpeakerButton (`primary`, `size-touch`, "Play") at its start, `space-3` from the text, vertically centred on the first line. The prompt plays once by itself as the exercise opens, except while a screen reader is running, with "Autoplay audio" off, with "I can't use audio" on, or with listening off or skipped ("Can't listen now"); the button works in all of these except "I can't use audio", when it is not shown.
- **WordHint** (`.so-hint`, Phase 7A, T240; FR-081): a small popover under a tapped target-language word in a prompt sentence. A `surface` card (`radius-m`, padding `space-2` × `space-3`, `shadow-raised` in light, a 1px `border` outline in dark) with a 10px pointer at its top edge towards the word, holding the word's meaning in `body` and a close IconButton. Words that have a hint carry a dotted `border-strong` underline (2px, offset 4px) so they read as tappable without colour. Tapping a word shows its hint and plays its clip; tapping the close control, another word, or anywhere else in the exercise dismisses it. A word that is the answer being tested has no hint. Screen readers get each such word as a button, "word, meaning".

**Unit shape, quality loop and progress** (Phase 8e, T274; FR-088, FR-093 to FR-095, FR-098, FR-100 to FR-103). Existing tokens only. The score and the milestone are measures of progress, not rewards: no streaks, gems, stars, trophies, rankings or comparison with anyone, and no `celebrate` beyond what a completed lesson already gets.

- **Unit header** (`.so-unit__scenario`, `.so-unit__action`): the unit card shows "Unit N" (`display-l`, `on-brand`), the can-do goal (`body-s`, `on-brand-muted`, as now) and, below it, the scenario (`.so-unit__scenario`: `body-s`, `on-brand`, after a map-pin icon, 16px, `on-brand-muted`), so the goal reads as what you will be able to do and the scenario as where. Both are base-language content, read in the base language, and hidden when withdrawn. Where the unit has key phrases, the Tips action becomes **Guidebook** (book-open icon and "Guidebook", the same `.so-unit__action` style); with none of the unit's packs installed it is disabled and reads "Download a lesson to open the guidebook".
- **GuidebookSheet** (`.so-guidebook`): extends `TipSheet` (same sheet, close button, title and "Got it"). Title "Guidebook" with "Unit N" above it (`label`, `text-muted`). First **Key phrases** (`.so-guidebook__heading`, `label`, `text-muted`), one `.so-phrase` row each: a `surface-sunken` card (`radius-m`, padding `space-3` × `space-4`) with a normal `SpeakerButton` ("Play") at the start, the form in `target-body` and its meaning in `body`, `text-muted`, below it. Then **Tips**: each Tip's title (`body-strong`) and blocks as in `TipSheet`. Withdrawn key phrases and Tips are left out; a section with nothing left is not shown. Screen readers read each phrase as "form, meaning" and the play button as "Play form". It opens from the unit card and from the lesson header's Tips button (which reads "Guidebook" for such a unit), never over an exercise in progress.
- **Review node** (`.so-node--review`): the last node of each unit on the path. The same 64px node and states as a lesson node (locked, available, current, completed), with a rotate-ccw icon in place of the lesson number's play icon, and the caption "Unit review". Screen readers hear "Unit review, Unlocked". Completing it completes the unit. It needs no download of other units: it uses what is on the device.
- **Section review node** (`.so-node--section`): after a section's last unit, centred, outside any unit card. A 72px node (`size-node` plus the current ring's 8px) with a layers icon and the caption "Section review" (`body-strong`); states as a lesson node. Screen readers hear "Section review, Locked". Above it, a `border` hairline across the path separates it from the units.
- **ScoreChip** (`.so-score`): in the course top bar, under the title: a `surface` pill (`radius-pill`, 2px `border-strong`, padding `space-1` × `space-3`, at least `size-touch` tall when tappable) holding "Score 25" in `body-strong` and the band chip "A1" (`label`, `accent-text` on `accent-subtle`, `radius-pill`), separated by `space-2`. It is plain information, never animated and never coloured as a reward. Screen readers hear "Soro Score 25, level A1". Tapping it opens a short explanation sheet (a `TipSheet` with locale copy: what the score counts, that it never goes down, that it is not a certificate).
- **MilestoneCard** (`.so-milestone`): shown once on the completion screen after a section review node, in place of the next-lesson notice, and never after a jump-ahead pass. An `InfoCard` (`surface`, `radius-l`): an eyebrow "Section complete" (`label`, `accent-text`), the section's level name as its title (`title`), "You can now:" (`body`, `text-muted`) and each can-do goal reached in the section as a row (check icon in `correct`, then the goal in `body`), then the current score as a `ScoreChip`. One `primary` "Continue" button dismisses it. Copy is neutral for every age (FR-044): no "Amazing!", no exclamation marks.
- **Jump-ahead entry** (`.so-jump`): at the start of every section after the first, under its `SectionHeader`, while an earlier unit is incomplete, even when the section is locked. A `surface` card (`radius-l`, a 2px dashed `border-strong` outline, padding `space-4`): "Already know this?" (`body-strong`), one line of `text-muted` body ("Take a 20-question test. Pass it to skip ahead to this section."), and a `secondary` "Take the test" button. Hidden once every earlier unit is complete.
- **Jump-ahead test and result**: the test is a lesson screen whose header says "Jump-ahead test" in place of the Tips button; there are no word hints, no "New" markers and no "Missed earlier" markers, and a missed question does not come back. Its result screen (`.so-result`) has no medallion: an icon disc (64px, `surface-sunken`, `text-muted` icon) and a `display-l` title. **Passed**: "You've skipped ahead", then "These units are now complete:" and one row per unit ("Unit N" in `body-strong`, its can-do goal in `body-s`, `text-muted`), and a `primary` "Start the section". **Not passed**: "Not this time", "You answered 14 of 20 correctly. Passing needs 17. Your progress hasn't changed.", a `secondary` "Try again" and a ghost "Back to the course". **No result**: "No result this time", "Too few questions were answered to give a result. Your progress hasn't changed.", the same two buttons. Never `incorrect` red, never a cross.
- **ReportProblemSheet** (`.so-report`): from a "Report a problem" ghost button (flag icon and the words, `link`, at least `size-touch`) at the end of the `FeedbackPanel` shown after every answer, on every exercise (decided 2026-12-05; not in the lesson header, and not before answering). It rises like `TipSheet`. Title "Report a problem"; the four reasons as single-select `ChoiceOption`s in interface text ("A wrong answer was accepted", "A correct answer was marked wrong", "The audio is wrong", "Something else"); then **What will be sent** (`.so-report__preview`: a `surface-sunken` card, `radius-m`, padding `space-3` × `space-4`, rows of `label` `text-muted` names over `body` values: the reason, the lesson and exercise, and "Your answer" in `target-body` exactly as typed, for typed exercises only); then a `body-s`, `text-muted` note: "This report can't be linked to you, so deleting your account can't remove it once sent." A `primary` "Send report" (disabled until a reason is chosen) and a ghost "Cancel". There is no comment field. At the device's daily limit the sheet shows only an `InfoCard` saying so, with a Close button. After sending, the sheet closes and a one-line `body-s` notice in the feedback panel says "Report saved. It's sent when you're online." The attempt is unchanged.

**Review console (desktop)** (spec 002, T017; FR-035, FR-036; specs/002-review-console/contracts/console-ui.md). Existing tokens only; styled in `bundle.css`. The console is a desktop tool used with a keyboard and a pointer: its targets are at least 24 × 24 CSS px (WCAG 2.2 2.5.8), not `size-touch`, and a minimum window of 1280 × 800. It reuses the app's Button, TextField, InfoCard, TargetText and the rest as they are.

- **Focus ring** (`.so-focus`, and `:focus-visible` on every console control): the same 2px solid `focus` outline, offset 2px, as the app. It is never removed, and a focused row or entry also gets it, so keyboard-only review always shows where it is.
- **Data table** (`.so-table`): units, clips and report groups. Header cells in `label`, `text-muted`, on `surface-sunken`, with a 1px `border` under them; body rows on `surface` with a 1px `border` hairline between them, padding `space-2` × `space-3`, `body` text. Numbers are tabular and aligned to the end. The current row (`.is-current`, moved with `j`/`k`) is `primary-subtle` with `on-primary-subtle` text and the focus ring. Rows that open something are whole-row links with one accessible name. Column headers are real table headers.
- **Split pane** (`.so-split`): a list on the start side (at least 320px, `surface`, a 1px `border` on its end edge) and the selected entry's detail on the end side (`bg`, padding `space-5`). Each side scrolls on its own. In right-to-left interface text the sides swap.
- **Keyboard hint** (`.so-kbd`): a key name beside a button or in the help overlay. `label` type, `text` on `surface-sunken`, a 1px `border-strong` outline with a 2px bottom edge, `radius-s`, padding 0 `space-1`, at least 24px wide. It is the `kbd` element, so screen readers read the key; the button it sits beside still has its own label.
- **Waveform** (`.so-wave`): a clip's master and its trimmed clip, one above the other, on `surface-sunken` (`radius-m`, 64px tall each). The master is drawn in `border-strong`, the trimmed clip in `primary`; the pause span is an `accent-subtle` band, and the cut is a 2px `accent` line with a "Cut" label (`label`, `accent-text`). It is never the only description: beside it a text line (`.so-wave__text`, `body-s`, `text-muted`) gives the clip length, the pause span and the cut position in seconds.
- **Review-state chip** (`.so-state`): an item's review state, in words, with an icon, never by colour alone. A pill (`radius-pill`, padding 2px `space-2`, `label` type): drafted and auto-checked on `surface-sunken` in `text-muted`; in review on `primary-subtle` in `on-primary-subtle`; changes requested on `incorrect-subtle` in `text`; approved on `correct-subtle` in `text`; released on `accepted-subtle` in `text`; withdrawn on `surface-sunken` in `text-muted`, with a strikethrough icon.
- **Dialog with reason field** (`.so-dialog`): for reject, request a new take, withdraw, dismiss, and every spend or publish confirmation. A `surface` card (`radius-l`, padding `space-5`, `shadow-raised` in light, a 1px `border` in dark), at most 560px wide, centred over a scrim (`.so-scrim`, `text` at 40% over `bg`). A `title`, the consequence in `body`, then a TextField for the reason or note where one is required (the confirm button stays disabled until it has text), then a ghost Cancel and the `primary` confirm, which names the action ("Reject", "Spend $0.42 and start"). It traps focus, closes on `Esc`, confirms on `Mod+Enter`, and returns focus to what opened it. Spend and publish dialogs have no "don't ask again".
- **Live-region message** (`.so-toast`): the result of an action, said once to screen readers through a polite live region and shown at the bottom end of the window for a few seconds: a `surface` pill (`radius-m`, 1px `border-strong`, padding `space-2` × `space-4`, `body-s`) with an icon (check in `correct`, alert in `incorrect`). It shows "Approved", "Request sent" and so on only after the bridge said it was recorded; a failure stays until dismissed and says what to do next.

### Notes on the navigation components in the app (2026-11-29)

- **TabBar**: tab labels use the `caption` type style (12 pt, weight 500). `.so-tab` sets weight 600 at 12px, and no type token has that weight at that size, so the app keeps to the token. The tab bar container has the `tablist` role and each tab the `tab` role with its selected state.
- **ScreenHeader**: the title is optional. Screens whose page opens with its own `display-l` heading (the account confirmations) show only the back button, so a screen never has two headings.
- **SettingsGroup**: row subtitles use `body-s` (15/20). `.so-row-item__sub` is 13/16 at weight 400, which no type token matches.
