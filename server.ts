import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

export function createServerApp() {
  const app = express();

  // Basic CORS support
  const allowedOrigins = (
    process.env.CORS_ORIGINS ||
    'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.includes(origin) || origin.endsWith('.run.app'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Strict seven-field health endpoint contract matching FastAPI
  app.get('/api/v1/health', (_req: Request, res: Response) => {
    const appEnv = process.env.APP_ENV || 'local';
    const dbDialect = process.env.DB_DIALECT || 'sqlite';
    const llmProvider = process.env.LLM_PROVIDER || 'gemini';
    const geminiApiKey = process.env.GEMINI_API_KEY;
    const llmReady = Boolean(geminiApiKey && geminiApiKey.trim().length > 0);
    const parsedUploadMb = parseInt(process.env.MAX_UPLOAD_MB || '150', 10);
    const maxUploadMb = Number.isInteger(parsedUploadMb) && parsedUploadMb > 0 ? parsedUploadMb : 150;
    const storageMode = process.env.STORAGE_MODE || 'local';

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      app_env: appEnv,
      db_dialect: dbDialect,
      llm_provider: llmProvider,
      llm_ready: llmReady,
      max_upload_mb: maxUploadMb,
      storage_mode: storageMode,
    });
  });

  // OpenAPI schema matching FastAPI specifications
  app.get('/openapi.json', (_req: Request, res: Response) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'Robo-Observe API',
        version: '0.1.0',
        description:
          'Week 1 backend foundation for Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform.',
      },
      paths: {
        '/api/v1/health': {
          get: {
            summary: 'Get Health',
            description:
              'Return backend service health and non-secret runtime configuration.',
            operationId: 'get_health_api_v1_health_get',
            responses: {
              '200': {
                description: 'Successful Response',
                content: {
                  'application/json': {
                    schema: {
                      $ref: '#/components/schemas/HealthResponse',
                    },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          HealthResponse: {
            title: 'HealthResponse',
            required: [
              'status',
              'app_env',
              'db_dialect',
              'llm_provider',
              'llm_ready',
              'max_upload_mb',
              'storage_mode',
            ],
            type: 'object',
            properties: {
              status: { title: 'Status', type: 'string' },
              app_env: { title: 'App Env', type: 'string' },
              db_dialect: { title: 'Db Dialect', type: 'string' },
              llm_provider: { title: 'Llm Provider', type: 'string' },
              llm_ready: { title: 'Llm Ready', type: 'boolean' },
              max_upload_mb: { title: 'Max Upload Mb', type: 'integer' },
              storage_mode: { title: 'Storage Mode', type: 'string' },
            },
          },
        },
      },
    });
  });

  // Swagger UI endpoint
  app.get('/docs', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Robo-Observe API - Swagger UI</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #fafafa; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js" charset="UTF-8"></script>
  <script>
    window.onload = () => {
      window.ui = SwaggerUIBundle({
        url: '/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [
          SwaggerUIBundle.presets.apis,
          SwaggerUIBundle.SwaggerUIStandalonePreset
        ],
      });
    };
  </script>
</body>
</html>`);
  });

  return app;
}

export async function startServer() {
  const app = createServerApp();

  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Robo-Observe server running at http://${HOST}:${PORT}`);
  });
}

// Start if executed directly
if (process.argv[1] && (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'))) {
  startServer();
}
