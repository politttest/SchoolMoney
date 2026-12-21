# server/ — Django REST Framework backend

**Status: in progress.** Done: models + migrations, auth (`/auth/*`, `/me`), ledger, seed, children & classes,
fundraisers read side + create/edit/close (`views/fundraisers.py`), payments and treasurer
money operations (`views/fundraiser_money.py`), wallet (`views/wallet.py`), dashboard + pay-all (`views/dashboard.py`),
uploads (`uploads.py`, `views/uploads.py`), reports (`reports.py`, `views/reports.py`),
admin panel (`views/admin.py`: stats, users, fundraisers, alerts, system report, block/unblock + `admin_actions`),
chat (`views/chat.py`: conversations, contacts, messages, unread).
Verified end to end with the frontend (#14): `scripts/smoke_e2e.py` runs the whole manual checklist through nginx.

- Python 3.12, Django 5.2, Django REST Framework, PostgreSQL 16 (psycopg 3), PyJWT + bcrypt.
- One Django app: `api/`. No Django admin, no `django.contrib.auth` users — `api.models.User` + JWT (`api/auth.py`).
- DB tables are snake_case (`db_table`), money is `BigIntegerField` in grosze, ids are UUIDs.
- Schema changes: edit `api/models.py` → `python manage.py makemigrations api` → commit the migration. Never edit an applied migration.
- Reference behaviour for every endpoint: `client/src/mocks/handlers.ts` (+ `selectors.ts` for computed fields).

## Layout (`api/`)

| File | Purpose |
|---|---|
| `models.py` | all tables (port of the former Prisma schema) |
| `schemas.py` | request validation — **1:1 mirror of `shared/src/schemas/*.ts`** (same rules, same Polish messages) |
| `validation.py` | mini-zod: `parse_body(request, schema)` → 400 `VALIDATION_ERROR` with first message per field |
| `errors.py` | `ApiError` + shortcuts, DRF exception handler → `{ "error": { code, message, fieldErrors? } }` |
| `ledger.py` | `transfer()` — the ONLY way balances change (row lock + check + insert, atomic) |
| `auth.py` | bcrypt, JWT (`{sub, iat, exp}`, 7 days), `JWTAuthentication` (rejects blocked users) |
| `dto.py` | rows → response shapes from `shared/src/api-types.ts` (camelCase, ints, ISO dates) |
| `payments.py` | write-side payment logic: `validate_payment()`, `pay_for_child()` (wallet first, auto TOP_UP) — reused by pay-all |
| `uploads.py` | `save_upload()` (type from magic bytes, per-type size limit, random name) and `stored_path()` for `GET /uploads/<name>` |
| `reports.py` | `report_for()` (ReportDto rows + summary, date filter) and the fundraiser / child / class reports — reuse it for the admin system report |
| `services.py` | read-side logic (port of `mocks/selectors.ts`): visibility, paid per child, amount due, class/child DTOs, wallet rows |
| `views/*.py`, `urls.py` | endpoints; the contract is `docs/API.md` |
| `management/commands/seed.py` | demo data = port of `client/src/mocks/db.ts` |
| `tests/` | pytest + pytest-django (creates a throw-away `test_<db>` database) |

## Rules specific to the Python backend

- `shared/` stays the source of truth. A change to a zod schema or DTO type must be mirrored in
  `api/schemas.py` / `api/dto.py` in the same PR (contract change checklist in the root CLAUDE.md).
- Every money movement goes through `ledger.transfer()` inside `transaction.atomic()`.
- Resources the user cannot see → 404, not 403. Polish user-facing messages identical to the mock.

## Commands (from `server/`)

```bash
python -m venv .venv && .venv\Scripts\activate      # Linux/macOS: source .venv/bin/activate
pip install -r requirements-dev.txt
copy .env.example .env                              # Linux/macOS: cp
docker compose up db -d                             # Postgres on localhost:5433 (run from repo root)
python manage.py migrate
python manage.py seed                               # only if DB is empty
python manage.py runserver 3000                     # http://localhost:3000/api/health
python -m pytest                                    # tests
python scripts/smoke_e2e.py                         # end-to-end checklist against http://localhost:8080 (fresh seed!)
```

## Env (`server/.env`, see `.env.example`)
`DATABASE_URL`, `PORT=3000`, `JWT_SECRET` (required unless `DJANGO_DEBUG=true`), `DJANGO_DEBUG`.
