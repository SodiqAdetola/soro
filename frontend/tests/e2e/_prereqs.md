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
