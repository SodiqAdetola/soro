# Spike R-07: does the anonymous identity survive a reinstall?

**Throwaway prototype** for research R-07 (tasks T091). It is not part of the pnpm workspace and
must never be merged into production code (constitution Principle VII). The result is recorded in
`specs/001-core-learning-loop/research.md`, "R-07 results".

It answers:

1. iOS: does a credential in the Keychain (`expo-secure-store`, `AFTER_FIRST_UNLOCK`, the option
   the app uses in `frontend/src/identity/auth.ts`) survive an uninstall and reinstall?
2. Android: does it survive with `expo-secure-store`, and what would Google Block Store or Auto
   Backup give instead, including on devices without Google Play services?

## The probe

[`ReinstallProbe.tsx`](./ReinstallProbe.tsx) is one screen. On first launch it writes a random
marker and the time to secure storage. On every launch it shows whether a marker was found, with
its time. Steps:

1. Copy `ReinstallProbe.tsx` to `frontend/app/r07.tsx` **locally**. Do not commit it.
2. Open `/r07` in the app and note the marker.
3. Uninstall the app, reinstall it, open `/r07` again, and note whether the same marker is shown.
4. Delete `frontend/app/r07.tsx`.

### What each build can show

| Build                           | Cost                    | What step 3 tests                                                                                                                                                                                                          |
| ------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expo Go on the iPhone 15        | free                    | Uninstall and reinstall **Expo Go**. Expo Go owns the Keychain items (its bundle ID, its team), so this shows the iOS Keychain behaviour for an app reinstalled with the same bundle ID, but not for Soro's own bundle ID. |
| Development or TestFlight build | Apple Developer Program | The real answer for Soro's bundle ID. Run it once the membership exists (before iOS release).                                                                                                                              |
| Android emulator in CI          | free                    | `expo-secure-store` after uninstall (expected: gone). Block Store needs Google Play services and a native module, so a development build. Deferred to T158.                                                                |

## Decision (2026-11-29, the developer)

- iOS: `reinstallSafe = true` (Keychain), confirmed on a Soro build before release.
- Android: `reinstallSafe = false` at launch, so learners see the at-risk notice and the
  invitation explains that an account keeps progress safe. Block Store is revisited at the
  pre-release Android check (T158).
