import { useEffect, useMemo, useState } from "react";
import { Eye, FileAudio, FileVideo, Layers, Search, Trash2, X } from "lucide-react";
import { api } from "../../api/client";
import { VerdictBadge } from "../../components/VerdictBadge";
import type { AnalysisJobDetail, AnalysisJobSummary, DetectionMode } from "../../types";

export function HistoryPage() {
  const [jobs, setJobs] = useState<AnalysisJobSummary[]>([]);
  const [selected, setSelected] = useState<AnalysisJobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | DetectionMode>("all");

  async function loadHistory() {
    setLoading(true);
    try {
      const res = await api.get<AnalysisJobSummary[]>("/analyses");
      setJobs(res.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
  }, []);

  async function inspectJob(jobId: string) {
    const res = await api.get<AnalysisJobDetail>(`/analyses/${jobId}`);
    setSelected(res.data);
  }

  async function deleteJob(jobId: string) {
    await api.delete(`/analyses/${jobId}`);
    if (selected?.id === jobId) setSelected(null);
    await loadHistory();
  }

  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      const matchesMode = modeFilter === "all" || job.mode === modeFilter;
      const matchesSearch = job.original_filename.toLowerCase().includes(search.toLowerCase());
      return matchesMode && matchesSearch;
    });
  }, [jobs, modeFilter, search]);

  const modeIcon = (mode: DetectionMode) => {
    if (mode === "audio") return <FileAudio className="w-4 h-4 text-teal-600" />;
    if (mode === "video") return <FileVideo className="w-4 h-4 text-blue-600" />;
    return <Layers className="w-4 h-4 text-emerald-600" />;
  };

  return (
    <div className="space-y-6">
      {/* Search & Mode Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by filename..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 py-2 text-sm text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
          {(["all", "audio", "video", "multimodal"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setModeFilter(m)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                modeFilter === m
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading analysis archive...</p>
        ) : filteredJobs.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No matching analyses found. Submit a file in the Forensic Workspace to begin.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Media File</th>
                  <th className="px-5 py-3.5">Mode</th>
                  <th className="px-5 py-3.5">Verdict</th>
                  <th className="px-5 py-3.5">Risk Score</th>
                  <th className="px-5 py-3.5">Submitted</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJobs.map((job) => {
                  const pct = job.fake_probability != null ? Math.round(job.fake_probability * 100) : null;
                  return (
                    <tr key={job.id} className="hover:bg-slate-50/80 transition">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          {modeIcon(job.mode)}
                          <button
                            onClick={() => inspectJob(job.id)}
                            className="font-semibold text-slate-900 hover:text-teal-700 text-left"
                          >
                            {job.original_filename}
                          </button>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs uppercase text-slate-600">
                        {job.mode}
                      </td>
                      <td className="px-5 py-3.5">
                        <VerdictBadge verdict={job.verdict} />
                      </td>
                      <td className="px-5 py-3.5">
                        {pct != null ? (
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 w-20 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  pct >= 60 ? "bg-rose-500" : pct >= 40 ? "bg-amber-500" : "bg-emerald-500"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                              {pct}%
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-slate-400">{job.status}</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                        {new Date(job.created_at).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => inspectJob(job.id)}
                            title="Inspect details"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => deleteJob(job.id)}
                            title="Delete analysis"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Forensic Drawer / Card */}
      {selected && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.06)] space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                {selected.original_filename}
              </h3>
              <p className="font-mono text-xs text-slate-500">
                Job ID: {selected.id} • Mode: {selected.mode}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <VerdictBadge verdict={selected.verdict} size="lg" />
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Findings
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {selected.summary_reasons_json.map((r, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-teal-500 shrink-0" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Flagged Segments ({selected.segments.length})
              </h4>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {selected.segments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex items-center justify-between rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    <span className="font-mono text-teal-700">
                      [{seg.modality}] {seg.start_sec.toFixed(1)}s–{seg.end_sec.toFixed(1)}s
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-700">
                      {(seg.fake_score * 100).toFixed(1)}% ({seg.label})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
