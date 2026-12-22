import { useEffect, useMemo, useState } from "react";
import { Search, Trash2, X } from "lucide-react";
import { api } from "../../api/client";
import { AudioForensicsPanel } from "../../components/AudioForensicsPanel";
import { VerdictBadge } from "../../components/VerdictBadge";
import type { AnalysisJobDetail, AnalysisJobSummary } from "../../types";

type HistFilter = "all" | "synthetic" | "authentic" | "inconclusive" | "failed";

function matchesFilter(job: AnalysisJobSummary, filter: HistFilter): boolean {
  if (filter === "all") return true;
  if (filter === "failed") return job.status === "failed";
  if (filter === "synthetic") {
    return job.verdict === "likely_ai_generated" || job.verdict === "likely_manipulated";
  }
  if (filter === "authentic") return job.verdict === "likely_authentic";
  return job.status !== "failed" && (!job.verdict || job.verdict === "inconclusive");
}

export function HistoryPage() {
  const [jobs, setJobs] = useState<AnalysisJobSummary[]>([]);
  const [selected, setSelected] = useState<AnalysisJobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HistFilter>("all");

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

  const filteredJobs = useMemo(
    () =>
      jobs.filter(
        (job) =>
          matchesFilter(job, filter) &&
          job.original_filename.toLowerCase().includes(search.toLowerCase())
      ),
    [jobs, filter, search]
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {(
          [
            ["all", "All"],
            ["synthetic", "Synthetic"],
            ["authentic", "Authentic"],
            ["inconclusive", "Inconclusive"],
            ["failed", "Failed"],
          ] as [HistFilter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={`h-9 px-4 rounded-full text-[14px] border transition ${
              filter === id
                ? "bg-[#F2EFEA] text-[#0B0B0C] border-[#F2EFEA] font-medium"
                : "border-[#2A2A2F] text-[#9A978F] hover:text-[#F2EFEA] hover:border-[#625F5A]"
            }`}
          >
            {label}
          </button>
        ))}

        <label className="ml-auto h-9 rounded-full border border-[#2A2A2F] bg-[#121214] px-4 flex items-center gap-2 min-w-[230px]">
          <Search className="w-4 h-4 text-[#625F5A]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search files"
            className="w-full bg-transparent text-[14px] text-[#F2EFEA] placeholder:text-[#625F5A] outline-none"
          />
        </label>
      </div>

      {/* Table */}
      <div className="v-card px-6 py-2 overflow-x-auto">
        {loading ? (
          <p className="py-10 text-center text-[#9A978F] text-[14px]">Loading history…</p>
        ) : filteredJobs.length === 0 ? (
          <p className="py-10 text-center text-[#9A978F] text-[14px]">No files match.</p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  File
                </th>
                <th className="hidden sm:table-cell font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Type
                </th>
                <th className="hidden md:table-cell font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Date
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Verdict
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Score
                </th>
                <th className="py-3 px-3 border-b border-[#2A2A2F]" />
              </tr>
            </thead>
            <tbody>
              {filteredJobs.map((job) => {
                const score = job.fake_probability;
                const pct = score != null ? Math.round(score * 100) : 0;
                const barColor =
                  score != null && score >= 0.7
                    ? "bg-[#FF4F1F]"
                    : score != null && score < 0.4
                    ? "bg-[#C8F169]"
                    : "bg-[#F2EFEA]";
                return (
                  <tr
                    key={job.id}
                    className="border-b border-[#2A2A2F] last:border-b-0 hover:bg-[#19191C] transition"
                  >
                    <td className="py-4 px-3">
                      <button
                        onClick={() => inspectJob(job.id)}
                        className="font-medium text-[15px] text-[#F2EFEA] hover:text-[#FF4F1F] text-left transition"
                      >
                        {job.original_filename}
                      </button>
                      {job.status === "failed" && job.error_message && (
                        <div className="text-[12px] text-[#FF4F1F]/90 mt-1 max-w-[360px] truncate">
                          {job.error_message}
                        </div>
                      )}
                    </td>
                    <td className="hidden sm:table-cell py-4 px-3 text-[14px] capitalize text-[#9A978F]">
                      {job.mode}
                    </td>
                    <td className="hidden md:table-cell py-4 px-3 font-mono text-[11.5px] text-[#9A978F]">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="py-4 px-3">
                      <VerdictBadge verdict={job.verdict} status={job.status} />
                    </td>
                    <td className="py-4 px-3">
                      {score != null ? (
                        <div className="flex items-center gap-3">
                          <div className="v-bar w-[110px] hidden sm:block">
                            <i className={barColor} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="font-mono text-[13px] tabular-nums">
                            {score.toFixed(2)}
                          </span>
                        </div>
                      ) : (
                        <span className="font-mono text-[12px] text-[#625F5A]">—</span>
                      )}
                    </td>
                    <td className="py-4 px-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => inspectJob(job.id)}
                          className="h-8 px-3.5 rounded-full border border-[#2A2A2F] text-[13px] text-[#9A978F] hover:text-[#F2EFEA] hover:border-[#9A978F] transition"
                        >
                          Inspect
                        </button>
                        <button
                          onClick={() => deleteJob(job.id)}
                          title="Delete analysis"
                          className="p-1.5 rounded-full text-[#625F5A] hover:text-[#FF4F1F] transition"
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
        )}
      </div>

      {/* Evidence Detail Card */}
      {selected && (
        <div className="v-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A2A2F] pb-4">
            <div>
              <h3 className="text-[20px] font-semibold tracking-[-0.02em]">
                {selected.original_filename}
              </h3>
              <span className="v-mono block mt-1">
                {selected.id.slice(0, 8)} · {selected.mode}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <VerdictBadge verdict={selected.verdict} status={selected.status} />
              <button
                onClick={async () => {
                  const res = await api.get(`/analyses/${selected.id}/report`, {
                    responseType: "blob",
                  });
                  const url = URL.createObjectURL(res.data);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `veritas-${selected.original_filename}.pdf`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="h-8 px-3.5 rounded-full border border-[#2A2A2F] text-[13px] text-[#F2EFEA] hover:border-[#9A978F] transition"
              >
                PDF report
              </button>
              <button
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-full border border-[#2A2A2F] text-[#9A978F] hover:text-[#F2EFEA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {selected.status === "failed" && selected.error_message && (
            <div className="rounded-[14px] border border-[#FF4F1F]/40 bg-[#FF4F1F]/10 p-4 text-[13.5px] text-[#F2EFEA]">
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#FF4F1F] block mb-1">
                Failure reason
              </span>
              {selected.error_message}
            </div>
          )}

          {(selected.mode === "audio" || Boolean(selected.technical_indicators_json?.audio)) &&
            selected.status !== "failed" && <AudioForensicsPanel job={selected} />}

          {selected.summary_reasons_json.length > 0 && (
            <div className="space-y-2">
              <span className="v-mono">Findings</span>
              <ul className="space-y-1.5 text-[14px] text-[#9A978F]">
                {selected.summary_reasons_json.map((r, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#FF4F1F] shrink-0" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
