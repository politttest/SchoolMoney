# Backend — status and map (Django)

Goal: replace the MSW mock with a real backend **without changing the frontend**.
Done = the app works with `VITE_USE_MOCKS=false` exactly as it does with mocks. **Status: done** — every
endpoint of [API.md](API.md) is implemented in `server/` (Python 3.12, Django 5.2, Django REST Framework,
PostgreSQL 16) and checked end to end with the frontend.

Read first: [CLAUDE.md](../CLAUDE.md) → [server/CLAUDE.md](../server/CLAUDE.md) → [API.md](API.md) →
[BUSINESS_RULES.md](BUSINESS_RULES.md). The reference behaviour of every endpoint is still the mock handler
(line numbers in API.md) — when the backend and the mock disagree, the backend is changed, not `client/`.

---

## How it is built

```
server/
  config/settings.py      env (.env), DB from DATABASE_URL, MEDIA_ROOT = uploads/, DRF: JWT auth, JSON + multipart
  config/urls.py          /api/* (api/urls.py), /uploads/<name>, 404/500 in the API error format
  api/models.py           all tables (port of the former Prisma schema; money = BigIntegerField in grosze)
  api/schemas.py          1:1 mirror of shared/src/schemas/*.ts (same rules, same Polish messages)
  api/validation.py       mini-zod: parse_body() -> 400 VALIDATION_ERROR, first message per field
  api/errors.py           ApiError + shortcuts; DRF exception handler -> { error: { code, message, fieldErrors? } }
  api/auth.py             bcrypt + JWT (HS256, {sub, iat, exp}, 7 days); JWTAuthentication rejects blocked users
  api/ledger.py           transfer() — the ONLY way balances change (row lock + check + insert, atomic)
  api/dto.py, services.py read side (port of mocks/selectors.ts): visibility, paid per child, DTOs
  api/payments.py         payment algorithm (wallet first, auto TOP_UP), reused by pay-all
  api/reports.py          report_for() + fundraiser / child / class / system reports
  api/uploads.py          type from magic bytes, size limit per type, random file name
  api/views/*.py          endpoints (auth, children, classes, fundraisers, fundraiser_money, dashboard,
                          wallet, uploads, reports, chat, admin)
  api/management/commands/seed.py   demo data = port of client/src/mocks/db.ts (only into an empty DB)
  api/tests/              pytest + pytest-django (throw-away test_<db> database)
  scripts/smoke_e2e.py    the manual checklist below, automated, against the running stack
```

Local setup and commands: [server/CLAUDE.md](../server/CLAUDE.md). CI (`.github/workflows/ci.yml`) runs
`manage.py check`, `makemigrations --check`, format, typecheck, shared + client tests, `pytest` (Postgres
service) and the frontend build on every PR.

## Checklist

### 0. Setup
- [x] Django project in `server/` (`config/` + one app `api/`), `requirements.txt` / `requirements-dev.txt`, `.env.example`.
- [x] Tests: pytest-django creates its own `test_<db>` database — never the dev one. CI provides Postgres with `schoolmoney_test`.

### 1. Infrastructure
- [x] Error format for every non-2xx response (`api/errors.py`): unknown errors → 500 `INTERNAL_ERROR` (real error logged), unknown `/api/*` → 404, unique violation → 409 `CONFLICT`, balance CHECK (`accounts_balance_non_negative`) → 422 `INSUFFICIENT_FUNDS`.
- [x] Money as `int` grosze in every DTO; dates `YYYY-MM-DD`, timestamps ISO-8601 UTC with milliseconds (`api/utils.py`), like JavaScript's `toISOString()`.
- [x] `GET /api/health`.

### 2. Auth (PR #1)
- [x] `POST /auth/register` (+ wallet account in the same transaction), `POST /auth/login`, `GET /auth/me`, `PATCH /me`, `PUT /me/bank-account`.
- [x] Blocked users: 403 `ACCOUNT_BLOCKED` on login and on every authenticated request.

