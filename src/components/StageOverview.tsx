interface StageItem {
  number: string;
  title: string;
  summary: string;
  state: string;
}

const WEEK_1_STAGES: StageItem[] = [
  {
    number: '01',
    title: 'Repository Foundation',
    summary:
      'Project layout, environment templates, backend Python 3.12 manifests, ignore rules, and documentation.',
    state: 'Implemented',
  },
  {
    number: '02',
    title: 'FastAPI Backend & Tests',
    summary:
      'Modular settings, GET /api/v1/health seven-field response, CORS configuration, and Pytest + HTTPX tests.',
    state: 'Implemented',
  },
  {
    number: '03',
    title: 'Frontend Integration & Tests',
    summary:
      'Typed health API client, Connected/Offline status with automatic recovery, and Vitest + RTL tests.',
    state: 'Implemented',
  },
  {
    number: '04',
    title: 'GitHub Actions CI',
    summary:
      'Workflow with separate backend (Python 3.12) and frontend (Node.js 22) automated verification jobs.',
    state: 'Implemented',
  },
];

export function StageOverview() {
  return (
    <section aria-labelledby="roadmap-heading">
      <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-slate-200">
        <h2
          id="roadmap-heading"
          className="text-sm font-semibold text-slate-900"
        >
          Week 1 Implementation Stages
        </h2>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          4 / 4 implemented
        </span>
      </div>

      <ol className="divide-y divide-slate-200 border-b border-slate-200">
        {WEEK_1_STAGES.map((stage) => (
          <li
            key={stage.number}
            className="py-3.5 grid grid-cols-1 sm:grid-cols-[3rem_1fr_auto] gap-1.5 sm:gap-6 items-baseline"
          >
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {stage.number}
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {stage.title}
              </h3>
              <p className="text-sm text-slate-600 mt-0.5 leading-relaxed">
                {stage.summary}
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
              ● {stage.state}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
