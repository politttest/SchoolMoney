# SchoolMoney REST API — contract

The frontend is finished and calls exactly these endpoints (`client/src/api/endpoints.ts`).
The **reference implementation** of every endpoint is the MSW mock: `client/src/mocks/handlers.ts`
(line numbers below — if they drift, search the file for the path string, e.g. `/fundraisers/:id/payments`). When in doubt, the mock's behaviour wins — the UI tests run against it.

## Conventions

- Base path `/api`. JSON in/out (except `POST /uploads` = `multipart/form-data`).
- Auth: `Authorization: Bearer <JWT>` on everything except `POST /auth/login`, `POST /auth/register`, `GET /health`.
  The JWT is opaque to the frontend (stored in `localStorage['sm-token']`).
- Request body validation: parse with the listed zod schema from `@schoolmoney/shared`.
  On failure → `400 VALIDATION_ERROR` with `fieldErrors` = `{ [issue.path.join('.')]: issue.message }` (first message per field). See `body()` helper, handlers.ts:74.
- All money fields are integer **grosze**. Dates: `YYYY-MM-DD` for calendar dates, ISO-8601 for timestamps.
- `204` responses have no body. Types in the *Response* column are from `shared/src/api-types.ts`.
- IDs are strings (UUIDs in Postgres; the mock uses readable ids like `u-marta`).

## Error responses

```json
{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "Na koncie zbiórki nie ma tyle środków", "fieldErrors": { "amount": "Saldo zbiórki: 505,00 zł" } } }
```

