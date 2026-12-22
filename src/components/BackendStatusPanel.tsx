import { RefreshCw } from 'lucide-react';
import {
  OFFLINE_RETRY_INTERVAL_MS,
  type UseBackendHealthResult,
} from '../hooks/useBackendHealth';
import type { HealthResponse } from '../types/health';

interface BackendStatusPanelProps {
  state: UseBackendHealthResult;
}

const HEALTH_FIELDS: Array<{
  key: keyof HealthResponse;
  label: string;
  format: (value: HealthResponse) => string;
}> = [
  { key: 'status', label: 'status', format: (h) => h.status },
  { key: 'app_env', label: 'app_env', format: (h) => h.app_env },
  { key: 'db_dialect', label: 'db_dialect', format: (h) => h.db_dialect },
  { key: 'llm_provider', label: 'llm_provider', format: (h) => h.llm_provider },
  {
    key: 'llm_ready',
    label: 'llm_ready',
    format: (h) => (h.llm_ready ? 'true' : 'false'),
  },
  {
    key: 'max_upload_mb',
    label: 'max_upload_mb',
    format: (h) => String(h.max_upload_mb),
  },
  { key: 'storage_mode', label: 'storage_mode', format: (h) => h.storage_mode },
];

export function BackendStatusPanel({ state }: BackendStatusPanelProps) {
  const { status, health, error, healthUrl, lastCheckedAt, isChecking, retryNow } =
    state;

  const statusLabel =
    status === 'connected'
      ? '● Connected'
      : status === 'offline'
        ? '○ Offline'
        : '◌ Checking…';

  const statusTone =
    status === 'connected'
      ? 'text-emerald-700'
      : status === 'offline'
        ? 'text-rose-700'
        : 'text-slate-600';

  const retrySeconds = Math.round(OFFLINE_RETRY_INTERVAL_MS / 1000);

  return (
    <section
      aria-labelledby="backend-status-heading"
      className="bg-white border border-slate-200 p-6 mb-8"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="min-w-0">
          <h2
            id="backend-status-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Backend Connection
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Health endpoint check against{' '}
            <code className="block sm:inline font-mono text-xs text-slate-800 break-words mt-0.5 sm:mt-0">
              GET {healthUrl}
            </code>
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <p
            data-testid="backend-status"
            className={`font-mono text-sm font-medium whitespace-nowrap shrink-0 ${statusTone}`}
            aria-live="polite"
          >
            {statusLabel}
          </p>
          <button
            type="button"
            onClick={retryNow}
            disabled={isChecking}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-300 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isChecking ? 'Checking…' : 'Check again'}</span>
          </button>
        </div>
      </div>

      {status === 'connected' && health ? (
        <div className="pt-4">
          <dl
            aria-label="Backend health configuration"
            className="divide-y divide-slate-200 border-b border-slate-200"
          >
            {HEALTH_FIELDS.map((field) => (
              <div
                key={field.key}
                className="py-2.5 flex items-baseline justify-between gap-4 text-sm"
              >
                <dt className="font-mono text-xs text-slate-600">
                  {field.label}
                </dt>
                <dd className="font-mono text-xs font-medium tabular-nums text-slate-900">
                  {field.format(health)}
                </dd>
              </div>
            ))}
          </dl>
          {lastCheckedAt ? (
            <p className="text-xs text-slate-500 mt-3 font-mono tabular-nums">
              Last verified: {lastCheckedAt.toLocaleTimeString()}
            </p>
          ) : null}
        </div>
      ) : status === 'offline' ? (
        <div className="pt-4 space-y-2">
          <p className="text-sm text-slate-800 leading-relaxed">
            {error ?? 'Unable to reach the backend health endpoint.'}
          </p>
          <p className="text-xs text-slate-500 leading-relaxed">
            Automatic recovery is active: retrying every {retrySeconds} seconds
            or when browser connectivity returns.
            {lastCheckedAt ? (
              <>
                {' '}
                ·{' '}
                <span className="font-mono tabular-nums">
                  Last checked: {lastCheckedAt.toLocaleTimeString()}
                </span>
              </>
            ) : null}
          </p>
        </div>
      ) : (
        <div className="pt-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            Requesting the seven-field health response. Status remains unverified
            until the backend responds with HTTP 200 and valid configuration
            fields.
          </p>
        </div>
      )}
    </section>
  );
}
