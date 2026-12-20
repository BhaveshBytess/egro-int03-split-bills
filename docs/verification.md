# Project verification

This guide describes checks that can be repeated from a clean checkout. It contains no assessment attachment or local evidence bundle.

## Automated checks

From the repository root, run:

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

The test suite covers equal expense splitting, balance conservation, expense API validation and history, settlement authorization and amount validation, partial and complete settlements, deterministic repayment suggestions, zero-sum balances, and frontend request and recovery lifecycles.

Relevant test files:

- `server/domain.test.ts`
- `server/api.test.ts`
- `server/bonus-correctness.test.ts`
- `tests/frontend-lifecycle.test.jsx`
- `tests/frontend-bonuses.test.jsx`

## Local walkthrough

Start the API and frontend using the repository-root commands in the README. Sign in with a seeded demo account, create a group with three members, add a ₹100.00 expense, then use the settlement form and repayment suggestions in the group detail. The expected expense shares are 3,334, 3,333, and 3,333 paise. Settlements are limited to existing debt and credit; applying all suggestions should leave every balance at zero.

Browser screenshots and machine-specific runtime logs are not part of this repository. The automated tests and commands above are the reproducible verification record.
