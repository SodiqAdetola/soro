# Feature Specification: Core Learning Loop (Yoruba for English Speakers)

**Feature Branch**: `001-core-learning-loop`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "Core learning loop for Soro, launching with Yoruba for English
speakers. Learners take short lessons grouped into units, moving from recognition to recall and
production, using reading/writing, listening and speaking exercises. They get immediate
feedback that reports errors per linguistic dimension, can work offline, and have their
progress preserved. All Yoruba behaviour comes from a language profile."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Complete a reading/writing lesson with dimension-aware feedback (Priority: P1)

A learner whose interface language is English opens the app, picks the Yoruba course and starts
the first unlocked lesson. The lesson has 10–15 reading/writing exercises: choosing translations,
matching pairs and pictures, selecting or typing missing words, building sentences from word
banks, and typing translations in both directions. After each answer, the learner immediately sees
whether it was right. If it was wrong, or accepted with imperfections, they see which kind of
mistake they made (for example "tone mark" vs "underdot") and the fully correct form. Exercises
they got wrong come back later in the same lesson. When the lesson is finished, the next lesson
unlocks and the learner's progress is saved.

**Why this priority**: This is the smallest version of Soro that delivers value. It exercises the
language profile, answer validation, error classification and progression, which everything else
builds on.

**Independent Test**: Load a course with one unit of approved text content and complete a lesson
from start to finish using only reading/writing exercises. Check the feedback for correct,
lenient-accepted and incorrect answers, check that missed exercises reappear, and check that the
next lesson unlocks.

**Acceptance Scenarios**:

1. **Given** a new learner on the course list, **When** they choose "Yoruba (for English
   speakers)", **Then** they see the course's sections in order, each labelled with its level
   (for example A1), and within each section its units in order, each with its can-do goal
   (for example "Can greet people and introduce yourself"). Only the first lesson of the first
   unit is unlocked.
2. **Given** a type-a-translation exercise whose expected answer is "Ọmọ", **When** the learner
   types "omo", **Then** the answer is accepted, the feedback notes an underdot difference, and
   "Ọmọ" is shown as the correct form.
3. **Given** a type-a-translation exercise whose expected answer is "ọkọ̀" (boat), **When** the
   learner types "ọkọ́" (a wrong tone), **Then** the answer is accepted (typed answers never require
   marks; FR-017, amended 2026-12-04), the feedback notes a tone difference and no spelling
   difference, and "ọkọ̀" is shown as a teaching note.
4. **Given** an answer with both a missing tone mark and a missing underdot, **When** feedback is
   shown, **Then** each mistake is reported under its own heading (tone and underdot/spelling), and
   the affected characters are identified in a way that does not rely on colour alone.
5. **Given** the learner answers an exercise incorrectly, **When** they continue the lesson,
   **Then** that exercise reappears later in the same lesson, and the lesson does not complete
   until the learner has answered it correctly or it has been accepted with differences.
6. **Given** the learner answers the final remaining exercise correctly, **When** the lesson ends,
   **Then** a completion screen appears, the next lesson becomes unlocked, and the completion is
   saved on the device.
7. **Given** a word-bank sentence-building exercise, **When** the learner arranges tiles,
   **Then** every tile shows text that is correct in every dimension, and tiles are never shown
   with tone marks or underdots removed.
8. **Given** a lesson that introduces a new word, **When** the learner reaches the exercise that
   introduces it, **Then** that exercise is a recognition exercise (choose, select or match), the
   word is marked as new, and its meaning is shown. No exercise asks the learner to type, build or
   say the word before this.
9. **Given** a unit with Tips, **When** the learner starts the unit's first lesson for the first
   time, **Then** any Tip marked for the unit start is shown before the first exercise and can be
   dismissed in one tap. During any lesson of the unit, the unit's Tips are one tap away and never
   appear as text inside an exercise.
10. **Given** the course screen, **When** the learner opens a unit's Tips, **Then** they can read
    them without starting a lesson.
11. **Given** the device is set to dark appearance and the learner's theme setting is System (the
    default), **When** the learner opens the app, **Then** every screen uses the dark theme.
    **When** the device switches to light appearance while the app is open, **Then** the app
    switches to the light theme without a restart.
12. **Given** a lesson in progress on a device set to light appearance, **When** the learner
    chooses Dark in settings and returns to the lesson, **Then** the lesson is shown in the dark
    theme at the same exercise with their answer so far intact. The choice still applies after the
    app restarts, and on the learner's other signed-in devices once they sync.
13. **Given** an iPhone 15 (Dynamic Island and home indicator), **When** any screen is shown,
    including the feedback panel, **Then** no text or control sits under the status bar, the
    Dynamic Island or the home indicator. The feedback panel's background reaches the bottom edge
    of the screen, and its Continue button sits above the home indicator.
14. **Given** a downloaded lesson and no connectivity, **When** the lesson's exercises are shown,
    **Then** target-language text is set in the design system's bundled target typeface, with every
    tone mark and underdot stacked exactly as when online, in both themes.

---

### User Story 2 - Learn by listening (Priority: P2)

Within lessons, the learner meets listening exercises: typing what they hear, choosing what they
hear, and building what they hear from word tiles. They can replay the audio as many times
as they like, at normal or slow speed. If they cannot listen right now, they can choose "can't
listen now" to skip listening exercises for the rest of the lesson without penalty. They can also
turn listening off in settings.

**Why this priority**: Tone is central to Yoruba and is learned largely by ear. Listening adds a lot
of value, but needs approved audio content in addition to the P1 foundation.

**Independent Test**: Run a lesson that mixes reading/writing and listening exercises. Check
unlimited normal and slow replay, check that typed answers are validated per dimension, check
that "can't listen now" removes the remaining listening exercises, and check that the lesson
still completes and unlocks the next one.

**Acceptance Scenarios**:

1. **Given** a type-what-you-hear exercise, **When** the learner taps play repeatedly or taps slow
   play, **Then** the audio plays each time with no limit, and slow play is noticeably slower and
   keeps the same pitch.
2. **Given** a listening exercise is showing, **When** the learner chooses "can't listen now",
   **Then** the current and remaining listening exercises in this lesson are replaced or removed,
   nothing is recorded as an error, and the lesson can still be completed.
3. **Given** listening is turned off in settings, **When** the learner starts any lesson, **Then**
   no listening exercises are presented, and completing the lesson unlocks the next one as usual.
4. **Given** a learner who uses a screen reader, **When** a listening-only exercise is presented,
   **Then** an accessible alternative is offered (a text-based equivalent or a skip without
   penalty).

---

### User Story 3 - Practise speaking (Priority: P3)

The learner meets speaking exercises: listening and repeating a phrase, reading a displayed phrase
aloud, speaking a translation, and choosing a dialogue response and saying it. In any typing
exercise, they may speak the answer instead of typing it. The first time they use speech, they
give explicit consent to use the microphone.
Speech is checked word by word against the expected phrase, tolerating accent and tone
variation. The learner sees which word or words were not recognised, even when the attempt is
accepted overall. If speech checking is not available (for example, the speech source needs a
connection and the device is offline, or the microphone permission is denied), speaking exercises
are skipped or replaced by non-speaking exercises, with no penalty. That is the same outcome as
choosing "can't speak now". They can also turn speaking off in settings without penalty. If no
speech source for a language passes evaluation, speaking exercises are not offered for that
language at all, and the rest of the course works the same.

**Why this priority**: Speaking builds confidence, but it depends on consent
handling, recording and speech checking, which are the parts of the feature most likely to be
unavailable in some situations.

**Independent Test**: Run a lesson containing speaking exercises, both with and without speech
checking available. Check consent gating, word-by-word results (including unrecognised words on
an accepted attempt), skipping or replacement when speech checking is unavailable, and "can't speak
now". Then turn the language's speech source off in configuration, and confirm that lessons
contain no speaking exercises and still complete.

**Acceptance Scenarios**:

1. **Given** a learner who has not given consent, **When** a speaking exercise first appears,
   **Then** the app asks for explicit consent and explains how recordings are used. If the learner
   declines, speaking exercises are skipped or replaced by non-speaking exercises, with no
   penalty.
2. **Given** consent and available speech checking, **When** the learner says the expected words
   with a non-native accent or imperfect tones, **Then** every word is marked as recognised, the
   attempt is accepted, and the correct tone-marked form is still shown.
3. **Given** a four-word expected phrase, **When** the learner says three words recognisably and
   mispronounces one, **Then** each word is marked as recognised or not recognised. The one
   unrecognised word is identified, using text or an icon and not only colour, and is announced by
   screen readers. The attempt is accepted if the share of recognised words meets the exercise's
   threshold, and the unrecognised word is still marked.
4. **Given** the learner says clearly different words, **When** the attempt is judged, **Then** the
   share of recognised words is below the threshold, the attempt is marked incorrect with the
   unrecognised words identified, and the exercise reappears later in the lesson.
5. **Given** speech checking is unavailable (the speech source needs a connection and the device is
   offline, the microphone permission is denied or revoked, or the service fails), **When** a
   speaking exercise would appear, **Then** it is skipped or replaced by a non-speaking exercise,
   with no penalty, and the lesson can be completed.
6. **Given** a typing exercise and speaking enabled, **When** the learner chooses to speak the
   answer, **Then** the spoken answer is judged and feedback is given in the same way as for
   speaking exercises.
7. **Given** a speaking attempt has been judged, **When** the learner leaves the exercise, **Then**
   the recording is discarded and is never stored or shared.

---

### User Story 4 - Learn fully offline without losing progress (Priority: P2)

The learner downloads one or more lessons while connected. Later, with no connectivity, they
complete those lessons in full: text and audio, with speaking exercises skipped or replaced
whenever speech checking needs a connection. Their progress is saved on
the device, and it syncs once connectivity returns. Progress is never lost, even if the app is
closed mid-lesson or the device restarts. They can delete downloaded lessons to free storage
without losing progress. If approved content in a downloaded lesson is later corrected or
withdrawn, the lesson picks up the change the next time the device is online.

**Why this priority**: Offline-first is a constitutional requirement, and is essential for learners
with intermittent or expensive data.

**Independent Test**: Download a unit, switch to airplane mode, complete lessons, force-quit the app
mid-lesson, relaunch and finish. Then reconnect and confirm that progress syncs, with nothing lost
or duplicated. Correct one item and withdraw another in the downloaded unit, and confirm that both
changes reach the device after it reconnects. Delete the download and confirm that progress is
unchanged.

**Acceptance Scenarios**:

1. **Given** a lesson is available online, **When** the learner downloads it, **Then** a clear
   indicator shows that it is available offline, including its audio and images.
2. **Given** the device is offline and a lesson is downloaded, **When** the learner takes the lesson,
   **Then** every exercise works. Speaking exercises whose speech source needs a connection are
   skipped or replaced, as described in User Story 3.
3. **Given** a lesson in progress offline, **When** the app is force-closed and reopened, **Then** the
   learner can resume the lesson from where they left off, or restart it, and earlier completions are
   intact.
4. **Given** lessons were completed offline, **When** connectivity returns, **Then** progress syncs
   automatically without learner action, and a completed lesson never reverts to incomplete.
5. **Given** a lesson that is not downloaded, **When** the learner tries to open it offline, **Then**
   they are told it needs downloading, and nothing is lost.
6. **Given** a downloaded lesson contains an item that has since been corrected, **When** the device
   next comes online, **Then** the downloaded lesson receives the corrected item before it is
   presented again.
7. **Given** a downloaded lesson contains an item that has since been withdrawn, **When** the device
   next comes online, **Then** the item stops being presented, and any exercise that depends on it
   is treated as skipped without penalty.
8. **Given** downloaded lessons, **When** the learner deletes one or more of them, **Then** storage is
   freed, completions and unlocks are unchanged, and the lessons can be downloaded again.

---

### User Story 5 - Start without signing up, then protect progress with an account (Priority: P2)

A new learner passes a short, neutral age screen and then starts their first lesson straight
away, with no sign-up. Behind the scenes, the
device is given an anonymous learner identity, and progress syncs to Soro under it. Where the
platform allows, that identity survives reinstalling the app on the same device. After the first
completed lesson, and at later natural moments, the learner is invited (never forced) to create an
account to protect their progress and use it on other devices. They can sign up with email (using a
one-time code, with no password), Google or Apple. If they lose access to their email or sign-in
method, they can contact support to recover their account. Creating an account keeps everything they have done so far. Once signed in,
their progress follows them across devices. They can sign out, and can delete their account and
all of its data from inside the app.

**Why this priority**: Without a server identity, "progress is never lost" cannot be guaranteed if
the phone is lost or replaced. Starting without sign-up keeps the first experience quick.

**Independent Test**: As a new learner, complete a lesson without signing up. Confirm that progress
reaches the server under an anonymous identity, and survives a reinstall where the platform allows
it. Check that the age screen admits and blocks correctly for each launch country. Create an account
with an emailed one-time code, and confirm nothing is lost.
Sign in on a second device and see the same progress. Check that codes expire, work only once and are
rate-limited. Then delete the account and confirm that its data is gone.

**Acceptance Scenarios**:

1. **Given** a first launch, **When** the learner passes the age screen and opens the Yoruba
   course, **Then** they can start the first lesson with no sign-up step, and an anonymous learner
   identity is created for the device.
2. **Given** an anonymous learner on a platform that allows identity to survive reinstall, **When**
   they reinstall the app on the same device, **Then** their anonymous progress is restored.
