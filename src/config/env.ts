/**
 * Runtime frontend environment configuration helpers.
 */

export const DEFAULT_API_BASE_URL = '';
export const HEALTH_ENDPOINT_PATH = '/api/v1/health';
export const PERSISTENT_DISCLAIMER =
  'Historical Recording Snapshot — Not Live Robot Telemetry';

/**
 * Resolve the configured backend API base URL with trailing slashes removed.
 * When VITE_API_BASE_URL is explicitly an empty string, same-origin requests are used.
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  const raw = configured === undefined ? DEFAULT_API_BASE_URL : configured;
  return raw.trim().replace(/\/+$/, '');
}
