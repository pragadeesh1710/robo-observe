import { HEALTH_ENDPOINT_PATH, getApiBaseUrl } from '../config/env';
import { type HealthResponse, isValidHealthResponse } from '../types/health';

export const DEFAULT_HEALTH_TIMEOUT_MS = 5_000;

export class HealthApiError extends Error {
  readonly kind: 'network' | 'timeout' | 'http' | 'invalid_payload';

  constructor(
    kind: 'network' | 'timeout' | 'http' | 'invalid_payload',
    message: string,
  ) {
    super(message);
    this.name = 'HealthApiError';
    this.kind = kind;
  }
}

export interface FetchHealthOptions {
  baseUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function buildHealthUrl(baseUrl: string = getApiBaseUrl()): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  return `${normalized}${HEALTH_ENDPOINT_PATH}`;
}

/**
 * Fetch and strictly validate the seven-field backend health response.
 * Throws HealthApiError on network errors, timeouts, non-2xx responses, or invalid payloads.
 */
export async function fetchBackendHealth(
  options: FetchHealthOptions = {},
): Promise<HealthResponse> {
  const url = buildHealthUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;

  const controller = new AbortController();
  let timedOut = false;

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('Request aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new HealthApiError(
        'http',
        `Backend responded with HTTP ${response.status}.`,
      );
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new HealthApiError(
        'invalid_payload',
        'Backend returned malformed JSON instead of the seven-field health response.',
      );
    }

    if (!isValidHealthResponse(data)) {
      throw new HealthApiError(
        'invalid_payload',
        'Backend response did not match the expected seven-field health contract.',
      );
    }

    return data;
  } catch (error) {
    if (error instanceof HealthApiError) {
      throw error;
    }

    if (timedOut) {
      throw new HealthApiError(
        'timeout',
        `Health request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
      );
    }

    if (options.signal?.aborted) {
      throw error;
    }

    throw new HealthApiError(
      'network',
      'Unable to reach the backend health endpoint. Verify FastAPI is running and CORS is configured.',
    );
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}
