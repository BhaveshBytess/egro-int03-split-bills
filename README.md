# EGRO Track 02 — INT-03 Split Bills

Assessment ID: **INT-03**. This is a React and TypeScript frontend with a Node.js, Express, and TypeScript API. It uses a local in-memory store seeded with three fictional demo users; groups and expenses reset when the API process restarts.

## Run locally

Requirements: Node.js 20.19+ or 22.12+ and npm.

From the repository root, install the exact dependency versions recorded in the lockfile:

```powershell
npm ci
```

In the first terminal, set a fresh local JWT key and start the API:

```powershell
$env:JWT_SECRET = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"
npm run dev:api
```

In a second terminal, from the repository root, start the frontend:

```powershell
npm run dev
```

Open the local URL printed by Vite. The API base URL is `http://localhost:3001/api`. The shell-only secret above is not saved in the repository. For production, provide `JWT_SECRET` through the host's secret manager with at least 32 bytes. The API rejects production startup without a sufficiently long configured key. If `JWT_SECRET` is omitted during local development or tests, the API creates a random process-local key; tokens then stop working after that process restarts.

Available verification commands:

```powershell
npm run typecheck   # TypeScript checks for frontend and backend
npm run build       # Typecheck both sides and build the frontend
npm test            # All automated tests
npm run test:api    # Backend API tests only
npm run test:ui     # Frontend lifecycle and settlement tests
```

## Demo login

Use one of these seeded, fictional assessment accounts:

| User | User ID | Password |
| --- | --- | --- |
| Ava Patel | `user-ava` | `ava-demo-2026` |
| Ben Carter | `user-ben` | `ben-demo-2026` |
| Chloe Nguyen | `user-chloe` | `chloe-demo-2026` |

There is no registration endpoint. These demo passwords are local assessment credentials, not real user data.

## API contract

All endpoints use JSON. Except for login, requests need `Authorization: Bearer <token>`. Invalid or expired tokens return 401. Only group members may read a group or add expenses and settlements; a non-member receives 403.

| Method and path | Behavior |
| --- | --- |
| `POST /api/auth/login` `{ "userId", "password" }` | Returns `{ "token", "user" }` for a seeded user. |
| `GET /api/users` | Lists the seeded users for member selection. |
| `POST /api/groups` `{ "name", "memberIds" }` | Creates a group. The signed-in creator is always included; a group must have at least two unique members. |
| `GET /api/groups` | Lists groups the signed-in user belongs to. |
| `POST /api/groups/:id/expenses` `{ "description", "amount", "paidBy" }` | Adds an expense. `amount` is an integer number of paise and `paidBy` must be a group member. |
| `POST /api/groups/:id/settlements` `{ "from", "to", "amount" }` | Records an integer-paise payment from one group member to another. The authenticated user must belong to the group; both parties must be distinct group members. `amount` must be a positive safe integer and cannot exceed the payer's outstanding debt or the receiver's outstanding credit. |
| `GET /api/groups/:id` | Preserves the existing `members` and newest-first `expenses` fields and adds newest-first `settlements` (`{ id, from, to, amount, createdAt }`) and `suggestions` (`{ from, to, amount }`) arrays. Amounts are integer paise. |

The expense amount is accepted from **100 through 10,000,000 paise inclusive** (₹1 through ₹1,00,000). Requests with non-integer, missing, null, or out-of-range amounts are invalid. Amounts remain integers in API data and are displayed as rupees in the interface.

## Assumptions and answers

For an amount of `A` paise and `N` members, each share starts at `floor(A / N)` paise. The remaining `A mod N` paise are assigned one each in the group's stable member order. For example, ₹100.00 split three ways is 3,334, 3,333, and 3,333 paise. The shares must add up exactly to the expense total so that rounding does not create or lose money. The creator is first in member order, followed by the selected members.

Balances are calculated from the expense history rather than kept as separate mutable totals. For each expense, the payer is credited the full amount and every member, including the payer, is debited their share. A positive balance means other members owe that person; a negative balance means that person owes money. The group's balances sum to zero. Recalculation avoids stale derived totals and is simple for this small in-memory assessment; storing derived balances could be faster at larger scale but would need reconciliation with the expense history.

Settlements are recorded in integer paise and included when balances are recalculated. The `from` member's balance increases by the payment amount (reducing their debt), and the `to` member's balance decreases by the same amount (reducing their credit), preserving a zero-sum total. This assessment assumes settlements repay existing debt: a payment is rejected if it exceeds either the payer's outstanding debt or the receiver's outstanding credit. Settlement history is returned newest first. Repayment suggestions are deterministic greedy transfers in stable group-member order, use integer paise, and do not change recorded data. The algorithm does not claim to minimize the number of transactions globally.

Expenses are shared equally by all group members. Group names and descriptions are plain text. The data store is intentionally in-memory; there is no database setup or persistence across API restarts.

## Scope and verification record

The mandatory assessment flows are login, group creation and listing, member-only access, expense entry, equal splitting, balances, and newest-first expense history. The optional assessment bonuses now include settlement recording, deterministic repayment suggestions, and their financial correctness tests. A persistent database and deployment setup are outside this assessment scope.

The independent requirement-to-evidence matrix is in [docs/track02-acceptance.md](docs/track02-acceptance.md). It separates expected behavior from recorded evidence; only scenarios with retained command or browser outputs should be marked **PASS** there. Pending or unavailable runs remain **UNVERIFIED**.

Track 04 verification outputs are retained in `.handoff/evidence-track04/`. Run `npm run typecheck`, `npm test`, and `npm run build` from the repository root to repeat automated checks. The authenticated API walkthrough verified seeded login, three-member group creation, a ₹100.00 expense, partial settlement, applying repayment suggestions, and zero final balances. An integrated browser walkthrough and desktop/mobile viewport checks could not run: Obscura returned “Transport closed” for browser operations, and the available CUA browser kernel exited with code 134. No browser screenshots are included.
