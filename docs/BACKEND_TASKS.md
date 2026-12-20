# Backend tasks — ordered checklist

Goal: replace the MSW mock with a real Express + Prisma backend **without changing the frontend**.
Done = the app works with `VITE_USE_MOCKS=false` exactly as it does with mocks.

Read first: [CLAUDE.md](../CLAUDE.md) → [API.md](API.md) → [BUSINESS_RULES.md](BUSINESS_RULES.md).
For each endpoint open the mock handler (line number in API.md) and port its logic 1:1 to Prisma.

Already done — do not redo:
- `shared/` — all zod schemas, DTO types, `formatPLN`, `isValidIban`, `generateInternalAccountNumber`. Import from `@schoolmoney/shared`.
- `server/prisma/schema.prisma` + migrations (incl. `users.phone`, `fundraisers.allow_partial_payments`).
- Docker setup (`docker-compose.yml`, `server/Dockerfile`, `client/Dockerfile` + nginx proxy for `/api` and `/uploads`).
- Frontend + 48 UI tests (they run against the mock and must stay green).

---

## 0. Setup

- [ ] `npm install` at repo root; `docker compose up db -d` (Postgres on `localhost:5433`).
- [ ] `cp server/.env.example server/.env`; `npm run db:deploy -w server`.
- [ ] Add runtime deps: `npm i jsonwebtoken multer -w server` and `npm i -D @types/jsonwebtoken @types/multer -w server`. (`vitest`, `supertest`, `@types/supertest` are already installed; `npm test` at root already runs server tests; `cors` not needed — Vite and nginx proxy `/api`.)
- [ ] Server tests (`server/src/**/*.test.ts`, Vitest + supertest on the exported `app`) need a **separate test database**, never the dev one:
  - locally: create DB `schoolmoney_test` in the compose Postgres and put `DATABASE_URL=...localhost:5433/schoolmoney_test?schema=public` in `server/.env.test`; load it in `server/vitest.config.ts` (`test.env` / dotenv) and run `prisma migrate reset --force --skip-seed` in a `globalSetup`.
  - CI already provides Postgres with `DATABASE_URL` pointing to `schoolmoney_test` and runs `prisma migrate deploy` before tests.
  - Each test file seeds what it needs (or truncates tables in `beforeEach`); tests must not depend on order. Use `fileParallelism: false` in the server vitest config to avoid DB races.

## 1. Infrastructure (`server/src/`)

Suggested structure:
```
src/
  index.ts            starts app (listen)
  app.ts              builds express app (exported for supertest)
  prisma.ts           (exists)
  lib/errors.ts       class ApiError(status, code, message, fieldErrors?) + helpers notFound/forbidden/...
  lib/validate.ts     parseBody(schema, req.body) → throws ApiError 400 with fieldErrors (same algorithm as mock `body()`)
  lib/money.ts        toNumber(BigInt) / toBigInt(number) helpers
  lib/ledger.ts       transfer(tx, {type, from, to, amount, ...}) — insert transaction + update balances atomically
  middleware/auth.ts  requireAuth (JWT → req.user, reject blocked), requireAdmin
  middleware/error.ts maps ApiError / ZodError / Prisma errors → `{ error: {...} }`
  dto/*.ts            Prisma rows → shared DTO types (e.g. toCurrentUser, toFundraiserDetail)
  routes/*.ts         auth, me, dashboard, children, classes, fundraisers, uploads, wallet, reports, conversations, admin
```
- [ ] Error middleware: unknown errors → `500` with `{ error: { code: 'INTERNAL_ERROR', message: 'Wystąpił błąd serwera. Spróbuj ponownie.' } }` (log the real error). Prisma `P2025` → 404, `P2002` → 409, CHECK violation on balance → 422 `INSUFFICIENT_FUNDS`.
- [ ] **BigInt:** Prisma returns `BigInt` for money; DTOs must contain plain `number`. Convert in `dto/*` (`Number(x)` is safe — max amount is well below 2^53). Don't rely on the global `BigInt.prototype.toJSON` hack for DTOs.
- [ ] Dates: `@db.Date` fields → `YYYY-MM-DD` (`d.toISOString().slice(0,10)`), timestamps → `toISOString()`.
- [ ] Type every handler response with the shared type, e.g. `res.json(dto satisfies FundraiserDetail)`.

**Acceptance:** `GET /api/health` still works; an unknown route returns 404 in the error format.

## 2. Auth