3. **Given** an anonymous learner completes their first lesson, **When** the completion screen
   closes, **Then** they are invited to create an account, and can dismiss the invitation and carry
   on learning. On platforms where anonymous progress cannot survive reinstall, the invitation
   states that their progress is at risk until they create an account. For learners aged 13–17,
   this is stated as neutral information, with no urgency or loss-framing.
4. **Given** a learner dismissed the invitation, **When** they keep learning, **Then** it appears
   again only at defined natural moments (for example after a unit is completed), never in the
   middle of a lesson, and never so often that it gets in the way of learning.
5. **Given** a first launch, **When** the learner enters a date of birth on the age screen,
   **Then** the screen does not reveal the cutoff. A learner below their country's minimum (13 in
   the UK, US and Canada at launch) is not admitted, sees a neutral message, and nothing
   beyond the screen's result is stored. A learner at or above the minimum is admitted.
6. **Given** a learner who signs up or signs in with email, **When** they enter their address,
   **Then** a one-time code is sent to it. Entering the code signs them in and verifies the
   address. No password is ever requested, and no anonymous progress is lost while they wait for
   the code.
7. **Given** an anonymous learner with progress, **When** they create an account with email, Google
   or Apple, **Then** all their progress, including any progress that has not synced yet, belongs to
   the new account, with nothing lost or duplicated.
8. **Given** a learner who has lost access to their email address (or to their Google or Apple
   sign-in), **When** they contact support, **Then** support can recover the same account and its
   progress for them after verifying their ownership of it.
9. **Given** a signed-in learner on a second device, **When** they sign in, **Then** they see the
   same completions and unlocks. Progress made on either device, online or offline, is merged
   deterministically.
10. **Given** a device holding anonymous progress, **When** the learner signs in to an existing
    account instead of creating one, **Then** the anonymous progress is merged into that account.
11. **Given** a signed-in learner with progress that has not synced, **When** they choose to sign
    out, **Then** they are warned and offered the chance to sync first. After signing out, that
    account's data is removed from the device.
12. **Given** a signed-in learner, **When** they choose to delete their account and confirm, **Then**
    the account and all of its data (progress, settings and identity) are permanently deleted from
    Soro and from the device, and the app returns to a fresh first-launch state.

---

### User Story 6 - Follow a designed course and see real progress (Priority: P2)

The learner follows a course designed as a whole: each unit has a can-do goal and a real-life
scenario, opens with phrases they can use straight away, and ends with a review of what they found
hardest. A guidebook for each unit holds its Tips and key phrases. A Soro Score shows how far they
have come and which CEFR level that is. Each unit keeps bringing back what earlier units taught,
and a section review at the end of each section goes over the whole section, weakest items first.
A card at the end of each section lists what they can now do. A learner who already understands some of the language, such as a heritage learner, can take a
test at the start of a later section and skip what they know. If an exercise looks wrong, they can
report it from that exercise.

**Why this priority**: It turns a set of lessons into a course, and gives content problems a way
back to the reviewer. It builds on the P1 loop.

**Independent Test**: With a fixture course of two sections on the synthetic test language, complete
a unit with speaking turned off, check that its review node puts items answered wrong first and
brings back earlier units' items, complete the section review node, check the score and the
milestone card offline, pass a jump-ahead test on a second device and see the
earlier units complete on the first, and report a problem and see it in the reviewer's list.

**Acceptance Scenarios**:

1. **Given** a unit on the course screen, **When** it is shown, **Then** its can-do goal and its
   scenario are at the top of the unit, and its guidebook can be opened without starting a lesson.
2. **Given** a new learner in the first unit, **When** they finish its first lesson, **Then** they
   have learned at least one complete phrase they can use in the unit's scenario, and met no
   alphabet, tone or grammar drill.
3. **Given** a learner who answered some of a unit's items wrongly, **When** they open the unit's
   review node, **Then** those items are practised before items they have never answered wrong, with
   no connectivity needed. **Given** the unit is not the course's first, **Then** about 30% of the
   review node's exercises practise earlier units' items, from any earlier unit whose lessons are on
   the device, the weakest first.
4. **Given** speaking is turned off, **When** the learner takes any lesson, review node, section
   review node or jump-ahead test, **Then** it has its full number of exercises and can be completed or passed.
5. **Given** a learner completes a unit's review node offline, **When** they return to the course
   screen, **Then** the Soro Score has risen by the unit's points and shows its CEFR band (for
   example "Score 25 · A1"). After sync, their other devices show the same score.
6. **Given** a learner completes the last unit of a section, **When** they return to the course
   screen, **Then** the section review node is unlocked and the next section is still locked.
   **When** they complete the section review node and the lesson-complete screen closes, **Then** a
   milestone card lists the can-do goals they have reached in that section, and the next section's
   first lesson unlocks.
7. **Given** a section after the first, **When** the learner passes its jump-ahead test, **Then**
   every earlier unit and every earlier section review node is marked complete, the section's first lesson unlocks, and the score
   includes those units. **When** they do not pass, **Then** nothing is lost or locked, and they
   can try again. **Given** every earlier unit is already complete, **Then** no test is offered.
8. **Given** any exercise the learner has answered, **When** they choose "Report a problem" in the feedback panel and one of: wrong answer
   accepted, correct answer rejected, audio wrong, other, **Then** the report is kept on the device
   until it can be sent, the lesson carries on where it was, and the reviewer sees the exercise, its
   content items and, for a typed answer, what was typed, but nothing that links the report to the
   learner's account, identity or device.
9. **Given** the learner typed an answer, **When** the report screen opens, **Then** it shows exactly
   what will be sent, the typed answer included, before they choose to send it or cancel.
10. **Given** any core lesson after the course's first unit, **When** the learner takes it, **Then**
   about 30% or more of its exercises practise items from earlier units, chosen in the course plan.
11. **Given** a learner who completed units on another device or before reinstalling, **When** the
   app is online (on Wi-Fi, if Wi-Fi only is on), **Then** the completed units' lessons download
   again quietly in the background, and until they arrive reviews use what is on the device,
   without waiting or failing.

---

### Edge Cases

- A learner has no recorded outcomes for some of a unit's items (they jumped ahead, or exercises
  were skipped). The review node ranks them after every item ever answered wrong, and before items
  with outcomes that were never wrong (FR-095).
- An item was answered wrong long ago, with many correct answers since. It still ranks above every
  item never answered wrong (FR-095).
- The course's first unit has no earlier units, so all its review node's exercises come from the
  unit. Whenever the earlier part cannot fill its share (no earlier unit's lessons are on the device,
  or too few of their exercises are playable), the review node's own pool fills the rest, so the node
  is still full length and never waits for a download (FR-095, FR-103).
- An earlier unit's lessons are deleted, or not yet restored, after a review attempt started with
  some of their exercises. Those exercises are skipped like a withdrawn one, with no penalty, and the
  attempt carries on (FR-095).
- The learner deletes a completed unit's lessons to free space. They are not downloaded again
  automatically on that device until the learner downloads them again (FR-039, FR-105).
- A learner passes a jump-ahead test into a later section. The earlier sections' section review
  nodes are marked complete with their units, and can still be replayed (FR-102, FR-103).
- Fewer questions exist for the units a learner has not completed than a jump-ahead test needs. The
  test is topped up from completed earlier units, so it is still full length (FR-102).
- A jump-ahead test completes whole sections. Their milestone cards are not shown one by one; the
  result screen lists the units marked complete, and the test itself is not recorded as a completed
  lesson (FR-101, FR-102).
- The maintainer edits a later section's design after an earlier section was approved or released.
  The earlier section can still be built, corrected and released (FR-087).
- A withdrawal leaves a unit with too few sources to generate all its exercises. The withdrawal
  still reaches devices; the unit's released packs stay as they are until replacements are approved,
  and other units are released as usual. A unit in this state that was never released fails the
  build (FR-092).
- A learner tries to type more than 200 characters into an answer. The answer field stops accepting
  more, so a problem report never needs cutting (FR-098).
- A unit's content changes after a learner completed it (a lesson is added, or an exercise is
  regenerated). Their unit stays complete and their score never goes down (FR-100).
- A jump-ahead test or review node is not downloaded and the device is offline. The learner is told
  it needs downloading, as for any lesson.
- Withdrawals or audio being turned off leave a jump-ahead test with fewer answered questions than
  its minimum. The attempt gives no result and no penalty (FR-102).
- A problem is reported offline, or twice. It is sent once, when the device is next online.
- An approved sentence uses an item whose form is later withdrawn. Every exercise generated from
  it is skipped (FR-013) and the sentence is not used when exercises are next generated.
- A learner types tone marks or underdots using combining characters rather than precomposed ones.
  The answer must be treated identically to the precomposed form.
- A learner types a correct tone mark on the wrong vowel. This is reported as a tone error, not as a
  spelling error.
- An answer has a tone-bearing syllabic nasal (for example "ń", "ǹ", "m̀") with a missing or wrong
  tone. It is classified as a tone error, like vowels are.
- In lenient tone mode, a learner omits a mark that should be high or low. Because Yoruba's mid tone
  is unmarked, this cannot be told apart from typing mid tone. It is accepted, and the correct form
  is shown (see FR-018).
- A learner adds or omits final punctuation, uses different capitalisation, or adds extra spaces.
  These are not counted as errors unless the exercise targets them.
- A learner keeps getting the same exercise wrong. It keeps reappearing, and the lesson remains
  completable once it is answered correctly.
- A learner chooses "can't listen now" and "can't speak now" in the same lesson. The lesson must
  still have enough exercises to complete, or end early as complete.
- An exercise's audio or image fails to load. The exercise is skipped without penalty, and the
  lesson continues.
- The device runs out of storage while a lesson is downloading. The download fails cleanly with a
  message, and the lesson is never left half-available.
- Connectivity drops part-way through a unit download. When connectivity returns (on Wi-Fi only, if
  that setting is on), the download resumes from where it stopped, without re-fetching what has
  already arrived.
- Wi-Fi-only is on and the device is on mobile data when a correction or withdrawal is published.
  The withdrawal applies immediately, because it is only metadata. Corrected media waits for
  Wi-Fi; until then, lessons use the copy already on the device, minus any withdrawn items.
- The learner revokes microphone permission mid-lesson. The remaining speaking exercises are
  skipped or replaced without error or penalty.
- A typed answer differs from the expected answer in two words. The feedback identifies both
  words, and the dimension of each difference.
- In a language whose profile does not use spaces between words, per-word results use the
  profile's segmentation, never spaces.
- A content item that is not approved somehow appears in a lesson package. It must not be shown to
  the learner.
- A language's policy reverts from `auto_with_audit` to `shadow` while items it auto-approved are
  already in downloaded lessons. Those items stay approved and are still presented, unless an audit
  leads to their correction or withdrawal (FR-013, FR-063).
- A validator crashes or times out on an item. The item is treated as failing validation: it is
  never auto-approved, and goes to a human reviewer.
- An item is withdrawn while the learner is in the middle of a lesson that contains it, offline.
  The lesson continues with the downloaded version until the device is next online. After that,
  the withdrawal applies.
- Withdrawals leave a lesson with fewer exercises than the minimum. The lesson still completes with
  the exercises that remain (see FR-029).
- The learner deletes a downloaded lesson that is in progress. Completions and unlocks are kept.
  The in-progress attempt is kept on the device and resumes if the lesson is downloaded again.
- The same lesson is completed offline while a stale remote copy of progress exists. The merge keeps
  the completion.
- A learner who was blocked by the age screen relaunches the app. The block persists on that
  device, so changing the date of birth does not get them in.
- A learner's device country is not one of the launch countries. They are not admitted (see
  Assumptions).
- The exercise that introduces a learning item is skipped (its image fails to load, or it is
  withdrawn). The next exercise that practises the item shows the item's meaning as a "new" hint,
  so the learner is never tested on something they have not been shown (FR-071).
- A unit's Tips have not been downloaded and the device is offline. The course screen says the
  Tips need downloading. Lessons still work, because a unit's Tips travel in each of its lesson
  packs (FR-072).
- The learner answers an exercise that practises several learning items, and the only difference
  is in one item's word. Only that item is recorded with the difference; the others are recorded
  as correct (FR-073).
- The device's appearance changes (for example, automatic dark mode at sunset) while the feedback
  panel is open, with the theme setting on System. The panel restyles in place; the verdict, the
  correct form and the learner's answer are unchanged.
- The learner chooses a very large text size. Every screen wraps rather than truncates, target
  line heights still leave room for stacked marks, and nothing grows into the safe-area insets.
- The learner goes offline before entering an emailed code. Learning continues anonymously, and
  sign-in can be completed later with a fresh code.
- A code is entered after it expires, entered a second time, or guessed repeatedly. It is rejected.
  Repeated wrong attempts and repeated code requests are rate-limited, with a clear message saying
  when the learner can try again.

## Requirements *(mandatory)*

### Functional Requirements

**Platforms**

- **FR-001**: The app MUST be available on iOS and Android phones only. There are no tablet layouts
  and no web app in this feature. The app MUST still run without breaking on iPad in iPhone
  compatibility mode. This is smoke-tested, not designed for.

**Course structure and progression**

- **FR-002**: The system MUST present courses as a target language taught from a base language. For
  this feature, the only available course MUST be Yoruba taught from English, with an English
  interface.
- **FR-003**: A course MUST be organised into ordered sections, each section into ordered units,
  and each unit into ordered lessons (FR-069). Each lesson MUST present 10–15 exercises.
  There are four lesson kinds: a **core lesson**, which holds exactly the exercises it presents; a
  unit **review node** (FR-095), a **section review node** (FR-103) and a **jump-ahead test**
  (FR-102), which each hold a larger pool and present some of it. Only a section review node and a
  jump-ahead test may present more than 15 (FR-102, FR-103).