### 3. Seed (PR #1, #18)
- [x] Same data as `client/src/mocks/db.ts`; every money movement through `ledger.transfer()`; runs on every container start, seeds only an empty database.

### 4. Children & classes (PR #2)
- [x] All endpoints of API.md "Children" and "Classes"; visibility `user_class_ids()`; one active invite code per class; approval adds the parent to the class group chat.

### 5. Fundraisers & payments (PR #19, #20)
- [x] List / create / detail / edit / close with proportional refunds / transaction tabs / payments / withdraw own payment / treasurer withdraw and deposit / invoices.
- [x] Payment algorithm exactly as BUSINESS_RULES §Payment; every operation locks the fundraiser row.

### 6. Uploads (PR #22)
- [x] `POST /uploads` → `{ url: "/uploads/<name>" }`; type detected from content (PNG, JPG, SVG, PDF); PNG/JPG/PDF ≤ `INVOICE_MAX_BYTES`, SVG ≤ `LOGO_MAX_BYTES`; random names (no path traversal).
- [x] `GET /uploads/<name>` served by Django (works with gunicorn), `nosniff` + sandbox CSP.

### 7. Wallet, dashboard, reports (PR #21, #23)
- [x] `/wallet`, `/wallet/transactions`, top-up, payout; `/dashboard`, `/payments/pay-all` (all or nothing).
- [x] `/reports/:type/:id` with `from` / `to` (`report_for()`, refunds subtracted from the balance). Compared 1:1 with the mock on the seed.

### 8. Chat (PR #27)
- [x] Conversations with unread count (`conversation_members.last_read_at`), contacts, start 1:1 (reuses the existing one), messages, mark read. Constant number of queries per list (polled every 4 s).

### 9. Admin (PR #25, #26)
- [x] Stats, users (search + treasurers filter), fundraisers, alerts, system report.
- [x] Block / unblock users and fundraisers, every action logged in `admin_actions`.
- [x] Blocked fundraiser → every money operation returns 422 `FUNDRAISER_CLOSED`.

### 10. Switch & verify (PR #28)
- [x] `client/.env.local` with `VITE_USE_MOCKS=false` + `npm run dev:server` + `npm run dev:client` — every screen works.
- [x] `docker compose up --build` → http://localhost:8080 works end to end (migrations + seed + gunicorn + uploads volume).
- [x] `npm test`, `npm run typecheck`, `python -m pytest` green.
- [x] Automated version of the checklist below: `python server/scripts/smoke_e2e.py` (on a fresh seed, see the script's docstring).

### Manual smoke checklist (real backend)
Login (parent/admin/blocked) · register with class code · dashboard numbers · pay full / partial / for other child · withdraw own payment · create fundraiser with logo · edit · treasurer withdraw / deposit / invoice upload · close with refunds · class code regenerate · approve/reject child · remove child · wallet top-up / payout · reports (3 types, date filter, CSV, print) · chat send / new conversation / unread badge · admin block/unblock user & fundraiser · admin report · admin contact with treasurer.

## Rules that still apply to any change

- Keep reusable logic in `api/services.py` / `payments.py` / `reports.py`, not only in a view, so dashboard, reports and admin compute the same numbers.
- Never trust `amount` from the client beyond the schema — recompute `remaining` / balances server-side inside the DB transaction, through `ledger.transfer()`.
- `404` (not `403`) for resources the user cannot see; `403` only when they can see it but may not act.
- Parse every body with the schema from `api/schemas.py` (it also normalizes, e.g. class codes and IBANs).
- Keep Polish user-facing messages identical to the mock where the frontend relies on them (e.g. "Kod jest nieprawidłowy lub wygasł", "Ten adres e-mail jest już zajęty", "Nieprawidłowy e-mail lub hasło").
- A change to a zod schema or DTO type is a contract change: mirror it in `api/schemas.py` / `api/dto.py` in the same PR (checklist in the root CLAUDE.md).