- [ ] `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `PATCH /me`, `PUT /me/bank-account`.
- [ ] Passwords: `bcryptjs` (cost 10). JWT: `jsonwebtoken`, secret `process.env.JWT_SECRET`, payload `{ sub: userId }`, expiry 7d.
- [ ] `requireAuth` loads the user on every request and rejects `isBlocked` with 403 `ACCOUNT_BLOCKED`.
- [ ] Register creates the wallet account in the same transaction.

**Acceptance:** login form on the frontend works with the real backend, wrong password shows "Nieprawidłowy e-mail lub hasło", duplicate e-mail shows the error under the e-mail field.

## 3. Seed (`server/src/seed.ts` — rewrite)

- [ ] Port the data from `client/src/mocks/db.ts` (`seed()`): same people, e-mails, classes (3B with code `3B-K7QX`, 1A, 2C), 24 children in 3B, pending enrolments, the 4 fundraisers with their transactions, invoices and chat messages. This makes the real app look like the Figma mockups and keeps the demo accounts from CLAUDE.md working.
- [ ] Create the `EXTERNAL_WORLD` account first. Use `generateInternalAccountNumber()` for all internal accounts (the mock's fixed numbers for Marta's wallet are fine to copy).
- [ ] Create transactions through the same `ledger.transfer()` so balances are consistent.
- [ ] Keep "seed only if DB empty" behaviour (Docker runs seed on every start).

**Acceptance:** after `docker compose up --build`, logging in as marta.nowak@example.com shows the same dashboard as the mock (2 fundraisers to pay, 55,00 zł due, wallet 15,00 zł).

## 4. Children & classes

- [ ] All endpoints in API.md "Children" and "Classes". Visibility helper `userClassIds(userId)` (treasurer OR active child) — reuse everywhere.
- [ ] Invite codes in `class_invite_codes` (one active per class).
- [ ] Approve adds parent to the class `CLASS_GROUP` conversation.

**Acceptance:** Figma 06/07 flows: add child, join with code, treasurer approves, child appears in the class table.

## 5. Fundraisers & payments (core — most points)

- [ ] CRUD + close + transactions list + payments + withdraw own payment + treasurer withdraw/deposit + invoices.
- [ ] `ledger.transfer()` used for every money movement; whole operation inside `prisma.$transaction`.
- [ ] Payment algorithm exactly as BUSINESS_RULES §Payment (wallet first, auto TOP_UP from bank).
- [ ] Close = proportional refunds, account ends at 0.
- [ ] `FundraiserSummary.myChildren` / `FundraiserDetail.participants[].isMine` computed for the viewer.

**Acceptance (write supertest tests):**
- paying 25 zł with 15 zł in wallet → `{fromWallet:1500, fromBank:1000}`; wallet = 0.
- partial payment > remaining → 400 with `fieldErrors.amount`.
- partial payment on fundraiser with `allowPartialPayments=false` → 400.
- withdraw more than balance → 422 `INSUFFICIENT_FUNDS`.
- close → sum of refunds = previous balance, fundraiser balance = 0, status CLOSED.
- non-author withdraw → 403; non-member GET → 404.

## 6. Uploads

- [x] `multer` disk storage to `server/uploads/` (random file names, keep extension), `express.static` at `/uploads`. Validate mime (image/* for logos, pdf/jpg/png for invoices) and size limits from `LIMITS`.

## 7. Wallet, dashboard, reports

- [ ] `/wallet`, `/wallet/transactions` (labels like `walletRow()` in mocks/selectors.ts), top-up, payout.
- [ ] `/dashboard` (handlers.ts:316), `/payments/pay-all`.
- [x] `/reports/:type/:id` with `from`/`to` filter (port `reportFor()`).

## 8. Chat

- [x] Conversations list with unread count (from `conversation_members.last_read_at`), contacts, start 1:1 (reuse existing), messages, mark read.

## 9. Admin

- [x] stats, users (search + treasurers filter), fundraisers, alerts, system report.
- [x] block/unblock (+ `admin_actions` row).
- [x] Blocked fundraiser → all money operations on it return 422 `FUNDRAISER_CLOSED`.

## 10. Switch & verify

- [x] `client/.env.local`: `VITE_USE_MOCKS=false`, `npm run dev:server` + `npm run dev:client`, click through every screen (checklist below).
- [x] `docker compose up --build` → http://localhost:8080 works end-to-end.
- [x] `npm test` and `npm run typecheck` green.
- [x] Automated version of the checklist below: `python server/scripts/smoke_e2e.py` (on a fresh seed, see the script's docstring).

### Manual smoke checklist (real backend)
Login (parent/admin/blocked) · register with class code · dashboard numbers · pay full / partial / for other child · withdraw own payment · create fundraiser with logo · edit · treasurer withdraw / deposit / invoice upload · close with refunds · class code regenerate · approve/reject child · remove child · wallet top-up / payout · reports (3 types, date filter, CSV, print) · chat send / new conversation / unread badge · admin block/unblock user & fundraiser · admin report · admin contact with treasurer.

## Gotchas

- Don't put business logic in route files only — keep reusable helpers (`paidFor`, `fundraiserTotals`, visibility) in `src/services/` so dashboard/reports/admin reuse them.
- Never trust `amount` from the client beyond the zod check — always recompute `remaining`/balances server-side inside the DB transaction.
- `404` (not `403`) for resources the user cannot see; `403` only when they can see it but may not act.
- The frontend sends `classCode` already upper-cased and IBANs normalized by the schemas — but parse with zod anyway (it also normalizes).
- Keep Polish user-facing messages identical to the mock where the frontend tests check them (e.g. "Kod jest nieprawidłowy lub wygasł", "Ten adres e-mail jest już zajęty", "Nieprawidłowy e-mail lub hasło").
