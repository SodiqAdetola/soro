# Licence audit: {{languageCode}} (R-19)

`soro language add {{languageCode}}` wrote this file from `docs/languages/licence-audit-template.md`.
It is the evidence behind `content/languages/{{languageCode}}/resources.json`
(contracts/language-bundle.md "resources.json"; spec FR-068). Not legal advice.

Every resource stays `pending` with no `allowedUses` until its row here is complete. The schema
enforces the rules below, so a resource with unknown terms can never be `cleared`.

## Rules (FR-068)

- Not `cleared` means no `allowedUses` at all.
- `unknown` licence terms block `cleared`.
- Non-commercial (`commercialUse: no`) or share-alike (`shareAlike: yes`) resources are never used
  for `draftingContext`, so they never help generate content. Lookup-only use is allowed only where
  the terms permit it.
- A model's audit covers its training data as well as the model itself.

## Resources

| Resource ID | Kind | Source | Licence | Commercial use | Share-alike | Attribution | Status | Allowed uses | Auditor, date |
| ----------- | ---- | ------ | ------- | -------------- | ----------- | ----------- | ------ | ------------ | ------------- |
|             |      |        |         |                |             |             |        |              |               |

## Evidence

For each resource: link to the licence text you read, quote the clauses on commercial use,
share-alike and attribution, and record any written permission received.

## Attribution owed

List the attribution text each cleared resource requires, and where Soro shows it.
