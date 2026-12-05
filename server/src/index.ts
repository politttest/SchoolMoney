import express from 'express';
import { prisma } from './prisma';

// Skeleton only. The full API is specified in docs/API.md and docs/BACKEND_TASKS.md.
const app = express();
app.use(express.json());

// Health check: backend is up and connected to the database
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'connected', time: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'error', database: 'disconnected', message: String(err) });
  }
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
