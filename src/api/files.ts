/**
 * Frontend API client for file uploads, job polling, and file listing.
 */

import { getApiBaseUrl } from '../config/env';

export interface UploadResponse {
  file_id: string;
  filename: string;
  original_filename: string;
  file_size_bytes: number;
  is_duplicate: boolean;
  job_id: number;
  status: string;
}

export interface JobStatusResponse {
  job_id: number;
  file_id: string;
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  stage: string;
  progress_pct: number;
  total_topics: number;
  total_messages: number;
  processed_records?: number;
  parse_error_count?: number;
  error_message: string | null;
}

export interface FileListItem {
  id: string;
  filename: string;
  original_filename: string;
  file_size_bytes: number;
  mime_type: string | null;
  storage_mode: string;
  data_origin?: string;
  status: string;
  total_records: number;
  uploaded_at: string;
}

export class FileApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'FileApiError';
    this.status = status;
    this.detail = detail;
  }
}

export async function uploadFile(
  file: File,
  dataOrigin: 'real' | 'synthetic' = 'real',
  robotIdOverride?: string,
  baseUrl: string = getApiBaseUrl(),
): Promise<UploadResponse> {
  const url = `${baseUrl}/api/v1/files/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('data_origin', dataOrigin);
  if (robotIdOverride?.trim()) {
    formData.append('robot_id_override', robotIdOverride.trim());
  }

  const response = await fetch(url, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    let errorDetail = `Upload failed with HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson.detail) {
        errorDetail = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail);
      }
    } catch {
      // ignore JSON parse error
    }
    throw new FileApiError(response.status, errorDetail);
  }

  return response.json();
}

export async function fetchJobStatus(
  jobId: number,
  baseUrl: string = getApiBaseUrl(),
): Promise<JobStatusResponse> {
  const url = `${baseUrl}/api/v1/jobs/${jobId}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new FileApiError(response.status, `Failed to fetch job status (HTTP ${response.status})`);
  }

  return response.json();
}

export async function fetchFiles(
  baseUrl: string = getApiBaseUrl(),
): Promise<FileListItem[]> {
  const url = `${baseUrl}/api/v1/files`;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new FileApiError(response.status, `Failed to fetch files (HTTP ${response.status})`);
  }

  return response.json();
}
