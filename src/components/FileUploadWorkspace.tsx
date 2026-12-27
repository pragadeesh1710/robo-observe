import React, { useState, useEffect, useCallback } from 'react';
import { Upload, FileText, AlertCircle, CheckCircle2, Clock, RefreshCw, Database } from 'lucide-react';
import { uploadFile, fetchJobStatus, fetchFiles, type FileListItem, type JobStatusResponse } from '../api/files';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1_048_576) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

export function FileUploadWorkspace() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dataOrigin, setDataOrigin] = useState<'real' | 'synthetic'>('real');
  const [robotIdOverride, setRobotIdOverride] = useState<string>('');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<boolean>(false);
  
  const [activeJob, setActiveJob] = useState<JobStatusResponse | null>(null);
  const [files, setFiles] = useState<FileListItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);

  const loadFiles = useCallback(async () => {
    try {
      setIsLoadingFiles(true);
      const list = await fetchFiles();
      setFiles(Array.isArray(list) ? list : []);
    } catch {
      setFiles([]);
    } finally {
      setIsLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  // Job polling effect (every 1.5s until terminal state)
  useEffect(() => {
    if (!activeJob || ['completed', 'partial', 'failed', 'cancelled'].includes(activeJob.status)) {
      return;
    }

    const timer = setInterval(async () => {
      try {
        const updated = await fetchJobStatus(activeJob.job_id);
        setActiveJob(updated);
        if (['completed', 'partial', 'failed', 'cancelled'].includes(updated.status)) {
          void loadFiles();
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeJob, loadFiles]);

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setSelectedFile(e.dataTransfer.files[0]);
      setUploadError(null);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
      setUploadError(null);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    try {
      setIsUploading(true);
      setUploadError(null);
      setDuplicateWarning(false);
      setActiveJob(null);

      const res = await uploadFile(selectedFile, dataOrigin, robotIdOverride);
      if (res.is_duplicate) {
        setDuplicateWarning(true);
      }

      setActiveJob({
        job_id: res.job_id,
        file_id: res.file_id,
        status: res.status as JobStatusResponse['status'],
        stage: 'queued',
        progress_pct: 0,
        total_topics: 0,
        total_messages: 0,
        processed_records: 0,
        parse_error_count: 0,
        error_message: null,
      });

      void loadFiles();
    } catch (err: any) {
      setUploadError(err.detail ?? err.message ?? 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Upload Dropzone Section */}
      <section aria-labelledby="upload-heading" className="bg-white border border-slate-200 p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-6">
          <div>
            <h2 id="upload-heading" className="text-base font-semibold text-slate-900">
              Robotics Log &amp; Recording Ingestion
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Upload <code className="text-xs font-mono bg-slate-100 px-1 py-0.5">.log</code>,{' '}
              <code className="text-xs font-mono bg-slate-100 px-1 py-0.5">.txt</code>,{' '}
              <code className="text-xs font-mono bg-slate-100 px-1 py-0.5">.jsonl</code>,{' '}
              <code className="text-xs font-mono bg-slate-100 px-1 py-0.5">.csv</code>, or{' '}
              <code className="text-xs font-mono bg-slate-100 px-1 py-0.5">.mcap</code> files for parsing and observability.
            </p>
          </div>
        </div>

        <form onSubmit={handleUploadSubmit} className="space-y-6">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleFileDrop}
            className="border-2 border-dashed border-slate-300 hover:border-slate-400 p-8 text-center bg-slate-50 transition-colors"
          >
            <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-900 mb-1">
              Drag and drop your robotics file here, or{' '}
              <label className="text-blue-600 hover:underline cursor-pointer">
                browse
                <input
                  type="file"
                  onChange={handleFileSelect}
                  accept=".log,.txt,.jsonl,.csv,.mcap,.zip"
                  className="sr-only"
                />
              </label>
            </p>
            <p className="text-xs text-slate-500">
              Supported formats: .log, .txt, .jsonl, .csv, .mcap, .zip (Max size: 150 MB)
            </p>
            {selectedFile ? (
              <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-300 text-xs font-mono text-slate-800">
                <FileText className="w-4 h-4 text-slate-500" />
                <span>{selectedFile.name}</span>
                <span className="text-slate-400">({formatFileSize(selectedFile.size)})</span>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="data-origin" className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Data Origin
              </label>
              <select
                id="data-origin"
                value={dataOrigin}
                onChange={(e) => setDataOrigin(e.target.value as 'real' | 'synthetic')}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 focus:outline-2 focus:outline-slate-900"
              >
                <option value="real">Real Recording</option>
                <option value="synthetic">Synthetic Test Fixture</option>
              </select>
            </div>

            <div>
              <label htmlFor="robot-id" className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Robot ID Override (Optional)
              </label>
              <input
                id="robot-id"
                type="text"
                value={robotIdOverride}
                onChange={(e) => setRobotIdOverride(e.target.value)}
                placeholder="e.g. scout-alpha-01"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900 font-mono text-xs"
              />
            </div>
          </div>

          {duplicateWarning ? (
            <div role="alert" className="p-3 bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Duplicate file detected (matching SHA-256 hash). Record registered successfully.</span>
            </div>
          ) : null}

          {uploadError ? (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
              <span>{uploadError}</span>
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!selectedFile || isUploading}
              className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isUploading ? 'Uploading & Streaming…' : 'Upload & Process'}
            </button>
          </div>
        </form>

        {/* Active Job Status Poller */}
        {activeJob ? (
          <div className="mt-6 pt-6 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Ingestion Job Status
            </h3>
            <div className="bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-slate-600">Job #{activeJob.job_id}</span>
                  {typeof activeJob.processed_records === 'number' && activeJob.processed_records > 0 ? (
                    <span className="font-mono text-xs text-slate-500">
                      {activeJob.processed_records} records parsed
                      {activeJob.parse_error_count ? ` (${activeJob.parse_error_count} malformed lines skipped)` : ''}
                    </span>
                  ) : null}
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wide ${
                    activeJob.status === 'completed'
                      ? 'bg-emerald-100 text-emerald-800'
                      : activeJob.status === 'partial'
                        ? 'bg-amber-100 text-amber-800'
                        : activeJob.status === 'failed'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-blue-100 text-blue-800'
                  }`}
                >
                  {activeJob.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : activeJob.status === 'partial' || activeJob.status === 'failed' ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 animate-spin" />
                  )}
                  {activeJob.status}
                </span>
              </div>

              {activeJob.status === 'failed' && activeJob.error_message ? (
                <div className="p-3 bg-rose-50 border border-rose-200 text-xs text-rose-900 font-mono">
                  {activeJob.error_message}
                </div>
              ) : null}

              <div className="w-full bg-slate-200 h-2 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeJob.status === 'completed'
                      ? 'bg-emerald-600'
                      : activeJob.status === 'partial'
                        ? 'bg-amber-500'
                        : activeJob.status === 'failed'
                          ? 'bg-rose-600'
                          : 'bg-slate-900'
                  }`}
                  style={{ width: `${activeJob.status === 'failed' ? 100 : Math.max(activeJob.progress_pct, 5)}%` }}
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* File List Panel */}
      <section aria-labelledby="file-list-heading" className="bg-white border border-slate-200 p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-700" />
            <h2 id="file-list-heading" className="text-base font-semibold text-slate-900">
              Uploaded Files ({files.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadFiles()}
            disabled={isLoadingFiles}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {files.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">No robotics recordings uploaded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Filename</th>
                  <th className="py-3 px-4">Origin</th>
                  <th className="py-3 px-4">Size</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Records</th>
                  <th className="py-3 px-4">Uploaded At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-xs">
                {files.map((file) => (
                  <tr key={file.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-900 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="truncate max-w-xs">{file.original_filename}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 font-sans text-xs font-medium ${
                          file.data_origin === 'synthetic'
                            ? 'bg-amber-100 text-amber-900 border border-amber-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {file.data_origin === 'synthetic' ? 'Synthetic Test Fixture' : 'Real Recording'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{formatFileSize(file.file_size_bytes)}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 font-medium ${
                          file.status === 'ready'
                            ? 'bg-emerald-100 text-emerald-800'
                            : file.status === 'partial'
                              ? 'bg-amber-100 text-amber-800'
                              : file.status === 'failed'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {file.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{file.total_records}</td>
                    <td className="py-3 px-4 text-slate-500">{new Date(file.uploaded_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