- **FR-004**: Within a unit, earlier lessons MUST weight toward recognition exercises (choose,
  select, match) and later lessons toward recall and production exercises (type, build, speak), as
  set out in the course content.
- **FR-005**: Only the first lesson MUST be unlocked for a new learner. Completing a lesson MUST
  unlock the next lesson in sequence. The sequence runs through sections, then units, then lessons,
  in their declared order, so finishing a section's last lesson, its section review node (FR-103),
  unlocks the next section's first lesson. A learner MUST be able to replay completed lessons. A
  jump-ahead test is the only other way to unlock a lesson (FR-102).

**Exercise types**

- **FR-006**: The system MUST support these reading/writing exercise types: build a sentence from a
  word bank (target→base and base→target); type a translation (both directions); complete a
  translation by typing a missing word; select the missing word; choose the correct translation;
  match a word to a picture; match pairs across the base and target languages.
- **FR-007**: The system MUST support these listening exercise types: type what you hear; choose what
  you hear; build what you hear from word tiles. All target-language audio MUST be replayable an
  unlimited number of times, at normal and slow speed.
- **FR-008**: The system MUST support these speaking exercise types: listen and repeat; read a
  displayed phrase aloud; speak a translation; choose a dialogue response and say it aloud.
- **FR-009**: In any typing exercise, when speaking is enabled and consent has been given, the learner
  MUST be able to speak the answer instead of typing it.

**Content correctness**

- **FR-010**: All target-language text shown and all audio played MUST come from content items that
  are approved under the approval policy in force for their language and content type (FR-061).
  That includes prompts, word tiles, options, correct-form feedback and dialogue lines. Items that
  are not approved MUST NOT be presented. All target-language audio is AI-generated
  text-to-speech; Soro does not use native-speaker recordings (decided 2026-11-29). Each generated
  clip is a content item approved under the policy in force, like text, and its provenance records
  the provider, voice and generation settings. A rejected clip is regenerated (with adjusted text,
  settings or voice), never recorded. If no text-to-speech provider passes research task R-13 for
  a language, that language ships with audio-dependent exercises turned off: listening exercises
  are excluded and audio-dependent speaking exercises are presented as their replacements, under
  the same rules as listening turned off (FR-028, FR-032), until a provider passes. Audio is
  generated only while content is produced, never while a learner uses Soro, and a clip whose
  text, pronunciation input, provider, voice and settings are unchanged is reused, never generated
  again (decided 2026-11-29).
- **FR-011**: Target-language text MUST always be shown with complete and correct tone marks and
  underdots. The system MUST NOT strip or simplify diacritics for display.
- **FR-012**: Every content item MUST carry its provenance and its approval record (FR-064), and the
  learner-facing app MUST be able to check approval status offline.
- **FR-013**: When a previously approved content item is corrected or withdrawn, any downloaded
  lesson containing it MUST receive the correction, or stop presenting the item, the next time
  the device is online. An exercise that depends on a withdrawn item MUST be treated as skipped
  without penalty.

**Answer validation and feedback**

- **FR-014**: All learner input and expected answers MUST be Unicode-normalised (NFC) before
  comparison.
- **FR-015**: After every answer, the system MUST give immediate feedback stating whether the
  answer was correct, accepted with differences, or incorrect.
- **FR-016**: The system MUST classify differences between the learner's answer and the expected
  answer according to the feature dimensions declared in the active language profile. Each
  dimension MUST be reported separately, and the feedback MUST identify the specific word or words
  that contain each difference (words as segmented by the profile). For Yoruba, those dimensions are tone (wrong or missing
  tone mark, including on syllabic nasals) and underdot/spelling (ọ, ẹ, ṣ and other letter
  differences).
- **FR-017**: Each exercise MUST define a strictness level for each declared dimension:
  - **Strict**: any difference is an error.
  - **Lenient**: a missing mark, or a declared keyboard equivalence (such as "o" for "ọ"), is
    accepted, but a wrong mark is an error.
  - **Ignore**: any difference in that dimension is accepted.

  *Note*: Some tone systems leave one tone unmarked, like Yoruba's mid tone. In those systems,
  lenient mode cannot tell an omitted mark apart from the unmarked tone, so an unmarked syllable
  is always accepted in lenient mode. This is intended. In strict mode it is an error, and
  FR-018 still shows the correct form.

  **Typed answers never require marks** (constitution v3.0.0 Principle III; decided 2026-12-04,
  T159). In typed exercises (typing a translation, a missing word, or what you hear), every
  declared dimension is **ignore**, at every unit stage: missing, wrong or extra marks and the
  profile's declared input equivalences (such as plain letters, or "sh" for "ṣ") are all accepted.
  Authors cannot override this; the schema refuses `strictness` on a typed exercise.

  **Where the marks are shown** to the learner (word tiles, multiple choice, matching), tone and
  underdot default to **strict**, and content authors can set strictness per exercise and per
  dimension, which overrides the default.

  The correct form is always shown after answering (FR-018), as a teaching note, never as a
  mistake.
- **FR-018**: Whenever an accepted answer differs from the expected answer in any declared dimension,
  the feedback MUST show the fully correct form and identify the difference.
- **FR-019**: Exercises with multiple valid answers MUST accept any of the approved alternatives.
- **FR-020**: Capitalisation, surrounding whitespace and final punctuation MUST NOT count as errors
  unless the exercise specifically targets them.
- **FR-021**: An exercise answered incorrectly MUST reappear later in the same lesson until it is
  answered correctly. For lesson completion and reappearance, "accepted with differences" counts
  as answered correctly. A lesson is complete when every exercise that has not been skipped has
  been answered correctly once. An exercise shown again after an incorrect answer MUST carry a
  small "Missed earlier" marker (an icon and words from locale files, announced by screen readers;
  FR-031), so the learner knows why it has come back.

**Speaking**

- **FR-022**: Speech MUST be checked word by word against the expected phrase or phrases, tolerating
  accent and tone variation. Tone accuracy of speech MUST NOT be scored.
  - Each word in the expected phrase is marked as recognised or not recognised.
  - An attempt is accepted when the share of recognised words meets a threshold set per exercise.
    The default is lenient.
  - Unrecognised words MUST still be marked when the attempt is accepted.
  - The per-word comparison MUST be the same for every speech source, and MUST use the language
    profile's normalisation, tone tolerance and input equivalences.
  - The speech source for each language MUST be selected in its language bundle (FR-065), never
    in code. The
    options are a platform speech recogniser, an AI speech model through the Soro backend, or a
    verification mode, in which an audio-capable model judges the recording against the expected
    phrases. Changing a language's speech source MUST NOT require frontend or engine code changes.
- **FR-023**: Per-word results MUST be shown so that the learner sees exactly which word or words
  were not recognised. Word states MUST NOT rely on colour alone (FR-031), and MUST be announced by
  screen readers. Typed-answer feedback identifies the affected words in the same way (FR-016).
- **FR-024**: Before the first recording, the system MUST obtain explicit consent. That consent
  MUST explain the use of recordings and MUST be revocable in settings. Without consent, speaking
  exercises MUST be handled as described in FR-025.
- **FR-025**: When speech checking is unavailable, speaking exercises MUST be skipped or replaced by
  non-speaking exercises, with no penalty, the same outcome as "can't speak now" (FR-027). This
  covers: a speech source that needs a connection while the device is offline; microphone
  permission denied or revoked; consent not given; and service failure. The option to speak
  instead of typing (FR-009) is hidden while speech checking is unavailable. Lesson completion
  MUST NOT be affected.
  If no speech source for a language passes evaluation, that language's lessons MUST NOT include
  speaking exercises, and the option to speak instead of typing MUST be hidden. Speaking is
  enabled by configuration once a source passes. No other part of the learning loop may depend on
  speaking.
- **FR-026**: Recordings MUST be used only to judge the current answer, then discarded. They MUST
  NOT be played back, stored or shared. If speech checking happens off the device, the recording MUST NOT be kept there after
  the answer is judged. This feature MUST NOT offer an opt-in to keep recordings.
  - Any off-device speech provider MUST guarantee zero retention and no training on learner
    audio.

**Skipping and accessibility**

- **FR-027**: The learner MUST be able to choose "can't listen now" or "can't speak now" during a
  lesson. This skips all remaining exercises of that kind for the current lesson, and skipped
  exercises are not recorded as errors. "Can't listen now" also replaces the remaining
  audio-dependent speaking exercises (listen and repeat, dialogue response) with their declared
  replacements (FR-032).
- **FR-028**: The learner MUST be able to turn listening exercises and speaking exercises off
  independently in settings. When one is off, no exercises of that kind are presented, and lesson
  completion and unlocking are unaffected. With listening off, audio-dependent speaking exercises
  are presented as their declared replacements (FR-032).
- **FR-029**: If skipping or withdrawals leave fewer exercises than the lesson minimum, the lesson
  MUST complete with the exercises that remain. Skipping MUST never make a lesson impossible to
  finish.
- **FR-030**: Tone-marked target-language text MUST be exposed to screen readers with its language
  identified as Yoruba and with every diacritic preserved. Feedback MUST describe errors in words
  (for example "missing high tone on the second vowel"), so that it is understandable without
  seeing them.
- **FR-031**: Feedback and states MUST NOT rely on colour alone. Every state MUST also be shown with
  text, an icon or a shape.
- **FR-032**: Every audio-only exercise MUST offer an accessible alternative: a text equivalent,
  or a skip without penalty. Audio-dependent speaking exercises (listen and repeat, dialogue
  response) MUST declare a replacement exercise that does not depend on hearing audio, such as a
  read-aloud or text-based equivalent. The replacement is used when the learner cannot listen.
  When speech checking is unavailable, a replacement that is itself a speaking exercise is skipped
  instead (FR-025).
- **FR-033**: All interface text MUST support dynamic text sizing. All interactive elements MUST meet
  the minimum touch-target size and contrast requirements in the constitution.

**Offline and progress**

- **FR-034**: Learners MUST be able to download lessons for offline use. A downloaded lesson MUST
  include everything needed to complete it (text, audio, images, validation data and approval
  status), and MUST be clearly marked as available offline.
- **FR-035**: A downloaded lesson MUST be completable with no connectivity.
- **FR-036**: Progress MUST be saved on the device as each exercise is answered. It MUST survive the
  app closing and the device restarting, and the learner MUST be able to resume a lesson in
  progress.
- **FR-037**: When connectivity returns, progress made offline MUST sync automatically using a
  deterministic merge rule: lesson completions and unlocks are only ever added, never removed, and
  for an in-progress lesson the most recently updated attempt wins. Progress MUST never be lost or
  duplicated. Progress MUST sync to Soro under the learner's identity: anonymous, or the account it
  is linked to (FR-040 to FR-049). The same merge rule MUST apply across multiple devices.
- **FR-038**: A downloaded lesson MUST either be fully available or not available at all. Failed or
  interrupted downloads MUST NOT leave a lesson partly usable. The lesson stays unavailable while a
  download resumes (FR-060).
