# Track 02 acceptance matrix

This matrix is based on the INT-03 assignment PDF and the Track 02 correction findings. The source PDF at `D:\Downloads\INT-03-split-bills.pdf` was read directly; its SHA-256 is `88393c9a8bcdcda13e59de7f7cb36463dd52f5bb01f0d21348dae4d7b117d39c`. The PDF's rupee range and integer-paise API convention yield inclusive limits of **100..10,000,000 paise**.

**Status rule:** `UNVERIFIED` means no retained execution output is attached to substantiate the behavior. Source paths identify where to run or inspect a scenario; they are not themselves a passing result. A row is `PASS` only when corresponding command/browser evidence is retained in the Track 02 or Track 03 evidence bundle. Keep failed or unavailable scenarios explicit.

| Scenario | Expected | Evidence path/test | Status |
| --- | --- | --- | --- |
| Reproducible dependency install | `npm ci` completes from the repository root using the lockfile. | `.handoff/evidence-track02/npm-ci.log`; `package-lock.json` | PASS |
| Frontend and API type/build verification | `npm run build` checks TypeScript across frontend and API and completes the Vite production build. | `.handoff/evidence-track02/typecheck.log`; `.handoff/evidence-track02/build.log`; `package.json` | PASS |
| Automated domain checks | Split and balance calculations pass automated tests. | `server/domain.test.ts`; `.handoff/evidence-track02/test.log` | PASS |
| Frontend lifecycle tests | Deferred-fetch tests distinguish invalid-login feedback, ignore a stale group response after navigation and a group response after logout, disable the pending login/expense buttons, and prevent duplicate expense submission or false success after refresh failure. | `tests/frontend-lifecycle.test.jsx`; `.handoff/evidence-track02/ui-test.log` | PASS |
| Demo authentication | Each of the three seeded fictional users can log in and receive a JWT; incorrect credentials receive a meaningful authentication error. | `POST /api/auth/login`; `.handoff/evidence-track02/api-test.log` | PASS |
| JWT configuration | No fixed signing-secret fallback. Production requires a configured secret of at least 32 bytes; local unset configuration uses a random process-local secret. Verified subjects must identify seeded users. Malformed bearer headers return 401 safely. | `server/index.ts`; API tests; `.handoff/evidence-track03/production-secret-checks.txt` | PASS |
| Authenticated user lookup | `GET /api/users` returns the three seeded users with a valid token; no or invalid token returns 401. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Group creation rules | `POST /api/groups` includes the creator, requires at least two unique known members, and rejects invalid input with 400. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Group listing and authorization | `GET /api/groups` lists only the signed-in user's groups. Non-members cannot read group details or add expenses and receive 403. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Minimum boundary | 1 paise and 99 paise return 400; 100 paise returns 201. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Interior boundary | 100,001 paise returns 201. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Maximum boundary | 10,000,000 paise returns 201; 10,000,001 paise returns 400. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Other invalid amounts | Negative, fractional, string, missing, null, and otherwise invalid amounts return 400 with a clear message. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Exact equal split | Integer shares add up to the full expense. A remainder is assigned one paisa at a time in stable member order; ₹100.00 among three yields 3,334, 3,333, 3,333 paise. | `server/domain.test.ts`, `server/api.test.ts`; `.handoff/evidence-track02/test.log`, `.handoff/evidence-track02/api-test.log` | PASS |
| Payer validation | The payer must be a member of the group; invalid payer input returns 400. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Calculated balances | Balances reflect expense history, positive means others owe that member, negative means that member owes, and all member balances sum to zero. | `server/domain.test.ts`, `server/api.test.ts`; `.handoff/evidence-track02/test.log`, `.handoff/evidence-track02/api-test.log` | PASS |
| Newest-first expense history with timestamp tie | A later-created expense appears first even when both expenses have the same timestamp. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Malformed JSON and auth failure | Malformed JSON receives 400; missing, invalid, or malformed authorization receives 401. | `server/api.test.ts`; `.handoff/evidence-track02/api-test.log` | PASS |
| Integrated browser flow | User can log in, create a three-member group, add a ₹100.00 expense, and see correct balances and newest-first history. | `.handoff/evidence-track03/browser-runtime.txt`; `.handoff/evidence-track03/api-runtime.json` | PASS |
| Initial authenticated list lifecycle | Groups/users load visibly; controls wait until both requests complete; stale list responses from the previous account cannot overwrite current state. | `tests/frontend-lifecycle.test.jsx`; `.handoff/evidence-track03/ui-test.log` | PASS |
| Saved mutation with failed refresh | After a successful group/expense POST, a failed GET is identified as a saved change; the draft is cleared and recovery retries by GET only, without a second POST. | Frontend regression tests; `.handoff/evidence-track03/browser-runtime.txt`; `.handoff/evidence-track03/ui-test.log` | PASS |
| Logout draft clearing | Group/member and expense drafts are cleared when the current account signs out. | `tests/frontend-lifecycle.test.jsx`; `.handoff/evidence-track03/ui-test.log` | PASS |
| Delayed request lifecycle | Under controlled delayed responses, request-triggering controls remain disabled; duplicate submissions, stale navigation responses, and post-logout responses do not corrupt state; failed requests do not show false success. | `.handoff/evidence-track03/browser-runtime.txt`; frontend regression tests; `.handoff/evidence-track03/ui-test.log` | PASS |
| In-memory store and omitted optional features | App runs without a database; data resets on API restart. Settlement recording and repayment suggestions remain out of scope. | README setup; implementation review | UNVERIFIED |

## Independent verification notes

- The original assignment makes settlement recording, repayment suggestions, unit tests, and mobile behavior optional. This baseline does not implement settlement or repayment suggestions.
- The exact behavior for distributing a fractional remainder is not prescribed by the PDF. Stable member order is the documented implementation assumption; conservation of the total is mandatory.
- The split answer and balance-calculation trade-off are documented in the root README. Automated split, balance, API boundary, and ordering checks passed and their outputs are retained. A live browser walkthrough was completed; screenshots were captured in-session but the browser harness provided no local export path.
- Statuses in this matrix refer to the retained Track 02 and Track 03 command/browser evidence, not only to code inspection or test names.

