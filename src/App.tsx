/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BackendStatusPanel } from './components/BackendStatusPanel';
import { FileUploadWorkspace } from './components/FileUploadWorkspace';
import { StageOverview } from './components/StageOverview';
import { PERSISTENT_DISCLAIMER } from './config/env';
import {
  useBackendHealth,
  type UseBackendHealthOptions,
} from './hooks/useBackendHealth';

interface AppProps {
  healthOptions?: UseBackendHealthOptions;
}

export default function App({ healthOptions }: AppProps) {
  const healthState = useBackendHealth(healthOptions);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <span className="font-bold">Robo-Observe</span>
            <span className="text-slate-400 font-normal">|</span>
            <span className="text-sm text-slate-700 hidden sm:inline">Robotics Observability &amp; Diagnostics</span>
          </a>
        </div>
      </header>

      <div
        role="note"
        aria-label="Data disclaimer"
        className="bg-amber-50 border-b border-amber-200"
      >
        <div className="max-w-5xl mx-auto px-6 py-2.5 flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-amber-950">
            {PERSISTENT_DISCLAIMER}
          </p>
        </div>
      </div>

      <main className="flex-1 w-full max-w-5xl mx-auto px-6 py-8">
        <section className="mb-8">
          <p className="text-xs font-semibold tracking-wider uppercase text-slate-500 mb-2">
            Week 1 Foundation · Stages 1–4
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 max-w-2xl mb-3 text-balance">
            Robotics Observability &amp; Diagnostics
          </h1>
          <p className="text-base leading-relaxed text-slate-600 max-w-2xl">
            AI-Assisted Robotics Observability &amp; Log Diagnostics Platform — connecting
            the React TypeScript frontend to the FastAPI health endpoint with strict
            seven-field contract validation and automatic recovery.
          </p>
        </section>

        <BackendStatusPanel state={healthState} />
        <div className="mb-8">
          <FileUploadWorkspace />
        </div>
        <StageOverview />
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-5xl mx-auto px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
          <span>Robo-Observe</span>
          <span>{PERSISTENT_DISCLAIMER}</span>
        </div>
      </footer>
    </div>
  );
}
