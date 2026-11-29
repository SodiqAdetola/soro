# Prerequisites for the US4 flows (T083)

The `us4-*.yaml` flows follow quickstart scenarios 5–8. Unlike `us1-lesson.yaml`, they talk to a
backend, so they need, in addition to a dev build with the dev seed:

1. The local Supabase stack (`cd backend && supabase start`), with the app built against it:
   `SORO_BACKEND_URL=http://<host>:54321 SORO_BACKEND_PUBLISHABLE_KEY=<local publishable key>`.
2. A signed-in session on the device: the identity bootstrap (T092, Phase 5) registers the token
   provider. Until then downloads and sync stay idle and these flows cannot pass.
3. The dev fixture packs released to the local stack (`soro pack publish --env dev`, T133).
4. For `us4-withdraw-correct.yaml`: `pnpm soro content withdraw --item en.wA` and
   `pnpm soro content correct --item en.wB` (Phase 8, T130–T131) run against the local stack
   between the two parts of the flow, as its comments say.
5. Maestro in CI (R-10, T145). Until then they run locally on an Android emulator:
   `maestro test -e APP_ID=<package> frontend/tests/e2e/us4-offline.yaml`.

Byte counts (SC-020, nothing fetched twice) cannot be seen from the UI: they are checked by
`frontend/tests/packs/manager.test.ts` and `spikes/r06-resumable-download`. The flows check what
a learner sees.

# Prerequisites for the US5 flows (T102)

The `us5-*.yaml` flows follow quickstart scenarios 1, 2, 9, 10 and 12. Every flow that starts
from a clear state now passes the age screen first with `_admit.yaml` (an adult date), so the
emulator's **region must be GB, US or CA** (Settings → System → Languages → Region).

1. The local Supabase stack with Mailpit (`cd backend && supabase start`), and the Edge Functions
   served with their secrets: `supabase functions serve --env-file supabase/functions/.env`.
2. The app built against it, as for US4.
3. `-e MAILPIT_URL=http://10.0.2.2:54324` (the host's Mailpit as an Android emulator sees it) and
   `-e EMAIL=<a fresh address per run>`; `_email-code.js` reads the newest code from Mailpit.
4. `us5-second-device.yaml` runs on a second emulator after `us5-account.yaml` on the first.
5. For the FR (non-launch-market) case of scenario 2: set the emulator region to France and run
   `us5-age-screen.yaml` part 2's steps; the block must look the same.

# Prerequisites for the US2 flow (T110)

`us2-listening.yaml` needs only what `us1-lesson.yaml` needs: a dev build with the dev seed, which
now includes the listening lesson `l3` and its five fixture clips. It finishes `l1` and `l2`
(`_finish-l1.yaml`, `_finish-l2.yaml`) to unlock `l3`. `_finish-l2.yaml` pastes the strict-tone
answer "ńzà" from the clipboard, because Maestro's `inputText` is ASCII-only on Android; confirm
`setClipboard` and `pasteText` on the first CI run (R-10, T145). Maestro cannot hear audio, so
whether slow playback keeps its pitch is checked by ear (research R-08).

# Prerequisites for the US3 flows (T123)

`us3-speech-off.yaml` needs only a dev build with the dev seed: the dev course's speech source is
`none`, as Yoruba's is until R-05 (T119) selects one, and its lesson `l3` contains a speaking
exercise (`l3.e11`), so the flow checks that a course with speaking content but no source shows
no speaking at all (SC-007).

`us3-speaking-unavailable.yaml` (quickstart scenario 11) is **pending**: it needs the dev course
routed to a built speech source. No adapter exists until R-05 selects a source and T120 (platform)
or T121 (gateway) builds it. Its part 2 (airplane mode) applies to a gateway source only.
