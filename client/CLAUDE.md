# client/ — React frontend

**Status: complete.** All screens from Figma are implemented and covered by tests. Change only to fix a real bug
or when the API contract changes (then update `src/mocks/handlers.ts` too).

## Stack
React 18, Vite 5, TypeScript, Tailwind v4 (design tokens in `src/index.css`, light/dark), React Router 6
(`src/routes.tsx`), TanStack Query 5 (`src/api/hooks.ts`), react-hook-form + zod (schemas from `@schoolmoney/shared`,
resolver via `zodForm()` in `src/lib/forms.ts`), lucide-react icons, MSW 2 mock API, Vitest + Testing Library.

## Key files
- `src/api/endpoints.ts` — every API call (the contract). `src/api/client.ts` — fetch wrapper, token, `ApiError`.
- `src/lib/forms.ts` — `applyApiError()` maps server `fieldErrors` onto form fields.
- `src/mocks/` — `db.ts` seed (Figma data, persisted in `localStorage['sm-mock-db-v1']`, reset with `window.__resetMockDb()`), `handlers.ts` mock API, `selectors.ts` computed values.
- `src/pages/*` one file per screen; `src/features/*` modals and feature components; `src/components/ui|layout` design system.
- `src/test/*` integration tests rendering the whole app (`renderApp(path, { as: 'marta' })`) against the mock API.

## Mock vs real backend
`VITE_USE_MOCKS` — anything but `"false"` → MSW intercepts `/api/*` in the browser. Set `VITE_USE_MOCKS=false` in
`client/.env.local` to use the real server (Vite proxies `/api` and `/uploads` → `localhost:3000`).

## Conventions
- UI text in Polish; money via `formatPLN()` (grosze in, `"45,00 zł"` out); dates via `src/lib/format.ts`.
- Mutations: `useApiMutation(fn, invalidateKeys)` — money-changing calls invalidate `MONEY_KEYS`.
- Accessibility: inputs are labelled through `<Field label>`; tests select by role/label — keep labels stable.

## Commands
`npm run dev -w client` · `npm test -w client` · `npm run build -w client` · `npm run typecheck -w client`
