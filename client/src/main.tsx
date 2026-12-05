import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { Providers, createQueryClient } from './Providers';
import { routes } from './routes';
import './index.css';

/**
 * VITE_USE_MOCKS (default: true) — the whole API is served by MSW in the browser (src/mocks).
 * Set VITE_USE_MOCKS=false (client/.env.local or Docker build arg) to talk to the real backend.
 */
async function enableMocks() {
  if (import.meta.env.VITE_USE_MOCKS === 'false') return;
  const { startMockWorker } = await import('./mocks/browser');
  await startMockWorker();
}

enableMocks().then(() => {
  const router = createBrowserRouter(routes);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Providers client={createQueryClient()}>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
});