| HTTP | code | when |
|---|---|---|
| 400 | `VALIDATION_ERROR` | zod failed / business validation of input |
| 401 | `UNAUTHORIZED` | no/invalid token, wrong login → frontend clears token and redirects to /login |
| 403 | `ACCOUNT_BLOCKED` | user blocked by admin (check on login **and** on every authenticated request) |
| 403 | `FORBIDDEN` | logged in but not allowed (not treasurer / not author / not admin) |
| 404 | `NOT_FOUND` | missing **or not visible to this user** (don't leak existence) |
| 409 | `CONFLICT` | duplicate e-mail, already paid, child already in class, child has transactions… |
| 422 | `INSUFFICIENT_FUNDS` | account balance too low |
| 422 | `FUNDRAISER_CLOSED` | fundraiser closed or blocked by admin |
| 422 | `INVALID_CLASS_CODE` | class invite code unknown/expired |
| 422 | `NO_BANK_ACCOUNT` | wallet too low and user has no external IBAN |

Fields in `fieldErrors` the UI maps onto inputs: `email`, `classCode`, `code`, `amount`, `childId`, `iban`, `file`.

## Endpoints

Legend — Auth: `—` public, `U` any logged-in user, `T` treasurer of the class, `A` author of the fundraiser, `ADM` admin.

### Auth & profile

| Method | Path | Auth | Body (zod) | Response | Mock |
|---|---|---|---|---|---|
| POST | `/auth/login` | — | `loginSchema` | `AuthResponse` | 264 |
| POST | `/auth/register` | — | `registerSchema` | `201 AuthResponse` | 272 |
| GET | `/auth/me` | U | — | `CurrentUser` | 297 |
| PATCH | `/me` | U | `profileSchema` | `CurrentUser` | 299 |
| PUT | `/me/bank-account` | U | `bankAccountSchema` | `CurrentUser` | 308 |

- login: wrong e-mail/password → `401 UNAUTHORIZED "Nieprawidłowy e-mail lub hasło"`; blocked → `403 ACCOUNT_BLOCKED`. E-mail is lower-cased by the schema.
- register: creates user (role PARENT) **and** its wallet account (`type PARENT`, number from `generateInternalAccountNumber()`). E-mail taken → `409` + `fieldErrors.email = "Ten adres e-mail jest już zajęty"`. If `classCode` given and unknown → `422 INVALID_CLASS_CODE` + `fieldErrors.classCode`. The code itself is NOT used to enrol anyone (the user adds a child next, on /account).
- `CurrentUser.treasurerOfClassIds` drives all treasurer UI. `externalIban` = user's latest row in `external_bank_accounts` (PUT inserts a new row or updates).

### Dashboard & payments

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| GET | `/dashboard` | U | — | `DashboardDto` | 316 |
| POST | `/payments/pay-all` | U | — | `PaymentResult` | 347 |

pay-all: for every ACTIVE, non-blocked fundraiser visible to the user, pay the full remaining amount for each of the user's own participating children (wallet first, then bank — see BUSINESS_RULES §Payment).

### Children

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| GET | `/children` | U | — | `ChildDto[]` (own children) | 365 |
| POST | `/children` | U | `childSchema` (`avatarUrl` = URL from `POST /uploads`, optional) | `201 ChildDto` | 370 |
| PATCH | `/children/:id` | owner | `childSchema` (full edit: no `avatarUrl` = photo removed) | `ChildDto` | 378 |
| DELETE | `/children/:id` | owner | — | `204` | 387 |
| POST | `/children/:id/join-class` | owner | `joinClassSchema` | `ChildDto` | 398 |
| POST | `/children/:id/leave-class` | owner | — | `ChildDto` | 418 |

- DELETE with any transaction referencing the child → `409 CONFLICT`.
- join-class: unknown/expired/inactive code → `422 INVALID_CLASS_CODE` + `fieldErrors.code = "Kod jest nieprawidłowy lub wygasł"`; child already has ACTIVE enrolment → `409`. Creates enrolment `PENDING`, or `ACTIVE` immediately if the requester is that class's treasurer.

### Classes

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| GET | `/classes` | U | — | `ClassSummary[]` (classes visible to user) | 429 |
| POST | `/classes` | U | `createClassSchema` | `201 ClassDetail` | 434 |
| GET | `/classes/:id` | member | — | `ClassDetail` (`inviteCode` only for treasurer, else `null`) | 443 |
| GET | `/classes/:id/children` | member | — | `ClassChildRow[]` sorted by last name (pl) | 450 |
| GET | `/classes/:id/pending` | T | — | `PendingEnrollment[]` | 473 |
| POST | `/classes/:id/enrollments/:enrollmentId/approve` | T | — | `204` | 492 |
| POST | `/classes/:id/enrollments/:enrollmentId/reject` | T | — | `204` | 492 |
| POST | `/classes/:id/invite-code` | T | — | `{ code, expiresAt }` (new code, old deactivated) | 508 |
| DELETE | `/classes/:id/children/:childId` | T | — | `204` (enrolment → REMOVED) | 516 |

- POST /classes: creator becomes treasurer; generate invite code `"<CLASSNAME up to 4 chars>-XXXX"` (alphabet without 0/O/1/I, must match `CLASS_CODE_RE`); create the class `CLASS_GROUP` conversation with the creator as member.
- approve: also add the child's parent to the class group conversation.

### Fundraisers

| Method | Path | Auth | Body / query | Response | Mock |
|---|---|---|---|---|---|
| GET | `/fundraisers?classId=` | U | optional `classId` | `FundraiserSummary[]` newest first | 527 |
| POST | `/fundraisers` | T (of `classId`) | `createFundraiserSchema` | `201 FundraiserDetail` | 534 |
| GET | `/fundraisers/:id` | member | — | `FundraiserDetail` | 563 |
| PATCH | `/fundraisers/:id` | A, open | `updateFundraiserSchema` + `fundraiserDatesIssue(…, stored startDate)` | `FundraiserDetail` | 568 |
| POST | `/fundraisers/:id/close` | A, open | — | `FundraiserDetail` (status CLOSED) | 578 |
| GET | `/fundraisers/:id/transactions?kind=` | member | `payments` \| `withdrawals` \| `refunds` | `FundraiserTransactionRow[]` | 611 |
| POST | `/fundraisers/:id/payments` | member, open | `paymentSchema` | `PaymentResult` | 640 |
| POST | `/fundraisers/:id/payments/:childId/withdraw` | member, open | — | `204` | 649 |
| POST | `/fundraisers/:id/withdraw` | A, open | `withdrawSchema` | `204` | 672 |
| POST | `/fundraisers/:id/deposit` | A, open | `depositSchema` | `204` | 693 |
| POST | `/fundraisers/:id/invoices` | A | `invoiceSchema` | `201 InvoiceDto` | 714 |

"member" = user can see the fundraiser's class (treasurer or parent of an ACTIVE child), admin can see all; otherwise `404`.
"open" = `status = ACTIVE` and not blocked, else `422 FUNDRAISER_CLOSED`.
`kind` mapping: payments → CONTRIBUTION + CONTRIBUTION_WITHDRAWAL; withdrawals → TREASURER_WITHDRAWAL + TREASURER_DEPOSIT; refunds → REFUND.
Exact error messages / fieldErrors for payments and withdrawals: see handlers.ts:150 (`validatePayment`) and 672–712.

### Uploads

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| POST | `/uploads` | U | multipart, field `file` | `201 UploadResult { url }` | 725 |

Store under `server/uploads/`, serve statically at `/uploads/<name>`; return `url: "/uploads/<name>"`.
Limits: images (logo) ≤ `LIMITS.LOGO_MAX_BYTES`, invoices (pdf/jpg/png) ≤ `LIMITS.INVOICE_MAX_BYTES`. Missing file → `400` + `fieldErrors.file`.

### Wallet

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| GET | `/wallet` | U | — | `WalletDto` | 736 |
| GET | `/wallet/transactions` | U | — | `WalletTransactionRow[]` (signed amounts, newest first) | 750 |
| POST | `/wallet/top-up` | U | `topUpSchema` | `WalletDto` | 752 |
| POST | `/wallet/payout` | U | `payoutSchema` | `WalletDto` | 772 |

Row labels (title/subtitle per transaction type) — copy from `walletRow()` in `client/src/mocks/selectors.ts`.

### Reports

| Method | Path | Auth | Query | Response | Mock |
|---|---|---|---|---|---|
| GET | `/reports/fundraiser/:id` | member | `from?`, `to?` (`reportQuerySchema`) | `ReportDto` | 795 |
| GET | `/reports/child/:id` | parent of child or treasurer of its class | same | `ReportDto` | 817 |
| GET | `/reports/class/:id` | member | same | `ReportDto` | 833 |

Summary: `paidIn` = Σ CONTRIBUTION − Σ CONTRIBUTION_WITHDRAWAL; `withdrawn` = Σ TREASURER_WITHDRAWAL + Σ REFUND − Σ TREASURER_DEPOSIT (everything that left the fundraiser accounts); `balance` = paidIn − withdrawn (equals the real account balance); `missing` = unpaid part of ACTIVE fundraisers. Row/summary computation: `reportFor()` handlers.ts:168. CSV/PDF export is done in the browser.

### Chat (polling every 4 s, no WebSocket)

| Method | Path | Auth | Body | Response | Mock |
|---|---|---|---|---|---|
| GET | `/conversations` | U | — | `ConversationSummary[]` (latest message first) | 846 |
| GET | `/conversations/contacts` | U | — | `ChatContact[]` | 852 |
| POST | `/conversations` | U | `startConversationSchema` | `201 ConversationSummary` (reuses existing 1:1) | 873 |
| GET | `/conversations/:id/messages` | member | — | `ChatMessage[]` oldest first | 894 |
| POST | `/conversations/:id/messages` | member | `messageSchema` | `201 ChatMessage` | 911 |
| POST | `/conversations/:id/read` | member | — | `204` (sets `last_read_at`) | 922 |

Contacts: parents/treasurers of the user's classes; for admin — all treasurers. Conversation type: `ADMIN_TREASURER` if either side is admin, otherwise `DIRECT`. Title/subtitle/unread rules: `conversationSummary()` handlers.ts:225.

### Admin (all `ADM`, others → 403 FORBIDDEN)

| Method | Path | Body / query | Response | Mock |
|---|---|---|---|---|
| GET | `/admin/stats` | — | `AdminStats` | 931 |
| GET | `/admin/users?q=&treasurers=true` | — | `AdminUserRow[]` (parents only) | 942 |
| GET | `/admin/fundraisers?q=` | — | `AdminFundraiserRow[]` | 972 |
| GET | `/admin/alerts` | — | `AdminAlert[]` | 993 |
| POST | `/admin/users/:id/block` · `/unblock` | `blockSchema` (block only) | `204` | 1012 |
| POST | `/admin/fundraisers/:id/block` · `/unblock` | `blockSchema` (block only) | `204` | 1012 |
| GET | `/admin/report` | — | `ReportDto` (all classes) | 1024 |

Blocking an admin → `403`. Log every block/unblock in `admin_actions` (reason from body).

### Health

`GET /api/health` → `{ status: "ok", database: "connected" }` (already implemented).
