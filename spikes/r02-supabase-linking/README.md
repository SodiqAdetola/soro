# Spike R-02: Supabase anonymous-to-account linking

**Throwaway prototype** for research R-02 (tasks T011). It is not part of the pnpm workspace and
must never be merged into production code (constitution Principle VII).

It answers these questions:

1. Does an anonymous user keep the same `user.id`, and their progress, when they link an email
   using a one-time code? Supabase issue
   [#25787](https://github.com/supabase/supabase/issues/25787) reports that codes expire or are
   rejected after `updateUser({ email })`.
2. Do Google and Apple `linkIdentity()` work in the same way?
3. When a learner signs in to an **existing** account, what happens to the anonymous progress?

## 1. Set up the Supabase project (you)

1. Create a project in the **London (eu-west-2)** region (research A3). It is a spike project:
   delete it when R-02 is recorded.
2. **Authentication → Sign In / Providers**:
   - turn on **Allow anonymous sign-ins**;
   - turn on **Allow manual linking** (needed for `linkIdentity()`);
   - turn on **Email**.
3. **Authentication → Emails → Templates**: make sure the **Change Email Address** and **Magic
   Link** templates include `{{ .Token }}` so the email contains a code, not only a link.
4. **Authentication → URL Configuration**: add `http://localhost:3000/callback` to the redirect
   URLs.
5. For Google and Apple: configure each provider with its OAuth client ID and secret.
6. Run [`setup.sql`](./setup.sql) in the SQL editor.
7. Copy `.env.example` to `.env.local` and fill in the project URL and the **publishable (anon)**
   key. Never use the service-role key here. `.env.local` is git-ignored.

The built-in email sender is rate limited to a few emails per hour, so space out the runs or set
up custom SMTP.

## 2. Run the scenarios

Use the exact email address the SMTP sender can deliver to. Each `*-start` step sends one email;
pass its code to the matching `*-verify` step. Sessions between steps are kept in
`.spike-state.json`, which is git-ignored because it holds refresh tokens.

```sh
cd spikes/r02-supabase-linking
pnpm install --ignore-workspace
pnpm spike link-start <email>       # question 1: email 1
pnpm spike link-verify <code>
pnpm spike existing-start           # question 3: email 2
pnpm spike existing-verify <code>
pnpm spike oauth-link google        # question 2 (needs the Google provider configured)
pnpm spike oauth-link apple         # question 2 (needs an Apple Developer account)
```

Each check prints `PASS` or `FAIL`, with the error text where there is one.

## 3. Record the outcome

Copy the output into research.md R-02, then decide:

- **All pass**: confirm decision A3 (Supabase).
- **The email-code link fails**: choose a workaround, for example a server-side link Edge
  Function that verifies our own code and calls the admin API, or reconsider Firebase (A3a).
- Write down the merge flow for signing in to an existing account (the `existing-account`
  scenario prints the expected shape).
