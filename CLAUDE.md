# SchoolMoney — project guide for Claude

Web app for class fundraisers ("zbiórki klasowe") — university project PAW 2026/27, team of 2.
UI language: **Polish**. Code, comments and docs: English.

## Status

| Part | Status | Owner |
|---|---|---|
| `shared/` — zod schemas, DTO types, money/IBAN helpers | ✅ done, **source of truth** | frontend |
| `client/` — all screens from Figma, routing, forms, tests | ✅ done, runs on the real backend (mock API with `VITE_USE_MOCKS=true`) | frontend |
| `server/` — Django REST API, models + migrations, seed, tests | ✅ done — every endpoint of `docs/API.md`, verified end to end | backend |

**If you are working on the backend: start with [server/CLAUDE.md](server/CLAUDE.md) and [docs/BACKEND_TASKS.md](docs/BACKEND_TASKS.md).**

## Repository layout

```
shared/   @schoolmoney/shared — imported by client AND server (raw TS, no build step)
  src/schemas/*.ts   zod validation rules (forms + API bodies)
  src/api-types.ts   every request/response DTO + ApiErrorCode
  src/money.ts       formatPLN / parsePLN (amounts are integer grosze)
  src/iban.ts        isValidIban, generateInternalAccountNumber ("SM.." wallet/fundraiser numbers)
client/   React 18 + Vite + TS + Tailwind v4 + React Router 6 + TanStack Query 5 + react-hook-form
  src/api/endpoints.ts   every HTTP call the UI makes  ← the API contract
  src/mocks/handlers.ts  MSW mock backend             ← executable reference implementation
  src/mocks/db.ts        seed data (matches Figma)
server/   Python 3.12 + Django 5.2 + Django REST Framework + PostgreSQL 16 (see server/CLAUDE.md)
  api/schemas.py         1:1 mirror of shared/src/schemas (Python cannot import TS)
  api/views/*.py         endpoints; api/ledger.py = the only way balances change
  scripts/smoke_e2e.py   end-to-end checklist against the running stack
docs/     API.md, BUSINESS_RULES.md, BACKEND_TASKS.md
```

## Commands (run from repo root)

```bash
npm install                 # installs all workspaces
npm run dev:client          # http://localhost:5173 — mock API by default
npm run dev:server          # http://localhost:3000 (Django runserver; needs server/.venv and DB: `docker compose up db -d`)
npm test                    # shared + client tests (Vitest)
cd server && python -m pytest   # backend tests (pytest-django, throw-away test database)
npm run typecheck           # tsc in all workspaces
docker compose up --build   # db + server + client on http://localhost:8080
```

Frontend against the real backend: create `client/.env.local` with `VITE_USE_MOCKS=false`
(Vite proxies `/api` and `/uploads` to `localhost:3000`).

## Hard rules

1. **`shared/` is the single source of truth.** Validation = the zod schemas in `shared/src/schemas`. Response shapes = types in `shared/src/api-types.ts`. Never duplicate a rule or a DTO in client — import it. The Python backend cannot import TS, so `server/api/schemas.py` / `api/dto.py` mirror them 1:1 (same rules, same Polish messages) and change in the same PR.
2. **Do not change the API contract silently.** If an endpoint must change, update together: `shared/src/api-types.ts` → `client/src/api/endpoints.ts` → `client/src/mocks/handlers.ts` → `docs/API.md`, then run `npm test`.
3. **Money = integer grosze** (`4500` = 45,00 zł) everywhere: DB (`bigint`, Django `BigIntegerField`), API JSON (`number`), UI. Never floats.
4. **Ledger:** money moves only by inserting a `transactions` row (from-account → to-account). Money leaves the system only via `EXTERNAL_PAYOUT` to `EXTERNAL_WORLD`. See [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md).
5. **Error format** for every non-2xx response: `{ "error": { "code": ApiErrorCode, "message": string, "fieldErrors"?: Record<string,string> } }`. The UI shows `fieldErrors[field]` under the matching form input, `message` otherwise. Messages are in Polish.
6. Do not edit `client/` to work around a backend difference — make the backend match the mock. Exception: genuine frontend bugs.

## Demo accounts (mock and seed)

| E-mail | Password | Role |
|---|---|---|
| marta.nowak@example.com | password123 | parent + Skarbnik (treasurer) of class 3B |
| admin@schoolmoney.pl | password123 | administrator |
| ewa.k@example.com | password123 | parent in 3B (not a treasurer) |
| r.bielak@example.com | password123 | blocked account |

## Collaboration (2 developers working in parallel)

**Ownership** — who decides about which files:

| Path | Owner | The other developer may… |
|---|---|---|
| `client/**` | frontend | not edit (report bugs instead), except `client/.env.local` (gitignored) |
| `server/**`, `docs/BACKEND_TASKS.md` | backend | not edit |
| `shared/**`, `docs/API.md`, `docs/BUSINESS_RULES.md`, `client/src/mocks/**` | **both** — the contract | change only in a dedicated PR described as "contract change", reviewed by the other dev |
| root configs (`package.json`, `docker-compose.yml`, `.github/`, prettier/editor configs) | both | change in a small separate commit, mention it in the PR |

**Branch protection (GitHub rulesets — enforced, nobody can bypass, not even the repo owner)**

| | `dev` | `main` |
|---|---|---|
| Direct `git push` | ❌ rejected | ❌ rejected |
| Force push / delete branch | ❌ | ❌ |
| Merge via Pull Request | ✅ required, 0 approvals | ✅ required, **1 approval** from the other developer |
| CI check `check` must pass | ✅ | ✅ |

**Workflow**
- `main` — final version only (README until the end of the project). Updated once, via PR `dev` → `main`, approved by the other developer (GitHub forbids approving your own PR).
- `dev` — integration branch. Never commit on `dev`/`main` locally — always:
  ```bash
  git checkout dev && git pull
  git checkout -b backend/auth          # or frontend/<topic>
  # ...commit...
  git push -u origin backend/auth       # then open a PR into dev on GitHub
  ```
  After merge: `git checkout dev && git pull`, delete the feature branch.
- If `git push` to `dev`/`main` fails with "protected branch" / "rule violations" — that is expected: push a feature branch instead. Do not try to work around the rules.
- CI (`.github/workflows/ci.yml`, job `check`) must be green before merging: `format:check`, `typecheck`, `npm test` (shared + 48 client UI tests), Django `check` + `makemigrations --check`, `pytest` (server), `build`. Run `npm run format && npm run typecheck && npm test` (and `python -m pytest` in `server/` for backend changes) locally before pushing.
- Keep PRs small (one backend area per PR, e.g. auth, then classes, then fundraisers) so they are easy to review and conflicts stay small.
- Rebase/merge `dev` into your branch often; `package-lock.json` conflicts: take `dev`'s version, then re-run `npm install`.
- Use Node 22 (`.nvmrc`). Add dependencies only with `npm i <pkg> -w <workspace>` (never `npm i` inside a workspace folder without `-w` — it creates a second lockfile).
- Format with `npm run format` before committing (Prettier config in `.prettierrc.json`). Don't reformat files you don't otherwise change.

**Contract change checklist** (any change to a request/response shape or validation rule):
1. `shared/src/schemas/*` or `shared/src/api-types.ts` (+ test in `shared/src/schemas.test.ts`)
2. `client/src/api/endpoints.ts`, `client/src/mocks/handlers.ts` (+ UI if needed)
3. `server/api/schemas.py` / `api/dto.py` / the view (+ pytest)
4. `docs/API.md` / `docs/BUSINESS_RULES.md`
5. `npm test && npm run typecheck`
