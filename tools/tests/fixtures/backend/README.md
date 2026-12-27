# Recorded backend responses (T174)

Responses for the policy commands' backend calls (contracts/backend-api.md), so tests make no
network calls and need no credentials. The backend functions themselves arrive in Phase 8b
(T128 and the policy functions); these files follow the shapes `tools/src/commands/policy.ts`
documents. Re-record them from the real functions once those exist. Values are test data.
