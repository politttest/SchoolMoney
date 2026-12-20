import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { tokenStorage } from '../api/client';
import { Providers } from '../Providers';
import { routes } from '../routes';

export const USERS = {
  marta: 'u-marta', // parent + treasurer of 3B (Figma)
  admin: 'u-admin',
  ewa: 'u-kaczmarek', // parent in 3B, not a treasurer
  anna: 'u-hajduk', // parent in 3B without a bank account, owes 45 zł
} as const;

/** Renders the whole app at `path` (real routes, guards and MSW mock API). */
export function renderApp(path: string, { as }: { as?: keyof typeof USERS } = {}) {
  if (as) tokenStorage.set(`mock-token-${USERS[as]}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const utils = render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...utils, user, router };
}

/** Money text matcher tolerant to non-breaking spaces: money('1 080,00') */
export const money = (text: string) =>
  new RegExp(
    text
      .replace(/ /g, '\\s')
      .replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === '\\' ? m : `\\${m}`))
      .replace(/\\\\s/g, '\\s') + '\\s*zł',
  );

export const findHeading = (name: string | RegExp) => screen.findByRole('heading', { name, level: 1 }, { timeout: 3000 });
