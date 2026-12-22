/**
 * Strict contract types and runtime validation for GET /api/v1/health.
 */

export interface HealthResponse {
  status: 'ok';
  app_env: string;
  db_dialect: string;
  llm_provider: string;
  llm_ready: boolean;
  max_upload_mb: number;
  storage_mode: string;
}

export type ConnectionState = 'checking' | 'connected' | 'offline';

export const EXPECTED_HEALTH_KEYS = [
  'status',
  'app_env',
  'db_dialect',
  'llm_provider',
  'llm_ready',
  'max_upload_mb',
  'storage_mode',
] as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validate that an unknown JSON payload strictly matches the seven-field
 * Robo-Observe health contract and reports status === "ok".
 */
export function isValidHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== EXPECTED_HEALTH_KEYS.length) {
    return false;
  }

  for (const expectedKey of EXPECTED_HEALTH_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, expectedKey)) {
      return false;
    }
  }

  return (
    record.status === 'ok' &&
    isNonEmptyString(record.app_env) &&
    isNonEmptyString(record.db_dialect) &&
    isNonEmptyString(record.llm_provider) &&
    typeof record.llm_ready === 'boolean' &&
    typeof record.max_upload_mb === 'number' &&
    Number.isInteger(record.max_upload_mb) &&
    record.max_upload_mb > 0 &&
    isNonEmptyString(record.storage_mode)
  );
}
