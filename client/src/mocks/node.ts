import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/** Mock backend for Vitest (same handlers as in the browser). */
export const server = setupServer(...handlers);
