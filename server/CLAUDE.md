# server/ — Express + Prisma backend

**Status: to be implemented.** Follow [../docs/BACKEND_TASKS.md](../docs/BACKEND_TASKS.md) top to bottom.

- Runtime: Node 22, TypeScript executed directly by `tsx` (no build step, no `dist/`).
- DB: PostgreSQL 16 via Prisma 6. Schema: `prisma/schema.prisma` (snake_case tables via `@@map`, money as `BigInt` grosze).
- Schema changes: edit `schema.prisma` → `npm run db:migrate -w server -- --name <change>` → commit the generated migration. Never edit an applied migration.
- Validation: import zod schemas from `@schoolmoney/shared` — do not write new ones for existing forms.
- Responses: must match types in `shared/src/api-types.ts` exactly (field names, nullability, `number` for money).
- Reference behaviour for every endpoint: `client/src/mocks/handlers.ts` (+ `selectors.ts` for computed fields).

## Commands
```bash
docker compose up db -d          # Postgres on localhost:5433
npm run db:deploy -w server      # apply migrations
npm run seed -w server           # seed (only if DB empty)
npm run dev -w server            # http://localhost:3000, auto-reload
npm run typecheck -w server
npm run db:studio -w server      # browse data
```

## Env (`server/.env`, see `.env.example`)
`DATABASE_URL`, `PORT=3000`, `JWT_SECRET`.
