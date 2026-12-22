import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildHealthUrl,
  fetchBackendHealth,
  HealthApiError,
} from './healthApi';
import { isValidHealthResponse, type HealthResponse } from '../types/health';

const VALID_HEALTH_PAYLOAD: HealthResponse = {
  status: 'ok',
  app_env: 'local',
  db_dialect: 'sqlite',
  llm_provider: 'gemini',
  llm_ready: false,
  max_upload_mb: 150,
  storage_mode: 'local',
};

describe('buildHealthUrl', () => {
  it('strips trailing slashes before appending health path', () => {
    expect(buildHealthUrl('http://127.0.0.1:8000/')).toBe(
      'http://127.0.0.1:8000/api/v1/health',
    );
    expect(buildHealthUrl('http://127.0.0.1:8000///')).toBe(
      'http://127.0.0.1:8000/api/v1/health',
    );
  });

  it('supports empty base URL for same-origin requests', () => {
    expect(buildHealthUrl('')).toBe('/api/v1/health');
  });
});

describe('isValidHealthResponse', () => {
  it('accepts the exact seven-field contract', () => {
    expect(isValidHealthResponse(VALID_HEALTH_PAYLOAD)).toBe(true);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, llm_ready: true }),
    ).toBe(true);
  });

  it('rejects missing fields, extra fields, wrong types, or non-ok status', () => {
    const { storage_mode: _omitted, ...missingField } = VALID_HEALTH_PAYLOAD;
    expect(isValidHealthResponse(missingField)).toBe(false);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, extra: 'unexpected' }),
    ).toBe(false);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, status: 'degraded' }),
    ).toBe(false);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, llm_ready: 'false' }),
    ).toBe(false);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, max_upload_mb: 150.5 }),
    ).toBe(false);
    expect(
      isValidHealthResponse({ ...VALID_HEALTH_PAYLOAD, max_upload_mb: 0 }),
    ).toBe(false);
    expect(isValidHealthResponse(null)).toBe(false);
    expect(isValidHealthResponse([])).toBe(false);
  });
});

describe('fetchBackendHealth', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns validated payload when backend responds HTTP 200', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(VALID_HEALTH_PAYLOAD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchBackendHealth({ baseUrl: 'http://127.0.0.1:8000' });

    expect(result).toEqual(VALID_HEALTH_PAYLOAD);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8000/api/v1/health',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
      }),
    );
  });

  it('throws http error on non-2xx responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Service Unavailable', { status: 503 })),
    );

    await expect(
      fetchBackendHealth({ baseUrl: 'http://127.0.0.1:8000' }),
    ).rejects.toMatchObject({
      name: 'HealthApiError',
      kind: 'http',
      message: 'Backend responded with HTTP 503.',
    });
  });

  it('throws invalid_payload error when JSON does not match contract', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(
      fetchBackendHealth({ baseUrl: 'http://127.0.0.1:8000' }),
    ).rejects.toMatchObject({
      name: 'HealthApiError',
      kind: 'invalid_payload',
    });
  });

  it('throws invalid_payload error on malformed JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('not-json', { status: 200 })),
    );

    await expect(
      fetchBackendHealth({ baseUrl: 'http://127.0.0.1:8000' }),
    ).rejects.toMatchObject({
      name: 'HealthApiError',
      kind: 'invalid_payload',
    });
  });

  it('throws network error when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(
      fetchBackendHealth({ baseUrl: 'http://127.0.0.1:8000' }),
    ).rejects.toBeInstanceOf(HealthApiError);
  });
});
