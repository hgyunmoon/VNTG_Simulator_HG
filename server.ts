import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
const distHtmlPath = path.resolve(distDir, 'index.html');
const isProduction = process.env.NODE_ENV === 'production';

let activeBuildPromise: Promise<string> | null = null;

function getNewestSourceMtimeMs(targetPath: string): number {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }
  let newest = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const childMtime = getNewestSourceMtimeMs(path.join(targetPath, entry.name));
    if (childMtime > newest) {
      newest = childMtime;
    }
  }
  return newest;
}

function isDistTemplateFresh(): boolean {
  if (!fs.existsSync(distHtmlPath)) return false;
  if (isProduction) return true;
  const distMtime = fs.statSync(distHtmlPath).mtimeMs;
  const srcMtime = Math.max(
    getNewestSourceMtimeMs(path.resolve(__dirname, 'src')),
    getNewestSourceMtimeMs(path.resolve(__dirname, 'index.html')),
    getNewestSourceMtimeMs(path.resolve(__dirname, 'vite.config.ts'))
  );
  return distMtime >= srcMtime;
}

async function ensureSingleFileTemplate(): Promise<string> {
  if (isDistTemplateFresh()) {
    return fs.readFileSync(distHtmlPath, 'utf-8');
  }

  if (!activeBuildPromise) {
    activeBuildPromise = (async () => {
      const { build } = await import('vite');
      await build({
        root: __dirname,
        logLevel: 'silent',
      });
      return fs.readFileSync(distHtmlPath, 'utf-8');
    })().finally(() => {
      activeBuildPromise = null;
    });
  }

  return activeBuildPromise;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.get('/api/single-html-template', async (_req: Request, res: Response) => {
    try {
      const html = await ensureSingleFileTemplate();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(html);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Single HTML build failed';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      root: __dirname,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distHtmlPath);
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
