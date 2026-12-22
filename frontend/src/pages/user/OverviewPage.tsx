import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { VerdictBadge } from "../../components/VerdictBadge";
import type { AnalysisJobSummary } from "../../types";

export function OverviewPage() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<AnalysisJobSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<AnalysisJobSummary[]>("/analyses")
      .then((res) => setJobs(res.data))
      .finally(() => setLoading(false));
  }, []);

  const stats = useMemo(() => {
    const total = jobs.length;
    const flagged = jobs.filter(
      (j) => j.verdict === "likely_ai_generated" || j.verdict === "likely_manipulated"
    ).length;
    const flaggedPct = total > 0 ? Math.round((flagged / total) * 100) : 0;

    const confValues = jobs
      .map((j) => j.confidence_score)
      .filter((v): v is number => v != null)
      .sort((a, b) => a - b);
    const medianConf =
      confValues.length > 0 ? confValues[Math.floor(confValues.length / 2)].toFixed(2) : "—";

    const times = jobs
      .map((j) => j.processing_time_ms)
      .filter((v): v is number => v != null);
    const avgSec =
      times.length > 0 ? (times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1) : "—";

    const failed = jobs.filter((j) => j.status === "failed").length;
    return { total, flagged, flaggedPct, medianConf, avgSec, failed };
  }, [jobs]);

  const recent = jobs.slice(0, 5);

  return (
    <div className="space-y-4">
      {/* Bone Hero CTA Card */}
      <section className="rounded-[24px] bg-[#F2EFEA] text-[#0B0B0C] p-7 lg:p-9 grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-7 items-center">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6B6760]">
            New analysis
          </span>
          <h2 className="mt-3.5 text-[38px] lg:text-[52px] font-bold tracking-[-0.045em] leading-[0.98]">
            Drop a clip.
            <br />
            Get the evidence.
          </h2>
          <p className="mt-3.5 text-[16px] leading-[1.5] text-[#4B4843] max-w-[400px]">
            Audio, video or both together. Veritas runs the checks and explains the result in plain
            language.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {[
            { num: "01 · Audio", title: "Voice & speech", to: "/audio" },
            { num: "02 · Video", title: "Faces & motion", to: "/video" },
            { num: "03 · Combined", title: "Lip-sync check", to: "/combined" },
            { num: "04 · History", title: "Past verdicts", to: "/history" },
          ].map((tile) => (
            <button
              key={tile.to}
              type="button"
              onClick={() => navigate(tile.to)}
              className="h-[112px] rounded-[16px] bg-[#0B0B0C] text-[#F2EFEA] p-4 flex flex-col justify-between text-left text-[17px] font-semibold hover:bg-[#1F1F23] transition"
            >
              <span className="font-mono text-[11px] font-normal uppercase tracking-[0.06em] text-[#9A978F]">
                {tile.num}
              </span>
              {tile.title}
            </button>
          ))}
        </div>
      </section>

      {/* 4 Real KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="v-card p-6">
          <span className="v-mono">Total analyses</span>
          <div className="text-[46px] font-semibold tracking-[-0.05em] leading-none mt-3.5 mb-2 tabular-nums">
            {stats.total}
          </div>
          <div className="text-[13px] text-[#9A978F]">
            {stats.failed > 0 ? (
              <span className="text-[#FF4F1F]">{stats.failed} failed</span>
            ) : (
              "All processed"
            )}
          </div>
        </div>

        <div className="v-card p-6">
          <span className="v-mono">Flagged synthetic</span>
          <div className="text-[46px] font-semibold tracking-[-0.05em] leading-none mt-3.5 mb-2 tabular-nums text-[#FF4F1F]">
            {stats.flagged}
            <span className="text-[18px] text-[#9A978F] ml-1 tracking-normal">
              {stats.flaggedPct}%
            </span>
          </div>
          <div className="text-[13px] text-[#9A978F]">AI-generated or manipulated</div>
        </div>

        <div className="v-card p-6">
          <span className="v-mono">Median confidence</span>
          <div className="text-[46px] font-semibold tracking-[-0.05em] leading-none mt-3.5 mb-2 tabular-nums">
            {stats.medianConf}
          </div>
          <div className="text-[13px] text-[#9A978F]">Across completed runs</div>
        </div>

        <div className="v-card p-6">
          <span className="v-mono">Average run time</span>
          <div className="text-[46px] font-semibold tracking-[-0.05em] leading-none mt-3.5 mb-2 tabular-nums">
            {stats.avgSec}
            {stats.avgSec !== "—" && (
              <span className="text-[18px] text-[#9A978F] ml-0.5 tracking-normal">s</span>
            )}
          </div>
          <div className="text-[13px] text-[#9A978F]">Per uploaded file</div>
        </div>
      </div>

      {/* Recent Analyses Table */}
      <div className="v-card p-6">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em]">Recent analyses</h3>
        <span className="v-mono block mt-1 mb-4">Last five</span>

        {loading ? (
          <p className="text-[14px] text-[#9A978F] py-6">Loading recent files…</p>
        ) : recent.length === 0 ? (
          <p className="text-[14px] text-[#9A978F] py-6">
            No files analysed yet. Choose Audio, Video or Combined above to run your first check.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                    File
                  </th>
                  <th className="hidden sm:table-cell font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                    Type
                  </th>
                  <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                    Verdict
                  </th>
                  <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                    Score
                  </th>
                </tr>
              </thead>
              <tbody>
                {recent.map((job) => {
                  const score = job.fake_probability;
                  const pct = score != null ? Math.round(score * 100) : 0;
                  const barColor =
                    job.status === "failed" || (score != null && score >= 0.7)
                      ? "bg-[#FF4F1F]"
                      : score != null && score < 0.4
                      ? "bg-[#C8F169]"
                      : "bg-[#F2EFEA]";
                  return (
                    <tr
                      key={job.id}
                      onClick={() => navigate("/history")}
                      className="cursor-pointer hover:bg-[#19191C] transition border-b border-[#2A2A2F] last:border-b-0"
                    >
                      <td className="py-4 px-3">
                        <div className="font-medium text-[15px] text-[#F2EFEA]">
                          {job.original_filename}
                        </div>
                        <div className="font-mono text-[10.5px] text-[#625F5A] mt-1">
                          {new Date(job.created_at).toLocaleString()}
                        </div>
                      </td>
                      <td className="hidden sm:table-cell py-4 px-3 text-[14px] capitalize text-[#9A978F]">
                        {job.mode}
                      </td>
                      <td className="py-4 px-3">
                        <VerdictBadge verdict={job.verdict} status={job.status} />
                      </td>
                      <td className="py-4 px-3">
                        {score != null ? (
                          <div className="flex items-center gap-3.5">
                            <div className="v-bar w-[120px] hidden sm:block">
                              <i className={barColor} style={{ width: `${pct}%` }} />
                            </div>
                            <span className="font-mono text-[13px] tabular-nums text-[#F2EFEA]">
                              {score.toFixed(2)}
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-[12px] text-[#FF4F1F]">
                            {job.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
