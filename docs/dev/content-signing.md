# Content signing: Ed25519 release keys (R-16, tasks T029)

Lesson packs are signed so that the app can check offline that a pack was built by Soro's release
tooling from approved items only (constitution Principle IV; contracts/lesson-pack.md). This page
covers where the signing key lives, how the app trusts keys, and how keys are rotated.

**Decision (2026-11-28)**: the private release key lives in a **GitHub Actions secret**. A cloud
KMS was considered and rejected for now: it costs money every month and adds setup, and for one
maintainer the Actions secret, scoped to a protected environment, gives enough protection.

## What is signed

- `manifest.sig` holds a hex-encoded Ed25519 signature (128 hex characters) over the UTF-8 bytes
  of the **canonical JSON** (RFC 8785) of `manifest.json`.
- The manifest lists every other file in the pack with its SHA-256 and size, including
  `lesson.json` and `course-config.json`. So the one signature covers the whole pack.
- `manifest.releaseKeyId` says which key signed it.
- Verification (`verifyPack` in `content-schema/src/pack-verify.ts`) uses strict RFC 8032 rules
  (`zip215: false`), pure-JS Ed25519 and SHA-256 (`@noble/ed25519`, `@noble/hashes`), and runs the
  same way in the app (Hermes), in Node (`tools/`) and in Deno.

## Keys and key IDs

| Item                | Value                                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Algorithm           | Ed25519                                                                                                                                                           |
| Private key format  | the 32-byte seed, hex-encoded (64 hex characters)                                                                                                                 |
| Public key format   | 32 bytes, hex-encoded (64 hex characters)                                                                                                                         |
| Key ID format       | `rel-YYYY-NN`, for example `rel-2026-01`                                                                                                                          |
| Trusted public keys | `content/keys/release-keys.json`, the single source of truth. The app (T047, `frontend/src/packs/trusted-keys.ts`) and `soro content verify` (T034) both read it. |
| Private key (CI)    | Actions secret `SORO_RELEASE_SIGNING_KEY`, in the GitHub environment `content-release`                                                                            |
| Key ID (CI)         | Actions variable `SORO_RELEASE_KEY_ID`, in the same environment                                                                                                   |
| Offline backup      | one copy in the maintainer's password manager. Never in the repository, never on a shared drive.                                                                  |

`content/keys/release-keys.json` has this shape:

```json
{
  "keys": [
    { "keyId": "rel-2026-01", "publicKey": "<64 hex>", "status": "active", "addedAt": "2026-11-28" }
  ]
}
```

`status` is one of:

- `active`: new packs may be signed with it, and the app trusts it;
- `retired`: the app still trusts it, so already-installed packs keep working, but nothing new is
  signed with it;
- `revoked`: the app does not trust it, and `soro content verify` fails any pack signed with it.

No release key exists yet: the first one is created when the first non-dev pack is built (T137,
which is blocked by T159). Until then the file has an empty `keys` list.

## Protecting the private key

- The `content-release` environment has a **required reviewer** (the maintainer) and is limited
  to the `main` branch. Environments and their protection rules are free for public repositories.
- Only the release workflow (`soro pack build --env prod` and `soro pack publish`, T033 and T133)
  uses that environment. Pull-request CI never receives the secret, and pull requests from forks
  cannot read secrets at all.
- `soro content verify` needs only the public keys, so it runs in ordinary pull-request CI.
- `tools/` reads the key only from the environment variable `SORO_RELEASE_SIGNING_KEY`. It never
  reads it from a file in the repository, and never logs it.
- gitleaks runs on every pull request (T006). `.gitignore` already excludes `*.key` and `*.pem`.

## Dev and test keys

- **Tests** generate a throwaway key pair in memory. Nothing is written to disk.
- **Dev builds** (T065) use a dev key pair generated on the developer's machine, stored outside
  the repository (for example `~/.config/soro/dev-signing-key`). Its public key is trusted **only**
  in dev builds; the production app configuration never includes it.
- `soro pack build --env prod` refuses to sign with any key whose ID does not appear as `active`
  in `content/keys/release-keys.json`, and refuses anything under `content/fixtures/`.

## Creating a release key

On the maintainer's machine (OpenSSL 3):

```sh
openssl genpkey -algorithm ed25519 -out /tmp/rel.pem
# Private seed (hex): the last 32 bytes of the PKCS#8 DER encoding.
openssl pkey -in /tmp/rel.pem -outform DER | tail -c 32 | xxd -p -c 64
# Public key (hex): the last 32 bytes of the SubjectPublicKeyInfo DER encoding.
openssl pkey -in /tmp/rel.pem -pubout -outform DER | tail -c 32 | xxd -p -c 64
rm -P /tmp/rel.pem   # macOS; use `shred -u` on Linux
```

1. Store the private seed in the password manager and in the `SORO_RELEASE_SIGNING_KEY` secret of
   the `content-release` environment. Set `SORO_RELEASE_KEY_ID`.
2. Add the public key to `content/keys/release-keys.json` as `active`, in a pull request.

## Rotation (planned)

Rotate yearly, or whenever the maintainer's machine or GitHub account may have been exposed.

1. **Create** the new key pair as above, with the next key ID.
2. **Trust it first**: add the new public key as `active` in a pull request, and ship an app
   release that contains it. The app now trusts both keys.
3. **Wait** until the minimum supported app version contains the new key.
4. **Switch**: update the secret and `SORO_RELEASE_KEY_ID`. Rebuild and republish every pack, so
   that all live packs are signed with the new key.
5. **Retire** the old key (`status: retired`). Remove it from the list in a later app release,
   once no supported app version needs it.

## Compromise (emergency)

1. Mark the key `revoked` at once, and create a new key (steps 1–2 above, without waiting).
2. Rebuild and republish every pack with the new key.
3. Ship an app release that no longer trusts the revoked key. Until users update, a pack signed
   with the stolen key would still verify on old app versions, so also review recent
   `packs` rows and Storage uploads for anything not produced by the release workflow.
4. Record what happened and when in this file.

## Why more than one trusted key

The app accepts a **list** of public keys and picks the one named by `manifest.releaseKeyId`. A
pack signed with an unknown or revoked key ID is rejected. That list is what lets a rotation
happen without breaking packs that learners have already downloaded.
