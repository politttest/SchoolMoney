import { setupWorker } from 'msw/browser';
import { resetDb } from './db';
import { handlers } from './handlers';

export const worker = setupWorker(...handlers);

declare global {
  interface Window {
    __resetMockDb?: () => void;
  }
}

/** Starts the mock backend in the browser. Call window.__resetMockDb() in the console to restore Figma data. */
export async function startMockWorker() {
  window.__resetMockDb = () => {
    resetDb();
    window.location.reload();
  };
  await worker.start({ onUnhandledRequest: 'bypass', quiet: true });
}
