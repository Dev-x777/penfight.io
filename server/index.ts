import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { CONFIG } from './config.js';
import { GameDatabase } from './db.js';
import { MultiplayerServer } from './multiplayer.js';
import { createApiRouter } from './routes.js';

export function createAppServer(options?: { dbPath?: string }) {
  const app = express();
  const httpServer = http.createServer(app);
  const db = new GameDatabase(options?.dbPath ?? CONFIG.dbPath);
  const mp = new MultiplayerServer(httpServer, db);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', createApiRouter(db, mp));

  // Serve built client static files when running in production or via compiled server entrypoint
  const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
  const runningCompiled = Boolean(process.argv[1]?.endsWith('index.js'));
  if ((CONFIG.isProduction || runningCompiled) && fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return { app, httpServer, db, mp };
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') || process.argv[1].endsWith('server/index.js'));

if (isEntrypoint) {
  const { httpServer } = createAppServer();
  httpServer.listen(CONFIG.port, () => {
    console.log(`[PenFight Server] Listening on http://localhost:${CONFIG.port}`);
  });
}
