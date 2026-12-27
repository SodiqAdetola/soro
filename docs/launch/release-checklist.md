# Release checklist

The full checklist is written by T150. This file starts with the Shadow Mode part (T187), so the
review duties are on the list from the first release.

## Approval policy and Shadow Mode (T187)

- [ ] Every content type of every shipped language is `shadow` or `human` in
      `content/languages/<code>/approval-policy.json`, unless a move to `auto_with_audit` was
      published with evidence that meets its bar (`soro report agreement`, `policy_publish`).
- [ ] The server's effective policy matches the bundles: `content_policy_state` for each language,
      and no open `policy-drift` issue (T189).
- [ ] Reviewers know that in Shadow Mode they see validation results but decide independently
      (docs/launch/reviewers.md "Shadow Mode").
- [ ] If any type is `auto_with_audit`: its reviewers have audit duties, and
      `soro review audit list` is empty or being worked through before release.
- [ ] Every pack's items were approved under the policy in force (`soro content verify --env prod`).
