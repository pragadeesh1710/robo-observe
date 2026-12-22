import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../config/env';
import {
  buildHealthUrl,
  fetchBackendHealth,
  HealthApiError,
} from '../services/healthApi';
import type { ConnectionState, HealthResponse } from '../types/health';

export const OFFLINE_RETRY_INTERVAL_MS = 10_000;
export const HEALTHY_POLL_INTERVAL_MS = 30_000;

export interface UseBackendHealthOptions {
  baseUrl?: string;
  offlineRetryMs?: number;
  healthyPollMs?: number;
  timeoutMs?: number;
}

export interface UseBackendHealthResult {
  status: ConnectionState;
  health: HealthResponse | null;
  error: string | null;
  healthUrl: string;
  lastCheckedAt: Date | null;
  isChecking: boolean;
  retryNow: () => void;
}

/**
 * Poll GET /api/v1/health with automatic recovery on transient failures and browser online events.
 * Reports "connected" only after an HTTP 200 response passes strict seven-field validation.
 */
export function useBackendHealth(
  options: UseBackendHealthOptions = {},
): UseBackendHealthResult {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const offlineRetryMs = options.offlineRetryMs ?? OFFLINE_RETRY_INTERVAL_MS;
  const healthyPollMs = options.healthyPollMs ?? HEALTHY_POLL_INTERVAL_MS;
  const timeoutMs = options.timeoutMs;
  const healthUrl = buildHealthUrl(baseUrl);

  const [status, setStatus] = useState<ConnectionState>('checking');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [isChecking, setIsChecking] = useState<boolean>(true);

  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runCheckRef = useRef<(showCheckingState: boolean) => Promise<void>>(
    async () => {},
  );

  const clearScheduledCheck = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleNextCheck = useCallback(
    (delayMs: number) => {
      clearScheduledCheck();
      if (!mountedRef.current || delayMs <= 0) {
        return;
      }
      timerRef.current = setTimeout(() => {
        void runCheckRef.current(false);
      }, delayMs);
    },
    [clearScheduledCheck],
  );

  const runCheck = useCallback(
    async (showCheckingState: boolean) => {
      clearScheduledCheck();
      activeAbortRef.current?.abort();

      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (mountedRef.current) {
        setIsChecking(true);
        if (showCheckingState) {
          setStatus('checking');
        }
      }

      try {
        const result = await fetchBackendHealth({
          baseUrl,
          signal: controller.signal,
          timeoutMs,
        });

        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }

        setHealth(result);
        setError(null);
        setStatus('connected');
        setLastCheckedAt(new Date());
        setIsChecking(false);
        scheduleNextCheck(healthyPollMs);
      } catch (err) {
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }

        const message =
          err instanceof HealthApiError
            ? err.message
            : 'Unable to verify backend health.';

        setHealth(null);
        setError(message);
        setStatus('offline');
        setLastCheckedAt(new Date());
        setIsChecking(false);
        scheduleNextCheck(offlineRetryMs);
      }
    },
    [baseUrl, clearScheduledCheck, healthyPollMs, offlineRetryMs, scheduleNextCheck, timeoutMs],
  );

  runCheckRef.current = runCheck;

  const retryNow = useCallback(() => {
    void runCheck(true);
  }, [runCheck]);

  useEffect(() => {
    mountedRef.current = true;
    void runCheck(true);

    const handleOnline = () => {
      void runCheckRef.current(false);
    };

    window.addEventListener('online', handleOnline);

    return () => {
      mountedRef.current = false;
      clearScheduledCheck();
      activeAbortRef.current?.abort();
      window.removeEventListener('online', handleOnline);
    };
  }, [clearScheduledCheck, runCheck]);

  return {
    status,
    health,
    error,
    healthUrl,
    lastCheckedAt,
    isChecking,
    retryNow,
  };
}
