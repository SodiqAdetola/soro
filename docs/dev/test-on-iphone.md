# Try a finished unit on your iPhone

Play one finished unit of a real course in the real app, on your own iPhone, before the rest of the
plan is ready. Nothing is released or uploaded, and it is free: the app runs in Expo Go, from this
Mac. Releasing still needs every unit of the plan (spec 002 FR-046, research D21).

## Before you start

- The unit's page in the console shows **Lessons: Done**. The spot check may come later; you are told
  if there is none.
- **Expo Go** is on the iPhone (free, App Store) and up to date.
- The iPhone and the Mac are on the **same Wi-Fi**.
- Once only: the same free Expo account is signed in on both. On the Mac,
  `pnpm --filter @soro/frontend exec expo login`; on the iPhone, in Expo Go. Without it, scanning the
  code can fail with "You need to be signed in to Expo Go and Expo CLI".

## Run it

```sh
cd ~/soro
pnpm --filter @soro/frontend start:unit u01
```

1. It checks that the unit's lessons are up to date, builds its packs and shows a QR code. If the
   unit is not ready, it says why and stops.
2. Point the iPhone's Camera at the QR code and open it in Expo Go. The first load takes a minute or
   so. If iOS asks to let Expo Go find devices on your network, allow it.
3. Answer the age question. The course shows that unit only: its lessons, its review, and a section
   review made from what is there (the real one needs the whole section).
4. Press Ctrl-C on the Mac when you are finished.

A later unit (`start:unit u03`) comes with the units before it, which it builds on.

## After you change something

Make the unit's lessons again if the console asks, press Ctrl-C, run the same command and reopen it
on the phone. Changed lessons replace the old ones. Your progress on the phone is kept; to start as a
new learner, delete the project's data by removing and reinstalling Expo Go.

## If it does not open

- **The phone cannot connect**: check that both are on the same Wi-Fi, with no VPN, and that macOS is
  not blocking incoming connections for Node (System Settings → Network → Firewall).
- **You would rather not sign in**: add `--offline` to the command and type the `exp://` address it
  prints into Expo Go by hand.
- **"Project is incompatible with this version of Expo Go"**: update Expo Go.

Expo Go has no speech recogniser for Yoruba, so speaking exercises appear as typed ones.

The packs are bundled through `frontend/src/packs/dev-seed.generated.ts`, which is private content and
gitignored. `pnpm --filter @soro/frontend start:dev` replaces it with the public fixture course.