- **FR-039**: Learners MUST be able to delete downloaded lessons to free storage. Deleting a download
  MUST NOT affect completions, unlocks or the in-progress state of the lesson. The app MUST NOT
  delete a downloaded lesson on its own, for space or any other reason: only the learner does
  (amended 2026-12-04; completed units' lessons feed reviews, FR-095, FR-105).

**Identity and accounts**

- **FR-040**: A learner MUST be able to start and complete lessons without signing up. On first
  launch, the device MUST be given an anonymous learner identity, and progress MUST sync to Soro
  under that identity.
- **FR-041**: Anonymous progress MUST survive reinstalling the app on the same device wherever the
  platform allows it. Where it cannot, the account invitation (FR-042) MUST tell the learner that
  their progress is at risk until they create an account. For learners aged 13–17, this MUST be
  worded as neutral information, with no pressure or fear-of-loss language (FR-044).
- **FR-042**: After the learner's first completed lesson, and at defined natural moments after
  that, the system MUST invite the learner to create an account. Invitations MUST be dismissible,
  MUST NOT appear mid-lesson, and MUST NOT block learning. After a dismissal, the next invitation
  MUST wait until at least the next unit completion.
- **FR-043**: Learners MUST be able to create an account, and sign in, with email, Google or Apple.
  For email accounts:
  - Sign-up and sign-in MUST use a one-time code sent to the email address. There MUST be no
    passwords.
  - Entering a valid code MUST sign the learner in and verify the email address.
  - Codes MUST expire after a short time and MUST be usable only once.
  - Repeated wrong attempts and repeated code requests MUST be rate-limited.
  - Learners MUST stay signed in on a device until they sign out or delete their account.
  - A learner who has lost access to their email (or their Google or Apple sign-in) MUST be able to
    contact support to recover their account.
- **FR-044**: Before the first lesson, every new learner MUST pass a neutral age screen:
  - The screen asks for a date of birth without revealing the cutoff.
  - The minimum age is set per country as configurable data, not code. At launch it is 13 in the
    UK, US and Canada, which are the only launch markets. Other markets are added later as
    policy data.
  - Learners below their country's minimum MUST NOT be admitted.
  - Only the screen's result MUST be stored: whether the learner was admitted, and whether they are
    13–17 or an adult. The date of birth MUST NOT be stored.
  - Learners aged 13–17 MUST get every feature, with high-privacy defaults under the UK Age
    Appropriate Design Code: no marketing communications or promotional content; no prompts
    nudging them to share more data than a feature needs; and account invitations worded
    neutrally, with no pressure or fear-of-loss language.
- **FR-045**: Creating an account from an anonymous identity MUST transfer all of its progress to
  the account, including progress that has not synced yet, with nothing lost or duplicated.
  Signing in to an existing account from a device with anonymous progress MUST merge that progress
  into the account using the FR-037 rule.
- **FR-046**: A signed-in learner's progress and learner settings MUST sync across all of their
  devices. Settings conflicts are resolved per setting, with the most recent change winning.
  Microphone consent MUST remain specific to each device.
- **FR-047**: Learners MUST be able to sign out. Before signing out, the system MUST warn about
  progress that has not synced and offer to sync it. After sign-out, that account's data MUST be
  removed from the device.
- **FR-048**: Learners MUST be able to delete their account from within the app, after an explicit
  confirmation. Deletion MUST permanently remove the account, its progress and its settings from
  Soro and from the device. An anonymous learner MUST likewise be able to delete their anonymous
  identity and its data.
- **FR-049**: Deletion requires connectivity. If it is requested offline, the learner MUST be told
  so, and no data may be partly deleted.
  A minimal web page MUST also let learners request deletion of their account and its data without
  the app, as Google Play requires. Requests made there MUST verify ownership of the account (for
  example with an emailed one-time code), and MUST delete the same data as in-app deletion.

**Language agnosticism**

- **FR-050**: All Yoruba-specific behaviour MUST come from the Yoruba language bundle (FR-065). Its
  profile declares:
  - Latin script, left-to-right writing and space-delimited words;
  - three tones: high (acute), low (grave) and mid (unmarked);
  - the underdot characters ọ, ẹ and ṣ;
  - tone-bearing syllabic nasals;
  - accepted keyboard input equivalences (such as "o" for "ọ" in lenient mode);
  - Standard Yoruba as the review baseline.

  The learning loop MUST NOT contain any rule that names or assumes Yoruba.
- **FR-051**: The same learning loop MUST run against the synthetic test language, including error
  classification for that language's declared dimensions, with no code differences.
- **FR-052**: All user-facing interface copy MUST come from locale files. Interface language, base
  language and target language MUST be treated as separate settings.

**Content approval (Constitution Principle IV, v2.0.0)**

- **FR-061**: Approval MUST be governed by an approval policy set per language and per content type.
  Content types are data: a kind (text, audio or image), or a finer type declared in the bundle,
  such as single words or sentences. Adding one MUST NOT need a code change. Each item has
  exactly one declared content type. An item whose content type has no policy entry MUST NOT be
  approved or packed. The policy is versioned configuration in the language's bundle (FR-065),
  with an append-only policy change log. The allowed modes are:
  - `human`: a native-speaker reviewer approves every item;
  - `shadow`: a native-speaker reviewer approves every item, and the automated validation scores
    and the agreement between automation and the human decision are recorded;
  - `auto_with_audit`: an item whose automated validation passes the policy's threshold is approved
    automatically, a configurable share of those items is audited by a human, and every other item
    goes to a human reviewer.

  No mode may approve automatically without ongoing human audit. The launch policy for all Yoruba
  content, and for the base-language (English) copy used inside exercises, MUST be `shadow`.
- **FR-062**: Automated validators MUST run on every draft. Each run MUST record a validation score
  for the item, with the result of every individual check. In `shadow` mode, the system MUST record
  whether the automated verdict agreed with the human decision, and MUST report agreement rates per
  language, per content type and per check, with the sample size behind each rate.
- **FR-063**: Moving a language and content type to `auto_with_audit` MUST be refused unless recorded
  Shadow Mode evidence meets the bar in its policy (at least: a minimum agreement rate and a minimum
  sample size), and MUST be logged in the policy change log with the date, the rationale and the
  evidence. Under `auto_with_audit`, the policy's configured share of auto-approved items MUST be
  queued for human audit. If audited agreement falls below the policy's bar, the policy MUST revert
  to `shadow` automatically: no further automatic approvals are made, and the reversion is logged.
  An audit that disagrees with an automatic approval MUST lead to the item being corrected or
  withdrawn under FR-013. Any difference between the published (effective) policy and the
  policy recorded in the repository MUST raise an alert to the maintainer. Detecting it MUST NOT
  require CI to hold production credentials.
- **FR-064**: Every approval MUST record its approver (a human reviewer ID, or an automated policy ID
  and version), the policy version in force when the decision was made, when it was made, and the
  evidence (the validation score and per-check results). Items already approved MUST stay approved
  when a policy changes or reverts. Pack building, pack signing and on-device verification MUST
  accept an item only if it was approved under the policy in force when it was approved, and MUST
  NOT otherwise depend on which kind of approver approved it.

**Language bundles (Constitution Principles I and II)**

- **FR-065**: All configuration specific to a language MUST live in one bundle per language, under
  `content/languages/<languageCode>/`: the language profile, the validators, the external resources
  (corpora, dictionaries, models and tools, each with its licence-audit status), the speech source
  and speech thresholds, AI routing overrides, and the approval policy with its change log. The
  engine, app, pack builder and content pipeline MUST load everything language-specific from the
  bundle, and no code path may name a language. Validators and resources are adapters registered
  by name and referenced from a bundle, so the same adapter can serve several languages.
- **FR-066**: Missing bundle parts MUST degrade gracefully, never break the loop: a language with no
  validators configured can use only the `human` or `shadow` policy; a language with no speech
  source has no speaking exercises (FR-025); a language with no AI routing overrides uses the
  default routing. A language whose required parts (profile, approval policy) are missing or
  invalid MUST NOT be packed.
- **FR-067**: A command MUST scaffold a new language bundle with safe defaults: the `shadow` policy
  (which, with no validators, means a human approves every item), no validators, no external
  resources and no speech source. A documented checklist MUST cover everything a new language
  needs: the profile, the licence audit, the validators, the speech research, reviewer recruitment
  and the review baseline.
- **FR-068**: An external resource (corpus, dictionary, model or tool) MUST NOT be used by any
  validator or by drafting until its licence and commercial-use terms have been audited and
  recorded in the bundle. A resource whose terms are non-commercial or share-alike MUST NOT be used
  to generate content. It may be used only for uses its audit explicitly permits, such as lookup.

**Curriculum structure (language-agnostic; all structure is content data)**

No rule in this group may name a language. Sections, units, learning items, prerequisites and
Tips are course content data, validated by content-schema and checked by the pack builder.

- **FR-069**: A course MUST follow the hierarchy Course → Section → Unit → Lesson → Exercise.
  - Each **section** is mapped to one CEFR level (`A1`, `A2`, `B1`, `B2`, `C1` or `C2`). Sections
    are ordered, and a later section's level MUST NOT be lower than an earlier one's.
  - Each **unit** has one communicative goal, written as a CEFR-style can-do statement (for
    example "Can greet people and introduce yourself"). The statement is base-language content,
    approved like any other item (FR-010).
  - Sections and units are ordered by design, from essential communicative language to more
    advanced. The order is set by the course author in the course data; the system does not
    reorder them.
- **FR-070**: Every word, phrase and grammar point the course teaches MUST be a **learning item**,
  with a stable ID, its kind (word, phrase or grammar point), the unit that introduces it, its
  meaning (an approved base-language content item), and its prerequisites (other learning items).
  Every exercise MUST declare the learning items it practises, and which of them, if any, it
  introduces. A prerequisite MUST be introduced in the same unit or an earlier one, and
  prerequisites MUST NOT form a cycle.
- **FR-071**: **Teach before test.** A learning item MUST be introduced before any exercise uses
  it for recall or production.
  - An introduction is a recognition exercise (choose, select or match; FR-004) in the item's
    introducing unit that shows the item's meaning and marks it as new. It MUST be a
    reading/writing exercise, so that turning listening or speaking off never removes it.
  - In course order (section, unit, lesson, exercise), no exercise may practise an item before
    the exercise that introduces it, and no item may be introduced before all of its
    prerequisites have been introduced.
  - The pack builder MUST reject any lesson that breaks these rules, naming the exercise, the
    learning item and the rule. A replacement exercise counts at the position of the exercise it
    replaces.
  - If an introduction is skipped at run time (media failure or withdrawal), the next exercise
    that practises the item MUST show its meaning as a "new" hint.
- **FR-072**: **Implicit by default, explicit when needed.** Learners learn mainly from exposure
  in exercises. A unit MAY include short **Tips**: explanations of rules a learner would not notice
  from exposure alone (for example, that tone changes a word's meaning).
  - Tips appear outside exercises: at the start of a unit (when the author marks a Tip for it), or
    one tap away from any lesson in the unit. They MUST NOT appear as text inside an exercise
    (FR-053).
  - A Tip is short: a title and a few blocks of base-language explanation and target-language
    examples (with optional audio). Every part of a Tip is a content item approved under the
    policy in force (FR-010, FR-061), and Tips follow the same correction and withdrawal rules
    (FR-013).
  - A unit's Tips are included in each of its lesson packs, so they are available offline.
- **FR-073**: Every answer attempt MUST record the learning items the exercise practised and an
  outcome for each item (correct, accepted with differences, incorrect or skipped), with the
  dimensions of any differences attributed to it. A difference is attributed to an item when it
  falls in that item's words, as segmented by the profile; if it cannot be attributed, every
  practised item gets the exercise's outcome. These records:
  - are kept on the device and synced to the learner's identity as an append-only history,
    merged by union (FR-037), and deleted with the identity (FR-048);
  - never contain answer text or recordings (FR-026, FR-054);
  - are read by the unit and section review nodes (FR-095, FR-103), and are shaped so that future features
    (spaced-repetition review, placement, adaptive practice) can read the history without a data
    migration.
- **FR-074**: The course screen MUST show each section with its level, and each unit with its
  can-do goal and scenario (FR-088). It MUST offer the unit's guidebook (FR-094), which holds the
  unit's Tips (FR-072) where it has any. Level labels come
  from locale files (FR-052); can-do statements and Tips come from approved content.

**Experience**

- **FR-053**: The experience MUST feel modern and premium rather than textbook-like. That means
  smooth transitions between exercises, celebratory but brief lesson completion, consistent design
  components, and no dense instructional text blocks during exercises.

**Appearance and design system (Constitution Principle X, v2.1.0)**

- **FR-075**: The app MUST support a light and a dark theme. By default it follows the device's
  appearance setting, including changes made while the app is open. Learners MUST be able to
  choose System, Light or Dark in settings. The choice MUST be stored on the device, MUST apply
  immediately without a restart and without losing the state of a lesson in progress, and MUST sync
  like other learner settings (FR-046).
- **FR-076**: Every screen MUST respect the device's safe area. No content or control may sit under
  the status bar, the Dynamic Island or notch, or the home indicator. Bottom sheets and bottom bars
  MAY extend their background under the home indicator, but MUST pad their content by the inset.
- **FR-077**: All screens and components MUST follow the design system in `docs/design/`
  (Constitution Principle X): `tokens.json` is the source of truth for colour, type, spacing,
  radii, sizes and shadows; `README.md` sets the usage rules; components match their styles in
  `bundle.css`. UI code MUST use semantic tokens only, never primitive tokens or raw colour values.
  Target-language text MUST use the design system's target typefaces (its `target-*` styles), and
  interface text its interface typefaces. Every typeface MUST be bundled with the app, so offline
  lessons render identically to online ones and no font is fetched at runtime.
- **FR-078**: `docs/design/screens.md` is a non-binding layout reference. Changing a screen's
  layout needs no spec amendment, but the layout MUST stay within the design system (FR-077), and
  the same change MUST update `screens.md` so that it describes the screens as built.

**Audio for target-language text (decided 2026-11-29)**

- **FR-079**: Every exercise that shows target-language text MUST be able to play its audio. The
  prompt sentence MUST play automatically when the exercise appears, unless a screen reader is
  running, in which case it plays only on request, so the screen reader is never talked over. An
  "Autoplay audio" setting in Settings → Lessons (on by default, synced) MUST turn automatic
  playback off.
- **FR-080**: Word-bank tiles and target-language answer options MUST play their own audio when
  tapped. Tapping still selects, places or removes them exactly as before: hearing a tile never
  needs a separate control and never changes the answer. A word-bank tile plays its audio only when
  it is added to the answer line, never when it is returned to the bank (decided 2026-12-04).
- **FR-081**: Tapping a target-language word in a sentence MUST show a small hint with its meaning,
  taken from the word's learning item, and play the word's audio. The hint MUST NOT appear for a
  word that is the answer being tested (it would give the answer away), and it MUST be dismissible
  and readable by screen readers.
- **FR-082**: Every learning item's target form MUST have exactly one audio clip, reused wherever
  that word or phrase appears; every target-language sentence shown MUST have its own clip. Every
  clip is an audio content item approved under the policy in force (FR-010, FR-061). An item or
  sentence without an approved clip MUST block the pack build, except in a language with no
  text-to-speech provider (FR-010), which has no audio at all.
- **FR-083**: Automatic playback MUST NOT happen while "I can't use audio" is on, while listening is
  turned off, or after "can't listen now" in the current lesson. Tap-to-hear (FR-080, FR-081) stays
  available in all of these cases except "I can't use audio".
- **FR-084**: Each audio clip MAY be generated from a hidden pronunciation input instead of its
  displayed text: by default the fully marked text; when a clip is rejected for wrong tones, a
  phonetic transcription with tones (IPA or the provider's phoneme format) produced by the
  language's grapheme-to-phoneme adapter, configured in its bundle. The displayed text and the
  approved transcript never change, the pronunciation input is never shown to learners, and the
  clip's provenance records which input was used. No code path names a language.
- **FR-107**: Learners MUST be able to choose how fast target-language audio plays, with an "Audio
  speed" setting in Settings → Lessons: 0.75×, 0.9× or 1× of the recorded speed, 0.9× by default
  (decided 2026-12-28). It MUST apply to every clip in every language (prompts, listening exercises,
  tiles, options, word hints, Tips and guidebook phrases), keep the pitch unchanged, work offline and
  sync with the other learner settings. Slow play MUST stay noticeably slower than the chosen speed, and
  never below 0.6×.

**Curriculum design and content production (decided 2026-11-30)**

No rule in this group or the next two may name a language. "The maintainer" is the project owner.

- **FR-085**: Course content MUST be produced in four stages, with more use of AI at each:
  1. **Curriculum design**: the spine (FR-086) and each course plan (FR-087): sections, units,
     their order, can-do goals, scenarios and target items. The maintainer decides all of it. AI
     MAY suggest, but MUST NOT set order, and nothing MUST be used until the maintainer approves it.
  2. **Raw content**: AI drafts each unit's items and sentences, with translations, accepted
     answers and audio (FR-090). Validators check them (FR-062), and they are approved under the
     policy in force (`shadow` at launch), at the item and sentence level.
  3. **Exercise creation**: exercises are generated deterministically from approved items and
     sentences (FR-092).
  4. **Personalisation**: exercises answered incorrectly come back in the same lesson (FR-021),
     and the unit and section review nodes target the learner's weakest items (FR-095, FR-103). No AI is called while a learner
     uses Soro for this.
- **FR-086**: There MUST be one **spine**: a language-neutral, versioned outline of sections (each
  with a CEFR level) and units, in order, shared by every course. Each spine unit has a can-do
  goal, a scenario brief, a point value (FR-100) and references to what it was benchmarked against:
  the CEFR Companion Volume, the British Council–EAQUALS Core Inventory and the NCSSFL-ACTFL Can-Do
  Statements. These sources are **for reference only**: the spine MUST be in Soro's own words,
  naming a source's scale or heading at most, and MUST NOT contain text copied or closely
  paraphrased from them. The spine MUST NOT name or assume a language, and its check MUST reject one
  that names any language Soro has a bundle for.
- **FR-087**: Each course MUST have a **course plan** that maps its units to spine units, one to
  one and in spine order, covering as much of the spine as the course has reached. It adds, per
  unit, the can-do goal, the scenario, the target items in teaching order, the **recycled items**
  (FR-104), the key phrases and the Tip topics. Plans are written for speakers of the base language (English at launch), including
  heritage learners who already understand some of the target language.
  - Each plan section corresponds to exactly one spine section, in order.
  - **Approval is per section**, for the spine and for plans (the spine's score bands and jump-ahead
    settings are approved as one part of their own). An approval MUST be bound to the exact content
    approved: editing a section makes that section unapproved again, and no other.
  - Changing a section's reasoning in the spine rationale means the maintainer re-approves that
    section. This is a manual rule; no check enforces it (decided 2026-12-04).
  - Drafting (FR-090) and generation (FR-092) MUST refuse an unapproved section. A section already
    generated from an approved design stays buildable, correctable and releasable from that approved
    version while it, or any other section, is being edited.
  - The spine and course plans MUST be kept in the private content repository. This repository holds
    only a small fixture spine and fixture plans, for tests.
- **FR-088**: Every unit MUST have a can-do goal (FR-069) and a real-life **scenario**: a short
  base-language description of the situation the goal is used in. Both are content data, validated
  by the schema, approved like any other item (FR-010) and shown at the top of the unit. A unit
  without either MUST NOT be packed.
- **FR-089**: **Useful phrases first, rules later.** A course MUST start with phrases that are
  useful straight away, never with the alphabet or tone drills. Grammar and tones are learned
  implicitly, through examples and audio, with short Tips (FR-072), never in standalone grammar
  lessons. `checkCurriculum` MUST reject a course where any of these fails:
  - the first item the course introduces is a phrase, at least half of the items its first unit
    introduces are phrases, and its first unit introduces no grammar point;
  - every unit introduces at least one word or phrase, and every exercise that practises a grammar
    point also practises a word or phrase;
  - every word is used in at least one sentence of the unit that introduces it, so that letters,
    syllables and isolated tone drills cannot be taught as items.
- **FR-090**: AI drafting MUST produce **items** (a target item's form, its meaning, and accepted
  alternatives) and **sentences** (a sentence, its translation, the accepted answers in both
  directions, and the tiles for both) for one unit of an approved plan at a time. It MUST NOT
  produce exercises, choose target items or set order. Every part of an item or sentence is a
  content item with its own provenance, validation and approval record, and every sentence and
  every form has its clip (FR-082). Review has **two passes**: first all the text parts of an item or
  sentence together; then, once its text is approved and its clips are generated, its clips. The
  decision is still recorded for each part (FR-064). Drafts are not published: they MUST be written to
  the private content repository, never to this one.
- **FR-091**: Every word of a sentence, as segmented by the profile, MUST belong to a learning item
  that the sentence's unit or an earlier one introduces. An automated check (FR-062) MUST flag a
  sentence that breaks this, and an exercise MUST NOT be generated from a sentence before every item
  it uses has been introduced (FR-071).
- **FR-092**: Exercises MUST be generated from approved items and sentences by versioned
  **templates**: translate (both ways), word bank (both ways), listen and type, speak, match pairs
  and choose. Generation MUST be deterministic: the same inputs give the same exercises, with the
  same IDs, on any machine. A generated exercise MUST contain nothing but approved content items;
  templates contain no target-language or base-language text, and only template versions approved
  by the maintainer are used. It therefore needs no separate review (constitution Principle IV,
  content composed entirely of previously approved components). Options and distractors are other
  approved items, never text an accepted answer also covers. Teach before test (FR-071) MUST
  hold. Each generated exercise records its template, template version and sources. The pack
  builder MUST reject a generated exercise that regeneration from the same approved design does not
  reproduce. Generation leaves out listening exercises for a language with no audio (FR-010), makes a
  word bank only where it has at least three tiles, and, when a unit no longer has enough approved
  sources, keeps that unit's last generated exercises and stops only that unit's packs from being
  rebuilt; such a unit that was never released fails the build instead (decided 2026-12-04). A
  section whose design is being edited is rebuilt from its last approved version, taken from the
  private content repository's history (FR-087).

**Unit shape and quality loop (decided 2026-11-30)**

- **FR-093**: A unit MUST have about 4–6 lessons, then one **review node**, and a guidebook
  (FR-094). The pack builder MUST warn when a unit has fewer than 4 or more than 6 lessons, and
  MUST fail when it has no review node or the review node is not last. A section MUST end, after its
  last unit, with one **section review node** (FR-103); the pack builder MUST fail when it has none.
- **FR-094**: A unit's **guidebook** MUST hold its Tips and its key phrases, each with its meaning
  and audio. It extends the Tips view (FR-072): it opens from the course screen and from any
  lesson of the unit, and travels in each of the unit's packs, so it works offline.
- **FR-095**: The unit review node MUST present 10–15 exercises chosen on the device, offline, using
  the outcomes already recorded (FR-073) (amended 2026-12-04):
  - **About 70% from the unit, 30% from earlier units**: the number from earlier units is 30% of the
    exercises presented, rounded down (3 of 10, 4 of 15); the rest practise the unit's own items.
  - **The unit's part** comes from the review node's own pool, which holds exercises over every one
    of the unit's items only (at most 60) and introduces nothing.
  - **The earlier part** comes from the exercises of earlier units' lessons (core lessons and review
    nodes) whose packs are **already on the device**, from **any** earlier unit in the course. No
    exercise that introduces an item is used. Review packs carry no copy of earlier units' exercises,
    so pack size is unaffected.
  - **Never blocked**: if an earlier unit's pack is not on the device, the earlier part uses what is
    available; when it cannot fill its share (always so in the course's first unit), the unit's part
    fills the rest. Nothing is downloaded during a review.
  - In each part, items are taken **weakest first**, one exercise each, then round again. Skipped
    outcomes are ignored. The order, weakest first, is:
    1. every item ever answered wrong, however long ago: first those with the fewest outcomes since
       their latest wrong one, then those with more wrong outcomes;
    2. items with no outcomes;
    3. items never answered wrong: first those ever accepted with differences, with the fewest
       outcomes since the latest of those, then the rest.

    **Among equals, the least recently practised first**: the item whose latest outcome is older,
    then course order. So recent outcomes count for more than older ones, and an error is never
    forgotten. In the earlier part, only items with at least one playable exercise on the device are
    ranked.
  - The choice MUST be deterministic for the same history and the same packs on the device, and is
    saved when the attempt starts. It introduces nothing, and in every other way it is a lesson:
    missed exercises come back, skips carry no penalty, and completing it completes the unit and
    unlocks the next lesson. An exercise from an earlier pack that is no longer on the device when it
    comes up is skipped, like a withdrawn one.
  - Full spaced repetition, scheduled for each learner, stays a future spec (Assumptions).
- **FR-096**: Every unit MUST work fully with speaking exercises turned off: every lesson and unit review
  node still has at least 10 exercises, every section review node and jump-ahead test still has its
  full number of questions, and every item is still practised by at least one recall exercise that is not a
  speaking exercise. `checkCurriculum` MUST enforce this, so the course never depends on
  the outcome of R-05.
- **FR-097**: Before a unit is first released, a fluent speaker MUST spot-check it, and the check MUST
  be recorded with the checker's pseudonymous ID, the date, the items, sentences and clips covered and
  the result. The release build MUST refuse a unit with no recorded check, or one that has gained
  items, sentences or clips since its check (a correction of a covered one does not count). Problems
  found are corrected or withdrawn (FR-013) first. The primary reviewer may be the checker until a
  second fluent speaker is found; the record MUST then show that checker and approver are the same
  person. Finding a second fluent speaker is a goal before launch, not a release gate (decided
  2026-12-04).
- **FR-098**: Every exercise MUST offer **Report a problem** once answered, in the feedback panel shown
  after the answer (decided 2026-12-05), with four reasons: wrong answer
  accepted, correct answer rejected, audio wrong, other.
  - A report contains only the reason, the course, lesson, pack version, exercise, the exercise's
    content items and, where the learner typed an answer to that exercise, that answer as typed. It
    MUST NOT contain recordings, what was spoken, a separate comment, or anything else that identifies
    the learner or device.
  - Every typed exercise's answer field MUST accept at most 200 characters and simply stop accepting
    more (decided 2026-12-04), so a typed answer, and a report, is never longer and is never cut. No
    typed exercise may expect an answer longer than 200 characters; the pack build MUST reject one.
    Here, and wherever this limit is checked (answer field, report, database), a **character** is a
    Unicode code point counted after NFC normalisation, so a letter with stacked marks that has no
    single precomposed form (for example ẹ́) counts as more than one.
  - It MUST NOT be stored with, or be linkable to, an account, identity or device. Its ID MUST NOT
    encode a time, only its date is kept, and rate limiting MUST NOT record who sent which report.
  - The report screen MUST show exactly what will be sent, the typed answer included, before the
    learner sends it, and the learner can cancel. Nothing else about the answer is sent.
  - Reports work offline, are sent once, are rate-limited, and never affect the lesson or progress.
    When the device's daily limit is reached, the report screen says so and nothing is queued. A
    report the server refuses for its own rate limits is dropped quietly and not retried.
    Reporting is an explicit act, so it does not depend on the learning-events setting (FR-055).
  - Reports MUST appear in the reviewer's queue for the language, grouped by exercise, until the
    reviewer resolves them. They are deleted after a stated retention period (Assumptions).
- **FR-099**: The maintainer MUST be able to see aggregated error rates per learning
  item, and a list of outliers to recheck. They are for the maintainer's review only: no one else can
  read them, and they are never published or shown in the app.
  - They are computed from the per-item outcomes already synced (FR-073). Nothing new is collected,
    and the result holds no identity or other personal data.
  - Only learners whose synced learning-events setting (FR-055) is on are counted. A learner with it
    off, or with no synced value, is never counted, so an opt-out is always respected, for past
    outcomes too, from when it reaches the server.
  - An item is reported only when at least 10 different learners answered it in the period.
  - The periods are fixed: whole calendar months (UTC) that have ended, one at a time, so that
    overlapping periods cannot be compared to single anyone out.
  - Jump-ahead tests and skipped exercises are not counted.
  - It MUST use only the backend Soro already has, at no extra cost.

**Progress on the spine (decided 2026-11-30)**

- **FR-100**: The learner MUST see a **Soro Score**: the sum of the points of the spine units they
  have completed, with the CEFR band it falls in (for example "Score 25 · A1"). Points and bands are
  defined on the spine, so a score means the same in every course. A unit is complete when its
  review node is complete. The score is worked out on the device from completions, so it works
  offline and syncs with them (FR-037), and it MUST never go down. A released unit's points MUST NOT
  be lowered and no band's threshold raised. The score is a measure of course progress, not a
  certificate of proficiency and not a game: there are no streaks, levels to lose, rankings or
  comparisons with others.
- **FR-101**: When a learner completes a section's section review node (FR-103), the app MUST show a
  **milestone card** listing the can-do goals reached in that section and the current score. It is dismissible, works
  offline, is brief, and is worded neutrally (FR-044).
- **FR-102**: At the start of each section after the first, the learner MUST be able to take a
  **jump-ahead test**, whether or not the section is unlocked. (Nothing comes before the first
  section, so it has none.)
  - Its questions are generated exercises over the items of the earlier units, chosen
    deterministically: first those not yet complete, spread across them, then, if those cannot fill it,
    completed earlier units. It is therefore always full length. It is offered only while an earlier
    unit is incomplete.
  - The number of questions, the share needed to pass and the least number answered are defined on the
    spine. At launch they are 20, 85% and 10.
  - It shows no meanings or word hints, and a missed question does not come back. Skipped
    questions are left out of the share; too few answered questions gives no result.
  - Passing marks every earlier unit complete, and every earlier section's section review node
    (FR-103), and unlocks the section's first lesson, using the same
    grow-only completions as lessons (FR-037). It MUST NOT record item outcomes that did not happen, and
    the test is not itself a completed lesson. The result screen lists the units marked complete;
    their sections' milestone cards (FR-101) are not shown.
  - Failing has no penalty, and the learner can try again.

**Revisiting earlier material (decided 2026-12-04)**

- **FR-103**: Each section MUST end with a **section review node**, after its last unit's review
  node, covering every unit of the section.
  - It presents the number of exercises set on the spine (`sectionReview.questions`; 20 at launch,
    from 15 to 20), chosen on the device, offline and deterministically, from the outcomes already
    recorded, in the FR-095 order (weakest first; among equals, the least recently practised; then
    course order).
  - **The section's part** (about 70%, as FR-095) comes from its own pool, which holds exercises
    over every item the section's units introduce and introduces nothing: first the weakest item of
    each unit, so every unit is covered, then the section's other items in that order, one exercise
    each, then round again.
  - **The earlier part** (30%, rounded down) comes, as in FR-095, from the packs already on the
    device of any unit before the section. In the first section, or when those cannot fill it, the
    section's part fills the rest. It never waits for a download.
  - In every other way it is a lesson: missed exercises come back and skips carry no penalty.
  - Completing it is required to finish the section: it unlocks the next section's first lesson
    (FR-005) and only then is the milestone card shown (FR-101). It adds no points to the Soro Score
    (FR-100), which counts units.
- **FR-104**: **Planned recycling.** Each core lesson MUST revisit earlier material in a planned
  way, not at random.
  - Each plan unit after the course's first lists its **recycled items**: items introduced by earlier
    units, chosen by the maintainer in the plan (FR-087). Drafting uses them in the unit's sentences
    (FR-090), and every recycled item MUST be used in at least one sentence of the unit.
  - Generation (FR-092) places those sentences so that, after the course's first unit, at least 30%
    of each core lesson's exercises practise an item from an earlier unit. An exercise counts when
    it practises any such item.
  - `checkCurriculum` MUST report a core lesson below 30% as a **warning**, and a unit whose core
    lessons together are below 30% as an **error**. The course's first unit is exempt.
  - Recycling introduces nothing and changes no teach-before-test rule (FR-071, FR-091).
- **FR-105**: **Completed units stay on the device** (decided 2026-12-04). The app MUST keep every
  downloaded lesson of a completed unit until the learner deletes it (FR-039). When online, it MUST
  quietly download again, in the background, any lesson of a completed unit that is missing (for
  example after a reinstall or on a new device), under the existing download rules: resumable
  (FR-060), all-or-nothing (FR-038), within the 3 MB pack limit (FR-058) and only on Wi-Fi when
  Wi-Fi only is on (FR-059). These restores need no size prompt, because they are not new
  downloads, and they never interrupt or delay a lesson. A lesson the learner deleted on this device
  is not restored until they download it again. Until a restore arrives, reviews use what is on the
  device (FR-095, FR-103).
- **FR-106**: **Several voices, one clip each** (decided 2026-12-05). A language MAY have several
  text-to-speech voices, each a named character listed in its bundle's `tts.json` (for Yoruba:
  Tola, Kẹ́mi and Bísí). Each learning-item form and each sentence MUST be given exactly one of them,
  chosen deterministically from its ID and balanced across the voices, and MUST keep that voice for
  every later version of its clip, so there is still exactly one clip per form and per sentence
  (FR-082), with no extra generation, cost or review. The voice is part of the clip's fingerprint and
  provenance (FR-010). Adding a voice moves only the items it takes over; removing one moves only
  that voice's items. Learners are not told which voice is which, and see no voice setting.

**Usage data**

- **FR-054**: Soro MUST collect only first-party usage data:
  - crash reports;
  - a small, defined set of learning events (such as lesson started or completed, exercise outcome
    and error dimension, and skip used), tied to the anonymous learner identity.

  Events and crash reports MUST NOT contain answer text, recordings, names, email addresses or
  precise location. Usage data MUST be used only by Soro to improve the app and its content. It
  MUST NOT be used for advertising, MUST NOT be sold, and MUST NOT be collected through
  advertising or third-party tracking SDKs. Service providers that process data on Soro's behalf
  under contract are permitted.
- **FR-055**: Crash reports MUST be on by default for all ages. Learning events MUST be off by default
  for learners aged 13–17, and on by default for adults. Every learner MUST be able to change the
  learning-events setting at any time in settings. If learning events are turned off, events
  queued on the device but not yet sent MUST be discarded.
- **FR-056**: Usage data MUST have a stated retention period, after which it is deleted. It MUST also be
  deleted along with the account or anonymous identity it belongs to (FR-048, FR-049).

**Devices and data use**

- **FR-057**: The app MUST support the iPhone and Android phone OS versions supported by the
  Expo SDK in use (currently iOS 16.4+ and Android 7+). There is no separate hardware floor.
  iOS launches first. Performance targets MUST be verified on a real device, not only on
  simulators or emulators: the developer's iPhone 15 for iOS. Before any Android store release,
  the app MUST also be checked on an Android emulator and on at least one real Android device.
- **FR-058**: A typical lesson download MUST be at most 3 MB, with audio and images compressed.
- **FR-059**: Learners MUST see the download size before downloading a lesson or unit. A "download on
  Wi-Fi only" setting MUST be available. When it is on, no lesson downloads and no corrected media
  are fetched over mobile data. Withdrawals (FR-013) are not affected by this setting: they always
  apply as soon as the device is online, including on mobile data.
- **FR-060**: Interrupted downloads MUST resume rather than restart. Content already on the device
  MUST NOT be downloaded again unless it has changed (corrections and withdrawals under FR-013
  fetch only the changed items).

### Key Entities

- **Language Profile**: Declarative description of a language. It includes script, writing direction,
  word segmentation, orthographic marks, feature dimensions (such as tone and underdot/spelling),
  which tone (if any) is unmarked, keyboard input equivalences and the review-baseline variety. It
  is identified by a `language_code`.
- **Course**: Pairs a target language with a base language. It contains ordered sections.
- **Section**: An ordered group of units mapped to one CEFR level (FR-069).
- **Spine**: The language-neutral, versioned outline every course follows: sections with CEFR
  levels, units in order with can-do goals, scenario briefs and points, the score bands, and the
  jump-ahead settings (FR-086, FR-100, FR-102). Approved by the maintainer.
- **Course Plan**: One course's design: its units mapped to spine units in order, with can-do goals,
  scenarios, target items (the syllabus), key phrases and Tip topics (FR-087). Approved by the
  maintainer; it is never learner-facing itself.
- **Sentence**: A target-language sentence with its translation, accepted answers, tiles and the
  learning items it uses. It holds references to approved content items only (FR-090, FR-091).
- **Exercise Template**: A versioned, approved recipe that turns approved items and sentences into
  exercises of one type. It contains no language text (FR-092).
- **Review Node**: A unit's last lesson, whose exercises are chosen on the device: about 70% from
  its own pool, 30% from earlier units' lessons already on the device, weakest items first (FR-095).
- **Section Review Node**: A section's last lesson, after its last unit, covering every unit of the
  section and, for 30%, earlier units on the device, weakest items first; completing it finishes
  the section (FR-103).
- **Recycled Item**: An item from an earlier unit that a plan unit deliberately reuses in its
  sentences (FR-104).
- **Jump-Ahead Test**: A section's optional test that completes the earlier units when passed
  (FR-102).
- **Spot Check**: A record that a fluent speaker checked a unit before release (FR-097).
- **Problem Report**: A learner's report on one exercise: a reason, content references and, where
  they typed one, the answer, linked to no account, identity or device (FR-098).
- **Unit**: An ordered group of lessons within a section, ending in a review node, with one can-do
  goal and one scenario (approved base-language items), a spine unit, a guidebook (key phrases and
  optional Tips), and a stage that progresses from recognition to production.
- **Learning Item**: A word, phrase or grammar point taught by the course. It has an ID, its
  introducing unit, its meaning (an approved item) and its prerequisites (FR-070). It is course
  data, not learner-facing text in itself.
- **Tip**: A short explanation attached to a unit, made of approved content items, shown at unit
  start or on demand, never inside an exercise (FR-072).
- **Lesson**: A core lesson, a review node, a section review node or a jump-ahead test (FR-003). It presents an ordered set
  of exercises, and has a lock state, offline availability (which can
  be downloaded and deleted) and a completion state for each learner.
- **Exercise**: A single task of one exercise type. It references content items and expected
  answers (including alternatives), sets a strictness level for each dimension, and declares the
  learning items it practises and introduces (FR-070).
- **Content Item**: A piece of text, audio or an image used in exercises. It is keyed by
  `language_code`, and carries its provenance (AI-drafted or human-authored), its approval record
  (FR-064), the variety it was reviewed against, a version, and its status (active, corrected or
  withdrawn).
- **Language Bundle**: Everything language-specific for one `language_code`: profile, validators,
  external resources with licence-audit status, speech source and thresholds, AI routing
  overrides, and the approval policy with its change log (FR-065).
- **Approval Policy**: Versioned configuration in a bundle that sets, per content type (a kind, or a
  finer type declared as data), the mode
  (`human`, `shadow` or `auto_with_audit`), the automatic-approval threshold, the audit share, and
  the evidence bar (FR-061, FR-063).
- **Validation Result**: One automated validation run on one item version: an overall score, an
  automated verdict and the result of every check (FR-062).
- **Policy Change**: An entry in a bundle's policy change log: the date, the old and new mode, the
  reason (a manual change, or an automatic reversion), the rationale and the evidence (FR-063).
- **Answer Attempt**: A learner's response to an exercise: typed, tiled, selected or spoken. It
  records the outcome (correct, accepted with differences, incorrect, skipped), the differences
  classified by dimension and by word, and, for spoken answers, each expected word's status
  (recognised or not recognised). It also records each practised learning item with its own
  outcome (FR-073). It never includes the recording or, in synced history, the answer text.
- **Learner Progress**: For each lesson: completion and unlock state, the in-progress attempt, and a
  sync state. It is merged deterministically on sync, and does not depend on whether the lesson is
  downloaded.
- **Learner Settings**: Interface language, theme (System, Light or Dark), listening on/off,
  speaking on/off, autoplay audio on/off (FR-079), learning-events on/off and Wi-Fi-only downloads, which sync across devices; microphone consent, which is kept per device.
- **Usage Event**: A first-party learning event or crash report, tied to the anonymous learner
  identity. It never contains answer text, recordings, names, email addresses or precise
  location. It is kept for a stated period and is deleted with its identity.
- **Learner Identity**: Who progress belongs to. It starts as an anonymous identity created for a
  device (and kept across reinstalls where the platform allows), and can later be linked to an
  account. It owns all Learner Progress and Settings, and the age-screen result (admitted, plus
  13–17 or adult), never a date of birth.
- **Regional Age Policy**: Configurable data that maps a country to its minimum learner age and any
  age-specific defaults. Launch values: UK, US and Canada 13. No other country is admitted at
  launch.
- **Account**: A learner's sign-in, using an email verified by a one-time code, Google or Apple. It
  links to one Learner Identity, can be recovered through support, and allows progress on multiple
  devices. It can be signed out of, and
  deleted together with all associated data.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time learner can go from opening the app to finishing their first lesson in
  under 7 minutes.
- **SC-002**: Feedback appears within half a second of submitting any typed, tiled or selected
  answer, online or offline.
- **SC-003**: In a test set of learner answers with known errors, 100% of tone-only errors are
  reported as tone, and 100% of underdot-only errors are reported as underdot/spelling, with no
  cross-misclassification.
- **SC-004**: 0 instances of unapproved target-language text or audio reach learners, as measured
  by content audits of released lesson packages.
- **SC-005**: 100% of downloaded lessons can be completed in airplane mode. Lessons containing
  speaking exercises also complete, with any speaking exercise whose speech source needs a
  connection skipped or replaced, with no penalty.
- **SC-006**: 0 lesson completions are lost or reverted across force-quit, restart,
  offline-to-online sync and download-deletion test scenarios.
- **SC-007**: When the microphone, consent or speech checking is unavailable, 100% of lessons
  containing speaking exercises still complete, with those exercises skipped or replaced and no
  penalty recorded. With speaking switched off for a language in configuration, 100% of its
  lessons complete with no speaking exercises presented.
- **SC-008**: A panel of target learners (heritage and non-heritage speakers with varied accents)
  saying the expected phrase is accepted in at least 90% of attempts. Recordings of clearly
  different phrases, made by native speakers, are rejected in at least 90% of attempts. Per word,
  at least 90% of correctly spoken words are marked recognised, and at least 85% of deliberately
  mispronounced or substituted words are marked not recognised.
  *Note*: This target is provisional. Whether speech checking for Yoruba is feasible MUST be
  validated during planning before this target is committed.
- **SC-009**: Every lesson can be completed using only a screen reader, and passes an accessibility
  audit (labels, contrast, text scaling, non-colour feedback) with no critical issues.
  *Note*: This depends on research task R-18, which checks VoiceOver and TalkBack behaviour for
  Yoruba-tagged text (VoiceOver on the developer's iPhone 15; TalkBack in the pre-release Android
  check), and the fallback for when no Yoruba voice exists.
- **SC-010**: In usability testing, at least 80% of participants describe the experience as modern
  or polished rather than textbook-like.
- **SC-011**: The full learning-loop test suite passes against both the Yoruba profile and the
  synthetic test language.
- **SC-012**: A new learner can begin their first exercise within 60 seconds of first launch, with
  no sign-up step.
- **SC-013**: 100% of progress made under an anonymous identity is kept after account creation or
  sign-in, across test scenarios that include progress that has not synced.
- **SC-014**: Progress completed on one signed-in device appears on another within 1 minute of both
  being online.
- **SC-015**: After an account is deleted, none of its data can be retrieved from Soro or from the
  device.
- **SC-016**: 100% of corrected or withdrawn content items reach every affected downloaded lesson the
  next time that device is online. 0 withdrawn items are presented after that.
- **SC-017**: In age-screen tests for every launch country, 100% of under-minimum dates of birth
  are blocked and 100% of eligible ones are admitted. No date of birth can be retrieved from the
  device or from Soro afterwards.
- **SC-018**: A learner can request account and data deletion through the web page without the app,
  and 100% of verified requests remove the same data as in-app deletion.
- **SC-019**: On the developer's iPhone 15, and before any Android release on a real Android
  device, 95% of frames during exercise transitions render in under 32 ms, and feedback appears
  within the SC-002 target. 95% of lesson downloads are 3 MB or smaller.
- **SC-020**: In interrupted-download tests, 0 bytes that have already arrived are downloaded again,
  and unchanged content is never re-fetched.
- **SC-021**: 0 items in released packs lack an approval record that is valid under the policy in
  force when they were approved, as measured by `content verify` and content audits.
- **SC-022**: In tests, 100% of attempts to enable `auto_with_audit` without evidence that meets the
  bar are refused, and 100% of simulated audit runs whose agreement falls below the bar revert the
  policy to `shadow` before any further automatic approval.
- **SC-023**: A new language bundle (the synthetic test language, and a second one scaffolded by the
  language-add command) supports a full lesson, a validation run and a pack build with 0 code
  changes.
- **SC-024**: In pack-build tests, for both a Yoruba fixture course and the synthetic test
  language, 100% of lessons that use a learning item before its introduction, or introduce it
  before its prerequisites, are rejected, and 0 conforming lessons are rejected.
- **SC-025**: 100% of recorded answer attempts carry a per-item outcome for every learning item
  their exercise practises, across online, offline and sync test scenarios.
- **SC-026**: In automated contrast checks, run for every theme the design system defines (Light
  and Dark at launch), 100% of the colour pairs it uses meet WCAG 2.2 AA: 4.5:1 for text (`text`
  and `text-muted` on `bg`, `surface` and `surface-sunken`; each `on-*` token on its fill; each
  status colour on its `-subtle` ground) and 3:1 for control outlines (`border-strong`) and the
  `focus` ring on every surface.
- **SC-027**: 0 raw colour values or primitive-token references in UI code, as measured by the
  lint rule in CI, and 0 typefaces fetched at runtime. In tests at iPhone 15 safe-area metrics,
  0 screens place text or controls inside the status-bar, Dynamic Island or home-indicator insets,
  in both themes.
- **SC-028**: In theme tests covering every screen, 100% of theme changes (a learner choosing
  System, Light or Dark, and the device appearance changing while the theme is System) restyle the
  visible screen without a restart and leave an in-progress lesson's position and answer unchanged.
- **SC-029**: 100% of generated exercises consist only of approved content items, and regenerating
  any course reproduces them byte for byte, for a Yoruba fixture and the synthetic test language.
- **SC-030**: In tests, 100% of drafting and generation runs against an unapproved or since-edited
  spine or plan are refused.
- **SC-031**: In tests, 100% of courses that break FR-088, FR-089, FR-093, FR-096 or FR-104 are rejected (or
  warned about, where the rule says so), and 0 conforming courses are rejected.
- **SC-032**: With speaking turned off, 100% of lessons, review nodes, section review nodes and
  jump-ahead tests in
  released packs have their full number of exercises.
- **SC-033**: Across offline, force-quit, multi-device and course-update tests, the Soro Score is the
  same on every synced device and never goes down.
- **SC-034**: In tests with known histories and known packs on the device, 100% of unit and
  section review nodes, in each part, include every item the learner ever answered wrong that the
  number of exercises allows, before any item never answered wrong, in the FR-095 order, with equals
  least recently practised first; 100% take 30% of their exercises, rounded down, from earlier units
  (any earlier unit, including the course's first) when the packs on the device can fill it, and are
  still full length, with no download, when they cannot; 100% give the same selection for the same
  history and packs; and 100% of section review nodes cover every unit of their section (FR-095,
  FR-103).
- **SC-035**: 0 stored problem reports can be linked to an account, identity or device, 0 contain
  anything the report screen did not show or more than 200 characters of typed answer, 0 error-rate
  results contain an identity or answer text, 0 count a learner whose learning-events setting is off
  or unset, and 0 are given for items with fewer than 10 learners.
- **SC-036**: 0 units are released without a recorded spot check that covers the items they
  introduce and their sentences and clips.
- **SC-037**: In released packs, 100% of units after the course's first have at least 30% of their
  core-lesson exercises practising earlier units' items, every recycled item in the plan is used in
  one of its unit's sentences, and 100% of sections end with a section review node (FR-103, FR-104).
- **SC-038**: In reinstall and new-device tests, 100% of completed units' lessons not deleted by the
  learner are back on the device once it has been online on an allowed network long enough, with no
  learner action; 0 are deleted by the app on its own; and 0 reviews wait for or fail on a download
  (FR-039, FR-105).

## Assumptions

- **Interface language**: English is the only interface language at launch. The interface is still
  built to support others.
- **Content**: Launch content (two short A1 sections; see "Curriculum levels") may be AI-drafted or human-authored. It is
  approved under the Yoruba launch policy (`shadow`: a Standard Yoruba native-speaker reviewer
  approves every item) and is delivered with its approval record. The primary reviewer is the
  project owner, a native speaker (decided 2026-11-29); a second fluent reader spot-checks the
  profile and, when available, each unit. Since 2026-11-30 a recorded spot check by a
  fluent speaker is required per unit before release (FR-097). Until a second fluent speaker is
  found, the primary reviewer may record it, and the record shows that checker and approver are the
  same person. This feature includes the
  command-line content pipeline (drafting, validation, review, audit, approval policies,
  corrections and withdrawals). A web-based review tool is out of scope (spec 002).
- **Audio source**: All target-language audio is AI-generated text-to-speech, chosen per language
  by R-13. Native-speaker recordings are not used. Native speakers rate and approve the generated
  clips; they do not record them.
- **Voices** (2026-12-05): Yoruba uses three designed voices from Google's Gemini API, each a
  character (FR-106; docs/audio/voice-characters.md). A designed voice is deleted by Google after a
  year unused, so each voice's design description is recorded and a reference sample clip is kept
  in the private content repository; a recreated voice may sound slightly different, and its clips
  are regenerated and approved again.
- **Approval policies**: `auto_with_audit` is not expected at launch. It needs Shadow Mode evidence
  first, starting with a baseline over the first 100 drafts once a reviewer is available.
- **Drafting quality**: Drafting may use example sentences retrieved from licence-cleared corpora as
  context, to improve quality. This does not guarantee grammatical correctness; correctness comes
  from the approval policy.
- **Strictness**: Typed exercises always ignore mark differences (FR-017; 2026-12-04). Where the
  marks are shown (tiles, multiple choice, matching), content authors set strictness per exercise
  and per dimension, and the default is strict.
- **Future writing helper**: An optional, profile-driven helper bar for characters and tone marks,
  for learners who want to practise writing with full marks, is a future feature. It is not part
  of this feature.
- **Errors**: A tone mark on the wrong vowel counts as a tone error. A missing or substituted
  underdot, or any other letter difference, counts as an underdot/spelling error.
- **Answer bank**: Each exercise's expected answers, including accepted alternatives, are part of
  the approved content.
- **Speaking replacement**: When a speaking exercise is replaced, the replacement is a
  non-speaking exercise for the same item, drawn from the lesson's approved content (for example a
  listening or typing exercise). When no replacement exists, the exercise is skipped.
- **Speech threshold**: The default "lenient" threshold accepts an attempt when at least 60% of the
  expected words are recognised, rounded down, with a minimum of one word. This is calibrated in
  R-05 before launch. Exercises may set a stricter threshold.
- **Self-assessment and replay**: Self-assessment and replay-and-compare were removed during
  revision (2026-11-28). Neither is part of this feature.
- **Media failures**: Pictures and audio that fail to load cause that exercise to be skipped
  without penalty, rather than blocking the lesson.
- **Accounts**: Accounts were originally listed as out of scope. They were brought into scope during
  clarification (2026-11-28) so that sync has a server identity to belong to.
- **Recordings**: Keeping voice recordings is out of scope. No opt-in to retain them is offered.
- **Anonymous identities**: See FR-041 for reinstall survival and the at-risk notice.
- **Email codes**: Defaults are that codes expire after 10 minutes, a code is rejected after 5
  wrong attempts, and a learner can request at most 5 codes per hour. These are reasonable
  defaults, to be confirmed in planning. Codes are numeric and short enough to type easily.
- **Support recovery**: A support contact channel and a manual process for verifying ownership are
  provided outside this feature. The app only needs to show learners how to contact support.
  Passkeys may be added in a future feature.
- **Usage data retention**: Default retention is 13 months for learning events and 90 days for
  crash reports, to be confirmed in planning and stated in the privacy notice. Problem reports are
  kept 13 months. Because a report is linked to no one, deleting an account cannot find or delete
  reports its owner sent; the report screen and the privacy notice say so.
- **Launch markets**: The UK, US and Canada only. Soro is not offered in Nigerian app storefronts
  at launch. A Nigeria launch is a future decision, gated on research task R-14.
- **Age screen country**: The device's region setting at first launch is enough to determine the
  country in the launch markets. The app is distributed only in the three launch markets. Any
  other region is not admitted until a policy is added for it. Country determination must be
  revisited (R-15) before launching in any market where region spoofing is common.
- **Age screen block**: A blocked result is kept on the device to discourage retrying with a
  different date of birth. The block is not linked to any identity or sent to Soro.
- **Future age work**: Admitting younger learners is a future feature. So is a Nigeria launch,
  which would need a minimum age of 18, or verified parental consent for under-18s, under the
  Nigeria Data Protection Act.
- **Curriculum levels**: Levels and can-do statements follow the Council of Europe's CEFR
  Companion Volume (research A20). Soro writes its own CEFR-style can-do statements for each unit;
  it does not copy descriptors verbatim until R-19 confirms the Companion Volume's terms of use.
  Launch content is the first two sections, both short and both A1, of about 4–6 units each (decided
  2026-11-30), so the launch includes one jump-ahead test, at the start of section 2.
- **Curriculum ownership** (2026-11-30): Soro's curriculum is its own. The sources in FR-086 are
  benchmarks only. The spine and course plans are part of the product, so they are kept with the
  approved course content and all drafts, in the private repository.
- **Content production order** (2026-11-30): the text provider (R-12), the drafting budget and both
  eval sets wait for the first approved section of the Yoruba syllabus. Drafting stays blocked until then.
- **Future specs (recorded, out of scope here)**: spaced-repetition review sessions scheduled for
  each learner; a full placement test that estimates a level; the voice characters (FR-106) also
  speaking English lines outside lessons (recorded 2026-12-05; nothing is built for it here). (The unit review node and the
  per-section jump-ahead test came into scope on 2026-11-30; planned recycling, earlier units in the
  unit review node and the section review node on 2026-12-04. These revisit earlier material in a
  fixed, planned way; full spaced repetition, scheduled per learner, is still a future spec.) Each will
  read the per-item history from FR-073. Candidate approaches for review scheduling are noted in
  research A20 (FSRS; Duolingo's half-life regression model), both subject to R-19.
- **Excluded**: Tablet layouts and a web learning app (future features), the character and
  tone-mark helper bar (future feature), a Nigeria launch (future decision), gamification
  (streaks, XP, gems; the Soro Score is course progress, FR-100), leaderboards, Stories, Radio, video calls, roleplay, scoring the tone accuracy of speech, a web-based content-review tool, keeping voice recordings,
  fully automatic approval without audit (not permitted by the constitution), scheduled
  spaced-repetition review and full placement tests (future specs), and any language
  other than Yoruba (apart from the synthetic test language and a scaffolded second test bundle).

## Clarifications

### Session 2026-11-28

- Q: Where does offline progress sync to, given accounts were out of scope? → A: Accounts are
  brought into scope. Learners start anonymously, with a device identity that syncs to Soro. They
  are invited, but never forced, to sign up with email, Google or Apple after their first lesson,
  and their progress is kept when they do. Signed-in progress syncs across devices. Learners can
  sign out and can delete their account.
- Q: What happens to voice recordings if a learner opts in to keeping them? → A: No opt-in in this
  feature. Recordings are always discarded after the exercise.
- Q: What is the minimum learner age, and do under-18s get restricted features? → A: The minimum
  is set per country as configurable data: 13+ in the UK, US and Canada, and 18+ in Nigeria
  (Nigeria Data Protection Act). A neutral age screen asks for date of birth without revealing the
  cutoff, blocks learners below the minimum, and stores only its result. Learners aged 13–17 get
  every feature, with UK Age Appropriate Design Code high-privacy defaults: no marketing, no
  data-sharing nudges, and neutrally worded invitations. Younger learners and parental consent
  are future work.
- Q: How do learners sign in with email? → A: Email code only, with no passwords. A one-time code
  is sent to the address, and entering it signs the learner in and verifies the email. Codes expire
  quickly and work once, and attempts and code requests are rate-limited. Learners stay signed in
  until they sign out or delete their account. Learners who lose email access recover their account
  through support. Passkeys are future work.
- Q: Besides iOS and Android phones, should this feature also support tablets or the web? → A:
  Phones only, with no tablet layouts and no web app. The app must run without breaking on iPad in
  iPhone compatibility mode (smoke-tested only). A minimal web page lets learners request account
  and data deletion without the app, as Google Play requires. Tablets and web are future work.
- Q: What usage data, if any, should Soro collect? → A: Minimal and first-party: crash reports plus
  a small set of learning events tied to the anonymous learner ID. No answer text, recordings,
  names, emails or precise location. Used only by Soro to improve the app, never for advertising,
  never sold, and no ad or tracking SDKs (contracted processors are allowed). Crash reports are on
  for everyone. Learning events are off by default for ages 13–17, and on for adults, who can opt
  out. Usage data has a stated retention period and is deleted with the account.
- Q: What is the oldest and cheapest phone the app must work well on, and how large can a lesson
  download be? → A: Android 9+ with 2 GB RAM, and iOS 16+ (later amended to 16.4+). A typical
  lesson download is at most 3 MB, and the installed app is under 60 MB. Learners see the download size first, and can choose
  Wi-Fi-only downloads. Interrupted downloads resume, and unchanged content is never re-fetched.
  Performance is verified on a real budget Android device.
- Revision 2026-11-28 (analysis remediation):
  - Withdrawals apply immediately, including on mobile data with Wi-Fi-only on. Wi-Fi-only covers
    lesson downloads and corrected media only (FR-059 and the edge case).
  - Audio-dependent speaking exercises must declare a replacement (FR-032, FR-027, FR-028).
  - SC-019 now has a frame-time target.
- Revision 2026-11-28 (speaking):
  - Speech is now checked word by word, with each word marked recognised or not, and accepted
    against a threshold set per exercise (FR-022, FR-023). Typed feedback also identifies the
    words.
  - The speech source is selected per language in configuration (FR-022), and speaking is
    disabled per language until a source passes R-05 (FR-025).
  - Self-assessment was removed: unavailable speech now skips or replaces the exercise (FR-025).
  - Replay-and-compare was removed: the old comparison requirement was replaced by FR-023, User
    Story 3 scenario 4 was deleted, and the change applies to FR-026.
  - SC-005, SC-007 and SC-008 were updated.
- Revision 2026-11-28 (after planning):
  - The iOS floor was raised to 16.4+ (FR-057), to match current Expo SDK requirements.
  - Typed answers now default to lenient for tone and underdot at every stage, and strict
    applies only where the marks are shown (FR-017).
  - Launch markets were narrowed to the UK, US and Canada. This supersedes the Nigeria age-policy
    value in the earlier minimum-age answer, and a Nigeria launch is future work, gated on R-14.
  - SC-009 now depends on R-18.
- Revision 2026-11-28, following constitution v1.1.0:
  - Added handling for corrected and withdrawn content (FR-013) and deleting downloads (FR-039).
  - Added target platforms (FR-001), the age requirement (FR-044), email verification and recovery
    (FR-043), and the requirement that anonymous identity survives reinstall (FR-041).
  - Clarified that "accepted with differences" counts toward lesson completion (FR-021) and added
    the note on unmarked tones (FR-017).
  - Changed the speech-checking panel in SC-008.
  - Renumbered all functional requirements.
- Revision 2026-11-28 (device floor dropped):
  - The budget-device floor was removed. The answer to "What is the oldest and cheapest phone the
    app must work well on" above is superseded: there is no "Android 9+ with 2 GB RAM" floor, no
    real budget-device testing requirement, and no "installed app under 60 MB" limit.
  - Supported OS versions are now whatever the Expo SDK in use supports, currently iOS 16.4+ and
    Android 7+ (FR-057).
  - Performance targets are measured on the developer's own test phones (FR-057, SC-019). SC-009's
    note on R-18 now refers to those phones.
  - Unchanged: the 3 MB lesson download limit (FR-058), the download-size display and Wi-Fi-only
    setting (FR-059), and resumable downloads (FR-060).
- Revision 2026-11-28 (test devices and launch order):
  - iOS launches first. All manual testing uses the developer's iPhone 15 (FR-057, SC-019).
  - Android is checked on an emulator and on at least one real Android device before any Android
    store release (FR-057). SC-009's TalkBack check moves to that pre-release Android check.
- Revision 2026-11-28, following constitution v2.0.0 (Principle IV: configurable approval policy):
  - FR-010 and FR-012 now refer to approval under the policy in force rather than review status.
  - Added approval policies and Shadow Mode (FR-061 to FR-064), language bundles (FR-065 to
    FR-067) and licence-gated external resources (FR-068), with SC-021 to SC-023.
  - FR-022 and FR-050 now point to the language bundle. The Content assumption now brings the
    command-line pipeline into scope; a web review tool stays out of scope (spec 002).
  - The language-add command scaffolds the `shadow` policy rather than `human`, because the
    constitution makes `shadow` the default for every language. With no validators, `shadow`
    means a human approves every item.
- Revision 2026-11-28 (content types and policy drift):
  - Content types are data. Finer types such as `text.word` can be added with no code change, and
    are matched exactly, with no inheritance (FR-061).
  - Policy drift between the backend and the repository is detected by a scheduled backend job
    that opens an issue. CI checks only what the repository alone can verify (FR-063).
- Revision 2026-11-29 (curriculum structure):
  - Added a language-agnostic curriculum hierarchy: sections mapped to CEFR levels, units with
    can-do goals, learning items with prerequisites, and Tips (FR-069 to FR-072, FR-074).
    FR-003 and FR-005 now run through sections. User Story 1 gains scenarios 8–10.
  - Teach before test is enforced by the pack builder (FR-071, SC-024).
  - Answer attempts record per-item outcomes as a synced, append-only history (FR-073, SC-025).
  - Spaced-repetition review, placement and unit checkpoints are recorded as future specs.
- Revision 2026-11-29, following constitution v2.1.0 (Principle X: the design system in
  `docs/design/`):
  - Added light and dark themes with a System, Light or Dark learner setting, stored on the device
    and synced (FR-075, Learner Settings).
  - Added safe-area handling for every screen (FR-076).
  - All screens and components follow the design system, with bundled typefaces and the target
    typeface for target-language text (FR-077). `docs/design/screens.md` is a non-binding layout
    reference kept current with the screens (FR-078).
  - User Story 1 gains scenarios 11–14; added SC-026 to SC-028 and two edge cases.
- Revision 2026-11-29 (audio source):
  - Soro does not use native-speaker recordings. All target-language audio is AI-generated
    text-to-speech (FR-010, the Audio source assumption). R-13 compares text-to-speech providers
    only, with a blind native-speaker rating.
  - Generated clips are content items approved under the policy in force (`shadow` at launch). A
    rejected clip is regenerated, never recorded. Provenance records the provider, voice and
    settings.
  - A language with no provider that passes R-13 ships with audio-dependent exercises turned off,
    using the existing modality and replacement rules.
- Revision 2026-11-29 (audio for all target-language text):
  - Every exercise that shows target-language text plays its audio: the prompt autoplays (not
    while a screen reader runs), with an "Autoplay audio" setting; tiles and target-language
    options play when tapped; tapping a word in a sentence shows its meaning and plays it
    (FR-079 to FR-081).
  - One approved clip per learning item form, reused everywhere, and one per sentence (FR-082).
  - "I can't use audio", listening off and "can't listen now" stop autoplay; tap-to-hear stays
    except with "I can't use audio" (FR-083).
  - Clips may be generated from a hidden pronunciation input (marked text, or a tone-marked
    phonetic transcription from the bundle's grapheme-to-phoneme adapter), recorded in
    provenance (FR-084).
- Revision 2026-11-29 (reviewer, text-to-speech provider and audio lifecycle):
  - The project owner is the primary Yoruba native-speaker reviewer, with a recommended,
    non-blocking second-reviewer spot check (the native-speaker review assumption).
  - Audio is generated only during content production and reused when nothing about it changed
    (FR-010). The provider and voice are per-language data; R-13's formal check requires tone
    minimal pairs and underdot pairs to be right.
- Revision 2026-11-29 (retry marker):
  - An exercise shown again after an incorrect answer carries a "Missed earlier" marker (FR-021).
- Revision 2026-11-30 (Phase 8b decisions):
  - The R-13 pass bar is fixed. R-12 (text providers) and the drafting budget are deferred until
    the Yoruba syllabus is approved; the eval sets are built from it.
- Revision 2026-11-30 (curriculum design and production):
  - Content is produced in four stages, with AI use increasing at each: design by the maintainer,
    AI-drafted items and sentences, deterministic exercise generation, personalisation (FR-085 to
    FR-092).
  - Courses follow a language-neutral spine, start with useful phrases, and give every unit a can-do
    goal and a scenario (FR-086 to FR-089).
  - Units have about 4–6 lessons, a guidebook and a review node, and work with speaking off (FR-093
    to FR-096). A recorded spot check is now required per unit before release; it was optional
    (FR-097).
  - Added Report a problem and aggregated error rates (FR-098, FR-099), and the Soro Score,
    milestone cards and jump-ahead tests (FR-100 to FR-102). Jump-ahead and the unit review node
    move from future specs into this one.
  - Added User Story 6 and SC-029 to SC-036. Amended FR-003, FR-005, FR-073 and FR-074.
- Revision 2026-11-30 (analysis remediation, curriculum amendment):
  - One weak-item order (FR-095, SC-034); jump-ahead tests topped up to full length, at 20 questions,
    85% and at least 10 answered (FR-102); two review passes, text then clips (FR-090).
  - Designs are approved per section (FR-087). Spine, plans and drafts are private (FR-087, FR-090).
  - Problem reports carry the typed answer (at most 200 characters), shown before sending and linkable
    to no one (FR-098). Error rates: at least 10 learners, ended calendar months, the maintainer only,
    and only where a synced learning-events setting is on (FR-099).
  - Spot checks cover sentences and clips (FR-097). Launch scope is two short A1 sections.
- Revision 2026-12-04: a word-bank tile plays its audio only when added to the answer line, never
  when returned to the bank (FR-080).
- Revision 2026-12-04 (maintainer decisions after the remediation):
  - A second fluent speaker for spot checks is a goal before launch, not a release gate (FR-097).
  - Typed answer fields stop at 200 characters, so reports are never cut; no typed exercise may
    expect a longer answer (FR-098).
  - A section being edited is rebuilt from its last approved version in the private repository's
    history; a held unit that was never released fails the build (FR-092).
  - Re-approving a section after its rationale changes is a manual rule, not enforced (FR-087).
- Revision 2026-12-04 (Yoruba profile review, T159; constitution v3.0.0):
  - Typed answers never require marks: typed exercises ignore every mark difference, and authors
    cannot override it. Strictness stays configurable where the marks are shown (FR-017). The
    correct form is shown as a teaching note, never as a mistake (FR-017, FR-018).
- Revision 2026-12-04 (revisiting earlier material, before Phase 8c):
  - Planned recycling: each plan unit after the first lists recycled items from earlier units, used
    in its sentences, and at least 30% of each core lesson's exercises practise them (a warning per
    lesson, an error per unit) (FR-087, FR-104, SC-037).
  - The unit review node takes about 70% from the unit and 30% from earlier units, weakest first
    and, among equals, least recently practised; its pool may now hold earlier units' exercises and
    still introduces nothing (FR-095, SC-034).
  - A section review node ends each section, covers every unit of it, and must be completed to
    finish the section and before its milestone card; a jump-ahead pass completes earlier ones
    (FR-003, FR-005, FR-093, FR-101 to FR-103). Full spaced repetition stays a future spec.
  - Changed the same day: the earlier-units part of the unit and section review nodes is chosen on
    the device from earlier units' packs already downloaded, from any earlier unit, instead of
    copies capped at 60 in each review pool; it falls back to the node's own pool and never waits
    for a download. Pack size is unaffected. The section review node gains the same 30% earlier
    part. The app never deletes downloaded lessons itself, and restores missing completed units'
    lessons in the background (FR-039, FR-095, FR-103, FR-105, SC-034, SC-038).
- Revision 2026-12-05 (several text-to-speech voices):
  - Yoruba gets three voice characters, Tola, Kẹ́mi and Bísí, as designed voices on Google's
    Gemini API (`gemini-3.8-flash-tts`). Each form and sentence is given one voice from its ID,
    balanced, and keeps it, so there is still one clip per form and per sentence (FR-106, FR-082).
  - The maintainer's informal test of all three (the tone triple ọkọ / ọkọ̀ / ọkọ́ against oko)
    counts as R-13's candidate selection; the formal blind check of the real clips (T135), against
    the fixed pass bar, is still required before release.
  - Designed voices expire after a year unused: design descriptions and reference sample clips are
    kept (the Voices assumption). English lines for the characters are a future spec.
- Revision 2026-12-28 (playback speed): target-language audio plays at 0.9× by default, with an
  "Audio speed" setting (0.75×, 0.9×, 1×), pitch preserved, synced (FR-107).
