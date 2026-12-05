# Spike R-06: resumable Range downloads from Supabase Storage

**Throwaway prototype** for research R-06 (tasks T069). It is not part of the pnpm workspace and
must never be merged into production code (constitution Principle VII). The result is recorded in
`specs/001-core-learning-loop/research.md`, "R-06 results".

It answers:

1. Does the current `expo-file-system` (SDK 58) resume a download after the app is killed?
2. Do Supabase Storage signed URLs honour HTTP Range requests?
3. Does a chunked Range download, killed at 50% and relaunched, fetch any byte twice (SC-020)?

## Run it (local stack only, no cost)

```sh
cd backend && supabase start        # Storage must be running (the CI subset excludes it)
supabase db reset --local           # creates the private `packs` bucket (0005_content.sql)
cd ../spikes/r06-resumable-download
node run.mjs
```

`run.mjs` reads the local service key from `supabase status` at runtime; no key is stored here.
It uploads a 3 MB random object, signs a 300-second URL, probes Range behaviour, then runs
`download.mjs` and `SIGKILL`s it once the staging file passes 50%, relaunches it, and checks the
bytes received and the SHA-256.

## What is not covered here

- The kill test runs in Node, not on a phone. The download strategy is the same one the pack
  manager uses on the device (Range chunks appended to a staging file, resumed from its size),
  and its device half is the Maestro flow `frontend/tests/e2e/us4-resume-download.yaml` plus the
  manual check on the iPhone 15.
- The hosted Supabase CDN: run `run.mjs` against the hosted project once it exists (set
  `API_URL` and a service key in the environment of a maintainer machine, never in CI).
