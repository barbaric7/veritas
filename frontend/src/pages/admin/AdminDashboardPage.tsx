import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { LiveWaveformCanvas } from "../../components/LiveWaveformCanvas";
import { VerdictBadge } from "../../components/VerdictBadge";
import type {
  AnalysisJobSummary,
  AuditLog,
  ModelConfig,
  MonitoringOverview,
  StorageStatus,
  User,
} from "../../types";

type AdminTab = "users" | "models" | "jobs" | "storage" | "audit";

const PROVIDER_META: Record<
  ModelConfig["provider"],
  { title: string; desc: string; vram: string }
> = {
  hf_api: {
    title: "Hugging Face API",
    desc: "Hosted pretrained inference via HF Router. Zero local GPU memory.",
    vram: "0 GB VRAM",
  },
  local_gpu: {
    title: "Local RTX 3050",
    desc: "Sequential FP16 inference with CUDA cache release between stages.",
    vram: "≤ 3.1 GB VRAM",
  },
  heuristic: {
    title: "Signal engine",
    desc: "Acoustic, spectral, and spatial frame screening on CPU.",
    vram: "CPU only",
  },
};

export function AdminDashboardPage() {
  const [tab, setTab] = useState<AdminTab>("users");
  const [monitoring, setMonitoring] = useState<MonitoringOverview | null>(null);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [allJobs, setAllJobs] = useState<AnalysisJobSummary[]>([]);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [retentionInput, setRetentionInput] = useState<number>(30);
  const [toast, setToast] = useState<string>("");

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2400);
  }

  async function loadAll() {
    const [mRes, modRes, uRes, jRes, sRes, aRes] = await Promise.all([
      api.get<MonitoringOverview>("/admin/monitoring"),
      api.get<ModelConfig[]>("/admin/models"),
      api.get<User[]>("/admin/users"),
      api.get<AnalysisJobSummary[]>("/admin/analyses?limit=40"),
      api.get<StorageStatus>("/admin/storage"),
      api.get<AuditLog[]>("/admin/audit-logs?limit=30"),
    ]);
    setMonitoring(mRes.data);
    setModels(modRes.data);
    setUsers(uRes.data);
    setAllJobs(jRes.data);
    setStorage(sRes.data);
    setRetentionInput(sRes.data.retention_days);
    setAuditLogs(aRes.data);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function updateProvider(model: ModelConfig, provider: ModelConfig["provider"]) {
    await api.patch(`/admin/models/${model.id}`, { provider });
    showToast(`${model.modality} provider set to ${provider}`);
    await loadAll();
  }

  async function toggleUserActive(u: User) {
    await api.patch(`/admin/users/${u.id}`, { is_active: !u.is_active });
    showToast(`${u.full_name} ${u.is_active ? "suspended" : "reactivated"}`);
    await loadAll();
  }

  async function saveRetention() {
    await api.put("/admin/storage/retention", { retention_days: retentionInput });
    showToast(`Retention updated to ${retentionInput} days`);
    await loadAll();
  }

  async function runCleanup() {
    const res = await api.post<{ purged_files: number }>("/admin/storage/cleanup");
    showToast(`Removed ${res.data.purged_files} expired files`);
    await loadAll();
  }

  const activeUsers = users.filter((u) => u.is_active).length;
  const activeModels = models.filter((m) => m.is_active).length;
  const failedOrInc =
    (monitoring?.by_status.failed || 0) + (monitoring?.by_status.inconclusive || 0);

  return (
    <div className="space-y-5">
      {/* Admin Hero Card */}
      <section className="rounded-[24px] border border-[#2A2A2F] bg-[#121214] p-7 lg:p-10 grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-8 items-stretch overflow-hidden">
        <div className="relative flex flex-col justify-between min-h-[260px]">
          <div className="relative z-10">
            <span className="v-mono">Administrator console</span>
            <h2 className="mt-4 text-[44px] lg:text-[72px] font-bold tracking-[-0.05em] leading-[0.92]">
              Keep the system <span className="text-[#FF4F1F]">honest</span>.
            </h2>
            <p className="mt-5 max-w-[420px] text-[16px] leading-[1.55] text-[#9A978F]">
              Manage people, choose which models judge each file, and see every change that matters.
            </p>
          </div>
          <LiveWaveformCanvas
            bars={72}
            mode="bottom"
            className="pointer-events-none absolute -left-10 -right-10 -bottom-9 w-[calc(100%+80px)] h-[110px]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 content-end">
          <div className="rounded-[20px] border border-[#2A2A2F] bg-[#0B0B0C] p-5">
            <span className="v-mono">Active users</span>
            <div className="text-[44px] font-semibold tracking-[-0.05em] leading-none mt-3 tabular-nums">
              {activeUsers}
              <span className="text-[18px] text-[#9A978F] tracking-normal ml-1">
                /{users.length}
              </span>
            </div>
            <div className="text-[13px] text-[#9A978F] mt-2">
              {users.length - activeUsers} suspended
            </div>
          </div>

          <div className="rounded-[20px] border border-[#2A2A2F] bg-[#0B0B0C] p-5">
            <span className="v-mono">Models online</span>
            <div className="text-[44px] font-semibold tracking-[-0.05em] leading-none mt-3 tabular-nums">
              {activeModels}
              <span className="text-[18px] text-[#9A978F] tracking-normal ml-1">
                /{models.length}
              </span>
            </div>
            <div className="text-[13px] text-[#9A978F] mt-2">Audio · video · sync</div>
          </div>

          <div className="rounded-[20px] border border-[#2A2A2F] bg-[#0B0B0C] p-5">
            <span className="v-mono">Total jobs</span>
            <div className="text-[44px] font-semibold tracking-[-0.05em] leading-none mt-3 tabular-nums">
              {monitoring?.total_jobs || 0}
            </div>
            <div className="text-[13px] text-[#9A978F] mt-2">
              {monitoring?.avg_processing_time_ms != null
                ? `${Math.round(monitoring.avg_processing_time_ms)} ms avg`
                : "No runs yet"}
            </div>
          </div>

          <div className="rounded-[20px] border border-[#2A2A2F] bg-[#0B0B0C] p-5">
            <span className="v-mono">Flagged queue</span>
            <div className="text-[44px] font-semibold tracking-[-0.05em] leading-none mt-3 tabular-nums text-[#FF4F1F]">
              {failedOrInc}
            </div>
            <div className="text-[13px] text-[#9A978F] mt-2">Failed & inconclusive</div>
          </div>
        </div>
      </section>

      {/* Pill Subtabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-full bg-[#19191C] p-1">
        {(
          [
            ["users", "User management"],
            ["models", "Models & versions"],
            ["jobs", "Job monitoring"],
            ["storage", "Storage & retention"],
            ["audit", "Security audit"],
          ] as [AdminTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`h-[38px] px-[18px] rounded-full text-[14px] transition whitespace-nowrap ${
              tab === id
                ? "bg-[#F2EFEA] text-[#0B0B0C] font-semibold"
                : "text-[#9A978F] hover:text-[#F2EFEA]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Users Tab */}
      {tab === "users" && (
        <div className="v-card p-6 overflow-x-auto">
          <span className="v-mono block mb-4">
            {users.length} accounts · {users.filter((u) => u.role === "admin").length} administrators
          </span>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Name
                </th>
                <th className="hidden sm:table-cell font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Email
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Role
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Status
                </th>
                <th className="py-3 px-3 border-b border-[#2A2A2F]" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-[#2A2A2F] last:border-b-0">
                  <td className="py-4 px-3 font-medium text-[15px]">{u.full_name}</td>
                  <td className="hidden sm:table-cell py-4 px-3 text-[14px] text-[#9A978F]">
                    {u.email}
                  </td>
                  <td className="py-4 px-3 capitalize text-[14px]">{u.role}</td>
                  <td className="py-4 px-3">
                    <span
                      className={`inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[12px] font-medium border ${
                        u.is_active
                          ? "border-[#C8F169]/35 bg-[#C8F169]/10 text-[#C8F169]"
                          : "border-[#FF4F1F]/40 bg-[#FF4F1F]/10 text-[#FF4F1F]"
                      }`}
                    >
                      {u.is_active ? "Active" : "Suspended"}
                    </span>
                  </td>
                  <td className="py-4 px-3 text-right">
                    <button
                      onClick={() => toggleUserActive(u)}
                      className="h-8 px-3.5 rounded-full border border-[#2A2A2F] text-[13px] text-[#9A978F] hover:text-[#F2EFEA] hover:border-[#9A978F] transition"
                    >
                      {u.is_active ? "Suspend" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Models Tab */}
      {tab === "models" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {models.map((m) => (
            <div key={m.id} className="space-y-3">
              <div>
                <span className="v-mono">{m.modality} provider</span>
                <div className="text-[14px] text-[#F2EFEA] font-medium mt-1 truncate">
                  {m.name}
                </div>
                <div className="font-mono text-[11px] text-[#625F5A] truncate">{m.model_id}</div>
              </div>

              {(["hf_api", "local_gpu", "heuristic"] as const).map((pid) => {
                const selected = m.provider === pid;
                const info = PROVIDER_META[pid];
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => updateProvider(m, pid)}
                    className={`w-full text-left rounded-[18px] border p-5 space-y-3 bg-[#121214] transition ${
                      selected ? "border-[#F2EFEA]" : "border-[#2A2A2F] hover:border-[#625F5A]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <b className="text-[17px] font-semibold">{info.title}</b>
                      <span
                        className={`w-[18px] h-[18px] rounded-full border-[1.5px] flex items-center justify-center ${
                          selected ? "border-[#C8F169]" : "border-[#9A978F]"
                        }`}
                      >
                        {selected && <span className="w-2.5 h-2.5 rounded-full bg-[#C8F169]" />}
                      </span>
                    </div>
                    <p className="text-[13.5px] leading-[1.5] text-[#9A978F]">{info.desc}</p>
                    <div className="flex gap-4 font-mono text-[11px] text-[#625F5A]">
                      <span>{pid}</span>
                      <span>{info.vram}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Jobs Tab */}
      {tab === "jobs" && (
        <div className="v-card p-6 overflow-x-auto">
          <div className="flex items-center justify-between mb-4">
            <span className="v-mono">Recent queue ({allJobs.length})</span>
            <button
              onClick={() => {
                loadAll();
                showToast("Queue refreshed");
              }}
              className="h-8 px-3.5 rounded-full border border-[#2A2A2F] text-[13px] text-[#9A978F] hover:text-[#F2EFEA]"
            >
              Refresh
            </button>
          </div>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Job
                </th>
                <th className="hidden sm:table-cell font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Kind
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  State
                </th>
                <th className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#625F5A] font-normal text-left py-3 px-3 border-b border-[#2A2A2F]">
                  Runtime
                </th>
              </tr>
            </thead>
            <tbody>
              {allJobs.map((j) => (
                <tr key={j.id} className="border-b border-[#2A2A2F] last:border-b-0">
                  <td className="py-3.5 px-3 font-medium text-[14.5px]">{j.original_filename}</td>
                  <td className="hidden sm:table-cell py-3.5 px-3 capitalize text-[13.5px] text-[#9A978F]">
                    {j.mode}
                  </td>
                  <td className="py-3.5 px-3">
                    <VerdictBadge verdict={j.verdict} status={j.status} />
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[12.5px] text-[#9A978F] tabular-nums">
                    {j.processing_time_ms != null ? `${j.processing_time_ms} ms` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Storage Tab */}
      {tab === "storage" && (
        <div className="v-card p-6 space-y-5 max-w-2xl">
          <span className="v-mono">Storage & file retention</span>
          {storage && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] p-4">
                <span className="v-mono">Files</span>
                <div className="text-[28px] font-semibold mt-2 tabular-nums">
                  {storage.total_files}
                </div>
              </div>
              <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] p-4">
                <span className="v-mono">Disk used</span>
                <div className="text-[28px] font-semibold mt-2 tabular-nums">
                  {(storage.total_bytes / (1024 * 1024)).toFixed(1)}
                  <span className="text-[14px] text-[#9A978F] ml-1">MB</span>
                </div>
              </div>
              <div className="rounded-[14px] border border-[#2A2A2F] bg-[#0B0B0C] p-4">
                <span className="v-mono">Retention</span>
                <div className="text-[28px] font-semibold mt-2 tabular-nums">
                  {storage.retention_days}
                  <span className="text-[14px] text-[#9A978F] ml-1">d</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="number"
              min={1}
              max={3650}
              value={retentionInput}
              onChange={(e) => setRetentionInput(Number(e.target.value))}
              className="w-28 h-10 rounded-full border border-[#2A2A2F] bg-[#0B0B0C] px-4 font-mono text-[14px] text-[#F2EFEA] outline-none focus:border-[#9A978F]"
            />
            <button onClick={saveRetention} className="v-btn v-btn-sm">
              Save retention days
            </button>
            <button onClick={runCleanup} className="v-btn v-btn-ghost v-btn-sm">
              Purge expired now
            </button>
          </div>
        </div>
      )}

      {/* Audit Tab */}
      {tab === "audit" && (
        <div className="v-card p-6">
          <span className="v-mono block mb-3">Recent events</span>
          <ul className="divide-y divide-[#2A2A2F]">
            {auditLogs.map((log) => (
              <li
                key={log.id}
                className="grid grid-cols-[auto_1fr_auto] gap-4 py-3.5 items-center text-[14px]"
              >
                <span className="font-mono text-[11.5px] text-[#625F5A] tabular-nums">
                  {new Date(log.created_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span className="text-[#F2EFEA]">
                  {log.action.replace(/_/g, " ")}
                  <span className="text-[#9A978F]">
                    {" "}
                    · {log.resource_type}
                    {log.resource_id ? ` (${log.resource_id.slice(0, 8)})` : ""}
                  </span>
                </span>
                <span
                  className={`inline-flex items-center h-[24px] px-2.5 rounded-full font-mono text-[10.5px] uppercase border ${
                    log.action.includes("disabled") || log.action.includes("deleted")
                      ? "border-[#FF4F1F]/40 text-[#FF4F1F] bg-[#FF4F1F]/10"
                      : "border-[#2A2A2F] text-[#9A978F]"
                  }`}
                >
                  {log.action.includes("disabled") || log.action.includes("deleted")
                    ? "Alert"
                    : "Info"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-7 z-50 rounded-full bg-[#F2EFEA] text-[#0B0B0C] px-5 py-3 text-[14px] font-medium shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
