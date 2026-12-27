import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

const ALLOWED_EXTENSIONS = new Set(['.log', '.txt', '.jsonl', '.csv', '.mcap', '.zip']);

const ROS2_SPDLOG_RE =
  /^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+\[([0-9]+(?:\.[0-9]+)?)\]\s+\[([^\]]+)\]:\s*(.*)$/i;
const ISO_LOG_RE =
  /^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\]?\s+\[?(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]?\s+(?:\[([^\]]+)\]:?|([a-zA-Z0-9_\-.]+):)?\s*(.*)$/i;
const LEVEL_COMP_RE =
  /^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+(?:\[([^\]]+)\]:?|([a-zA-Z0-9_\-.]+):)\s*(.*)$/i;
const LEVEL_ONLY_RE = /^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+(.*)$/i;
const COLON_STYLE_RE =
  /^(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL):\s*(?:([a-zA-Z0-9_\-.]+):\s*)?(.*)$/i;

interface StoredFileRecord {
  id: string;
  filename: string;
  original_filename: string;
  file_path: string;
  file_size_bytes: number;
  file_hash: string;
  mime_type: string | null;
  storage_mode: string;
  data_origin: string;
  status: string;
  total_records: number;
  uploaded_at: string;
}

interface StoredJobRecord {
  job_id: number;
  file_id: string;
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  stage: string;
  progress_pct: number;
  total_topics: number;
  total_messages: number;
  processed_records: number;
  parse_error_count: number;
  error_message: string | null;
}

interface MultipartPart {
  name: string;
  filename?: string;
  contentType?: string;
  data: Buffer;
}

function getBackendTarget(): { host: string; port: number } {
  const raw = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
  try {
    const parsed = new URL(raw);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
    };
  } catch {
    return { host: '127.0.0.1', port: 8000 };
  }
}

function probeBackend(host: string, port: number, timeoutMs = 200): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };

    const req = http.request(
      {
        hostname: host,
        port,
        path: '/api/v1/health',
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          finish(false);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            finish(Boolean(parsed && parsed.status === 'ok' && parsed.db_dialect));
          } catch {
            finish(false);
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy();
      finish(false);
    });
    req.on('error', () => finish(false));
    req.end();
  });
}

function forwardToFastApi(req: Request, res: Response, host: string, port: number): void {
  const proxyReq = http.request(
    {
      hostname: host,
      port,
      path: req.originalUrl,
      method: req.method,
      headers: {
        ...req.headers,
        host: `${host}:${port}`,
      },
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (value !== undefined) {
          res.setHeader(key, value);
        }
      }
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).json({ detail: `Backend proxy error: ${err.message}` });
    }
  });

  req.pipe(proxyReq);
}

function readRequestBodyWithLimit(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new Error(`PAYLOAD_TOO_LARGE:${maxBytes}`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks));
      }
    });

    req.on('error', (err) => {
      if (!aborted) {
        aborted = true;
        reject(err);
      }
    });
  });
}

function parseMultipartFormData(body: Buffer, contentType: string): MultipartPart[] {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    throw new Error('Missing multipart boundary.');
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];

  let start = body.indexOf(delimiter);
  while (start !== -1) {
    const nextStart = start + delimiter.length;
    if (body.slice(nextStart, nextStart + 2).equals(Buffer.from('--'))) {
      break;
    }

    let headerStart = nextStart;
    if (body[headerStart] === 0x0d && body[headerStart + 1] === 0x0a) {
      headerStart += 2;
    } else if (body[headerStart] === 0x0a) {
      headerStart += 1;
    }

    const nextBoundary = body.indexOf(delimiter, headerStart);
    if (nextBoundary === -1) break;

    let headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), headerStart);
    let sepLen = 4;
    if (headerEnd === -1 || headerEnd > nextBoundary) {
      headerEnd = body.indexOf(Buffer.from('\n\n'), headerStart);
      sepLen = 2;
    }
    if (headerEnd === -1 || headerEnd > nextBoundary) {
      start = nextBoundary;
      continue;
    }

    const rawHeaders = body.slice(headerStart, headerEnd).toString('utf8');
    let dataEnd = nextBoundary;
    if (body[dataEnd - 2] === 0x0d && body[dataEnd - 1] === 0x0a) {
      dataEnd -= 2;
    } else if (body[dataEnd - 1] === 0x0a) {
      dataEnd -= 1;
    }

    const data = body.slice(headerEnd + sepLen, dataEnd);
    const nameMatch = rawHeaders.match(/name="([^"]+)"/i);
    const filenameMatch = rawHeaders.match(/filename="([^"]*)"/i);
    const ctMatch = rawHeaders.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      parts.push({
        name: nameMatch[1],
        filename: filenameMatch ? path.basename(filenameMatch[1]) : undefined,
        contentType: ctMatch ? ctMatch[1].trim() : undefined,
        data,
      });
    }

    start = nextBoundary;
  }

  return parts;
}

function isParsableTextLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return false;
  return (
    ROS2_SPDLOG_RE.test(line) ||
    ISO_LOG_RE.test(line) ||
    LEVEL_COMP_RE.test(line) ||
    LEVEL_ONLY_RE.test(line) ||
    COLON_STYLE_RE.test(line)
  );
}

export function createServerApp() {
  const app = express();

  const localFiles: StoredFileRecord[] = [];
  const localJobs = new Map<number, StoredJobRecord>();
  let nextFileId = 1;
  let nextJobId = 1;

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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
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

  // Proxy /api/v1/files* and /api/v1/jobs* to FastAPI when available; otherwise use local fallback
  app.use(['/api/v1/files', '/api/v1/jobs'], async (req, res, next) => {
    req.pause();
    const { host, port } = getBackendTarget();
    const backendUp = await probeBackend(host, port);
    req.resume();

    if (backendUp) {
      forwardToFastApi(req, res, host, port);
      return;
    }
    next();
  });

  // Local Node fallback for POST /api/v1/files/upload
  app.post('/api/v1/files/upload', async (req: Request, res: Response) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      res.status(400).json({ detail: 'Expected multipart/form-data upload.' });
      return;
    }

    const parsedUploadMb = parseInt(process.env.MAX_UPLOAD_MB || '150', 10);
    const maxUploadMb = Number.isInteger(parsedUploadMb) && parsedUploadMb > 0 ? parsedUploadMb : 150;
    // Allow small multipart header overhead above maxUploadMb
    const maxRequestBytes = maxUploadMb * 1_048_576 + 65_536;

    let body: Buffer;
    try {
      body = await readRequestBodyWithLimit(req, maxRequestBytes);
    } catch (err: any) {
      if (String(err?.message || '').startsWith('PAYLOAD_TOO_LARGE')) {
        res.status(413).json({
          detail: `Uploaded file exceeds maximum allowed size of ${maxUploadMb} MB.`,
        });
        return;
      }
      res.status(400).json({ detail: 'Failed to read uploaded file stream.' });
      return;
    }

    let parts: MultipartPart[];
    try {
      parts = parseMultipartFormData(body, contentType);
    } catch (err: any) {
      res.status(400).json({ detail: err?.message || 'Malformed multipart payload.' });
      return;
    }

    const filePart = parts.find((p) => p.name === 'file');
    const originPart = parts.find((p) => p.name === 'data_origin');
    const dataOrigin = originPart ? originPart.data.toString('utf8').trim() : 'real';

    if (dataOrigin !== 'real' && dataOrigin !== 'synthetic') {
      res.status(400).json({ detail: "Invalid data_origin. Must be 'real' or 'synthetic'." });
      return;
    }

    if (!filePart || !filePart.filename) {
      res.status(400).json({ detail: 'Missing file in upload request.' });
      return;
    }

    const originalName = filePart.filename;
    const ext = path.extname(originalName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      res.status(400).json({
        detail: `Unsupported file extension '${ext}'. Allowed extensions: ${Array.from(ALLOWED_EXTENSIONS).sort().join(', ')}`,
      });
      return;
    }

    const maxFileBytes = maxUploadMb * 1_048_576;
    if (filePart.data.length > maxFileBytes) {
      res.status(413).json({
        detail: `Uploaded file exceeds maximum allowed size of ${maxFileBytes} bytes.`,
      });
      return;
    }

    // Magic bytes / format integrity validation
    if (ext === '.mcap') {
      const mcapMagic = Buffer.from([0x89, 0x4d, 0x43, 0x41, 0x50, 0x30]);
      if (filePart.data.length < 6 || !filePart.data.subarray(0, 6).equals(mcapMagic)) {
        res.status(400).json({ detail: 'Invalid MCAP magic bytes. File is malformed or forged.' });
        return;
      }
    } else if (ext === '.zip') {
      const zipMagic = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
      if (filePart.data.length < 4 || !filePart.data.subarray(0, 4).equals(zipMagic)) {
        res.status(400).json({ detail: 'Invalid ZIP magic bytes. File is not a valid ZIP archive.' });
        return;
      }
    } else {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(filePart.data.subarray(0, 8192));
      } catch {
        res.status(400).json({ detail: 'Text log file is not valid UTF-8 encoded text.' });
        return;
      }
    }

    const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'data/uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    const storedFilename = `${crypto.randomUUID()}${ext}`;
    const filePath = path.join(uploadDir, storedFilename);
    fs.writeFileSync(filePath, filePart.data);

    const fileHash = crypto.createHash('sha256').update(filePart.data).digest('hex');
    const isDuplicate = localFiles.some((f) => f.file_hash === fileHash);

    const fileId = String(nextFileId++);
    const jobId = nextJobId++;
    const storageMode = process.env.STORAGE_MODE || 'local';

    const fileRecord: StoredFileRecord = {
      id: fileId,
      filename: storedFilename,
      original_filename: originalName,
      file_path: filePath,
      file_size_bytes: filePart.data.length,
      file_hash: fileHash,
      mime_type: filePart.contentType || null,
      storage_mode: storageMode,
      data_origin: dataOrigin,
      status: 'uploaded',
      total_records: 0,
      uploaded_at: new Date().toISOString(),
    };
    localFiles.unshift(fileRecord);

    const jobRecord: StoredJobRecord = {
      job_id: jobId,
      file_id: fileId,
      status: 'queued',
      stage: 'queued',
      progress_pct: 0,
      total_topics: 0,
      total_messages: 0,
      processed_records: 0,
      parse_error_count: 0,
      error_message: null,
    };
    localJobs.set(jobId, jobRecord);

    // Background Week 4 streaming parser / stub dispatch
    setImmediate(async () => {
      jobRecord.status = 'running';
      jobRecord.stage = 'parsing';
      jobRecord.progress_pct = 10;

      if (ext === '.log' || ext === '.txt') {
        try {
          let validCount = 0;
          let errorCount = 0;
          const rl = readline.createInterface({
            input: fs.createReadStream(filePath, { encoding: 'utf8' }),
            crlfDelay: Infinity,
          });
          for await (const line of rl) {
            if (!line.trim()) continue;
            if (isParsableTextLine(line)) {
              validCount += 1;
            } else {
              errorCount += 1;
            }
          }
          jobRecord.processed_records = validCount;
          jobRecord.parse_error_count = errorCount;
          fileRecord.total_records = validCount;

          if (validCount > 0 && errorCount > 0) {
            jobRecord.status = 'partial';
            jobRecord.stage = 'completed';
            jobRecord.progress_pct = 100;
            fileRecord.status = 'partial';
          } else if (validCount > 0) {
            jobRecord.status = 'completed';
            jobRecord.stage = 'completed';
            jobRecord.progress_pct = 100;
            fileRecord.status = 'ready';
          } else {
            jobRecord.status = 'failed';
            jobRecord.stage = 'failed';
            jobRecord.progress_pct = 0;
            jobRecord.error_message = `No valid log records found in file (${errorCount} malformed lines)`;
            fileRecord.status = 'failed';
          }
        } catch (err: any) {
          jobRecord.status = 'failed';
          jobRecord.stage = 'failed';
          jobRecord.progress_pct = 0;
          jobRecord.error_message = err?.message || 'Failed to parse text log file.';
          fileRecord.status = 'failed';
        }
      } else {
        jobRecord.status = 'failed';
        jobRecord.stage = 'failed';
        jobRecord.progress_pct = 0;
        jobRecord.error_message = `Parser not yet implemented for format '${ext}'`;
        fileRecord.status = 'failed';
      }
    });

    res.status(202).json({
      file_id: fileId,
      filename: storedFilename,
      original_filename: originalName,
      file_size_bytes: filePart.data.length,
      is_duplicate: isDuplicate,
      job_id: jobId,
      status: 'queued',
    });
  });

  app.get('/api/v1/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = Number(req.params.jobId);
    const job = localJobs.get(jobId);
    if (!job) {
      res.status(404).json({ detail: 'Ingestion job not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(job);
  });

  app.get('/api/v1/files', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(
      localFiles.map((f) => ({
        id: f.id,
        filename: f.filename,
        original_filename: f.original_filename,
        file_size_bytes: f.file_size_bytes,
        mime_type: f.mime_type,
        storage_mode: f.storage_mode,
        data_origin: f.data_origin,
        status: f.status,
        total_records: f.total_records,
        uploaded_at: f.uploaded_at,
      })),
    );
  });

  // OpenAPI schema matching FastAPI specifications
  app.get('/openapi.json', (_req: Request, res: Response) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'Robo-Observe API',
        version: '0.1.0',
        description:
          'Backend foundation for Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform.',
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
